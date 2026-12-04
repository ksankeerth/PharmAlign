// Case queue: a greeting, the one case to start with, where every application is, and the list of cases
// with what each is waiting for, its deadline and how many blocking checks are open.
import { useMemo } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api } from "../../api";
import type { CaseSummary, CheckDetail, CheckResult, Decision, FactValue, Page, View } from "../../api/types";
import { useSession } from "../../app/session";
import { ButtonLink, EmptyState, ErrorState, Icon, PageHeader, Pill, Select, Skeleton, SkeletonBlock, type Tone } from "../../components";
import { useApi } from "../../hooks/useApi";
import { humanize, RECOMMENDATION_LABEL } from "../../lib/labels";
import { actsAs } from "../../lib/roles";
import { CaseJourney } from "./CaseJourney";
import { useNames } from "./shared";

/** What a case is waiting for, in the words the queue uses. */
type QueueState = "held" | "ready" | "review" | "running" | "company" | "awaiting" | "on_hold" | "unknown" | "rejected" | "recording" | "recorded" | "closed" | "intake";

const STATE: Record<QueueState, { label: string; tone: Tone }> = {
  intake: { label: "Received", tone: "neutral" },
  running: { label: "AI checks running", tone: "neutral" },
  held: { label: "Held", tone: "held" },
  review: { label: "In review", tone: "accent" },
  company: { label: "With company", tone: "neutral" },
  ready: { label: "Ready to promote", tone: "pass" },
  awaiting: { label: "To be signed", tone: "look" },
  on_hold: { label: "Decision on hold", tone: "held" },
  unknown: { label: "Record unknown", tone: "look" },
  rejected: { label: "Record rejected", tone: "held" },
  recording: { label: "Recording", tone: "accent" },
  recorded: { label: "Licensed", tone: "pass" },
  closed: { label: "Closed", tone: "neutral" },
};

/** States where a person has the next move. */
const NEEDS_PERSON: QueueState[] = ["review", "held", "ready", "on_hold", "unknown", "rejected"];

function stateOf(c: CaseSummary, canPromote: boolean | null, decision: Decision | null): QueueState {
  if (decision) {
    if (decision.state === "on_hold") return "on_hold";
    if (decision.record_status === "unknown") return "unknown";
    if (decision.record_status === "rejected") return "rejected";
    if (decision.record_status === "acknowledged") return "recorded";
    if (decision.record_status === "queued" || decision.record_status === "sent") return "recording";
    return "closed";
  }
  switch (c.status) {
    case "intake":
      return "intake";
    case "in_pipeline":
      return "running";
    case "held":
      return "held";
    case "with_company":
      return "company";
    case "in_review":
      return canPromote ? "ready" : "review";
    case "promoted":
      return "awaiting";
    case "signed":
    case "recording":
      return "recording";
    default:
      return "closed";
  }
}

interface Row extends CaseSummary {
  state: QueueState;
  product: string;
  company: string;
}

/** Every page of a list: the lists carry no totals, so counts need all of it. */
async function loadAll<T>(fetchPage: (cursor?: string) => Promise<Page<T>>): Promise<T[]> {
  const out: T[] = [];
  let cursor: string | undefined;
  do {
    const page = await fetchPage(cursor);
    out.push(...page.items);
    cursor = page.next_cursor ?? undefined;
  } while (cursor);
  return out;
}

async function loadQueue(view: View | null): Promise<Row[]> {
  const [cases, medicines, parties] = await Promise.all([
    loadAll((cursor) => api.listCases({ limit: 200, cursor })),
    loadAll((cursor) => api.listMedicines({ limit: 200, cursor })),
    loadAll((cursor) => api.listParties({ limit: 200, cursor })),
  ]);
  const medicine = new Map(medicines.map((m) => [m.id, m.name]));
  const party = new Map(parties.map((p) => [p.id, p.name]));
  return Promise.all(
    cases.map(async (c) => {
      let canPromote: boolean | null = null;
      let decision: Decision | null = null;
      if (c.status === "in_review" && actsAs(view, "case_officer")) {
        canPromote = await api.getPromotionCheck(c.id).then((p) => p.can_promote, () => null);
      }
      if (c.status === "recording" || c.status === "signed" || c.status === "closed") {
        decision = await api
          .getCase(c.id)
          .then((d) => (d.decision_id ? api.getDecision(d.decision_id) : null))
          .catch(() => null);
      }
      return { ...c, state: stateOf(c, canPromote, decision), product: medicine.get(c.medicine_id) ?? c.medicine_id, company: party.get(c.applicant_party_id) ?? c.applicant_party_id };
    }),
  );
}

