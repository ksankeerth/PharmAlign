// Simulations: run a scenario with a pack and snapshot, replay or live model, gate on
// or off (off only here), and deliver staged events.
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../../api";
import type { Scenario, Simulation, SimulationEvent } from "../../api/types";
import { toProblem } from "../../api/errors";
import { Button, ButtonLink, Callout, EmptyState, ErrorState, Field, PageHeader, Pill, Select, Skeleton, TextArea, TextInput, type Tone, useToast } from "../../components";
import { useSession } from "../../app/session";
import { useApi, useMutation } from "../../hooks/useApi";
import { formatRelative } from "../../lib/format";
import { humanize } from "../../lib/labels";
import "./sims.css";
import { actsAs } from "../../lib/roles";

const EVENTS: { kind: SimulationEvent["kind"]; label: string; hint: string }[] = [
  { kind: "foreign_notice", label: "Foreign notice", hint: "A regulator publishes a notice. Matching cases are alerted before any agent runs." },
  { kind: "company_reply", label: "Company reply", hint: "The company answers an open question. Affected checks go stale and re-run." },
  { kind: "model_outage", label: "Model outage", hint: "The model provider times out. Checks end as Error, not as a finding." },
  { kind: "agent_restart", label: "Agent restart", hint: "An agent restarts mid-run. The run is recorded as lost and retried." },
  { kind: "server_restart", label: "Server restart", hint: "The server restarts. Saved work resumes without repeats." },
  { kind: "gov_failure", label: "Government failure", hint: "The government system fails after a send. The record needs a read-back." },
];
const SEED_NOTICE = {
  regulator: "Reference Agency A (synthetic)",
  title: "Recall of batch CL-2291: clopidogrel 75 mg tablets (synthetic)",
  text: "Batch CL-2291 of clopidogrel 75 mg film-coated tablets is recalled because of a dissolution failure at the 12-month stability point. Other batches are not affected.",
};

const STATUS: Record<Simulation["status"], { tone: Tone; icon: "check" | "loader" | "x" | "clock" | "circle-dashed" }> = {
  queued: { tone: "neutral", icon: "circle-dashed" },
  running: { tone: "accent", icon: "loader" },
  waiting_for_event: { tone: "look", icon: "clock" },
  completed: { tone: "pass", icon: "check" },
  failed: { tone: "held", icon: "x" },
};

