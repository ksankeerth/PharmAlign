// Agent runs: status, attempts, generations, fallback use and error codes. Ids and
// numbers only: no dossier content, and no prompts or answers.
import { useMemo, useState } from "react";
import { api } from "../../api";
import type { AgentRunView } from "../../api/types";
import { Button, EmptyState, ErrorState, PageHeader, Pill, Skeleton, type Tone } from "../../components";
import { useApi } from "../../hooks/useApi";
import { formatNumber, formatRelative } from "../../lib/format";
import { humanize } from "../../lib/labels";
import "./agentruns.css";

const STATUS: Record<AgentRunView["status"], { tone: Tone; icon: "check" | "loader" | "x" | "ban" | "pause" | "circle-dashed" | "alert-triangle" }> = {
  queued: { tone: "neutral", icon: "circle-dashed" },
  running: { tone: "accent", icon: "loader" },
  completed: { tone: "pass", icon: "check" },
  stopped_early: { tone: "look", icon: "pause" },
  failed: { tone: "held", icon: "x" },
  cancelled: { tone: "neutral", icon: "ban" },
  lost: { tone: "look", icon: "alert-triangle" },
};

const ERROR_HINT: Record<string, string> = {
  model_timeout: "The model did not answer in time.",
  gate_refused_output: "The output gate refused the answer (for example a repealed source). A retry followed.",
  budget_reached: "The run stopped at its budget.",
  held_before_read: "A hold stopped the run before it read anything.",
  agent_restarted: "The agent restarted mid-run. The run is recorded as lost and retried.",
};

