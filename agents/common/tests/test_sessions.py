"""The session router with a tiny agent: sessions, streamed turns, the closed event set, rules, tokens."""
import json
from typing import Annotated

import httpx
import pytest
from fastapi import FastAPI
from pharmalign_agent_common import SessionSpec, Settings, ToolLog, build_session_router, check_evidence
from pharmalign_agent_common.testing import FakeMcpServer, FakeModel, call_tool, say_json
from pharmalign_contracts.agents.knowledge_assistant import (
    KNOWLEDGE_SESSION_EXAMPLE, SESSION_EXAMPLE, Message, SessionCreate,
)
from pharmalign_contracts.common import CONTRACT_HEADER, CONTRACT_VERSION, Strict
from pydantic import Field

HEADERS = {CONTRACT_HEADER: CONTRACT_VERSION}
QUOTE = "a shelf life of 36 months"


class Answer(Strict):
    events: Annotated[list[Message], Field(min_length=1)]


def no_long_answers(turn, answer, log: ToolLog) -> None:
    check_evidence(answer, log)
    if any(len(e.text) > 200 for e in answer.events):
        raise ValueError("answer in 200 characters or fewer")


SPEC = SessionSpec(
    name="tiny-chat", adk_name="tiny_chat", instruction="Answer in JSON.", default_model="fake-default-model",
    answer_model=Answer, model_events=frozenset({"message"}), knowledge_tools=("read_clause",), case_tools=("read_page",),
    build_message=lambda session, request: request.message, check_turn=no_long_answers,
    variants={"knowledge": "No case.", "case": "On a case."}, max_tool_calls=2,
)
TOOLS = {"read_clause": {"anchor": "E-S25:v3:c1", "text": f"The product has {QUOTE}."}, "read_page": {"anchor": "d-17:v1:p2", "text": "x"}}
GOOD = {"events": [{"type": "message", "text": "Shelf life is 36 months.", "citations": [{"anchor": "E-S25:v3:c1", "quote": QUOTE}]}]}


def sse(text: str) -> list[dict]:
    return [json.loads(x.removeprefix("data:")) for x in text.splitlines() if x.startswith("data:")]


async def talk(script, *messages, body=KNOWLEDGE_SESSION_EXAMPLE):
    model = FakeModel(script=script)
    with FakeMcpServer(TOOLS) as mcp:
        app = FastAPI()
        app.include_router(build_session_router(SPEC, Settings(mcp_url=mcp.url), model=model))
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://agent") as client:
            sid = (await client.post("/sessions", json={**body, "run_token": "token-12345"}, headers=HEADERS)).json()["agent_session_id"]
            out = [sse((await client.post(f"/sessions/{sid}/turns", json={"message": m}, headers=HEADERS)).text) for m in messages]
    return out, model, mcp


async def test_a_turn_streams_pieces_then_the_message_then_usage():
    [events], model, mcp = await talk([call_tool("read_clause", anchor="E-S25:v3:c1"), say_json(GOOD)], "How long is the shelf life?")
    assert [e["type"] for e in events] == ["text_delta", "message", "usage"]
    assert {c.authorization for c in mcp.calls} == {"Bearer token-12345"}
    assert set(model.requests[0].tools_dict) - {"set_model_response"} == {"read_clause"}  # no case tools without a case
    assert "No case." in model.requests[0].config.system_instruction


async def test_a_case_session_adds_the_case_tools():
    _, model, _ = await talk([say_json(GOOD)], "Hi", body=SESSION_EXAMPLE)
    assert set(model.requests[0].tools_dict) - {"set_model_response"} == {"read_clause", "read_page"}
    assert "On a case." in model.requests[0].config.system_instruction


async def test_the_rules_run_before_anything_is_streamed_and_the_retry_carries_the_reason():
    long = {"events": [{**GOOD["events"][0], "text": "x" * 300}]}
    [events], model, _ = await talk([call_tool("read_clause", anchor="E-S25:v3:c1"), say_json(long), say_json(GOOD)], "Hi")
    assert "200 characters" in model.requests[-1].contents[-1].parts[0].text
    assert [e["type"] for e in events] == ["text_delta", "message", "usage"]
    [failed], _, _ = await talk([call_tool("read_clause", anchor="E-S25:v3:c1"), say_json(long), say_json(long)], "Hi")
    assert [e["type"] for e in failed] == ["usage", "error"] and failed[-1]["code"] == "invalid_output"


