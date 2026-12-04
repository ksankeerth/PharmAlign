// Agent health: status, models available, failures, fallback use, generations, lost
// runs and usage totals per agent. Numbers only: no document content.
import { api } from "../../api";
import type { AgentHealthView } from "../../api/types";
import { ButtonLink, Callout, EmptyState, ErrorState, PageHeader, Pill, Skeleton, type Tone } from "../../components";
import { useApi } from "../../hooks/useApi";
import { formatNumber, formatPercent, formatRelative } from "../../lib/format";
import { humanize } from "../../lib/labels";
import "./agenthealth.css";

const lastRun = (at?: string | null) => (at ? formatRelative(at) : "not yet");
/** "dossier_reader" to "Dossier Reader", as the board names agents. */
const agentName = (slug: string) => humanize(slug).replace(/\b[a-z]/g, (c) => c.toUpperCase());
/** 10 800 000 to "10.8 M", so the big number fits its tile. */
const compact = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1).replace(/\.0$/, "")} M` : n >= 10_000 ? `${(n / 1000).toFixed(1).replace(/\.0$/, "")} k` : formatNumber(n));

const STATUS: Record<AgentHealthView["status"], { tone: Tone; label: string }> = {
  ok: { tone: "pass", label: "Healthy" },
  degraded: { tone: "look", label: "Degraded" },
  down: { tone: "held", label: "Down" },
  // Off is a choice, never a fault: neutral, never red.
  off: { tone: "neutral", label: "Off" },
};

const UNIT_COLS = "minmax(0, 1fr) 64px 64px 80px 84px 84px 64px 70px 70px 70px";

export default function AgentHealthPage() {
  const health = useApi(() => api.getAgentHealth(), []);
  const runs = useApi(() => api.listAgentRuns({ limit: 200 }), []);
  const usage = useApi(() => api.getUsage(), []);
  const details = useApi(() => api.getHealthDetails().catch(() => null), []);

  const agents = health.data?.items ?? [];
  const rs = runs.data?.items ?? [];
  const per = (name: string) => {
    const mine = rs.filter((r) => r.agent === name);
    return {
      fallback: mine.filter((r) => r.fallback_used).length,
      superseded: mine.filter((r) => r.is_current === false).length,
      lost: mine.filter((r) => r.status === "lost").length,
    };
  };
  const on = agents.filter((a) => a.status !== "off"); // an agent that is off by configuration is a choice, not a fault
  const degraded = on.filter((a) => a.status !== "ok");
  const healthy = on.filter((a) => a.status === "ok").length;
  const totalRuns = usage.data?.agents.reduce((n, a) => n + a.runs, 0) ?? 0;
  const totalFail = usage.data?.agents.reduce((n, a) => n + a.failures, 0) ?? 0;
  const tokens = usage.data?.agents.reduce((n, a) => n + a.usage.input_tokens + a.usage.output_tokens, 0) ?? 0;
  const failHour = agents.reduce((n, a) => n + (a.failures_last_hour ?? 0), 0);
  const lost = rs.filter((r) => r.status === "lost").length;
  const dash = "–";

  return (
    <div className="ah-page">
      <PageHeader
        title="Agent health"
        subtitle="Counts, models and timings only. This screen never shows a dossier or what an agent read."
        actions={<ButtonLink to="/admin/agent-runs" iconRight="arrow-right">Agent runs</ButtonLink>}
      />

      {details.data?.agent_mode === "replay" ? (
        <Callout tone="neutral" title="Answers come from recordings">
          No agent services run here, so these figures are stored ones, not a live reading.
        </Callout>
      ) : null}

      {degraded.length ? (
        <Callout tone="look" title={`${degraded.length} agent${degraded.length === 1 ? " is" : "s are"} not fully healthy`}>
          {degraded.map((a) => (a.status === "down" ? `${agentName(a.agent)}: not answering` : `${agentName(a.agent)}: ${a.models_available} of ${a.models_total} models answering`)).join("; ")}. Work continues on the fallback model, and every use of it is recorded.
        </Callout>
      ) : null}

      <div className="card stats" role="group" aria-label="Agent totals">
        <div className="stat">
          <span className="stat-value" style={{ color: degraded.length ? "var(--look)" : "var(--pass)" }}>{health.data ? `${healthy} of ${on.length}` : dash}</span>
          <span className="stat-label">Agents on and healthy</span>
        </div>
        <div className="stat">
          <span className="stat-value">{usage.data ? formatNumber(totalRuns) : dash}</span>
          <span className="stat-label" title={totalRuns ? `${formatPercent(totalFail / totalRuns)} failed` : undefined}>Runs, last 30 days</span>
        </div>
        <div className="stat">
          <span className="stat-value" style={{ color: failHour > 0 ? "var(--look)" : undefined }}>{health.data ? failHour : dash}</span>
          <span className="stat-label">Failures, last hour</span>
        </div>
        <div className="stat">
          <span className="stat-value" style={{ color: lost > 0 ? "var(--look)" : undefined }}>{runs.data ? lost : dash}</span>
          <span className="stat-label" title="Agent restarted mid-run">{lost === 1 ? "Lost run" : "Lost runs"}</span>
        </div>
        <div className="stat">
          <span className="stat-value">{usage.data ? compact(tokens) : dash}</span>
          <span className="stat-label" title="Input and output tokens">Tokens, 30 days</span>
        </div>
      </div>

      {health.error ? (
        <div className="card ah-pad"><ErrorState error={health.error} onRetry={health.reload} /></div>
      ) : health.loading || !health.data ? (
        <div className="ah-grid" aria-busy="true">
          {Array.from({ length: 8 }, (_, i) => <div key={i} className="card ah-card ah-skel"><Skeleton height={14} width="60%" /><Skeleton height={36} /></div>)}
        </div>
      ) : agents.length === 0 ? (
        <div className="card ah-empty"><EmptyState title="No agent figures for this country">No agent services run here, so the server answers from recordings.</EmptyState></div>
      ) : (
        <div className="ah-grid" role="list" aria-label="Agents">
          {agents.map((a) => {
            const s = STATUS[a.status];
            const p = per(a.agent);
            const isOff = a.status === "off";
            return (
              <div key={a.agent} role="listitem" className={`card ah-card${isOff ? " ah-card-off" : ""}`}>
                <div className="ah-head">
                  <span className="truncate ah-name" title={agentName(a.agent)}>{agentName(a.agent)}</span>
                  <Pill tone={s.tone} size="sm">{s.label}</Pill>
                </div>
                {isOff ? (
                  <p className="ah-off-text">Off, a person does this. Switched off by configuration, so it is not counted as down.</p>
                ) : (
                  <>
                    <div className="ah-metrics">
                      <span>
                        {a.models_total ? <span className="ah-big">{a.models_available} of {a.models_total}</span> : <span className="ah-time">Unknown</span>}
                        <span className="ah-small">{a.models_total ? "models up" : "models (not reported in the demo)"}</span>
                      </span>
                      <span><span className="ah-big">{a.failures_last_hour ?? 0}</span><span className="ah-small">fails, 1 h</span></span>
                      <span><span className="ah-time">{a.last_success_at ? formatRelative(a.last_success_at) : "Never"}</span><span className="ah-small">last success</span></span>
                    </div>
                    {runs.data ? (
                      <p className="ah-foot" title="Counted in the most recent 200 runs. A superseded run is one that a later attempt or generation replaced.">
                        Fallback {p.fallback} · Superseded {p.superseded} · Lost {p.lost}
                      </p>
                    ) : null}
                  </>
                )}
              </div>
            );
          })}
        </div>
      )}
      <p className="sub" style={{ margin: 0 }}>A lost run is one an agent was restarted in the middle of. It is kept for the record and run again. Fallback, superseded and lost counts come from the most recent 200 runs.</p>

      <section className="ah-section" aria-labelledby="ah-usage">
        <h2 id="ah-usage">Usage totals, last 30 days</h2>
        {usage.error ? (
          <div className="card ah-pad"><ErrorState error={usage.error} onRetry={usage.reload} /></div>
        ) : (
          <div className="card ah-table">
            <div className="tbl" role="table" aria-label="Usage per agent" style={{ ["--tbl-cols" as string]: UNIT_COLS }}>
              <div className="tbl-head" role="row">
                <span role="columnheader">Agent</span>
                <span role="columnheader" className="ah-num">Runs</span>
                <span role="columnheader" className="ah-num" title="Failures">Failed</span>
                <span role="columnheader" className="ah-num" title="Model calls">Calls</span>
                <span role="columnheader" className="ah-num" title="Input tokens">Input</span>
                <span role="columnheader" className="ah-num" title="Output tokens">Output</span>
                <span role="columnheader" className="ah-num" title="Gate blocks">Gate</span>
                <span role="columnheader" className="ah-num" title="Citation failures">Citation</span>
                <span role="columnheader" className="ah-num" title="Retrieval misses">Misses</span>
                <span role="columnheader" className="ah-num" title="Dispute rate">Disputed</span>
              </div>
              {usage.loading || !usage.data ? (
                Array.from({ length: 4 }, (_, i) => <div key={i} className="tbl-row"><Skeleton height={14} /></div>)
              ) : usage.data.agents.length === 0 ? (
                <div className="ah-empty"><EmptyState title="No usage yet">No agent has run in the last 30 days.</EmptyState></div>
              ) : (
                usage.data.agents.map((a) => (
                  <div key={a.agent} className="tbl-row hov" role="row">
                    <span role="cell" className="truncate" title={agentName(a.agent)}>{agentName(a.agent)}</span>
                    <span role="cell" className="ah-num">{formatNumber(a.runs)}</span>
                    <span role="cell" className="ah-num">{a.failures}</span>
                    <span role="cell" className="ah-num">{formatNumber(a.usage.model_calls)}</span>
                    <span role="cell" className="ah-num">{formatNumber(a.usage.input_tokens)}</span>
                    <span role="cell" className="ah-num">{formatNumber(a.usage.output_tokens)}</span>
                    <span role="cell" className="ah-num">{a.gate_blocks}</span>
                    <span role="cell" className="ah-num">{a.citation_failures}</span>
                    <span role="cell" className="ah-num">{a.retrieval_misses}</span>
                    <span role="cell" className="ah-num">{a.dispute_rate === null || a.dispute_rate === undefined ? "n/a" : formatPercent(a.dispute_rate)}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </section>

      {details.data ? (
        <section className="ah-section" aria-labelledby="ah-svc">
          <h2 id="ah-svc">Platform services</h2>
          <div className="card ah-svc">
            {[["Server", details.data.status], ["Database", details.data.database], ["Ingestion worker", details.data.ingest_worker]].map(([n, s]) => (
              <Pill key={n} tone={s === "ok" ? "pass" : s === "degraded" ? "look" : "held"}>{n}: {s === "ok" ? "OK" : humanize(s)}</Pill>
            ))}
            <span className="sub">Scheduler last ran: {lastRun(details.data.scheduler_last_tick_at)}. Escalations last checked: {lastRun(details.data.escalation_loop_last_run_at)}.</span>
          </div>
        </section>
      ) : null}
    </div>
  );
}