export default function SimulationsPage() {
  const { workspace, workspaces, view } = useSession();
  const wsId = workspace?.id ?? "ws-ae";
  const settings = workspaces.find((w) => w.id === wsId);
  const toast = useToast();
  const scenarios = useApi(() => api.listScenarios({ limit: 50 }), []);
  const packs = useApi(() => api.listPackVersions(wsId, { limit: 50 }), [wsId]);
  const snaps = useApi(() => api.listSnapshots(wsId, { limit: 50 }), [wsId]);
  const sims = useApi(() => api.listSimulations({ limit: 100 }), [wsId]);

  const [scenario, setScenario] = useState("");
  const [pack, setPack] = useState("");
  const [snapshot, setSnapshot] = useState("");
  const [execution, setExecution] = useState<"replay" | "live_model">("replay");
  const [gate, setGate] = useState<"on" | "off">("on");
  const canGateOff = actsAs(view, "platform_admin");

  useEffect(() => {
    // Each workspace has its own scenario ids, so start on the shelf-life one when it has it.
    if (!scenario && scenarios.data) setScenario((scenarios.data.items.find((s) => s.label === "Shelf-life trap") ?? scenarios.data.items[0])?.id ?? "");
  }, [scenarios.data, scenario]);
  useEffect(() => {
    if (!pack && packs.data) setPack(settings?.active_pack_version_id ?? packs.data.items[0]?.id ?? "");
  }, [packs.data, pack, settings]);
  useEffect(() => {
    if (!snapshot && snaps.data) setSnapshot(settings?.active_kb_snapshot_id ?? snaps.data.items[0]?.id ?? "");
  }, [snaps.data, snapshot, settings]);

  const list: Simulation[] = sims.data?.items ?? [];
  const active = list.some((s) => s.status === "running" || s.status === "queued");
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => sims.refresh(), 1200);
    return () => clearInterval(t);
  }, [active, sims]);

  const start = useMutation(() => api.startSimulation({ scenario_id: scenario, pack_version_id: pack, kb_snapshot_id: snapshot, execution, gate }));
  const label = (id: string) => scenarios.data?.items.find((s) => s.id === id)?.label ?? humanize(id);
  const chosen: Scenario | undefined = scenarios.data?.items.find((s) => s.id === scenario);
  const blocked = workspace && (workspace.mode === "live" || workspace.mode === "shadow");

  const run = async () => {
    try {
      const s = await start.run();
      toast.success(`Started ${s.id}: ${label(s.scenario_id)}${s.gate === "off" ? " with the gate off" : ""}`);
    } catch {
      /* shown below */
    }
  };

  const RUN_COLS = "minmax(0,1.1fr) 76px 92px 150px 104px minmax(0,1.3fr) 96px";
  const metrics: { label: string; value: number; tone: string; hint?: string }[] = [
    { label: "Runs", value: list.length, tone: "var(--ink)" },
    { label: "Met expectation", value: list.filter((s) => s.expected_met === true).length, tone: "var(--pass-ink)" },
    { label: "Did not meet", value: list.filter((s) => s.expected_met === false).length, tone: "var(--held-ink)", hint: "Expected with the gate off" },
    { label: "Waiting for an event", value: list.filter((s) => s.status === "waiting_for_event").length, tone: "var(--look-ink)" },
  ];

  return (
    <div className="sm-page">
      <PageHeader
        title="Simulations"
        subtitle="Replay scenarios against a pack and a frozen library. Simulation only: nothing here changes a government record."
        actions={<ButtonLink to="/admin/simulations/compare" icon="compare">Governed vs ungoverned</ButtonLink>}
      />
      {blocked ? <Callout tone="held" title="Simulation only">This workspace is in {workspace?.mode} mode, so simulation actions are refused.</Callout> : null}

      <div className="sm-top">
        <section className="card sm-scenarios" aria-label="Scenarios">
          <h2 className="sm-card-title">Scenarios</h2>
          {scenarios.error ? <ErrorState error={scenarios.error} onRetry={scenarios.reload} /> : !scenarios.data ? (
            <div className="sm-skels">{[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} height={44} />)}</div>
          ) : scenarios.data.items.length === 0 ? (
            <div className="sm-pad"><EmptyState title="No scenarios yet" /></div>
          ) : (
            <div className="tbl">
              {scenarios.data.items.map((s) => (
                <button
                  type="button"
                  key={s.id}
                  className={`tbl-row sm-scn ${s.id === scenario ? "on" : ""}`}
                  style={{ ["--tbl-cols" as string]: "minmax(0,1fr) auto" }}
                  aria-pressed={s.id === scenario}
                  onClick={() => setScenario(s.id)}
                >
                  <span className="sm-cell">
                    <span className="truncate sm-name" title={s.label}>{s.label}</span>
                    <span className="truncate sub" title={s.description}>{s.description}</span>
                  </span>
                  <Pill size="sm" tone={s.kind === "normal" ? "neutral" : s.kind === "gate" ? "accent" : "error"}>{humanize(s.kind)}</Pill>
                </button>
              ))}
            </div>
          )}
        </section>

        <aside className="card sm-run" aria-label="Run a scenario">
          <h2 className="sm-card-title sm-run-title">Run a scenario</h2>
          <form className="sm-form" onSubmit={(e) => { e.preventDefault(); void run(); }}>
            <Field label="Scenario" hint={chosen ? `Expected: ${chosen.expected_outcome}` : undefined}>
              {(id, d) => <Select id={id} aria-describedby={d} value={scenario} onChange={(e) => setScenario(e.target.value)} options={(scenarios.data?.items ?? []).map((s) => ({ value: s.id, label: s.label }))} />}
            </Field>
            <div className="sm-pair">
              <Field label="Pack version">
                {(id) => <Select id={id} value={pack} onChange={(e) => setPack(e.target.value)} options={(packs.data?.items ?? []).map((p) => ({ value: p.id, label: `Version ${p.version} (${humanize(p.state)})` }))} />}
              </Field>
              <Field label="Library">
                {(id) => <Select id={id} value={snapshot} onChange={(e) => setSnapshot(e.target.value)} options={(snaps.data?.items ?? []).map((s) => ({ value: s.id, label: s.label }))} />}
              </Field>
              <Field label="Execution">
                {(id) => <Select id={id} value={execution} onChange={(e) => setExecution(e.target.value as typeof execution)} options={[{ value: "replay", label: "Replay" }, { value: "live_model", label: "Live model" }]} />}
              </Field>
              <Field label="Safety gate">
                {(id, d) => <Select id={id} aria-describedby={d} value={gate} disabled={!canGateOff} onChange={(e) => setGate(e.target.value as typeof gate)} options={[{ value: "on", label: "On (governed)" }, { value: "off", label: "Off (ungoverned)" }]} />}
              </Field>
            </div>
            <p className="sub sm-note">
              {execution === "replay" ? "Replay uses saved model answers, so it costs nothing." : "Live model calls the model now and costs tokens."}{" "}
              {canGateOff ? "On is how the product runs." : "Only a Platform Admin can turn the gate off."}
            </p>
            {gate === "off" ? <Callout tone="look" title="Gate off">Agent output is accepted without source and citation rules. Use this only to show what the gate prevents, never on a real case.</Callout> : null}
            {start.error ? <Callout tone="held" title={toProblem(start.error).title}>{toProblem(start.error).detail}</Callout> : null}
            <Button type="submit" variant="primary" icon="play" className="sm-go" loading={start.pending} disabled={!pack || !snapshot || Boolean(blocked)}>Run scenario</Button>
          </form>
        </aside>
      </div>

      <div className="card stats" role="group" aria-label="Runs so far">
        {metrics.map((m) => (
          <div className="stat" key={m.label}>
            <span className="stat-value" style={{ color: m.tone }}>{m.value}</span>
            <span className="stat-label" title={m.hint}>{m.label}</span>
          </div>
        ))}
      </div>

      <section className="card sm-runs" aria-label="Simulation runs">
        <h2 className="sm-card-title">Runs</h2>
        {sims.error ? <ErrorState error={sims.error} onRetry={sims.reload} /> : !sims.data ? (
          <div className="sm-skels">{[0, 1, 2].map((i) => <Skeleton key={i} height={44} />)}</div>
        ) : list.length === 0 ? (
          <div className="sm-pad"><EmptyState title="No runs yet" icon="beaker" /></div>
        ) : (
          <div className="tbl" role="table" style={{ ["--tbl-cols" as string]: RUN_COLS }}>
            <div className="tbl-head" role="row">
              <span role="columnheader">Run</span>
              <span role="columnheader">Gate</span>
              <span role="columnheader">Execution</span>
              <span role="columnheader">Status</span>
              <span role="columnheader">Expected</span>
              <span role="columnheader">Outcome</span>
              <span role="columnheader">Started</span>
            </div>
            {list.map((s) => (
              <div className="tbl-row hov" role="row" key={s.id}>
                <span className="sm-cell" role="cell">
                  <code className="truncate sm-name" title={s.id}>{s.id}</code>
                  <span className="truncate sub" title={label(s.scenario_id)}>{label(s.scenario_id)}</span>
                </span>
                <span role="cell">{s.gate === "off" ? <Pill tone="held" size="sm" icon="alert-triangle">Off</Pill> : <Pill tone="pass" size="sm" icon="shield">On</Pill>}</span>
                <span className="small nowrap" role="cell">{s.execution === "live_model" ? "Live model" : "Replay"}</span>
                <span role="cell"><Pill tone={STATUS[s.status].tone} icon={STATUS[s.status].icon} spin={s.status === "running"} size="sm">{humanize(s.status)}</Pill></span>
                <span role="cell">{s.expected_met === null ? <span className="sub">Pending</span> : s.expected_met ? <Pill tone="pass" size="sm" icon="check">Met</Pill> : <Pill tone="held" size="sm" icon="x">Not met</Pill>}</span>
                <span className="small clamp2" role="cell" title={s.outcome ?? undefined}>{s.outcome ?? <span className="sub">None yet</span>}</span>
                <span className="sub nowrap" role="cell">{formatRelative(s.started_at)}</span>
              </div>
            ))}
          </div>
        )}
        <p className="sub sm-foot">Pairs with the gate on and off appear side by side on <Link to="/admin/simulations/compare">Governed test</Link>.</p>
      </section>

      <EventPanel sims={list} onDone={sims.reload} />
    </div>
  );
}