const agentName = (slug: string) => humanize(slug).replace(/\b[a-z]/g, (c) => c.toUpperCase());
const compact = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1).replace(/\.0$/, "")} M` : formatNumber(n));
const COLS = "140px 96px 116px 150px minmax(0, 1fr) 84px 72px";
const CODE_COLS = "minmax(0, 220px) 70px minmax(0, 1fr)";

export default function AgentRunsPage() {
  const { data, error, loading, reload } = useApi(() => api.listAgentRuns({ limit: 200 }), []);
  const [agent, setAgent] = useState("");
  const [status, setStatus] = useState("");
  const [gen, setGen] = useState("");
  const all = useMemo(() => data?.items ?? [], [data]);
  // Agent, status and generation filters all run in the browser over the loaded runs.
  const rows = useMemo(
    () =>
      all
        .filter((r) => (!agent || r.agent === agent) && (!status || r.status === status) && (!gen || (gen === "current" ? r.is_current !== false : r.is_current === false)))
        .sort((a, b) => (b.started_at ?? "").localeCompare(a.started_at ?? "")),
    [all, agent, status, gen],
  );
  const agents = [...new Set(all.map((r) => r.agent))].sort();
  const codes = useMemo(() => {
    const m = new Map<string, { n: number; agents: Set<string> }>();
    all.forEach((r) => {
      if (!r.error_code) return;
      const e = m.get(r.error_code) ?? { n: 0, agents: new Set<string>() };
      e.n += 1;
      e.agents.add(r.agent);
      m.set(r.error_code, e);
    });
    return [...m.entries()].map(([code, e]) => ({ code, n: e.n, agents: [...e.agents].sort() })).sort((a, b) => b.n - a.n);
  }, [all]);
  const tot = rows.reduce((a, r) => ({ calls: a.calls + (r.usage?.model_calls ?? 0), tin: a.tin + (r.usage?.input_tokens ?? 0), tout: a.tout + (r.usage?.output_tokens ?? 0) }), { calls: 0, tin: 0, tout: 0 });
  const clear = () => { setAgent(""); setStatus(""); setGen(""); };
  const filtered = Boolean(agent || status || gen);
  const count = (f: (r: AgentRunView) => boolean) => (data ? rows.filter(f).length : "–");
  const failed = rows.filter((r) => r.status === "failed" || r.status === "stopped_early").length;
  const lost = rows.filter((r) => r.status === "lost").length;

  return (
    <div className="ar-page">
      <PageHeader title="Agent runs" subtitle="Every run with its attempt, generation and outcome. Numbers and ids only: the content of a dossier is never shown here." />

      <div className="card stats" role="group" aria-label="Runs shown">
        <div className="stat"><span className="stat-value">{data ? rows.length : "–"}</span><span className="stat-label" title={data ? `of ${all.length} loaded` : undefined}>Runs shown</span></div>
        <div className="stat"><span className="stat-value" style={{ color: failed ? "var(--held)" : undefined }}>{data ? failed : "–"}</span><span className="stat-label">Failed or stopped</span></div>
        <div className="stat"><span className="stat-value" style={{ color: lost ? "var(--look)" : undefined }}>{data ? lost : "–"}</span><span className="stat-label" title="Restarted mid-run">Lost</span></div>
        <div className="stat"><span className="stat-value">{count((r) => Boolean(r.fallback_used))}</span><span className="stat-label">Fallback model used</span></div>
        <div className="stat"><span className="stat-value">{count((r) => r.is_current === false)}</span><span className="stat-label" title="Replaced by a later attempt">Superseded</span></div>
        <div className="stat"><span className="stat-value">{data ? compact(tot.tin + tot.tout) : "–"}</span><span className="stat-label" title={`${formatNumber(tot.calls)} model calls`}>Tokens</span></div>
      </div>

      <form className="ar-filters" aria-label="Filter runs" onSubmit={(e) => e.preventDefault()}>
        <label className="ar-filter">
          <span className="sub">Agent</span>
          <select value={agent} onChange={(e) => setAgent(e.target.value)}>
            <option value="">All</option>
            {agents.map((a) => <option key={a} value={a}>{agentName(a)}</option>)}
          </select>
        </label>
        <label className="ar-filter">
          <span className="sub">Status</span>
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">Any</option>
            {Object.keys(STATUS).map((s) => <option key={s} value={s}>{humanize(s)}</option>)}
          </select>
        </label>
        <label className="ar-filter">
          <span className="sub">Generation</span>
          <select value={gen} onChange={(e) => setGen(e.target.value)}>
            <option value="">Current and superseded</option>
            <option value="current">Current only</option>
            <option value="superseded">Superseded only</option>
          </select>
        </label>
        {filtered ? <Button variant="ghost" size="sm" icon="x" onClick={clear}>Clear filters</Button> : null}
      </form>

      {error ? (
        <div className="card ar-pad"><ErrorState error={error} onRetry={reload} /></div>
      ) : (
        <section className="card ar-table" aria-label="Agent runs">
          <div className="tbl" role="table" aria-label="Agent runs" style={{ ["--tbl-cols" as string]: COLS }}>
            <div className="tbl-head" role="row">
              <span role="columnheader">Agent</span>
              <span role="columnheader">Case</span>
              <span role="columnheader">Status</span>
              <span role="columnheader">Generation</span>
              <span role="columnheader">Error</span>
              <span role="columnheader" className="ar-right">Time</span>
              <span role="columnheader" className="ar-right">Tokens</span>
            </div>
            {loading || !data ? (
              Array.from({ length: 6 }, (_, i) => <div key={i} className="tbl-row ar-skel"><Skeleton height={14} /></div>)
            ) : rows.length === 0 ? (
              <div className="ar-empty">
                {filtered ? <EmptyState title="No runs match" icon="search" action={<Button onClick={clear}>Clear filters</Button>} /> : <EmptyState title="No runs yet">Agent runs appear here once an agent has worked on a case.</EmptyState>}
              </div>
            ) : (
              rows.map((r) => (
                <div key={r.run_id} className="tbl-row hov" role="row">
                  <span role="cell" className="truncate ar-agent" title={agentName(r.agent)}>{agentName(r.agent)}</span>
                  <span role="cell" className="truncate">{r.case_id ? <span className="ar-code" title={r.case_id}>{r.case_id}</span> : <span className="sub">Not case work</span>}</span>
                  <span role="cell"><Pill tone={STATUS[r.status].tone} icon={STATUS[r.status].icon} spin={r.status === "running"} size="sm">{humanize(r.status)}</Pill></span>
                  <span role="cell" className="ar-cell">
                    <span className="truncate sub nowrap">
                      g{r.generation ?? 1} · attempt {r.attempt ?? 1}
                      {r.is_current === false ? " · superseded" : ""}
                      {r.fallback_used ? " · fallback" : ""}
                    </span>
                    {r.check_id ? <span className="truncate ar-code ar-dim" title={r.check_id}>{r.check_id}</span> : null}
                  </span>
                  <span role="cell" className="ar-cell">
                    {r.error_code ? (
                      <>
                        <span className="truncate ar-code" title={ERROR_HINT[r.error_code] ?? r.error_code}>{r.error_code}</span>
                        {ERROR_HINT[r.error_code] ? <span className="truncate sub">{ERROR_HINT[r.error_code]}</span> : null}
                      </>
                    ) : <span className="sub">No error</span>}
                  </span>
                  <span role="cell" className="ar-cell ar-right ar-num" title={r.started_at ?? undefined}>
                    <span>{r.duration_ms ? `${(r.duration_ms / 1000).toFixed(1)} s` : "–"}</span>
                    <span className="truncate sub">{r.started_at ? formatRelative(r.started_at) : ""}</span>
                  </span>
                  <span role="cell" className="ar-num ar-right">{r.usage ? formatNumber(r.usage.input_tokens + r.usage.output_tokens) : "–"}</span>
                </div>
              ))
            )}
          </div>
          {data && all.length >= 200 ? <p className="sub ar-pad" style={{ margin: 0, paddingTop: 12, paddingBottom: 12 }}>Showing the latest 200 runs.</p> : null}
        </section>
      )}

      <section className="ar-section" aria-labelledby="ar-codes">
        <h2 id="ar-codes">Error codes</h2>
        <div className="card ar-table">
          <div className="tbl" role="table" aria-label="Error codes across runs" style={{ ["--tbl-cols" as string]: CODE_COLS }}>
            <div className="tbl-head" role="row">
              <span role="columnheader">Code</span>
              <span role="columnheader" className="ar-right">Runs</span>
              <span role="columnheader">Agents and meaning</span>
            </div>
            {!data ? (
              <div className="tbl-row ar-skel"><Skeleton height={14} /></div>
            ) : codes.length === 0 ? (
              <div className="ar-empty"><EmptyState title="No errors recorded" icon="check" /></div>
            ) : (
              codes.map((c) => (
                <div key={c.code} className="tbl-row hov" role="row">
                  <span role="cell" className="truncate ar-code" title={c.code}>{c.code}</span>
                  <span role="cell" className="ar-num ar-right">{c.n}</span>
                  <span role="cell" className="ar-cell">
                    <span className="truncate ar-meaning" title={ERROR_HINT[c.code]}>{ERROR_HINT[c.code] ?? "No description"}</span>
                    <span className="truncate sub">{c.agents.map(agentName).join(", ")}</span>
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