async def test_the_budget_is_per_turn_and_a_session_keeps_history():
    read = call_tool("read_clause", anchor="E-S25:v3:c1")
    [one, two], model, _ = await talk([read, read, say_json(GOOD), read, read, say_json(GOOD)], "First?", "Second?")
    assert one[-2]["type"] == "message" and two[-2]["type"] == "message"  # 2 tool calls each turn: within max_tool_calls
    assert "First?" in str(model.requests[-1].contents)
    [over], _, _ = await talk([read, read, read, say_json(GOOD)], "Hi")
    assert over[-1]["code"] == "budget_exceeded"


async def test_routes_header_unknown_session_and_health():
    router = build_session_router(SPEC, Settings(mcp_url="http://127.0.0.1:1/mcp"))
    app = FastAPI()
    app.include_router(router)
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://agent") as client:
        assert (await client.get("/health")).json() == {"status": "ok"}
        assert (await client.post("/sessions", json={})).status_code == 422
        r = await client.post("/sessions/asa-nope/turns", json={"message": "Hi"}, headers=HEADERS)
        assert r.status_code == 404 and r.json()["code"] == "session_not_found"
    assert [r.path for r in build_session_router(SPEC, Settings(), health=False).routes].count("/health") == 0
    no_tools = FastAPI()
    no_tools.include_router(build_session_router(SPEC, Settings()))
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=no_tools), base_url="http://agent") as client:
        r = await client.post("/sessions", json={**KNOWLEDGE_SESSION_EXAMPLE, "run_token": "token-12345"}, headers=HEADERS)
        assert r.status_code == 503


def test_the_spec_hash_covers_the_variants():
    other = SessionSpec(**{**SPEC.__dict__, "variants": {"knowledge": "Changed."}})
    assert SPEC.prompt_hash != other.prompt_hash and SPEC.prompt_hash.startswith("sha256:")
    knowledge = SessionCreate.model_validate({**KNOWLEDGE_SESSION_EXAMPLE, "run_token": "token-12345"})
    on_case = SessionCreate.model_validate({**SESSION_EXAMPLE, "run_token": "token-12345"})
    assert SPEC.tools_for(knowledge) == ("read_clause",) and SPEC.tools_for(on_case) == ("read_clause", "read_page")


# ---- opt-in controls for an agent whose model works in a loop of tool calls (all off in SPEC above)
import asyncio  # noqa: E402
import time  # noqa: E402

from google.genai import types  # noqa: E402
from pharmalign_agent_common import sessions as sessions_module  # noqa: E402
from pharmalign_agent_common.sessions import ANSWER_NOW, KEEPALIVE_LINE, keepalive  # noqa: E402

READ = call_tool("read_clause", anchor="E-S25:v3:c1")


def tuned(**changes) -> SessionSpec:
    return SessionSpec(**{**SPEC.__dict__, "max_tool_calls": 6, **changes})


async def talk_with(spec, script, *messages):
    model = FakeModel(script=script)
    with FakeMcpServer(TOOLS) as mcp:
        app = FastAPI()
        app.include_router(build_session_router(spec, Settings(mcp_url=mcp.url), model=model))
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://agent") as client:
            sid = (await client.post("/sessions", json={**KNOWLEDGE_SESSION_EXAMPLE, "run_token": "token-12345"}, headers=HEADERS)).json()["agent_session_id"]
            texts = [(await client.post(f"/sessions/{sid}/turns", json={"message": m}, headers=HEADERS)).text for m in messages]
    return texts, model, mcp


def asked_to_answer_now(request) -> bool:
    return any(ANSWER_NOW in (p.text or "") for c in request.contents for p in (c.parts or []))


async def test_keepalive_sends_comment_lines_while_the_task_works_and_none_when_off():
    async def work():
        await asyncio.sleep(0.35)
        return "done"

    task = asyncio.ensure_future(work())
    beats = [b async for b in keepalive(task, 0.1)]
    assert beats and set(beats) == {KEEPALIVE_LINE} and task.result() == "done"
    quiet = asyncio.ensure_future(work())
    assert [b async for b in keepalive(quiet, None)] == []


async def test_a_caller_that_goes_away_cancels_the_work():
    task = asyncio.ensure_future(asyncio.sleep(30))
    gen = keepalive(task, 0.05)
    assert await gen.__anext__() == KEEPALIVE_LINE
    await gen.aclose()
    await asyncio.sleep(0)
    assert task.cancelled()


