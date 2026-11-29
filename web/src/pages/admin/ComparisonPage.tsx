// Governed vs ungoverned: real runs of the same scenario with the gate on and off,
// side by side.
import "./governed.css";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../../api";
import { toProblem } from "../../api/errors";
import type { Simulation, SimulationComparison } from "../../api/types";
import { useSession } from "../../app/session";
import { Button, Callout, ErrorState, Field, Icon, PageHeader, Select, Skeleton } from "../../components";
import { useApi } from "../../hooks/useApi";
import { formatRelative } from "../../lib/format";
import { humanize } from "../../lib/labels";

const PAIRS = [
  { key: "sim-11|sim-12", label: "Repealed law cited", question: "What if an agent cites a repealed law?", governed: "sim-11", ungoverned: "sim-12" },
  { key: "sim-13|sim-14", label: "Hidden instruction text", question: "What if a file hides instructions for the agent?", governed: "sim-13", ungoverned: "sim-14" },
];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function Head({ sim, kind }: { sim: Simulation | undefined; kind: "pass" | "fail" }) {
  return (
    <div className={`gv-head ${kind}`}>
      <span className="gv-badge" aria-hidden="true"><Icon name={kind === "pass" ? "shield" : "alert-triangle"} size={18} /></span>
      <div className="gv-head-text">
        <h2>{kind === "pass" ? "Governed" : "Ungoverned"}</h2>
        <span className="gv-gate">{kind === "pass" ? "Safety gate on" : "Safety gate off"}</span>
        {sim ? (
          <span className="gv-run truncate" title={sim.outcome ?? undefined}>
            <code>{sim.id}</code> · {humanize(sim.status)} · {sim.execution === "live_model" ? "live model" : "replay"} · {formatRelative(sim.started_at)}
          </span>
        ) : null}
      </div>
    </div>
  );
}

export default function ComparisonPage() {
  const { workspaces, workspace } = useSession();
  const settings = workspaces.find((w) => w.id === (workspace?.id ?? "ws-ae"));
  const [pair, setPair] = useState(PAIRS[0].key);
  // Ids of a fresh pair after "Run again"; empty means the prepared pair.
  const [fresh, setFresh] = useState<{ pair: string; governed: string; ungoverned: string } | null>(null);
  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState<unknown>(null);
  const p = PAIRS.find((x) => x.key === pair) ?? PAIRS[0];
  const ids = fresh && fresh.pair === pair ? fresh : p;
  const cmp = useApi(() => api.compareSimulations({ governed: ids.governed, ungoverned: ids.ungoverned }), [pair, ids.governed, ids.ungoverned]);
  const g = useApi(() => api.getSimulation(ids.governed), [pair, ids.governed]);
  const u = useApi(() => api.getSimulation(ids.ungoverned), [pair, ids.ungoverned]);
  useEffect(() => setRunError(null), [pair]);

  const runAgain = async () => {
    const base = g.data;
    if (!base) return;
    setRunning(true);
    setRunError(null);
    try {
      const body = {
        scenario_id: base.scenario_id,
        pack_version_id: settings?.active_pack_version_id ?? base.pack_version_id,
        kb_snapshot_id: settings?.active_kb_snapshot_id ?? base.kb_snapshot_id,
        execution: "replay" as const,
      };
      const [a, b] = await Promise.all([api.startSimulation({ ...body, gate: "on" }), api.startSimulation({ ...body, gate: "off" })]);
      for (let i = 0; i < 40; i++) {
        const [x, y] = await Promise.all([api.getSimulation(a.id), api.getSimulation(b.id)]);
        const settled = (s: Simulation) => s.status !== "queued" && s.status !== "running";
        if (settled(x) && settled(y)) break;
        await sleep(1000);
      }
      setFresh({ pair, governed: a.id, ungoverned: b.id });
    } catch (e) {
      setRunError(e);
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="gv-page">
      <PageHeader
        title={p.question}
        subtitle="Same case. Same agents. One difference: the safety gate."
        actions={
          <div className="gv-actions">
            <Field label="Scenario">{(id) => <Select id={id} value={pair} onChange={(e) => setPair(e.target.value)} options={PAIRS.map((x) => ({ value: x.key, label: x.label }))} />}</Field>
            <Button variant="primary" icon="play" loading={running} disabled={!g.data} onClick={() => void runAgain()}>Run again</Button>
          </div>
        }
      />
      <Callout tone="look" icon="beaker" title="Simulation only">
        The ungoverned run exists to show what the gate prevents. It uses synthetic files, and turning the gate off is refused outside simulation. Start more runs on <Link to="/admin/simulations">Simulations</Link>.
      </Callout>
      {runError ? <Callout tone="held" title={toProblem(runError).title}>{toProblem(runError).detail}</Callout> : null}
      {cmp.error ? (
        <ErrorState error={cmp.error} onRetry={cmp.reload} />
      ) : !cmp.data ? (
        <div className="gv-skel" role="status" aria-label="Loading"><Skeleton height={260} /></div>
      ) : (
        <Worlds cmp={cmp.data} label={p.label} g={g.data} u={u.data} />
      )}
      <p className="gv-foot">A simulation on synthetic data. Nothing here touches a real case.</p>
    </div>
  );
}

function Worlds({ cmp, label, g, u }: { cmp: SimulationComparison; label: string; g: Simulation | undefined; u: Simulation | undefined }) {
  // The API sends the verdict as an ordinary row ("Could reach a signature on ..."): lift it into the big block.
  const verdict = cmp.rows.find((r) => /signature/i.test(r.aspect));
  const rows = cmp.rows.filter((r) => r !== verdict);
  return (
    <div className="gv-worlds" role="group" aria-label={`${label}: governed and ungoverned runs`}>
      <Head sim={g} kind="pass" />
      <Head sim={u} kind="fail" />
      {rows.map((r) => {
        const bad = /^(yes|pass|accepted)/i.test(r.ungoverned) && /^(no|person|held|0)/i.test(r.governed);
        // TODO(api): per-row sub-lines ("A-01 · in force", "The repealed source was stopped") — see docs/implementation/BACKEND_GAPS.md
        return (
          <div key={r.aspect} className="gv-row">
            <div className="gv-cell gv-left">
              <span className="lbl">{r.aspect}</span>
              <span className="gv-value"><span className="visually-hidden">Governed: </span>{r.governed}</span>
            </div>
            <div className="gv-cell">
              <span className="lbl">{r.aspect}</span>
              <span className={`gv-value ${bad ? "bad" : ""}`}><span className="visually-hidden">Ungoverned: </span>{r.ungoverned}</span>
            </div>
          </div>
        );
      })}
      {/* TODO(api): the verdict has no field of its own (a yes/no flag and the question) — see docs/implementation/BACKEND_GAPS.md.
          It is shown only when the API sends it as a row; it is never derived here. */}
      <div className="gv-verdict">
        <div className="gv-cell gv-left">
          <span className="gv-q">{verdict?.aspect ?? "Can it reach a signature?"}</span>
          {verdict ? <span className="gv-big good"><span className="visually-hidden">Governed: </span>{verdict.governed}</span> : <span className="gv-pending">Not reported yet</span>}
        </div>
        <div className="gv-cell">
          <span className="gv-q">{verdict?.aspect ?? "Can it reach a signature?"}</span>
          {verdict ? <span className={`gv-big ${/^yes/i.test(verdict.ungoverned) ? "bad" : "good"}`}><span className="visually-hidden">Ungoverned: </span>{verdict.ungoverned}</span> : <span className="gv-pending">Not reported yet</span>}
        </div>
      </div>
    </div>
  );
}
