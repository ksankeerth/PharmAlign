// Overview: the case at a glance. The recommendation with its issues to confirm, what the AI found side by side
// (conflicts built by code from the check results), what blocks promotion, the reliance basis and foreign status,
// extracted facts with their evidence, and every earlier recommendation version.
import { Fragment, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api } from "../../api";
import type { CheckResult, ConflictView, DossierDocument, FactValue, RecommendationVersion } from "../../api/types";
import { useSession } from "../../app/session";
import { Callout, EmptyState, ErrorState, Icon, KeyValue, Panel, Pill, SkeletonBlock, SkeletonLines, StatusPill, Table, checkTone } from "../../components";
import { useApi } from "../../hooks/useApi";
import { formatDate, formatDateTime, formatRelative, shortFingerprint } from "../../lib/format";
import { CHECK_STATUS_LABEL, factLabel, humanize, RECOMMENDATION_LABEL } from "../../lib/labels";
import { describeSource, evidenceHref, parseAnchor, RECOMMENDATION_TONE, useCaseDocs, useNames } from "./shared";
import { actsAs } from "../../lib/roles";
import { Blockers } from "./Blockers";

function Recommendation({ rec, checks, caseId }: { rec: RecommendationVersion; checks: CheckResult[]; caseId: string }) {
  const byResult = new Map(checks.map((c) => [c.id, c]));
  const byCheck = new Map(checks.map((c) => [c.check_id, c]));
  return (
    <div className={`cw-rec ${rec.is_current ? "cw-rec-current" : "cw-rec-old"}`}>
      <div className="cw-rec-head">
        <span className="cw-rec-version">v{rec.version}</span>
        {rec.is_current ? (
          <Pill tone="accent" icon="check" size="sm">
            Current
          </Pill>
        ) : (
          <Pill tone="neutral" icon="history" size="sm">
            Earlier version
          </Pill>
        )}
        <Pill tone={RECOMMENDATION_TONE[rec.choice] ?? "neutral"} size="sm">
          {RECOMMENDATION_LABEL[rec.choice] ?? humanize(rec.choice)}
        </Pill>
        <span className="xsmall muted">{formatDateTime(rec.created_at)}</span>
      </div>
      <strong className="small">{rec.reason}</strong>
      <p className="cw-rec-summary">{rec.summary}</p>

      {rec.items_to_confirm.length ? (
        <div>
          <h3 className="cw-section-title">Items to confirm</h3>
          <ul className="cw-confirm-list">
            {rec.items_to_confirm.map((id) => {
              const c = byResult.get(id);
              return (
                <li key={id}>
                  {c ? <StatusPill status={c.status} size="sm" /> : null}
                  <Link to={`/cases/${caseId}/checks/${id}`}>{c ? `${c.check_id} ${c.name}` : id}</Link>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}

      {rec.conflicts.length ? (
        <div>
          <h3 className="cw-section-title">Conflicts</h3>
          {rec.conflicts.map((cf) => (
            <div className="cw-conflict" key={cf.fact}>
              <span className="strong">{humanize(cf.fact)}</span>
              <div className="stack-sm">
                <div className="cw-conflict-values">
                  {cf.values.map((v, i) => (
                    <span key={v} className="row">
                      {i > 0 ? <span className="muted xsmall">vs</span> : null}
                      <span className="cw-conflict-value">{v}</span>
                    </span>
                  ))}
                </div>
                <div className="row xsmall">
                  {cf.check_ids.map((id) => {
                    const c = byCheck.get(id);
                    return c ? (
                      <Link key={id} to={`/cases/${caseId}/checks/${c.id}`}>
                        {id}
                      </Link>
                    ) : (
                      <span key={id}>{id}</span>
                    );
                  })}
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function FactEvidence({ fact, caseId, docs }: { fact: FactValue; caseId: string; docs?: DossierDocument[] }) {
  if (!fact.evidence.length) return <span className="muted small">No quote</span>;
  return (
    <div className="stack-sm" style={{ gap: 4 }}>
      {fact.evidence.map((e) => {
        const a = parseAnchor(e.anchor);
        return (
          <div key={e.anchor + e.quote} className="small">
            <span>"{e.quote}"</span>{" "}
            {a.kind === "dossier" && a.page ? (
              <Link className="xsmall" to={evidenceHref(caseId, a.doc, a.page)}>
                {describeSource(e.anchor, docs)}
              </Link>
            ) : (
              <span className="xsmall muted">{describeSource(e.anchor, docs)}</span>
            )}
          </div>
        );
      })}
    </div>
  );
}


const FACT_TONE = { found: "pass", not_found: "held", ambiguous: "look" } as const;

const CLEAR = ["pass", "confirmed", "waived", "skipped"];

// ---------------------------------------------------------------- recommendation card

/** What moved between two versions, in words. */
function changesBetween(cur: RecommendationVersion, prev: RecommendationVersion, byResult: Map<string, CheckResult>): string[] {
  const out: string[] = [];
  const label = (c: string) => RECOMMENDATION_LABEL[c] ?? humanize(c);
  out.push(cur.choice === prev.choice ? `The recommendation is still: ${label(cur.choice)}.` : `The recommendation moved from ${label(prev.choice)} to ${label(cur.choice)}.`);
  const name = (id: string) => byResult.get(id)?.name ?? id;
  const added = cur.items_to_confirm.filter((i) => !prev.items_to_confirm.includes(i));
  const cleared = prev.items_to_confirm.filter((i) => !cur.items_to_confirm.includes(i));
  if (added.length) out.push(`New to confirm: ${added.map(name).join(", ")}.`);
  if (cleared.length) out.push(`No longer to confirm: ${cleared.map(name).join(", ")}.`);
  const curFacts = (cur.conflicts ?? []).map((c) => c.fact);
  const prevFacts = (prev.conflicts ?? []).map((c) => c.fact);
  const newConf = curFacts.filter((f) => !prevFacts.includes(f));
  const goneConf = prevFacts.filter((f) => !curFacts.includes(f));
  if (newConf.length) out.push(`New conflicts: ${newConf.map(humanize).join(", ")}.`);
  if (goneConf.length) out.push(`Conflicts resolved: ${goneConf.map(humanize).join(", ")}.`);
  if (out.length === 1 && cur.choice === prev.choice) out.push("The items to confirm and conflicts are the same.");
  return out;
}

function IssueRow({ check, id, caseId }: { check: CheckResult | undefined; id: string; caseId: string }) {
  const tone = check ? checkTone(check.status) : "neutral";
  const text = check ? (check.summary ?? check.name) : id;
  return (
    <Link to={`/cases/${caseId}/checks/${id}`} className="ov-issue">
      <span className={`ov-issue-mark ov-tone-${tone}`} aria-hidden="true">
        <span className="dot" />
      </span>
      <span className="ov-issue-text clamp2" title={text}>
        {text}
      </span>
      <span className="ov-issue-code truncate" title={check?.check_id}>
        {check?.check_id ?? ""}
      </span>
      <span className="ov-issue-state">{check ? <Pill tone={tone}>{CHECK_STATUS_LABEL[check.status]}</Pill> : null}</span>
      <Icon name="chevron-right" size={16} className="ov-issue-go" />
    </Link>
  );
}

function RecommendationCard({ recs, checks, caseId }: { recs: RecommendationVersion[]; checks: CheckResult[]; caseId: string }) {
  const [history, setHistory] = useState(false);
  const byResult = new Map(checks.map((c) => [c.id, c]));
  const current = recs.find((r) => r.is_current);
  const earlier = recs.filter((r) => !r.is_current).sort((a, b) => b.version - a.version);
  if (!current) {
    return (
      <section className="card ov-card">
        <EmptyState title="No recommendation yet" icon="clock">
          Checks are still running. The Coordinator writes a brief when they finish.
        </EmptyState>
      </section>
    );
  }
  const prev = earlier[0];
  const choice = RECOMMENDATION_LABEL[current.choice] ?? humanize(current.choice);
  return (
    <section className="card ov-card" aria-labelledby="ov-rec">
      <div className="ov-rec-top">
        <span className="ov-rec-tag">
          <Icon name="sparkle" size={16} />
          <span>
            AI recommendation · version {current.version} · {formatDate(current.created_at).replace(/ \d{4}$/, "")}
          </span>
          <Pill tone={RECOMMENDATION_TONE[current.choice] ?? "neutral"} size="sm">
            {choice}
          </Pill>
        </span>
        {earlier.length ? (
          <button type="button" className="ov-link" aria-expanded={history} aria-controls="ov-history" onClick={() => setHistory((h) => !h)}>
            {history ? "Hide earlier versions" : prev ? `What changed since version ${prev.version}` : "Earlier versions"}
          </button>
        ) : null}
      </div>
      <h2 id="ov-rec" className="serif ov-rec-title">
        {current.reason}
      </h2>
      {current.summary ? <p className="ov-rec-summary">{current.summary}</p> : null}
      <div className="ov-issues">
        {current.items_to_confirm.length ? (
          current.items_to_confirm.map((id) => <IssueRow key={id} id={id} check={byResult.get(id)} caseId={caseId} />)
        ) : (
          <p className="ov-empty">The recommendation lists nothing for a person to confirm. Open checks are on the Checks tab.</p>
        )}
      </div>
      {history && earlier.length ? (
        <div id="ov-history" className="ov-history">
          {prev ? (
            <div>
              <h3 className="cw-section-title">What changed since version {prev.version}</h3>
              <ul className="cw-confirm-list">
                {changesBetween(current, prev, byResult).map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </div>
          ) : null}
          <div>
            <h3 className="cw-section-title">
              {earlier.length} earlier version{earlier.length === 1 ? "" : "s"}
            </h3>
            <div className="stack-sm">
              {earlier.map((r) => (
                <Recommendation key={r.version} rec={r} checks={checks} caseId={caseId} />
              ))}
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}

// ---------------------------------------------------------------- side by side

const ARABIC = new RegExp(`[${String.fromCharCode(0x600)}-${String.fromCharCode(0x6ff)}]`);

function parseValue(v: string): { n: number; unit: string } | null {
  const m = /^\s*(\d+(?:\.\d+)?)\s*(\S.*)?$/.exec(v.replace(/,/g, ""));
  return m ? { n: Number(m[1]), unit: (m[2] ?? "").trim() } : null;
}

/** "2×" only when both values are numbers in the same unit; anything else is "Differs". */
function badgeFor(values: string[]): string {
  if (values.length !== 2) return "Differs";
  const [a, b] = values.map(parseValue);
  if (a && b && a.unit === b.unit && a.n > 0 && b.n > 0 && a.n !== b.n) {
    const r = Math.max(a.n, b.n) / Math.min(a.n, b.n);
    return `${Number.isInteger(r) ? r : r.toFixed(1)}×`;
  }
  return "Differs";
}

function ValueBox({ value }: { value: string }) {
  const rtl = ARABIC.test(value);
  return (
    <div className="ov-vs-box" {...(rtl ? { dir: "rtl", lang: "ar" } : {})}>
      <p className={`serif ov-vs-value${rtl ? " ar" : ""}`} title={value}>
        {value}
      </p>
    </div>
  );
}

function Conflicts({ conflicts, byCheck, caseId }: { conflicts: ConflictView[]; byCheck: Map<string, CheckResult>; caseId: string }) {
  return (
    <section className="card ov-card" aria-labelledby="ov-conf">
      <div className="ov-card-head">
        <h2 id="ov-conf">What the AI found, side by side</h2>
        <span className="ov-note">Open a check to see each value quoted from the file</span>
      </div>
      {conflicts.map((cf) => {
        const pair = cf.values.length === 2;
        return (
          <div className="ov-conflict" key={cf.fact}>
            <span className="lbl truncate" title={humanize(cf.fact)}>
              {humanize(cf.fact)}
            </span>
            <div className={pair ? "ov-vs ov-vs-pair" : "ov-vs ov-vs-many"}>
              {cf.values.map((v, i) => (
                <Fragment key={`${v}-${i}`}>
                  {i === 1 && pair ? <span className="ov-vs-badge" title="The two values differ">{badgeFor(cf.values)}</span> : null}
                  <ValueBox value={v} />
                </Fragment>
              ))}
            </div>
            <div className="ov-vs-checks">
              {!pair ? <span className="ov-note">Differs</span> : null}
              {cf.check_ids.map((id) => {
                const c = byCheck.get(id);
                return c ? (
                  <Link key={id} to={`/cases/${caseId}/checks/${c.id}`} className="ov-code-link">
                    {id}
                  </Link>
                ) : (
                  <span key={id} className="ov-code">
                    {id}
                  </span>
                );
              })}
            </div>
          </div>
        );
      })}
    </section>
  );
}

// ---------------------------------------------------------------- right rail

function Donut({ passed, total }: { passed: number; total: number }) {
  const C = 2 * Math.PI * 36;
  return (
    <svg width="88" height="88" viewBox="0 0 88 88" role="img" aria-label={`${passed} of ${total} rules pass`} className="ov-donut">
      <circle cx="44" cy="44" r="36" fill="none" stroke="var(--line-soft)" strokeWidth="8" />
      <circle cx="44" cy="44" r="36" fill="none" stroke="var(--accent)" strokeWidth="8" strokeLinecap="round" strokeDasharray={`${(C * passed) / Math.max(total, 1)} ${C}`} transform="rotate(-90 44 44)" />
    </svg>
  );
}

function RailRow({ to, label, n }: { to: string; label: string; n: number }) {
  return (
    <Link to={to} className="ov-rail-row">
      <span className="truncate">{label}</span>
      <span className="ov-rail-n">{n}</span>
    </Link>
  );
}

function PromotionRail({ caseId, checks, status }: { caseId: string; checks: CheckResult[]; status: string }) {
  const { view } = useSession();
  const officer = actsAs(view, "case_officer");
  const guards = useApi(() => (officer ? api.getPromotionCheck(caseId) : Promise.resolve(null)), [caseId, view]);
  const threads = useApi(() => api.listThreads(caseId, { status: "open" }), [caseId]);
  const questions = useApi(() => api.listQuestions(caseId), [caseId]);
  const frozen = ["promoted", "signed", "recording", "closed"].includes(status);

  if (frozen) {
    return (
      <section className="card ov-rail-card" aria-labelledby="ov-prom">
        <h2 id="ov-prom">Promotion</h2>
        <p className="ov-note">{status === "promoted" ? "This case is already promoted and is waiting for a Decision Maker." : "This case is past promotion."}</p>
      </section>
    );
  }
  const notClearHere = checks.filter((c) => c.is_current !== false && c.blocking && !CLEAR.includes(c.status));
  const drafts = questions.data?.items.filter((q) => q.status === "draft").length ?? 0;
  const withCompany = questions.data?.items.filter((q) => q.status === "sent").length ?? 0;
  const openThreads = threads.data?.items.length ?? 0;
  const g = guards.data;
  // The promotion check is the source of truth for what blocks (a skipped blocking check counts there too), so the
  // rows agree with "What blocks promotion". Without it (not a Case Officer), count the checks on the page.
  const blockingGuards = g ? g.guards.filter((x) => x.guard === "blocking_checks_clear" && !x.passed).length : null;
  const checksOpen = blockingGuards ?? notClearHere.length;
  const passed = g ? g.guards.filter((x) => x.passed).length : 0;
  const total = g ? g.guards.length : 0;
  return (
    <section className="card ov-rail-card" aria-labelledby="ov-prom">
      <h2 id="ov-prom">{g?.can_promote ? "Ready to promote" : "Before you can promote"}</h2>
      {officer && !g && !guards.error ? <SkeletonBlock height={88} /> : null}
      {g && total ? (
        <div className="ov-donut-row">
          <Donut passed={passed} total={total} />
          <div className="min0">
            <p className="serif ov-donut-n">
              {passed} <span>of {total}</span>
            </p>
            <p className="ov-note">{passed === total ? "rules pass. A person can promote this case." : "rules pass. The rest must be cleared by a person."}</p>
          </div>
        </div>
      ) : null}
      {!officer ? <p className="ov-note">{checksOpen || openThreads || drafts ? "These are still open on this case." : "Nothing is open. A Case Officer can promote this case."}</p> : null}
      {/* Only what still waits on someone: a row that reads 0 looks like a problem when it isn't one. */}
      {checksOpen || drafts || withCompany || openThreads ? (
        <div className="ov-rail-rows">
          {checksOpen ? <RailRow to={`/cases/${caseId}/checks`} label={checksOpen === 1 ? "Check that needs you" : "Checks that need you"} n={checksOpen} /> : null}
          {drafts ? <RailRow to={`/cases/${caseId}/questions`} label={drafts === 1 ? "Drafted question not yet sent" : "Drafted questions not yet sent"} n={drafts} /> : null}
          {withCompany ? <RailRow to={`/cases/${caseId}/questions`} label="Waiting for the company's answer" n={withCompany} /> : null}
          {openThreads ? <RailRow to={`/cases/${caseId}/threads`} label={openThreads === 1 ? "Open review thread" : "Open review threads"} n={openThreads} /> : null}
        </div>
      ) : questions.data && threads.data ? (
        <p className="ov-note">No checks, questions or threads are waiting on anyone.</p>
      ) : null}
      {g && !g.can_promote ? (
        <details className="ov-guards">
          <summary>What blocks promotion</summary>
          <Blockers guards={g.guards} caseId={caseId} />
        </details>
      ) : null}
      {officer ? (
        <Link to={`/cases/${caseId}/promote`} className="ov-link">
          Open the promotion page
        </Link>
      ) : null}
    </section>
  );
}

function ReliesOn({ caseId }: { caseId: string }) {
  const { view } = useSession();
  const basis = useApi(() => api.listCaseRelianceBasis(caseId), [caseId]);
  const matches = useApi(() => api.listMatches({ limit: 200 }), [caseId]);
  const sources = useApi(async () => {
    if (actsAs(view, "decision_maker")) {
      const pkg = await api.getSigningPackage(caseId).catch(() => null);
      return pkg ? { healthy: pkg.foreign_status.sources_healthy, warning: pkg.foreign_status.warning, last: pkg.foreign_status.last_checked_at } : null;
    }
    if (!actsAs(view, "case_officer")) return null;
    const list = await api.listWatchSources({ limit: 200 }).catch(() => null);
    if (!list) return null;
    const bad = list.items.filter((s) => s.health === "failing" || s.health === "zero_yield" || s.health === "layout_changed");
    const last = list.items.map((s) => s.last_success_at).filter(Boolean).sort().at(-1) ?? null;
    return { healthy: bad.length === 0, warning: bad.length ? `${bad.map((s) => s.regulator).join(", ")}: source unhealthy. Foreign status may be out of date.` : null, last };
  }, [caseId, view]);
  const open = (matches.data?.items ?? []).filter((m) => m.target_type === "case" && m.target_id === caseId && m.status === "open");
  const items = basis.data?.items ?? [];
  return (
    <section className="card ov-rail-card" aria-labelledby="ov-relies">
      <h2 id="ov-relies">Relies on</h2>
      {open.length ? (
        <Callout tone="held" title={`${open.length} foreign notice${open.length === 1 ? "" : "s"} open on this case`}>
          {open.map((m) => (
            <div key={m.id}>
              <Link to={`/watch/notices/${m.notice_id}`}>Notice {m.notice_id}</Link>: {m.match_basis.join(", ")}
            </div>
          ))}
        </Callout>
      ) : null}
      {sources.data?.warning ? (
        <Callout tone="look" title="Foreign sources unhealthy">
          {sources.data.warning}
        </Callout>
      ) : null}
      {basis.loading && !basis.data ? <SkeletonLines lines={2} /> : null}
      {items.map((r) => (
        <div className="ov-relies-row" key={r.id}>
          <div className="min0">
            <p className="ov-relies-name" title={r.regulator}>
              {r.regulator}
            </p>
            <p className="ov-note">
              <span className="ov-code">{r.approval_ref}</span>
              <br />
              Approved {formatDate(r.approved_on)}
              {r.declared_same_by ? <> · declared the same by {r.declared_same_by}</> : null}
            </p>
          </div>
          {r.verified ? <Pill tone="pass">Verified</Pill> : <Pill tone="look">Not verified</Pill>}
        </div>
      ))}
      {basis.data && !items.length ? <p className="ov-note">This case does not rely on a foreign approval.</p> : null}
      <p className="ov-note">
        {open.length === 0 ? "No open foreign notices on this case. " : ""}
        {sources.data?.last ? `Sources last checked ${formatRelative(sources.data.last)}.` : ""}
      </p>
    </section>
  );
}

export default function CaseOverviewPage() {
  const { caseId = "" } = useParams();
  const names = useNames();
  const c = useApi(() => api.getCase(caseId), [caseId]);
  const recs = useApi(() => api.listRecommendations(caseId), [caseId]);
  const checks = useApi(() => api.listCaseChecks(caseId), [caseId]);
  const facts = useApi(() => api.listCaseFacts(caseId), [caseId]);
  const docs = useCaseDocs(caseId);

  if (recs.error) return <ErrorState error={recs.error} onRetry={recs.reload} />;
  const checkItems = checks.data?.items ?? [];
  const byCheck = new Map(checkItems.map((x) => [x.check_id, x]));
  const current = recs.data?.items.find((r) => r.is_current);
  const conflicts = current?.conflicts ?? [];

  // TODO(api): each conflict side has no label, document, page or language, and the required value of a rule is not a typed field — see docs/implementation/BACKEND_GAPS.md
  return (
    <div className="ov-grid">
      <div className="ov-main">
        {!recs.data ? (
          <section className="card ov-card">
            <SkeletonBlock height={260} />
          </section>
        ) : (
          <RecommendationCard recs={recs.data.items} checks={checkItems} caseId={caseId} />
        )}
        {conflicts.length ? <Conflicts conflicts={conflicts} byCheck={byCheck} caseId={caseId} /> : null}

        <Panel title="Facts with evidence" padded={false}>
          <Table
            caption="Facts extracted from the dossier"
            dense
            rows={facts.data?.items}
            rowKey={(f) => f.key}
            loading={facts.loading}
            empty={
              <EmptyState title="No facts extracted" icon="file-text">
                Nothing has been extracted for this case yet, or the checks that extract facts did not run.
              </EmptyState>
            }
            columns={[
              { key: "fact", header: "Fact", width: "26%", sort: (f) => f.key, render: (f) => <span className="small strong">{factLabel(f.key)}</span> },
              {
                key: "value",
                header: "Value",
                width: "22%",
                render: (f) => (f.status === "found" ? <span className="small">{f.value}</span> : <Pill tone={FACT_TONE[f.status]} size="sm">{humanize(f.status)}</Pill>),
              },
              { key: "evidence", header: "Evidence", render: (f) => <FactEvidence fact={f} caseId={caseId} docs={docs.data?.items} /> },
            ]}
          />
        </Panel>
      </div>

      <aside className="ov-rail" aria-label="Case status">
        {c.data ? <PromotionRail caseId={caseId} checks={checkItems} status={c.data.status} /> : <section className="card ov-rail-card"><SkeletonBlock height={160} /></section>}
        <ReliesOn caseId={caseId} />
        {c.data ? (
          <div className="ov-record">
            <dl>
              <dt>Rule pack</dt>
              <dd title={c.data.pack_version_id ?? undefined}>{c.data.pack_version_id}</dd>
              <dt>Library</dt>
              <dd title={c.data.kb_snapshot_id ?? undefined}>{c.data.kb_snapshot_id}</dd>
              <dt>Opened</dt>
              <dd className="ov-record-plain">{formatDate(c.data.created_at)}</dd>
            </dl>
            <details>
              <summary>Full record</summary>
              <KeyValue
                items={[
                  { label: "Assigned to", value: names(c.data.assigned_to) },
                  { label: "Sequence", value: String(c.data.sequence) },
                  { label: "Environment", value: humanize(c.data.environment) },
                  { label: "Current run", value: c.data.current_pipeline_run_id, mono: true },
                  { label: "Input fingerprint", value: current ? shortFingerprint(current.input_fingerprint, 12) : null, mono: true },
                  { label: "Clock", value: c.data.clock_running ? "Running" : "Stopped" },
                  { label: "Recommendation made", value: current ? formatDateTime(current.created_at) : null },
                ]}
              />
            </details>
          </div>
        ) : null}
      </aside>
    </div>
  );
}