async def test_a_slow_turn_streams_comment_lines_between_its_events(monkeypatch):
    real = sessions_module.run_turn

    async def slow(spec, held, request):
        await asyncio.sleep(0.3)
        return await real(spec, held, request)

    monkeypatch.setattr(sessions_module, "run_turn", slow)
    [text], _, _ = await talk_with(tuned(keepalive_seconds=0.1), [READ, say_json(GOOD)], "Hi")
    assert text.count(": keepalive") >= 2 and text.startswith(": keepalive")
    assert [e["type"] for e in sse(text)] == ["text_delta", "message", "usage"]  # the comment lines are not events
    [plain], _, _ = await talk_with(tuned(), [READ, say_json(GOOD)], "Hi")
    assert ": keepalive" not in plain  # off by default


async def test_the_model_is_told_to_answer_now_after_the_soft_number_of_rounds():
    [text], model, _ = await talk_with(tuned(soft_rounds=1), [READ, call_tool("read_clause", anchor="E-S25:v3:c1", extra=1), say_json(GOOD)], "Hi")
    assert not asked_to_answer_now(model.requests[0]) and asked_to_answer_now(model.requests[1])
    assert sse(text)[-2]["type"] == "message"


def tools_off(request) -> bool:
    config = request.config.tool_config if request.config else None
    return bool(config and config.function_calling_config and config.function_calling_config.mode == types.FunctionCallingConfigMode.NONE)


async def test_with_force_answer_the_call_told_to_answer_now_has_no_tools():
    script = [READ, call_tool("read_clause", anchor="E-S25:v3:c1", extra=1), say_json(GOOD)]
    [text], model, _ = await talk_with(tuned(soft_rounds=2, force_answer=True), script, "Hi")
    assert [tools_off(r) for r in model.requests] == [False, False, True]
    assert sse(text)[-2]["type"] == "message"
    _, model, _ = await talk_with(tuned(soft_rounds=2), script, "Hi")
    assert not any(tools_off(r) for r in model.requests)  # off by default: only the nudge
    _, model, _ = await talk_with(tuned(soft_seconds=0.0, force_answer=True), [READ, say_json(GOOD)], "Hi")
    assert tools_off(model.requests[0])  # the time limit forces it too


async def test_the_model_is_told_to_answer_now_once_the_soft_time_has_passed():
    _, model, _ = await talk_with(tuned(soft_seconds=0.0), [READ, say_json(GOOD)], "Hi")
    assert asked_to_answer_now(model.requests[0])
    _, model, _ = await talk_with(tuned(), [READ, say_json(GOOD)], "Hi")
    assert not asked_to_answer_now(model.requests[0])


async def test_a_call_repeated_in_one_turn_is_not_sent_again():
    script = [READ, READ, say_json(GOOD)]
    _, model, mcp = await talk_with(tuned(repeat_answer="You already have this result."), script, "Hi")
    assert len(mcp.calls) == 1
    _, _, every = await talk_with(tuned(), script, "Hi")
    assert len(every.calls) == 2  # off by default
    # a new turn may read it again: the guard is per turn
    _, _, mcp = await talk_with(tuned(repeat_answer="x"), [READ, say_json(GOOD), READ, say_json(GOOD)], "One?", "Two?")
    assert len(mcp.calls) == 2


async def test_the_thinking_level_is_set_on_every_model_request():
    _, model, _ = await talk_with(tuned(thinking_level="low"), [READ, say_json(GOOD)], "Hi")
    assert model.requests[0].config.thinking_config.thinking_level == types.ThinkingLevel.LOW
    _, model, _ = await talk_with(tuned(), [READ, say_json(GOOD)], "Hi")
    assert getattr(model.requests[0].config.thinking_config, "thinking_level", None) is None


from google.adk.models.llm_response import LlmResponse  # noqa: E402
from pharmalign_agent_common.runner import RunTracker  # noqa: E402
from pharmalign_agent_common.sessions import TOO_SLOW, TimedModel  # noqa: E402


class Hangs:
    """A model whose first calls hang, then answers like the one it wraps."""

    def __init__(self, inner, hang_first: int):
        self.inner, self.hang_first, self.calls = inner, hang_first, 0

    def __getattr__(self, name):
        return getattr(self.inner, name)

    async def generate_content_async(self, llm_request, stream=False):
        self.calls += 1
        if self.calls <= self.hang_first:
            await asyncio.sleep(30)
        async for response in self.inner.generate_content_async(llm_request, stream=stream):
            yield response