// ---------------------------------------------------------------- the case to start with

interface Comparison {
  checkResultId: string;
  checkName: string;
  a: FactValue;
  b: FactValue;
}

interface Focus {
  rec: string | null;
  open: CheckResult[];
  drafted: number;
  comparison: Comparison | null;
}

/** Checks that still need a person, most serious first. */
const OPEN_ORDER: Record<string, number> = { held: 0, error: 1, stale: 2, look: 3, person_confirms: 4 };

/** Two values of one check that can be set side by side: both found, numeric, same unit, different. */
function pairOf(detail: CheckDetail): [FactValue, FactValue] | null {
  const facts = (detail.extracted ?? []).filter((f) => f.status === "found" && typeof f.number === "number" && f.unit);
  for (let i = 0; i < facts.length; i++) {
    for (let j = i + 1; j < facts.length; j++) {
      if (facts[i].unit === facts[j].unit && facts[i].number !== facts[j].number) return [facts[i], facts[j]];
    }
  }
  return null;
}

// TODO(api): recommendation, open-question count and stage are not on CaseSummary, so the one Start-here case reads them itself — see docs/implementation/BACKEND_GAPS.md
async function loadFocus(caseId: string): Promise<Focus> {
  const [recs, checks, questions] = await Promise.all([
    api.listRecommendations(caseId).catch(() => null),
    api.listCaseChecks(caseId, { limit: 200 }),
    api.listQuestions(caseId, { limit: 200 }).catch(() => null),
  ]);
  const current = recs?.items.find((r) => r.is_current) ?? recs?.items[0];
  const open = checks.items.filter((c) => c.is_current !== false && c.blocking && c.status in OPEN_ORDER).sort((a, b) => OPEN_ORDER[a.status] - OPEN_ORDER[b.status]);
  // One case only: look inside its few open checks for two values that can be compared.
  const details = await Promise.all(open.slice(0, 6).map((c) => api.getCheck(c.id).catch(() => null)));
  let comparison: Comparison | null = null;
  for (const d of details) {
    const pair = d ? pairOf(d) : null;
    if (d && pair) {
      comparison = { checkResultId: d.id, checkName: d.name, a: pair[0], b: pair[1] };
      break;
    }
  }
  return {
    rec: current ? (RECOMMENDATION_LABEL[current.choice] ?? humanize(current.choice)) : null,
    open,
    drafted: questions?.items.filter((q) => q.status === "draft").length ?? 0,
    comparison,
  };
}

// TODO(api): evidence has no document name, page or language, so the comparison shows values only — see docs/implementation/BACKEND_GAPS.md
const ARABIC = new RegExp(`[${String.fromCharCode(0x600)}-${String.fromCharCode(0x6ff)}]`);
const valueText = (f: FactValue) => f.value ?? `${f.number} ${f.unit ?? ""}`.trim();

function Side({ fact, bad }: { fact: FactValue; bad?: boolean }) {
  const text = valueText(fact);
  const rtl = ARABIC.test(text);
  return (
    <div className="queue-vs-side" {...(rtl ? { dir: "rtl", lang: "ar" } : {})}>
      <span className="queue-vs-label">{humanize(fact.key)}</span>
      <p className={`queue-vs-value${rtl ? " ar" : ""}${bad ? " queue-vs-bad" : ""}`} title={text}>
        {text}
      </p>
    </div>
  );
}

function ratioLabel(a: FactValue, b: FactValue): string {
  const x = a.number as number;
  const y = b.number as number;
  if (x > 0 && y > 0 && a.unit === b.unit) {
    const r = Math.max(x, y) / Math.min(x, y);
    return `${Number.isInteger(r) ? r : r.toFixed(1)}×`;
  }
  return "Differs";
}

