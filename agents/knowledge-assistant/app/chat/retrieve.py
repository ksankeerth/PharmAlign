"""Step 3 of the pipeline: one search_kb per question part, plus one for the person's own message when it differs
from every part, all at once, over the session's own MCP connection.

Rules:
- The session's toolset holds the run token. It goes out as a bearer header on these calls and nowhere else.
- Every result is recorded in the session's ToolLog in the shape ADK's after_tool callback records, so the answer
  rules (app/rules.py) work unchanged.
- A search that fails counts as a search with no hits, marked failed. When every search failed, the caller ends the
  turn with an error, not a no_source.
- Home country first: each query is searched among the documents of the workspace's own country (PHARMALIGN_KA_HOME_COUNTRIES,
  default AE, the code the library stores for the UAE, its emirates included), and only when that finds nothing, or the server
  refuses the filter, among the whole library. The library also holds EU, WHO, GCC and other documents, and they can outrank
  the UAE law that answers the question.
- Both scopes run together (PHARMALIGN_KA_SEARCH_TOGETHER, default on): each query is searched at home and in the whole
  library at the same time. Home passages come first; when home found something, at most LIBRARY_EXTRA passages that only
  the whole library found are added after them. So a home passage that is only near the topic no longer costs a second
  answer call: the model already has the library's best matches.
- With PHARMALIGN_KA_SEARCH_TOGETHER=off, the library is searched only when home finds nothing, and when the answer model
  says no_source, widen() runs the same queries over the whole library once and the model answers again on the larger set.
  PHARMALIGN_KA_LOCAL_FIRST=off searches the whole library at once, as before.
"""
import asyncio
import logging
import os
import re
import time
from collections.abc import Awaitable, Callable, Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any

from google.adk.tools.mcp_tool import McpToolset
from pharmalign_agent_common import Settings, ToolLog
from pharmalign_agent_common.evidence import _payload
from pharmalign_agent_common.runner import toolset_for
from pharmalign_contracts.agents.knowledge_assistant import PIPELINE_TOOLS

try:  # the dump ADK itself records, with the key names the ToolLog reads
    from google.adk.tools.mcp_tool.mcp_tool import _dump_mcp_model
except ImportError:  # pragma: no cover
    def _dump_mcp_model(model: Any) -> dict:
        return model.model_dump(mode="json", exclude_none=True)

log = logging.getLogger(__name__)

TOOL = "search_kb"
TOP_K_ENV = "PHARMALIGN_KA_TOP_K"
DEFAULT_TOP_K = 10
DEFAULT_HOME_COUNTRIES = "AE"
HOME_COUNTRIES_ENV = "PHARMALIGN_KA_HOME_COUNTRIES"
LOCAL_FIRST_ENV = "PHARMALIGN_KA_LOCAL_FIRST"
TOGETHER_ENV = "PHARMALIGN_KA_SEARCH_TOGETHER"
LIBRARY_EXTRA_ENV = "PHARMALIGN_KA_LIBRARY_EXTRA"
DEFAULT_LIBRARY_EXTRA = 5
CallTool = Callable[[str, dict], Awaitable[dict]]
PASSAGE_FIELDS = ("anchor", "document_id", "title", "legal_status", "text", "article", "jurisdiction", "issuer")


@dataclass
class Retrieved:
    passages: list[dict] = field(default_factory=list)  # de-duplicated by anchor, then by text; part searches first, then the message search
    searches: list[dict] = field(default_factory=list)  # query, purpose, hits, documents, searched, failed

    @property
    def nothing_found(self) -> bool:
        return all(s["hits"] == 0 for s in self.searches)

    @property
    def all_failed(self) -> bool:
        return bool(self.searches) and all(s["failed"] for s in self.searches)


def top_k() -> int:
    """Hits asked of each search: PHARMALIGN_KA_TOP_K, default 10."""
    try:
        value = int(os.environ.get(TOP_K_ENV) or DEFAULT_TOP_K)
    except ValueError:
        return DEFAULT_TOP_K
    return value if value > 0 else DEFAULT_TOP_K