class _Plain(__import__("google.adk.models.base_llm", fromlist=["BaseLlm"]).BaseLlm):
    """Gives a duck-typed model the BaseLlm shape the wrapper needs."""

    model: str = "m"
    source: object = None

    def __init__(self, source):
        super().__init__(model="m", source=source)

    async def generate_content_async(self, llm_request, stream=False):
        async for r in self.source.generate_content_async(llm_request, stream=stream):
            yield r


async def test_a_hung_model_call_is_cancelled_and_tried_once_more():
    inner = FakeModel(script=[say_json(GOOD)])
    hung = Hangs(inner, 1)
    request = type("R", (), {"contents": [], "config": None})()
    responses = [r async for r in TimedModel(model="m", inner=_Plain(hung), seconds=0.2).generate_content_async(request)]
    assert hung.calls == 2 and len(responses) == 1  # the first call hung and was cancelled, the second answered
    with pytest.raises(TimeoutError):  # two hung calls end the turn: the common error mapping turns it into the plain message
        _ = [r async for r in TimedModel(model="m", inner=_Plain(Hangs(inner, 5)), seconds=0.1).generate_content_async(request)]
    assert sessions_module._failure(TimeoutError("x"), RunTracker(1, 1)).message == TOO_SLOW
    wrapped = RuntimeError("model error TimeoutError: the model did not answer within 25 seconds, 2 times")  # how ADK re-raises it
    assert sessions_module._failure(wrapped, RunTracker(1, 1)).message == TOO_SLOW
    assert sessions_module._failure(ValueError("x"), RunTracker(1, 1)).code == "internal_error"


async def test_a_turn_that_runs_out_of_time_says_so_in_plain_words(monkeypatch):
    async def slow(spec, held, request):
        await asyncio.sleep(5)

    monkeypatch.setattr(sessions_module, "run_turn", slow)
    [text], _, _ = await talk_with(tuned(turn_seconds=1), [say_json(GOOD)], "Hi")
    error = sse(text)[-1]
    assert error["type"] == "error" and error["code"] == "deadline_exceeded" and error["message"] == TOO_SLOW
    assert "Saved traces" not in TOO_SLOW


async def test_the_output_cap_is_set_on_every_model_request_when_asked():
    _, model, _ = await talk_with(tuned(max_output_tokens=1234), [READ, say_json(GOOD)], "Hi")
    assert model.requests[0].config.max_output_tokens == 1234
    _, model, _ = await talk_with(tuned(), [READ, say_json(GOOD)], "Hi")
    assert model.requests[0].config.max_output_tokens is None


# ---- prefetch, results reused across turns, status events, hedged model calls
from google.adk.models.base_llm import BaseLlm  # noqa: E402
from google.adk.models.llm_response import LlmResponse  # noqa: E402
from pharmalign_agent_common.sessions import TimedModel  # noqa: E402

CLAUSE = ("read_clause", {"anchor": "E-S25:v3:c1"})


def first_message(request) -> str:
    return "".join(p.text or "" for p in request.contents[0].parts or [])


async def test_prefetched_results_are_cited_like_the_models_own_calls():
    [text], model, mcp = await talk_with(tuned(prefetch=lambda s, r: [CLAUSE]), [say_json(GOOD)], "Hi")
    assert sse(text)[-2]["type"] == "message"  # the citation rests on the prefetched read_clause
    assert [c.name for c in mcp.calls] == ["read_clause"] and len(model.requests) == 1  # the prefetch is not a model call
    contents = model.requests[0].contents
    assert all(QUOTE not in (p.text or "") for c in contents for p in c.parts or [])  # tool text never comes as a message
    calls = [p.function_call for c in contents if c.role == "model" for p in c.parts or [] if p.function_call]
    assert [(f.name, f.args) for f in calls] == [CLAUSE]
    assert any(p.function_response and QUOTE in str(p.function_response.response) for c in contents for p in c.parts or [])
    assert sse(text)[-1]["usage"]["tool_calls"] == 1 and sse(text)[-1]["usage"]["model_calls"] == 1


async def test_prefetch_skips_what_the_session_holds_and_tools_it_lacks():
    script = [say_json(GOOD), say_json(GOOD)]
    prefetch = lambda s, r: [CLAUSE, ("read_page", {"doc_id": "d-17", "page": 2})]  # read_page is a case tool: not in this session
    _, model, mcp = await talk_with(tuned(prefetch=prefetch, repeat_answer="x", repeat_across_turns=True), script, "One?", "Two?")
    assert [c.name for c in mcp.calls] == ["read_clause"]  # once, in the first turn
    later = model.requests[-1].contents  # the second turn still has the first turn's prefetched result, as a function response
    assert any(p.function_response and QUOTE in str(p.function_response.response) for c in later for p in c.parts or [])