function FocusCard({ row, focus, loading }: { row: Row; focus: Focus | undefined; loading: boolean }) {
  const days = row.next_deadline ? Math.floor((Date.now() - Date.parse(row.next_deadline)) / 86_400_000) : null;
  const open = focus?.open ?? [];
  const cmp = focus?.comparison ?? null;
  const top = open[0];
  return (
    <section className="card queue-focus" aria-labelledby="queue-focus">
      <div className="queue-focus-main">
        <span className="queue-focus-tag">
          <span className="dot" aria-hidden="true" />
          Start here
        </span>
        <div>
          <p className="queue-focus-meta">
            <span className="queue-code">{row.id}</span> · {row.company}
            {days !== null && days >= 0 ? (
              <>
                {" "}
                · <span className="queue-overdue">{days === 0 ? "Due today" : `${days} ${days === 1 ? "day" : "days"} overdue`}</span>
              </>
            ) : null}
          </p>
          <h2 id="queue-focus" className="queue-focus-title serif">
            {row.product}
          </h2>
        </div>
        {focus ? (
          <p className="queue-focus-text">
            {focus.rec ? (
              <>
                The AI recommends <span className="queue-strong">{focus.rec.toLowerCase()}</span>.{" "}
              </>
            ) : null}
            {/* The server's count, so it agrees with the queue row and the Checks tab. */}
            {row.blocking_checks_open
              ? `${row.blocking_checks_open} blocking ${row.blocking_checks_open === 1 ? "check is" : "checks are"} still open.`
              : "No blocking checks are open."}
          </p>
        ) : (
          <div className="queue-focus-skel">
            <Skeleton width="70%" height={18} />
          </div>
        )}
        {open.length ? (
          <div className="queue-chips">
            {open.slice(0, 6).map((c) => (
              <span key={c.id} className={`queue-chip ${c.status === "held" || c.status === "error" || c.status === "stale" ? "queue-chip-held" : "queue-chip-look"}`} title={c.summary ?? c.name}>
                <span className="dot" aria-hidden="true" />
                <span>{c.name}</span>
              </span>
            ))}
            {open.length > 6 ? <span className="queue-chip queue-chip-neutral">+{open.length - 6} more</span> : null}
          </div>
        ) : null}
        <div className="queue-actions">
          <ButtonLink to={`/cases/${row.id}`} variant="primary" iconRight="arrow-right">
            Open case
          </ButtonLink>
          {focus && focus.drafted > 0 ? (
            <ButtonLink to={`/cases/${row.id}/questions`} variant="secondary">
              See the {focus.drafted} drafted {focus.drafted === 1 ? "question" : "questions"}
            </ButtonLink>
          ) : null}
        </div>
      </div>
      {loading && !focus ? (
        <div className="queue-caught">
          <SkeletonBlock height={110} />
        </div>
      ) : cmp ? (
        <Link to={`/cases/${row.id}/checks/${cmp.checkResultId}`} className="queue-caught" aria-label={`Open the ${cmp.checkName} check`}>
          <span className="lbl">The AI caught this</span>
          <div className="queue-vs">
            <Side fact={cmp.a} />
            <span className="queue-vs-badge" aria-hidden="true">
              {ratioLabel(cmp.a, cmp.b)}
            </span>
            <Side fact={cmp.b} bad />
          </div>
          <p className="queue-caught-note">
            {cmp.checkName}: {ratioLabel(cmp.a, cmp.b) === "Differs" ? "the two values differ" : `one value is ${ratioLabel(cmp.a, cmp.b)} the other`}.
          </p>
        </Link>
      ) : top ? (
        <Link to={`/cases/${row.id}/checks/${top.id}`} className="queue-caught" aria-label={`Open the ${top.name} check`}>
          <span className="lbl">What is blocking it</span>
          <p className="queue-finding clamp2">{top.name}</p>
          <p className="queue-caught-note clamp2">{top.summary ?? "Open the check to read the finding."}</p>
        </Link>
      ) : null}
    </section>
  );
}

// ---------------------------------------------------------------- the list