def home_countries(env: Mapping[str, str] | None = None) -> frozenset[str]:
    """The country codes whose documents are the workspace's own law, casefolded. PHARMALIGN_KA_HOME_COUNTRIES, comma-separated."""
    env = os.environ if env is None else env
    raw = env.get(HOME_COUNTRIES_ENV) or DEFAULT_HOME_COUNTRIES
    return frozenset(j.strip().casefold() for j in raw.split(",") if j.strip())


def local_first_on(env: Mapping[str, str] | None = None) -> bool:
    env = os.environ if env is None else env
    return (env.get(LOCAL_FIRST_ENV) or "on").strip().lower() != "off"


def together_on(env: Mapping[str, str] | None = None) -> bool:
    """Home and whole library searched at the same time (default), instead of the library only after home finds nothing."""
    env = os.environ if env is None else env
    return (env.get(TOGETHER_ENV) or "on").strip().lower() != "off"


def library_extra(env: Mapping[str, str] | None = None) -> int:
    """Passages only the whole library found, added after the home ones when home found something: PHARMALIGN_KA_LIBRARY_EXTRA, default 5."""
    env = os.environ if env is None else env
    try:
        value = int(env.get(LIBRARY_EXTRA_ENV) or DEFAULT_LIBRARY_EXTRA)
    except ValueError:
        return DEFAULT_LIBRARY_EXTRA
    return value if value >= 0 else DEFAULT_LIBRARY_EXTRA


# A question about whether a law or rule still applies, or what replaced it. The answer is in a different law (the one that
# repeals or replaces it), which a search for the old law's own words ranks below the old law itself.
STATUS_QUESTION = re.compile(
    r"\bin[- ]force\b|\brepeal\w*|\bsupersed\w*|\breplac\w*|\brevok\w*|\bno longer (valid|applies|apply|applicable|effective)\b|"
    r"\bstill (valid|applies|apply|applicable|effective|current|good)\b|\bcurrently (valid|applicable|effective)\b",
    re.IGNORECASE,
)
STATUS_SUFFIX = " repealed or replaced by a new law"


def is_status_question(parts: Sequence[str]) -> bool:
    return any(STATUS_QUESTION.search(p) for p in parts)


def _same_words(text: str) -> str:
    """Casefolded, spaces collapsed, trailing punctuation dropped: two texts that agree here are one query."""
    return re.sub(r"[\s.,;:!?\u061f\u2026]+$", "", " ".join(text.casefold().split()))


def session_toolset(settings: Settings, run_token: str) -> McpToolset:
    """The one toolset of a session: search_kb, and find_quote for the quote check; token fixed."""
    return toolset_for((TOOL, *PIPELINE_TOOLS), settings, run_token)


def mcp_call_tool(toolset: McpToolset) -> CallTool:
    """A `call_tool` that runs a tool through the session's toolset, with the session's bearer header."""
    headers = toolset.header_provider(None)  # ignores its argument

    async def call_tool(name: str, args: dict) -> dict:
        result = await toolset._execute_with_session(
            lambda session: session.call_tool(name, arguments=args), f"{name} failed", headers=headers
        )
        return _dump_mcp_model(result)

    return call_tool


def _hits(payload: Any) -> list[dict]:
    rows = payload.get("hits") if isinstance(payload, dict) else None
    return [r for r in rows if isinstance(r, dict) and r.get("anchor") and isinstance(r.get("text"), str)] if isinstance(rows, list) else []


async def _search(
    part: str, purpose: str, call_tool: CallTool, tool_log: ToolLog, countries: Sequence[str] | None = None
) -> tuple[dict, list[dict]]:
    args: dict[str, Any] = {"query": part, "purpose": purpose, "top_k": top_k()}
    if countries:
        args["countries"] = list(countries)
    row = {"query": part, "purpose": purpose, "scope": "local" if countries else "all", "hits": 0, "documents": [],
           "searched": None, "failed": False}
    started = time.monotonic()
    try:
        dumped = await call_tool(TOOL, args)
    except asyncio.CancelledError:
        raise
    except Exception as error:
        log.warning("search_kb failed: %s: %s", type(error).__name__, error)
        row["failed"] = True
        row["ms"] = round((time.monotonic() - started) * 1000)
        return row, []
    row["ms"] = round((time.monotonic() - started) * 1000)
    tool_log.record(TOOL, args, dumped)
    payload, failed = _payload(dumped)
    if failed:
        row["failed"] = True
        return row, []
    hits = _hits(payload)
    row["hits"] = len(hits)
    row["documents"] = list(dict.fromkeys(str(h["document_id"]) for h in hits if h.get("document_id")))
    searched = payload.get("searched") if isinstance(payload, dict) else None
    row["searched"] = searched if isinstance(searched, int) and not isinstance(searched, bool) else None
    return row, [{k: h.get(k) for k in PASSAGE_FIELDS} for h in hits]