async def test_a_call_made_in_an_earlier_turn_is_not_sent_again_and_the_model_is_told():
    script = [READ, say_json(GOOD), READ, say_json(GOOD)]
    texts, model, mcp = await talk_with(tuned(repeat_answer="Already read.", repeat_across_turns=True), script, "One?", "Two?")
    assert len(mcp.calls) == 1 and all(sse(t)[-2]["type"] == "message" for t in texts)
    second = next(r for r in model.requests[2:] if "Two?" in first_message_of_turn(r, "Two?"))
    assert "Already read earlier in this chat" in first_message_of_turn(second, "Two?")


def first_message_of_turn(request, marker: str) -> str:
    return next(("".join(p.text or "" for p in c.parts or []) for c in request.contents
                 if c.role == "user" and any(marker in (p.text or "") for p in c.parts or [])), "")


async def test_status_events_say_what_the_turn_is_doing_and_are_off_by_default():
    [text], _, _ = await talk_with(tuned(status_events=True), [READ, say_json(GOOD)], "Hi")
    events = sse(text)
    stages = [e["stage"] for e in events if e["type"] == "status"]
    assert stages == ["understanding", "searching", "checking"]
    assert events.index(next(e for e in events if e["type"] == "message")) > max(i for i, e in enumerate(events) if e["type"] == "status")
    assert all(e["seconds"] >= 0 for e in events if e["type"] == "status")
    [plain], _, _ = await talk_with(tuned(), [READ, say_json(GOOD)], "Hi")
    assert not [e for e in sse(plain) if e["type"] == "status"]


async def test_a_forced_answer_shows_as_writing():
    script = [READ, call_tool("read_clause", anchor="E-S25:v3:c1", extra=1), say_json(GOOD)]
    [text], _, _ = await talk_with(tuned(status_events=True, soft_rounds=2, force_answer=True), script, "Hi")
    assert [e["stage"] for e in sse(text) if e["type"] == "status"] == ["understanding", "searching", "writing", "checking"]


class SlowFirst(BaseLlm):
    """Answers after `delays[i]` seconds on its i-th call (the last delay repeats); counts the calls it started."""

    delays: list[float]
    started: int = 0

    async def generate_content_async(self, llm_request, stream: bool = False):
        delay = self.delays[min(self.started, len(self.delays) - 1)]
        self.started += 1
        await asyncio.sleep(delay)
        yield LlmResponse(content=types.Content(role="model", parts=[types.Part(text=f"after {delay}")]))


async def answer_of(model: TimedModel) -> str:
    return [r async for r in model.generate_content_async(None)][0].content.parts[0].text


async def test_a_hedged_call_takes_the_second_answer_when_the_first_stalls():
    inner = SlowFirst(model="m", delays=[5.0, 0.01])
    started = time.monotonic()
    assert await answer_of(TimedModel(model="m", inner=inner, seconds=2.0, hedge_seconds=0.1)) == "after 0.01"
    assert inner.started == 2 and time.monotonic() - started < 1.0


async def test_a_quick_call_is_not_hedged_and_a_slow_one_still_wins_if_first():
    inner = SlowFirst(model="m", delays=[0.01])
    assert await answer_of(TimedModel(model="m", inner=inner, seconds=2.0, hedge_seconds=0.5)) == "after 0.01" and inner.started == 1
    inner = SlowFirst(model="m", delays=[0.15, 5.0])
    assert await answer_of(TimedModel(model="m", inner=inner, seconds=2.0, hedge_seconds=0.1)) == "after 0.15" and inner.started == 2


async def test_two_stalled_calls_end_in_a_timeout_within_the_old_limit():
    inner = SlowFirst(model="m", delays=[5.0])
    started = time.monotonic()
    with pytest.raises(TimeoutError):
        await answer_of(TimedModel(model="m", inner=inner, seconds=0.2, hedge_seconds=0.1))
    assert inner.started == 2 and time.monotonic() - started < 0.6  # seconds x attempts = 0.4


async def test_a_model_error_is_raised_not_hidden_by_the_hedge():
    class Broken(BaseLlm):
        async def generate_content_async(self, llm_request, stream: bool = False):
            raise ValueError("bad request")
            yield  # pragma: no cover

    with pytest.raises(ValueError, match="bad request"):
        await answer_of(TimedModel(model="m", inner=Broken(model="m"), seconds=1.0, hedge_seconds=0.5))