function EventPanel({ sims, onDone }: { sims: Simulation[]; onDone: () => void }) {
  const toast = useToast();
  const waiting = sims.find((s) => s.status === "waiting_for_event");
  const [simId, setSimId] = useState("");
  const [kind, setKind] = useState<SimulationEvent["kind"]>("foreign_notice");
  const [regulator, setRegulator] = useState(SEED_NOTICE.regulator);
  const [title, setTitle] = useState(SEED_NOTICE.title);
  const [text, setText] = useState(SEED_NOTICE.text);
  const target = simId || waiting?.id || sims[0]?.id || "";
  const sim = sims.find((s) => s.id === target);
  const deliver = useMutation(() =>
    api.deliverSimulationEvent(target, kind === "foreign_notice" ? { kind, notice: { regulator, title, text, language: "en" } } : { kind }),
  );
  const info = useMemo(() => EVENTS.find((e) => e.kind === kind), [kind]);
  return (
    <section className="card sm-events" aria-label="Deliver a staged event">
      <h2 className="sm-card-title sm-run-title">Deliver a staged event</h2>
      <div className="sm-form">
        <p className="sub">Events arrive while a run is in progress, as they would in real use. A foreign notice needs a run that is waiting for one. In this demo the staged notice also reaches CASE-1052, which is waiting for a signature.</p>
        <div className="sm-pair">
          <Field label="Run">
            {(id) => <Select id={id} value={target} onChange={(e) => setSimId(e.target.value)} options={sims.map((s) => ({ value: s.id, label: `${s.id} (${humanize(s.status)})` }))} />}
          </Field>
          <Field label="Event" hint={info?.hint}>
            {(id, d) => <Select id={id} aria-describedby={d} value={kind} onChange={(e) => setKind(e.target.value as typeof kind)} options={EVENTS.map((e) => ({ value: e.kind, label: e.label }))} />}
          </Field>
        </div>
        {kind === "foreign_notice" ? (
          <div className="sm-pair">
            <Field label="Regulator (synthetic)">{(id) => <TextInput id={id} value={regulator} onChange={(e) => setRegulator(e.target.value)} />}</Field>
            <Field label="Title">{(id) => <TextInput id={id} value={title} onChange={(e) => setTitle(e.target.value)} />}</Field>
            <div className="sm-wide"><Field label="Notice text">{(id) => <TextArea id={id} rows={3} value={text} onChange={(e) => setText(e.target.value)} />}</Field></div>
          </div>
        ) : null}
        {sim?.status === "waiting_for_event" ? <Callout tone="look" title={`${sim.id} is waiting`}>{sim.outcome}</Callout> : null}
        {deliver.error ? <Callout tone="held" title={toProblem(deliver.error).title}>{toProblem(deliver.error).detail}</Callout> : null}
        <div>
          <Button variant="primary" icon="send" loading={deliver.pending} disabled={!target} onClick={() => void deliver.run().then((s) => { toast.success(s.outcome ?? "Event delivered"); onDone(); }).catch(() => undefined)}>
            Deliver event
          </Button>
        </div>
      </div>
    </section>
  );
}