async def _search_local_first(
    query: str, purpose: str, call_tool: CallTool, tool_log: ToolLog, local: Sequence[str]
) -> list[tuple[dict, list[dict]]]:
    """The home country first. The whole library only when that found nothing, or failed (an older server may refuse the filter).

    With both scopes together, the two searches run at the same time and both rows come back, home first."""
    if local and together_on():
        home, library = await asyncio.gather(_search(query, purpose, call_tool, tool_log, local), _search(query, purpose, call_tool, tool_log))
        return [home, library]
    first = await _search(query, purpose, call_tool, tool_log, local)
    if first[0]["hits"] or not local:
        return [first]
    return [first, await _search(query, purpose, call_tool, tool_log)]


class HeldLog:
    """Holds what a search started early recorded, until the turn decides to use it. A search that is thrown away leaves
    nothing in the session's ToolLog, so the answer rules never see it."""

    def __init__(self) -> None:
        self.records: list[tuple[str, dict, Any]] = []

    def record(self, tool: str, args: dict, response: Any) -> None:
        self.records.append((tool, args, response))

    def replay(self, tool_log: ToolLog) -> None:
        for record in self.records:
            tool_log.record(*record)
        self.records.clear()


@dataclass
class Prefetch:
    """The search of the person's own words, started while the classifier reads the message."""

    query: str
    purpose: str
    local: tuple[str, ...]
    task: "asyncio.Task[list[tuple[dict, list[dict]]]]"
    held: HeldLog
    used: bool = False


def start_prefetch(message: str, call_tool: CallTool) -> Prefetch | None:
    """Starts the search the turn will most likely run first: the message as written, in-force sources, home country and
    library as configured. retrieve() uses it only when the classified turn asks for exactly that search."""
    query = message.strip()
    if len(query) < 2:
        return None
    local = tuple(sorted(home_countries())) if local_first_on() else ()
    held = HeldLog()
    task = asyncio.ensure_future(_search_local_first(query, "requirement", call_tool, held, list(local)))  # type: ignore[arg-type]
    return Prefetch(query, "requirement", local, task, held)


async def retrieve(
    parts: Sequence[str], history_wanted: bool, call_tool: CallTool, tool_log: ToolLog, message: str | None = None,
    search_all: bool = False, prefetch: Prefetch | None = None,
) -> Retrieved:
    """One search_kb per part and one for the original message (when it differs from every part), run together.

    Results come back in part order, then the message. A passage found twice is kept once.
    With `search_all` every query goes to the whole library, with no country filter.

    A status question ("is X still in force?", "what replaced X?") gets three searches per part: what is in force now, the
    law with any status, and the part with "repealed or replaced" added. The old law's own text outranks the law that
    repeals it, so one search of either kind can miss the answer."""
    purpose = "context" if history_wanted else "requirement"
    queries = list(parts)
    if message and message.strip() and all(_same_words(message) != _same_words(p) for p in parts):
        queries.append(message.strip() if prefetch is not None else message)
    specs: list[tuple[str, str]] = [(q, purpose) for q in queries]
    if is_status_question(parts):
        specs += [(q, "requirement") for q in parts] + [(q, "context") for q in parts]
        specs += [(q + STATUS_SUFFIX, "requirement") for q in parts]
        specs = list(dict.fromkeys(specs))
        specs = sorted(specs, key=lambda spec: spec[1] != "requirement" and spec[0] in parts)  # in force first, old law after
    local = sorted(home_countries()) if local_first_on() and not search_all else []
    usable = prefetch is not None and tuple(local) == prefetch.local and (prefetch.query, prefetch.purpose) in specs

    async def run(q: str, p: str) -> list[tuple[dict, list[dict]]]:
        if usable and (q, p) == (prefetch.query, prefetch.purpose):  # type: ignore[union-attr]
            done = await prefetch.task  # type: ignore[union-attr]
            prefetch.held.replay(tool_log)  # type: ignore[union-attr]
            prefetch.used = True  # type: ignore[union-attr]
            return done
        return await _search_local_first(q, p, call_tool, tool_log, local)

    results = await asyncio.gather(*(run(q, p) for q, p in specs))
    out = Retrieved()
    anchors: set[str] = set()
    texts: set[str] = set()
    extra = library_extra()
    library_rows: list[tuple[dict, list[dict]]] = []
    for per_query in results:
        home_found = per_query[0][0]["scope"] == "local" and per_query[0][0]["hits"] > 0
        for row, passages in per_query:
            out.searches.append(row)
            if home_found and row["scope"] == "all":
                library_rows.append((row, passages))  # after every home passage, and only a few
                continue
            _add(out, passages, anchors, texts)
    for _, passages in library_rows:
        _add(out, passages, anchors, texts, limit=extra)
    return out