function when(row: Row): { text: string; cls: string; title?: string } {
  if (!row.next_deadline) return { text: "No deadline", cls: "" };
  if (row.state === "company") return { text: "Clock stopped", cls: "", title: `Deadline ${new Date(row.next_deadline).toLocaleDateString("en-GB")}` };
  const days = Math.floor((Date.now() - Date.parse(row.next_deadline)) / 86_400_000);
  const plural = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;
  if (days > 0) return { text: `${plural(days)} overdue`, cls: "over" };
  if (days === 0) return { text: "Due today", cls: "soon" };
  return { text: `Due in ${plural(-days)}`, cls: -days <= 3 ? "soon" : "" };
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("");

const TONE_DOT: Partial<Record<Tone, string>> = { held: "queue-dot-held", accent: "queue-dot-accent", look: "queue-dot-look", pass: "queue-dot-pass" };

type Scope = "needs" | "mine" | "sign" | "all";
const COLS = "10px minmax(0,1fr) 168px 150px 120px 30px";

function greeting(): string {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

export default function CaseQueuePage() {
  const { view, me } = useSession();
  const names = useNames();
  const [params, setParams] = useSearchParams();
  const status = params.get("status") ?? "";
  const assignee = params.get("assignee") ?? "";
  const caseType = params.get("type") ?? "";
  const q = params.get("q") ?? "";
  const search = q.toLowerCase();
  const { data, error, reload } = useApi(() => loadQueue(view), [view, me?.person_id]);
  const mine = me?.person_id;

  const setParams2 = (changes: Record<string, string>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(changes)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    setParams(next, { replace: true });
  };

  // Only a Decision Maker signs, so only they find cases to be signed under "Needs me".
  const isDecider = view === "decision_maker";
  const inScope = useMemo(
    () => ({
      needs: (r: Row) => (r.assigned_to === mine && NEEDS_PERSON.includes(r.state)) || (isDecider && r.state === "awaiting"),
      mine: (r: Row) => r.assigned_to === mine,
      sign: (r: Row) => r.state === "awaiting",
      all: () => true,
    }),
    [mine, isDecider],
  );
  const counts = useMemo(() => {
    const all = data ?? [];
    return { needs: all.filter(inScope.needs).length, mine: all.filter(inScope.mine).length, sign: all.filter(inScope.sign).length, all: all.length };
  }, [data, inScope]);

  // A stage chosen in the strip looks across everyone's cases. Otherwise start on "Needs me", or on "All" when nothing needs this person.
  const scope: Scope = status ? "all" : ((params.get("scope") as Scope | null) ?? (counts.needs > 0 || !data ? "needs" : "all"));

  const rows = useMemo(() => {
    const list = (data ?? []).filter(
      (r) =>
        inScope[scope](r) &&
        (!status || r.state === status) &&
        (!assignee || (assignee === "none" ? !r.assigned_to : r.assigned_to === assignee)) &&
        (!caseType || r.case_type === caseType) &&
        (!search || `${r.id} ${r.product} ${r.company}`.toLowerCase().includes(search)),
    );
    // Most overdue first; no deadline last.
    return list.sort((a, b) => (a.next_deadline ?? "9999").localeCompare(b.next_deadline ?? "9999") || a.id.localeCompare(b.id));
  }, [data, inScope, scope, status, assignee, caseType, search]);

  // Start here: the case this person owns that is most overdue and still has blocking checks open.
  const focusRow = useMemo(() => {
    const candidates = (data ?? []).filter((r) => r.assigned_to === mine && r.blocking_checks_open && NEEDS_PERSON.includes(r.state));
    return candidates.sort((a, b) => (a.next_deadline ?? "9999").localeCompare(b.next_deadline ?? "9999"))[0] ?? null;
  }, [data, mine]);
  const focus = useApi(() => (focusRow ? loadFocus(focusRow.id) : Promise.resolve(null)), [focusRow?.id], { enabled: Boolean(focusRow) });

  const assignees = [...new Set((data ?? []).map((r) => r.assigned_to).filter((x): x is string => Boolean(x)))];
  const types = [...new Set((data ?? []).map((r) => r.case_type))];

  const first = me?.display_name.split(/\s+/)[0];
  const now = new Date();
  const dateLine = `${now.toLocaleDateString("en-GB", { weekday: "long" })}, ${now.toLocaleDateString("en-GB", { day: "numeric", month: "long" })}`;
  const needs = counts.needs;

  const segs: { id: Scope; label: string }[] = [
    { id: "needs", label: "Needs me" },
    { id: "mine", label: "Mine" },
    { id: "sign", label: "To be signed" },
    { id: "all", label: "All" },
  ];

  return (
    <div className="queue-page">
      <PageHeader
        eyebrow={dateLine}
        title={first ? `${greeting()}, ${first}.` : `${greeting()}.`}
        subtitle={
          data ? (
            <>
              {needs > 0 ? (
                <>
                  <span className="queue-strong">
                    {needs} {needs === 1 ? "case" : "cases"}
                  </span>{" "}
                  {needs === 1 ? "needs" : "need"} you today.
                </>
              ) : (
                "Nothing needs you right now."
              )}{" "}
              The AI has read every file first.
            </>
          ) : (
            "The AI has read every file first."
          )
        }
      />

      {error ? <ErrorState error={error} onRetry={reload} /> : null}

      {!error && !data ? <SkeletonBlock height={260} /> : null}
      {focusRow ? <FocusCard row={focusRow} focus={focus.data ?? undefined} loading={focus.loading} /> : null}

      {!error ? <CaseJourney cases={data ?? null} active={status} onPick={(s) => setParams2({ status: status === s ? "" : s, scope: "" })} /> : null}

      {!error ? (
        <section className="queue-section" aria-labelledby="queue-list" data-tour="case-queue">
          <div className="queue-section-head">
            <h2 id="queue-list">Your queue</h2>
            <div className="queue-tools">
              <div className="seg" role="group" aria-label="Filter">
                {segs.map((s) => (
                  <button key={s.id} type="button" className="seg-item" aria-pressed={scope === s.id} onClick={() => setParams2({ scope: s.id, status: "" })}>
                    {s.label} <span className="seg-count">{data ? counts[s.id] : "…"}</span>
                  </button>
                ))}
              </div>
              <label className="search-field">
                <Icon name="search" size={16} />
                <input type="search" placeholder="Search this list" aria-label="Search this list" value={q} onChange={(e) => setParams2({ q: e.target.value })} />
              </label>
              <Select className="queue-select" aria-label="Owner" value={assignee} onChange={(e) => setParams2({ assignee: e.target.value })} options={[{ value: "", label: "Any owner" }, ...assignees.map((a) => ({ value: a, label: a === mine ? `${names(a)} (you)` : names(a) })), { value: "none", label: "Nobody" }]} />
              <Select className="queue-select" aria-label="Case type" value={caseType} onChange={(e) => setParams2({ type: e.target.value })} options={[{ value: "", label: "Any type" }, ...types.map((t) => ({ value: t, label: humanize(t) }))]} />
            </div>
          </div>

          <div className="card">
            <div className="tbl" style={{ ["--tbl-cols" as string]: COLS }}>
              <div className="tbl-head" aria-hidden="true">
                <span />
                <span>Medicine</span>
                <span>Status</span>
                <span>Deadline</span>
                <span>Open</span>
                <span />
              </div>
              {!data ? (
                Array.from({ length: 6 }, (_, i) => (
                  <div key={i} className="tbl-row" style={{ height: 71 }}>
                    <Skeleton height={14} />
                  </div>
                ))
              ) : rows.length === 0 ? (
                <div className="queue-empty">
                  <EmptyState title={data.length === 0 ? "No cases in this workspace yet" : "No cases match this view"}>{data.length === 0 ? "New applications appear here as they arrive." : "Choose All or clear a filter to see more."}</EmptyState>
                </div>
              ) : (
                rows.map((r) => {
                  const s = STATE[r.state];
                  const w = when(r);
                  const owner = r.assigned_to === mine ? "You" : names(r.assigned_to);
                  return (
                    <Link key={r.id} to={`/cases/${r.id}`} className="tbl-row">
                      <span className={`queue-row-dot ${TONE_DOT[s.tone] ?? ""}`} aria-hidden="true" />
                      <span className="queue-name">
                        <span className="truncate" title={r.product}>
                          {r.product}
                        </span>
                        <span className="truncate" title={`${r.company} · ${r.id}`}>
                          {r.company} · <span className="queue-code">{r.id}</span>
                        </span>
                      </span>
                      <span>
                        <Pill tone={s.tone}>{s.label}</Pill>
                      </span>
                      <span className={`queue-when nowrap ${w.cls}`} title={w.title}>
                        {w.text}
                      </span>
                      <span className={`queue-blockers nowrap${r.blocking_checks_open ? "" : " none"}`}>
                        {r.blocking_checks_open ? `${r.blocking_checks_open} ${r.blocking_checks_open === 1 ? "blocker" : "blockers"}` : "Nothing open"}
                      </span>
                      <span className={`queue-av${r.assigned_to === mine ? " me" : ""}`} title={owner} aria-label={`Owner: ${owner}`}>
                        {r.assigned_to ? initials(names(r.assigned_to)) : "–"}
                      </span>
                    </Link>
                  );
                })
              )}
            </div>
          </div>
          <p className="queue-foot">Every step is recorded. All companies and medicines here are fictional.</p>
        </section>
      ) : null}
    </div>
  );
}
