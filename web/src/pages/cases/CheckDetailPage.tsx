// One check: the question and its source, the finding or typed extraction with the rule
// code evaluated, each quote beside its dossier page, the Challenger's view, any waiver
// or confirmation with its fingerprint, suspect pages and the saved trace.
// Actions send the fingerprint the person read, so a change in between is refused.
// Layout follows the Check board: question, finding, law and the person's call on the
// left; the evidence page on the right; the working (rule, challenger, trace) below.
import { Fragment, useEffect, useState, type ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import { api } from "../../api";
import type { CheckDetail, CheckResult, CheckTrace, ConfirmationView, DossierDocument, Evidence, RuleOutcome, WaiverView } from "../../api/types";
import { useSession } from "../../app/session";
import { Button, ButtonLink, Callout, checkTone, ErrorState, EvidenceQuote, FingerprintNote, Icon, KeyValue, Pill, SeverityBadge, SkeletonLines, StatusPill, useToast } from "../../components";
import { useApi } from "../../hooks/useApi";
import { formatDateTime, formatRelative, shortFingerprint } from "../../lib/format";
import { humanize } from "../../lib/labels";
import { HiddenText, SourceCard } from "./EvidenceViewer";
import { ActionDialog, describeSource, evidenceHref, METHOD, parseAnchor, Refusal, useCaseDocs, useNames, useReadFingerprint, useSourceTitles } from "./shared";
import { actsAs } from "../../lib/roles";

const LEGAL_FORCE: Record<CheckDetail["legal_force"], { label: string; severity: string; hint: string }> = {
  binding: { label: "Binding law", severity: "blocking", hint: "Only a Decision Maker may waive it." },
  guidance: { label: "Guidance", severity: "review", hint: "Followed unless a reason is recorded." },
  none: { label: "Local practice", severity: "info", hint: "No legal force of its own." },
};

const LEGAL_STATUS: Record<string, string> = {
  in_force: "In force",
  draft: "Draft",
  superseded: "Superseded",
  review_needed: "Review needed",
  not_applicable: "Not applicable",
};

const AGENT_STATUS: Record<NonNullable<CheckDetail["agent_status"]>, string> = {
  met: "Met",
  attention: "Needs attention",
  missing: "Missing",
  cannot_tell: "Cannot tell",
};

const CHALLENGE: Record<NonNullable<CheckDetail["challenge"]>["verdict"], { tone: "pass" | "held" | "look"; label: string }> = {
  upheld: { tone: "pass", label: "Upheld" },
  disputed: { tone: "held", label: "Disputed" },
  cannot_verify: { tone: "look", label: "Cannot verify" },
};

/** True when the text contains Arabic letters (code points 0x0600 to 0x06FF). */
function isArabic(text: string): boolean {
  for (const ch of text) {
    const n = ch.codePointAt(0) ?? 0;
    if (n >= 0x600 && n <= 0x6ff) return true;
  }
  return false;
}

const CLEAR = new Set(["pass", "confirmed", "waived", "skipped", "pending"]);

/** Marks each quote that appears in the text. */
function Marked({ text, quotes }: { text: string; quotes: string[] }): ReactNode {
  const usable = quotes.filter((q) => q.trim() && text.includes(q));
  if (!usable.length) return text;
  const pattern = new RegExp(`(${usable.map((q) => q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "g");
  return text.split(pattern).map((part, i) => (i % 2 === 1 ? <mark key={i} className="hl">{part}</mark> : <Fragment key={i}>{part}</Fragment>));
}

/** The text of the cited clause, found among the chunks of the pinned library version. */
function useClauseText(versionId: string | undefined, clause: string | null | undefined) {
  return useApi(
    async () => {
      if (!versionId || !clause) return null;
      const norm = (s: string) => s.trim().toLowerCase().replace(/^(article|clause)\s+/, "");
      let cursor: string | undefined;
      for (let i = 0; i < 8; i++) {
        const page = await api.listChunks(versionId, { cursor, limit: 200 });
        // The clause is the article, or the heading the chunk sits under, or the number its text opens with.
        const want = norm(clause);
        const heading = (c: { section_path?: string | null }) => norm((c.section_path ?? "").split(">").pop() ?? "");
        const opens = (t: string) => t.trim().toLowerCase().startsWith(`${want}.`) || t.trim().toLowerCase().startsWith(`${want} `);
        const hit = page.items.find((c) => c.article && norm(c.article) === want) ?? page.items.find((c) => heading(c) === want || opens(heading(c)) || opens(c.text));
        if (hit) return hit;
        if (!page.next_cursor) return null;
        cursor = page.next_cursor;
      }
      return null;
    },
    [versionId, clause],
    { live: false, enabled: Boolean(versionId && clause) },
  );
}

/** One dossier page as stored, with the cited quotes marked. */
function PageSheet({ documentId, page, docs, quotes }: { documentId: string; page: number; docs?: DossierDocument[]; quotes: string[] }) {
  const doc = docs?.find((d) => d.id === documentId);
  const { data, error, loading, reload } = useApi(() => api.getDossierPage(documentId, page), [documentId, page], { live: false });
  const arabic = doc?.language === "ar";
  const found = data ? quotes.some((q) => q.trim() && data.text.includes(q)) : true;
  return (
    <>
      <div className="check-file">
        <span className="check-file-name">
          <Icon name="file-text" size={18} />
          <span className="truncate" title={doc?.filename ?? documentId}>
            {doc?.filename ?? documentId}
          </span>
          {arabic ? <span className="chip">Arabic</span> : null}
          {data?.suspect ? (
            <Pill tone="held" size="sm">
              Suspect page
            </Pill>
          ) : null}
        </span>
        <span className="check-file-where">
          {doc?.module ? <span>Module {doc.module}</span> : null}
          <span className="num">
            Page {page}
            {doc?.pages ? ` of ${doc.pages}` : ""}
          </span>
        </span>
      </div>
      <article className="check-sheet" aria-label={`${doc?.filename ?? documentId}, page ${page}`}>
        <span className="check-sheet-label">Page {page} · as stored</span>
        {error ? (
          <ErrorState error={error} onRetry={reload} />
        ) : !data ? (
          loading ? <SkeletonLines lines={6} /> : null
        ) : (
          <>
            <div className={`check-sheet-body${arabic ? " ar" : ""}`} {...(arabic ? { dir: "rtl", lang: "ar" } : {})}>
              {data.text.trim() ? <Marked text={data.text} quotes={quotes} /> : <span className="muted">This page has no readable text.</span>}
            </div>
            {!found && data.text.trim() ? <p className="check-sheet-note">The quote is not found word for word on this page. It is listed below.</p> : null}
            {data.hidden_text ? <HiddenText text={data.hidden_text} /> : null}
          </>
        )}
      </article>
    </>
  );
}

function EvidenceSection({ check, docs, canMark, onOpened }: { check: CheckDetail; docs?: DossierDocument[]; canMark: boolean; onOpened: () => void }) {
  const all: Evidence[] = [...check.evidence];
  for (const f of check.extracted) for (const e of f.evidence) if (!all.some((x) => x.anchor === e.anchor && x.quote === e.quote)) all.push(e);
  const firstIdx = Math.max(0, all.findIndex((e) => parseAnchor(e.anchor).kind === "dossier"));
  const [idx, setIdx] = useState(firstIdx);
  useEffect(() => {
    if (idx >= all.length) setIdx(firstIdx);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [check.fingerprint]);
  const activeEv: Evidence | undefined = all[idx] ?? all[0];
  const active = activeEv?.anchor ?? null;

  const shown = active ? parseAnchor(active) : null;
  const challengeQuotes = new Set(check.challenge?.verdict === "disputed" ? check.challenge.evidence.map((e) => e.anchor) : []);
  const opened = check.evidence_opened_at ? <span className="sub">Evidence opened {formatRelative(check.evidence_opened_at)}</span> : canMark && all.length ? <Button size="sm" icon="eye" onClick={onOpened}>Mark evidence opened</Button> : null;

  return (
    <section className="check-evidence" aria-label="Evidence">
      {!all.length ? (
        <p className="check-empty">
          {check.status === "skipped" || check.status === "pending" || check.status === "running" ? "Nothing to show until this check runs." : check.status === "error" ? "No evidence: the check did not finish." : "This check cites no pages. Its rule reads structured values only."}
        </p>
      ) : (
        <>
          {shown?.kind === "dossier" && shown.page ? (
            <PageSheet documentId={shown.doc} page={shown.page} docs={docs} quotes={all.filter((e) => e.anchor === active).map((e) => e.quote)} />
          ) : activeEv ? (
            <SourceCard anchor={activeEv.anchor} quote={activeEv.quote} />
          ) : null}
          <div className="check-legend">
            <span className="check-legend-key">
              <mark className="hl check-swatch" />
              The quote the AI used
            </span>
            {/* TODO(api): the board shows the file's sha256 fingerprint, but a case document has no hash field — see docs/implementation/BACKEND_GAPS.md */}
            <span className="nowrap" title="The server does not return a hash for case documents yet.">
              File fingerprint <span className="check-hash-missing">Not available yet</span>
            </span>
          </div>
          <div className="check-quotes">
            <div className="check-quotes-head">
              <span className="lbl">{all.length === 1 ? "Quote" : `${all.length} quotes`}</span>
              <span className="check-quotes-tools">
                {opened}
                {shown?.kind === "dossier" && shown.page ? (
                  <Link className="sub" to={evidenceHref(check.case_id, shown.doc, shown.page)}>
                    Open in the dossier
                  </Link>
                ) : null}
              </span>
            </div>
            {all.map((e, i) => {
              const a = parseAnchor(e.anchor);
              return (
                <div key={`${e.anchor}${e.quote}${i}`} className={i === idx ? "check-quote is-active" : "check-quote"}>
                  <EvidenceQuote
                    evidence={e}
                    source={describeSource(e.anchor, docs)}
                    tone={challengeQuotes.has(e.anchor) ? "contradicts" : a.kind === "dossier" ? "default" : "reference"}
                    onOpen={() => {
                      setIdx(i);
                      if (canMark && !check.evidence_opened_at) onOpened();
                    }}
                  />
                </div>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}

function RuleBlock({ rule }: { rule: RuleOutcome }) {
  return (
    <section className="card cd-card" aria-label="Rule evaluated by code">
      <div className="cd-head">
        <h2 className="cd-title">Rule evaluated by code</h2>
        {rule.passed ? (
          <Pill tone="pass" size="sm">
            Rule passed
          </Pill>
        ) : (
          <Pill tone="held" size="sm">
            Rule not met
          </Pill>
        )}
      </div>
      <code className="cd-rule">rule: {rule.rule}</code>
      <dl className="cd-inputs" aria-label="Inputs to the rule">
        {Object.entries(rule.inputs).map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{typeof v === "string" ? v : JSON.stringify(v)}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function ClearanceCard({ kind, item, names }: { kind: "Waiver" | "Confirmation"; item: WaiverView | ConfirmationView; names: (id: string) => string }) {
  const note = "reason" in item ? item.reason : item.note;
  return (
    <div className="cd-clearance">
      <div className="cd-head">
        <strong>{kind}</strong>
        {item.valid ? (
          <Pill tone="pass" size="sm">
            Valid
          </Pill>
        ) : (
          <Pill tone="look" size="sm">
            No longer counts
          </Pill>
        )}
      </div>
      <KeyValue
        items={[
          { label: "By", value: names(item.by) },
          { label: "When", value: formatDateTime(item.at) },
          ...(note ? [{ label: "reason" in item ? "Reason" : "Note", value: note }] : []),
          { label: "Tied to fingerprint", value: <span title={item.fingerprint}>{shortFingerprint(item.fingerprint, 14)}</span>, mono: true },
        ]}
      />
      {item.valid ? null : <p className="sub">The evidence changed after this was recorded, so it stopped counting.</p>}
    </div>
  );
}

function TraceTable({ title, heads, rows }: { title: string; heads: string[]; rows: { key: number; refused?: boolean; cells: ReactNode[] }[] }) {
  return (
    <div className="cd-trace-block">
      <h3 className="cd-subtitle">{title}</h3>
      <table className="cd-table">
        <thead>
          <tr>
            {heads.map((h) => (
              <th key={h} scope="col">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} className={r.refused ? "is-refused" : undefined}>
              {r.cells.map((c, i) => (
                <td key={i}>{c}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function TracePanel({ trace }: { trace: CheckTrace }) {
  const refused = trace.gate_decisions.filter((g) => !g.allowed);
  return (
    <section className="card cd-card" aria-label="Trace">
      <div className="cd-head">
        <h2 className="cd-title">Trace</h2>
        {trace.basis === "saved_reasoning" ? (
          <Pill tone="pass" size="sm">
            Saved reasoning
          </Pill>
        ) : trace.basis === "rule_trace" ? (
          <Pill tone="pass" size="sm">
            Rule trace
          </Pill>
        ) : (
          <Pill tone="neutral" size="sm">
            Not saved
          </Pill>
        )}
      </div>
      {trace.basis === "not_saved" ? <p className="cd-text muted">No reasoning was saved for this run. Nothing is written after the fact.</p> : null}
      {trace.reasoning ? <p className="cd-reasoning">{trace.reasoning}</p> : null}
      {trace.basis === "rule_trace" && trace.rule_outcome ? <p className="cd-text">Code evaluated the rule above with those inputs. No model decided the outcome.</p> : null}

      {refused.length ? (
        <Callout tone="held" title={`The gate refused ${refused.length} output${refused.length === 1 ? "" : "s"} in this run`} icon="shield">
          {refused[0].detail ?? humanize(refused[0].rule)}
        </Callout>
      ) : null}

      {trace.gate_decisions.length ? (
        <TraceTable
          title="Gate decisions"
          heads={["Decision", "Checkpoint", "Rule", "Detail"]}
          rows={trace.gate_decisions.map((g, i) => ({
            key: i,
            refused: !g.allowed,
            cells: [
              <strong key="a">{g.allowed ? "Allowed" : "Refused"}</strong>,
              humanize(g.checkpoint),
              <code key="r" className="sub">
                {g.rule}
              </code>,
              g.detail,
            ],
          }))}
        />
      ) : null}

      {trace.tool_calls.length ? (
        <TraceTable
          title="Tool calls"
          heads={["Tool", "What it did"]}
          rows={trace.tool_calls.map((t, i) => ({
            key: i,
            refused: Boolean(t.denied || t.error),
            cells: [
              <code key="t" className="sub">
                {t.tool}
              </code>,
              `${t.summary}${t.denied ? " (denied)" : ""}${t.error ? ` (${t.error})` : ""}`,
            ],
          }))}
        />
      ) : null}

      {trace.model_calls.length ? (
        <TraceTable
          title="Model calls"
          heads={["Model", "Input tokens", "Output tokens", "Duration"]}
          rows={trace.model_calls.map((m, i) => ({
            key: i,
            cells: [
              <Fragment key="m">
                <code className="sub">{m.model}</code>
                {m.fallback ? " (fallback)" : ""}
              </Fragment>,
              m.input_tokens,
              m.output_tokens,
              `${(m.duration_ms / 1000).toFixed(1)} s`,
            ],
          }))}
        />
      ) : null}

      <KeyValue
        columns={2}
        items={[
          { label: "Run", value: trace.run_id, mono: true },
          { label: "Agent version", value: trace.agent_version, mono: true },
          { label: "Prompt hash", value: trace.prompt_hash, mono: true },
          { label: "Pack version", value: trace.pack_version_id, mono: true },
          { label: "Library snapshot", value: trace.kb_snapshot_id, mono: true },
          { label: "Usage", value: trace.usage ? `${trace.usage.model_calls} model calls, ${trace.usage.tool_calls} tool calls, ${trace.usage.input_tokens + trace.usage.output_tokens} tokens` : null },
        ]}
      />
    </section>
  );
}

/** The checks that need a person, as chips to move between them. The open check always shows. */
function CheckSwitcher({ caseId, current }: { caseId: string; current: CheckDetail }) {
  const list = useApi(() => api.listCaseChecks(caseId), [caseId]);
  const needing: CheckResult[] = (list.data?.items ?? []).filter((c) => !CLEAR.has(c.status));
  const shown = needing.slice(0, 6);
  if (!shown.some((c) => c.id === current.id) && current.is_current !== false) {
    const me = list.data?.items.find((c) => c.id === current.id);
    if (me) shown.unshift(me);
  }
  if (shown.length < 2) return null;
  return (
    <div className="check-switch" role="group" aria-label="Checks that need you">
      {shown.map((c) => (
        <Link key={c.id} to={`/cases/${caseId}/checks/${encodeURIComponent(c.id)}`} className={c.id === current.id ? "check-chip is-on" : "check-chip"} aria-current={c.id === current.id ? "page" : undefined} title={`${c.check_id}: ${c.name}`}>
          <span className="dot" style={{ color: `var(--${checkTone(c.status) === "neutral" ? "ink-4" : checkTone(c.status) === "accent" ? "accent" : checkTone(c.status)})` }} aria-hidden="true" />
          <span className="truncate">{c.name}</span>
        </Link>
      ))}
      {needing.length > shown.length ? (
        <Link to={`/cases/${caseId}/checks`} className="check-chip check-chip-more">
          +{needing.length - shown.length} more
        </Link>
      ) : null}
    </div>
  );
}

type Dialog = "confirm" | "waive" | "recheck" | "comment" | null;

export default function CheckDetailPage() {
  const { caseId = "", checkResultId = "" } = useParams();
  const { view } = useSession();
  const names = useNames();
  const toast = useToast();
  const check = useApi(() => api.getCheck(checkResultId), [checkResultId]);
  const trace = useApi(() => api.getCheckTrace(checkResultId), [checkResultId]);
  const docs = useCaseDocs(caseId);
  const detail = useApi(() => api.getCase(caseId), [caseId]);
  const threads = useApi(() => api.listThreads(caseId), [caseId]);
  const packId = detail.data?.pack_version_id;
  const pack = useApi(() => (packId ? api.getPackVersion(packId) : Promise.resolve(null)), [packId], { live: false });
  const sourceOf = useSourceTitles(detail.data?.kb_snapshot_id);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [refusal, setRefusal] = useState<unknown>(null);
  const { fingerprint: read, stale, accept } = useReadFingerprint(check.data?.fingerprint, checkResultId);
  const sourceDoc = check.data?.source ? sourceOf(check.data.source.doc_id) : null;
  const clause = useClauseText(sourceDoc?.document_version_id, check.data?.source?.clause);

  if (check.error) return <ErrorState error={check.error} onRetry={check.reload} />;
  if (!check.data) return <SkeletonLines lines={10} />;
  const c = check.data;
  const old = !c.is_current;
  const canAct = (actsAs(view, "case_officer") || actsAs(view, "decision_maker")) && !old;
  const frozen = ["signed", "recording", "closed"].includes(detail.data?.status ?? "");
  const canConfirm = actsAs(view, "case_officer") && !old && !frozen && (c.status === "person_confirms" || c.status === "look");
  const canWaive = canAct && !frozen && (c.status === "held" || c.status === "look" || c.status === "person_confirms");
  const canRecheck = canAct && !frozen && c.status !== "running" && (c.method === "agent" || c.method === "typed" || c.status === "error");
  const waiveBy = pack.data?.document.checks.find((d) => d.id === c.check_id)?.waive_by ?? (c.legal_force === "binding" ? "decision_maker" : "case_officer");
  const force = LEGAL_FORCE[c.legal_force];
  const onThis = threads.data?.items.filter((t) => t.target.type === "check" && t.target.ref === c.id) ?? [];
  const openThreads = onThis.filter((t) => t.status === "open");
  const findingLead = c.method === "agent" ? "The AI found" : c.method === "typed" ? "The AI read, and code decided" : c.method === "person" ? "A person decides" : "Code found";
  const noteQuestion = c.question_for_company;

  const markOpened = () => {
    api.recordEvidenceOpened(c.id).catch((e: unknown) => toast.error(e instanceof Error ? e.message : "Could not record that."));
  };
  const reloadRead = () => {
    accept();
    setRefusal(null);
    check.reload();
  };

  return (
    <div className="check-page">
      <div className="check-top">
        <Link to={`/cases/${caseId}/checks`} className="check-back">
          <Icon name="chevron-left" size={14} /> All checks
        </Link>
        <CheckSwitcher caseId={caseId} current={c} />
      </div>

      {old ? (
        <Callout tone="neutral" icon="history" title="Superseded result">
          A later generation or attempt replaced this one, so it no longer counts. It is kept so the history can be read. <Link to={`/cases/${caseId}/checks/${c.current_result_id ?? c.id}`}>Open the current result</Link>.
        </Callout>
      ) : null}
      {c.status === "error" ? (
        <Callout tone="error" title="This check could not run">
          It is not a failed check and says nothing about the file. {c.summary}
        </Callout>
      ) : null}
      {c.status === "skipped" ? (
        <Callout tone="neutral" icon="skip" title="Skipped">
          {c.summary}
        </Callout>
      ) : null}
      {c.no_source_found ? (
        <Callout tone="look" icon="search" title="No source found">
          The agent searched and found no in-force source for this question, so it did not guess one. A person decides, and a gap candidate went to the Process Owner.
        </Callout>
      ) : null}
      {c.suspect_pages.length ? (
        <Callout tone="held" icon="eye-off" title="Suspect pages">
          Hidden text was found on page{c.suspect_pages.length === 1 ? "" : "s"} {c.suspect_pages.join(", ")}. It was removed from what agents read. <Link to={`/cases/${caseId}/evidence`}>Review it in Evidence</Link>.
        </Callout>
      ) : null}

      <div className="check-split">
        <section className="check-left" aria-labelledby="check-q">
          <div className="check-head">
            <div className="check-head-meta">
              <StatusPill status={c.status} />
              <code className="check-code" title={c.name}>
                {c.check_id}
              </code>
              {c.blocking ? <SeverityBadge severity="blocking" /> : <SeverityBadge severity="info" label="Advisory" />}
            </div>
            <h2 id="check-q" className="serif check-question">
              {c.question}
            </h2>
            <span className="sub num">
              {c.name} · generation {c.generation}, attempt {c.attempt}, updated {formatRelative(c.updated_at)}
            </span>
          </div>

          {c.status !== "error" && c.status !== "skipped" ? (
            <div className="check-card check-found">
              <span className="check-found-ic" aria-hidden="true">
                <Icon name={METHOD[c.method].icon} size={16} />
              </span>
              <div className="check-found-body">
                <p className="sub check-found-lead">
                  {findingLead}
                  {c.agent_status ? (
                    <>
                      {" · "}
                      {c.agent ? `${names(c.agent)} says ` : "says "}
                      <Pill tone={c.agent_status === "met" ? "pass" : c.agent_status === "cannot_tell" ? "neutral" : "look"} size="sm">
                        {AGENT_STATUS[c.agent_status]}
                      </Pill>
                    </>
                  ) : null}
                </p>
                <p className="check-found-text">{c.summary ?? "No summary was written for this result."}</p>
                <p className="sub check-found-hint">{METHOD[c.method].hint}</p>
              </div>
            </div>
          ) : null}

          <div className="check-card check-law">
            <span className="check-card-label">
              <Icon name="book" size={15} />
              The law it’s based on
            </span>
            {c.source ? (
              <>
                <p className="check-law-title" title={sourceDoc?.title ?? c.source.doc_id}>
                  {sourceDoc?.title ?? c.source.doc_id}
                  {c.source.clause ? <span className="check-law-clause"> · {/^\d/.test(c.source.clause) ? "Article " : ""}{c.source.clause}</span> : null}
                </p>
                {clause.data ? (
                  <p className={`serif check-law-quote${clause.data.language === "ar" ? " ar" : ""}`} {...(clause.data.language === "ar" ? { dir: "rtl", lang: "ar" } : {})}>
                    “{clause.data.text}”
                  </p>
                ) : clause.loading ? (
                  <SkeletonLines lines={2} />
                ) : c.source.clause ? (
                  <p className="sub">The clause text could not be found in the pinned library version.</p>
                ) : null}
                <span className="check-law-status">
                  {sourceDoc ? (
                    <>
                      <span className="dot" aria-hidden="true" />
                      {LEGAL_STATUS[sourceDoc.legal_status] ?? humanize(sourceDoc.legal_status)}
                      {" · "}
                    </>
                  ) : null}
                  <span title={force.hint}>{force.label}</span>
                </span>
              </>
            ) : (
              <p className="sub">No source clause: local practice or a process rule.</p>
            )}
            <span className="sub">{c.may_pass_alone ? "May pass without a person." : "An agent may not pass this alone."}</span>
          </div>

          {c.confirmation || c.waiver ? (
            <div className="check-card cd-stack">
              {c.confirmation ? <ClearanceCard kind="Confirmation" item={c.confirmation} names={names} /> : null}
              {c.waiver ? <ClearanceCard kind="Waiver" item={c.waiver} names={names} /> : null}
            </div>
          ) : null}

          {refusal ? <Refusal error={refusal} read={read} checkHref={(id) => `/cases/${caseId}/checks/${id}`} onReload={reloadRead} onDismiss={() => setRefusal(null)} /> : null}

          {!old ? (
            <div className="check-call" aria-label="Your call">
              <span className="lbl">Your call</span>
              <FingerprintNote fingerprint={read} current={stale ? c.fingerprint : null} />
              {stale && !refusal ? (
                <Button size="sm" icon="refresh" onClick={reloadRead}>
                  I read the latest version
                </Button>
              ) : null}
              {canConfirm ? (
                <Button variant="primary" icon="check" className="check-confirm" onClick={() => setDialog("confirm")}>
                  Confirm the finding
                </Button>
              ) : null}
              {canWaive || canRecheck ? (
                <div className="check-call-pair">
                  {canWaive ? (
                    <Button onClick={() => setDialog("waive")}>
                      Waive, with a reason…
                    </Button>
                  ) : null}
                  {canRecheck ? (
                    <Button onClick={() => setDialog("recheck")}>
                      {c.status === "error" ? "Re-run…" : "Ask AI to re-check…"}
                    </Button>
                  ) : null}
                </div>
              ) : null}
              {canAct ? (
                <Button icon="message" onClick={() => setDialog("comment")}>
                  Comment on this check…
                </Button>
              ) : null}
              {noteQuestion ? (
                <Link to={`/cases/${caseId}/questions`} className="check-ask">
                  <span className="check-ask-text">
                    <span>A question to the company is drafted for this.</span>
                    <span className="sub clamp2">{noteQuestion}</span>
                  </span>
                  <span className="check-ask-go">
                    Review <Icon name="chevron-right" size={14} />
                  </span>
                </Link>
              ) : null}
              {canAct && !c.evidence_opened_at && c.evidence.length ? <p className="sub">Evidence not opened yet. Open a quote before you confirm.</p> : null}
              {c.status === "running" ? <p className="sub">Running. Actions return when it finishes.</p> : null}
              {frozen ? <p className="sub">This case is signed, so its checks are frozen.</p> : null}
              {actsAs(view, "auditor") ? <p className="sub">Read-only in the Auditor view.</p> : null}
            </div>
          ) : null}
        </section>

        <EvidenceSection check={c} docs={docs.data?.items} canMark={canAct} onOpened={markOpened} />
      </div>

      <div className="check-more">
        {c.extracted.length ? (
          <section className="card cd-card" aria-label="Typed extraction">
            <h2 className="cd-title">Typed extraction</h2>
            <table className="cd-table">
              <thead>
                <tr>
                  <th scope="col">Value</th>
                  <th scope="col">Extracted</th>
                  <th scope="col">Status</th>
                  <th scope="col">Where</th>
                </tr>
              </thead>
              <tbody>
                {c.extracted.map((f) => {
                  const shownValue = `${f.value ?? "None"}${f.unit && f.value && !f.value.includes(f.unit) ? ` ${f.unit}` : ""}`;
                  const ar = f.value ? isArabic(f.value) : false;
                  return (
                    <tr key={f.key}>
                      <td>
                        <code className="sub">{f.key}</code>
                      </td>
                      <td>
                        <strong className={ar ? "ar" : undefined} {...(ar ? { dir: "rtl", lang: "ar" } : {})}>
                          {shownValue}
                        </strong>
                      </td>
                      <td>{humanize(f.status)}</td>
                      <td className="sub">{f.evidence[0] ? describeSource(f.evidence[0].anchor, docs.data?.items) : "None"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
        ) : null}

        {c.rule_outcome ? <RuleBlock rule={c.rule_outcome} /> : null}

        {c.challenge ? (
          <section className="card cd-card" aria-label="Challenger">
            <div className="cd-head">
              <h2 className="cd-title">Challenger</h2>
              {c.challenge.counted ? (
                <Pill tone="accent" size="sm">
                  Counted
                </Pill>
              ) : (
                <Pill tone="neutral" size="sm">
                  Did not count
                </Pill>
              )}
            </div>
            <p className="cd-text">
              Verdict{" "}
              <Pill tone={CHALLENGE[c.challenge.verdict].tone} size="sm">
                {CHALLENGE[c.challenge.verdict].label}
              </Pill>
            </p>
            <p className="cd-text">{c.challenge.reason}</p>
            <p className="sub">{c.challenge.counted ? "This verdict affected the status of the check." : "The Challenger quoted nothing that could be verified on its page, so this verdict did not affect the status."}</p>
            {c.challenge.evidence.map((e) => (
              <EvidenceQuote key={e.anchor + e.quote} evidence={e} source={describeSource(e.anchor, docs.data?.items)} tone={c.challenge?.verdict === "disputed" ? "contradicts" : "default"} />
            ))}
          </section>
        ) : null}

        <section className="card cd-card" aria-label="Threads on this check">
          <div className="cd-head">
            <h2 className="cd-title">Threads on this check</h2>
            <ButtonLink size="sm" variant="ghost" to={`/cases/${caseId}/threads`}>
              All threads
            </ButtonLink>
          </div>
          {onThis.length ? (
            <div className="cd-threads">
              {openThreads.length ? <p className="cd-text strong">{openThreads.length} open. Open threads block promotion.</p> : null}
              {onThis.map((t) => (
                <div key={t.id} className="cd-thread">
                  <Pill tone={t.status === "open" ? "look" : "neutral"} size="sm">
                    {t.status === "open" ? "Open" : "Resolved"}
                  </Pill>
                  <span className="truncate" title={t.comments.at(-1)?.text}>
                    {t.comments.at(-1)?.text}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="cd-text muted">No comments on this check.</p>
          )}
        </section>

        {trace.data ? <TracePanel trace={trace.data} /> : trace.error ? <ErrorState error={trace.error} onRetry={trace.reload} /> : <SkeletonLines lines={4} />}
      </div>

      <ActionDialog
        open={dialog === "confirm"}
        onClose={() => setDialog(null)}
        title={`Confirm ${c.check_id}`}
        confirmLabel="Confirm"
        summary={
          <div className="stack-sm">
            <p className="small" style={{ margin: 0 }}>Your name and this fingerprint go on the record. If the evidence changes later, this confirmation stops counting.</p>
            <FingerprintNote fingerprint={read} />
            {!c.evidence_opened_at && c.evidence.length ? <Callout tone="look" title="You have not opened the evidence">Open a quote first if you have not read it elsewhere.</Callout> : null}
          </div>
        }
        text={{ label: "Note (optional)" }}
        acknowledge="I read the evidence behind this check."
        onConfirm={async (note) => {
          await api.confirmCheck(c.id, { fingerprint: read, note: note || null });
          toast.success(`${c.check_id} confirmed. The Coordinator is updating the brief.`);
        }}
        onRefused={setRefusal}
      />
      <ActionDialog
        open={dialog === "waive"}
        onClose={() => setDialog(null)}
        title={`Waive ${c.check_id}`}
        confirmLabel="Waive"
        variant="danger"
        summary={
          <div className="stack-sm">
            <p className="small" style={{ margin: 0 }}>A waiver clears a check with a named person and a reason. It stops counting if the evidence changes.</p>
            {waiveBy === "decision_maker" && view !== "decision_maker" ? (
              <Callout tone="look" icon="lock" title={c.legal_force === "binding" ? "Binding law: a Decision Maker must waive this" : "The pack says only a Decision Maker may waive this"}>
                You can try. The server will refuse and say why.
              </Callout>
            ) : null}
            {waiveBy === "nobody" ? <Callout tone="held" icon="lock" title="The pack says nobody may waive this check" /> : null}
            <FingerprintNote fingerprint={read} />
          </div>
        }
        text={{ label: "Reason", required: true, hint: "Saved in the audit log and shown in the signing package." }}
        onConfirm={async (reason) => {
          await api.waiveCheck(c.id, { fingerprint: read, reason });
          toast.success(`${c.check_id} waived`);
        }}
        onRefused={setRefusal}
      />
      <ActionDialog
        open={dialog === "recheck"}
        onClose={() => setDialog(null)}
        title={c.status === "error" ? `Re-run ${c.check_id}` : `Re-check ${c.check_id}`}
        confirmLabel={c.status === "error" ? "Re-run" : "Re-check"}
        summary={<p className="small" style={{ margin: 0 }}>The agent runs again with your comment as context. The fingerprint changes, so earlier confirmations and waivers on this check stop counting.</p>}
        text={{ label: "Comment for the agent", required: true, initial: c.status === "error" ? "Re-run after a failure that was not about the file." : "", rows: 4 }}
        onConfirm={async (comment) => {
          await api.recheckCheck(c.id, { comment });
          toast.info(`Re-running ${c.check_id}`);
        }}
        onRefused={setRefusal}
      />
      <ActionDialog
        open={dialog === "comment"}
        onClose={() => setDialog(null)}
        title={`Comment on ${c.check_id}`}
        confirmLabel="Post comment"
        summary={<p className="small" style={{ margin: 0 }}>This opens a review thread. It blocks promotion until someone resolves it.</p>}
        text={{ label: "Comment", required: true, rows: 4 }}
        onConfirm={async (text) => {
          await api.createThread(caseId, { target: { type: "check", ref: c.id }, text });
          toast.success("Comment posted");
        }}
      />
    </div>
  );
}