def _add(out: Retrieved, passages: list[dict], anchors: set[str], texts: set[str], limit: int | None = None) -> None:
    """Appends the passages not already there (by anchor, then by text), at most `limit` new ones."""
    added = 0
    for passage in passages:
        if limit is not None and added >= limit:
            return
        if passage["anchor"] in anchors or passage["text"] in texts:
            continue
        anchors.add(passage["anchor"])
        texts.add(passage["text"])
        out.passages.append(passage)
        added += 1


def _local_only_queries(retrieved: Retrieved) -> list[tuple[str, str]]:
    """The (query, purpose) pairs whose real searches were all home-country ones, in order. A quote check is not a search for an answer."""
    scopes: dict[tuple[str, str], set[str]] = {}
    for row in retrieved.searches:
        if row.get("scope") != "quote_check":
            scopes.setdefault((row["query"], row["purpose"]), set()).add(row.get("scope") or "all")
    return [key for key, found in scopes.items() if found == {"local"}]


def can_widen(retrieved: Retrieved) -> bool:
    return bool(_local_only_queries(retrieved))


async def widen(retrieved: Retrieved, call_tool: CallTool, tool_log: ToolLog, purpose: str) -> int:
    """Searches the whole library for every query that was only searched at home, together, and adds what they find.

    Each query keeps the purpose it was first searched with; `purpose` is for a row that has none.
    Rows and passages are appended to `retrieved`: passages follow the same de-duplication as retrieve() (by anchor,
    then by identical text) and the ones already there keep their place. Returns how many searches ran."""
    pairs = _local_only_queries(retrieved)
    results = await asyncio.gather(*(_search(q, p or purpose, call_tool, tool_log) for q, p in pairs))
    anchors = {p["anchor"] for p in retrieved.passages}
    texts = {p["text"] for p in retrieved.passages}
    for row, passages in results:
        retrieved.searches.append(row)
        for passage in passages:
            if passage["anchor"] in anchors or passage["text"] in texts:
                continue
            anchors.add(passage["anchor"])
            texts.add(passage["text"])
            retrieved.passages.append(passage)
    return len(results)


def searches_tried(retrieved: Retrieved) -> list[dict]:
    """The SearchStep dicts for the searches that really ran. A failed search is not a search that found nothing."""
    steps = []
    for s in retrieved.searches:
        if s["failed"] or s.get("scope") == "quote_check":  # a quote check looks for repeats, it doesn't look for an answer
            continue
        result = "nothing similar enough" if s["hits"] == 0 else f"{s['hits']} passages, none answers the question"
        steps.append({
            "search": f"{TOOL} ({s['purpose']}{', home country' if s.get('scope') == 'local' else ''}): {s['query']}"[:500],
            "result": result[:500],
            "candidates": s["searched"] if isinstance(s["searched"], int) else None,
        })
    return steps
