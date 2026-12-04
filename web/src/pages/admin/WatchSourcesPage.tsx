// Watch sources: health of each foreign regulator source. A source that stops reporting
// is prominent, because silence is not safety.
import { useMemo, useState } from "react";
import { api } from "../../api";
import type { WatchSource } from "../../api/types";
import { Button, Callout, ConfirmModal, EmptyState, ErrorState, Field, FillFromJson, Icon, PageHeader, Select, Skeleton, TextInput, useToast } from "../../components";
import { useApi } from "../../hooks/useApi";
import { pickFields, type FieldMap } from "../../lib/fillJson";
import { formatDateTime, formatRelative } from "../../lib/format";
import { humanize } from "../../lib/labels";
import { HEALTH_LABEL, HealthPill } from "./shared";
import "./sources.css";

const UNHEALTHY = new Set(["failing", "zero_yield", "layout_changed"]);
const WHAT: Record<string, string> = {
  failing: "The source could not be read.",
  zero_yield: "It was read but produced nothing for longer than usual.",
  layout_changed: "The page layout changed, so the reader finds nothing even though the page loads.",
};

function every(min: number): string {
  return min % 60 === 0 ? `${min / 60} h` : `${min} min`;
}

const KIND_LABEL: Record<WatchSource["kind"], string> = { web_page: "Web page", feed: "Feed", staged: "Staged feed for the simulation", manual: "A person checks this" };
const COLS = "minmax(0, 1fr) 140px 110px 100px 70px 140px";

export default function WatchSourcesPage() {
  const { data, error, loading, reload } = useApi(() => api.listWatchSources({ limit: 100 }), []);
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [add, setAdd] = useState(false);
  const items = useMemo(() => data?.items ?? [], [data]);
  const bad = items.filter((s) => UNHEALTHY.has(s.health));
  // Worst first: not working, then not checked yet, then the rest.
  const sorted = useMemo(() => [...items].sort((a, b) => rank(a) - rank(b) || a.regulator.localeCompare(b.regulator)), [items]);
  const fetchNow = async (s: WatchSource) => {
    setBusy(s.id);
    try {
      const r = await api.fetchWatchSource(s.id);
      if (UNHEALTHY.has(r.health)) toast.warning(`${s.regulator}: still ${HEALTH_LABEL[r.health].toLowerCase()}. No new notices could be read.`);
      else toast.success(`${s.regulator}: ${r.new_notices} new notice${r.new_notices === 1 ? "" : "s"}, ${r.new_revisions} new revision${r.new_revisions === 1 ? "" : "s"}.`);
      reload();
    } catch {
      toast.error("The fetch could not run.");
    } finally {
      setBusy(null);
    }
  };
  const dash = "–";

  return (
    <div className="ws-page">
      <PageHeader title="Watch sources" subtitle="Where foreign regulator notices come from. Reviews depend on these staying readable." actions={<Button icon="plus" onClick={() => setAdd(true)}>Add a source</Button>} />

      {bad.length ? (
        <section className="card ws-silence" role="alert">
          <span className="ic"><Icon name="alert-triangle" size={19} /></span>
          <div className="ws-silence-body">
            <span className="ws-silence-title">{bad.length} source{bad.length === 1 ? " is" : "s are"} not working. Silence is not safety.</span>
            <ul>
              {bad.map((s) => (
                <li key={s.id}><strong>{s.regulator}</strong> ({HEALTH_LABEL[s.health].toLowerCase()}): {s.last_error ?? WHAT[s.health]}</li>
              ))}
            </ul>
            <span className="sub">A source that reports nothing is not the same as a regulator with nothing to say. Until each one is fixed, reviews cannot rely on it to warn them.</span>
          </div>
          {bad.length === 1 ? <Button size="sm" variant="primary" icon="refresh" loading={busy === bad[0].id} onClick={() => void fetchNow(bad[0])}>Fetch now</Button> : <span />}
        </section>
      ) : data ? (
        <Callout tone="pass" title="Every automatic source is healthy">Manual sources still depend on a person checking them.</Callout>
      ) : null}

      <div className="card stats" role="group" aria-label="Sources">
        <div className="stat"><span className="stat-value">{data ? items.length : dash}</span><span className="stat-label">Sources</span></div>
        <div className="stat"><span className="stat-value" style={{ color: "var(--pass)" }}>{data ? items.filter((s) => s.health === "healthy").length : dash}</span><span className="stat-label">Healthy</span></div>
        <div className="stat"><span className="stat-value" style={{ color: bad.length ? "var(--held)" : "var(--pass)" }}>{data ? bad.length : dash}</span><span className="stat-label">Need attention</span></div>
        <div className="stat"><span className="stat-value">{data ? items.filter((s) => s.health === "manual").length : dash}</span><span className="stat-label" title="A person checks these">Manual</span></div>
        <div className="stat"><span className="stat-value">{data ? items.reduce((n, s) => n + (s.items_last_30_days ?? 0), 0) : dash}</span><span className="stat-label">Notices, 30 days</span></div>
      </div>

      {error ? (
        <div className="card ws-pad"><ErrorState error={error} onRetry={reload} /></div>
      ) : (
        <section className="card ws-table" aria-label="Watch sources" data-tour="watch-sources">
          <div className="tbl" role="table" aria-label="Watch sources" style={{ ["--tbl-cols" as string]: COLS }}>
            <div className="tbl-head" role="row">
              <span role="columnheader">Source</span>
              <span role="columnheader">Health</span>
              <span role="columnheader">Last success</span>
              <span role="columnheader">Checked</span>
              <span role="columnheader">Notices</span>
              <span role="columnheader"><span className="visually-hidden">Action</span></span>
            </div>
            {loading || !data ? (
              Array.from({ length: 4 }, (_, i) => <div key={i} className="tbl-row ws-skel"><Skeleton height={14} /></div>)
            ) : sorted.length === 0 ? (
              <div className="ws-empty"><EmptyState title="No sources" icon="radar">Add one so reviews can see foreign regulator notices.</EmptyState></div>
            ) : (
              sorted.map((s) => {
                const unhealthy = UNHEALTHY.has(s.health);
                // TODO(api): WatchSource has no display name or topic ("Reference Agency A · notices"); the regulator field is shown as the name — see docs/implementation/BACKEND_GAPS.md
                const detail = unhealthy
                  ? (s.last_error ?? WHAT[s.health])
                  : [s.notes ?? KIND_LABEL[s.kind], s.severity_floor ? `Lowest severity ${humanize(s.severity_floor).toLowerCase()}` : null].filter(Boolean).join(" · ");
                const hint = [s.url, s.notes].filter(Boolean).join(" · ") || undefined;
                return (
                  <div className="tbl-row hov" role="row" key={s.id}>
                    <span className="ws-cell" role="cell">
                      <span className="truncate ws-name" title={s.regulator}>{s.regulator}</span>
                      <span className={`truncate sub${unhealthy ? " ws-err" : ""}`} title={[detail, hint].filter(Boolean).join(" · ")}>{detail}</span>
                    </span>
                    <span role="cell"><HealthPill health={s.health} /></span>
                    <span role="cell" className="truncate">{s.last_success_at ? <span className="sub" title={formatDateTime(s.last_success_at)}>{formatRelative(s.last_success_at)}</span> : <span className="sub">{s.kind === "manual" ? dash : "Never"}</span>}</span>
                    <span role="cell" className="truncate sub">{s.kind === "manual" ? "By hand" : `Every ${every(s.check_every_minutes)}`}</span>
                    <span role="cell" className="ws-num">{s.items_last_30_days ?? 0}</span>
                    <span role="cell" className="ws-actions"><Button size="sm" icon="refresh" loading={busy === s.id} onClick={() => void fetchNow(s)}>Fetch now</Button></span>
                  </div>
                );
              })
            )}
          </div>
        </section>
      )}
      <AddSource open={add} onClose={() => setAdd(false)} />
    </div>
  );
}

const rank = (s: WatchSource) => (UNHEALTHY.has(s.health) ? 0 : s.health === "unchecked" ? 1 : 2);

const SOURCE_FIELDS: FieldMap = { regulator: "string", kind: "string", url: "string", check_every_minutes: "number", severity_floor: "string", notes: "string" };
const SOURCE_KINDS: WatchSource["kind"][] = ["web_page", "feed", "manual", "staged"];

function AddSource({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [regulator, setRegulator] = useState("");
  const [kind, setKind] = useState<WatchSource["kind"]>("web_page");
  const [url, setUrl] = useState("");
  const [mins, setMins] = useState(120);
  const [floor, setFloor] = useState("");
  const [notes, setNotes] = useState("");
  const fill = (item: unknown) => {
    const f = pickFields(item, SOURCE_FIELDS);
    if (typeof f.regulator === "string") setRegulator(f.regulator);
    if (SOURCE_KINDS.includes(f.kind as WatchSource["kind"])) setKind(f.kind as WatchSource["kind"]);
    setUrl(typeof f.url === "string" ? f.url : "");
    if (typeof f.check_every_minutes === "number") setMins(f.check_every_minutes);
    setFloor(f.severity_floor === "review" || f.severity_floor === "urgent" ? f.severity_floor : "");
    setNotes(typeof f.notes === "string" ? f.notes : "");
  };
  return (
    <ConfirmModal
      open={open}
      onClose={onClose}
      title="Add a watch source"
      confirmLabel="Add source"
      summary={
        <div className="stack-sm">
          <div>
            <FillFromJson onFill={fill} />
          </div>
          <Field label="Regulator" required>{(id) => <TextInput id={id} value={regulator} onChange={(e) => setRegulator(e.target.value)} />}</Field>
          <Field label="Kind">{(id) => <Select id={id} value={kind} onChange={(e) => setKind(e.target.value as WatchSource["kind"])} options={[{ value: "web_page", label: "Web page" }, { value: "feed", label: "Feed" }, { value: "manual", label: "Manual" }, { value: "staged", label: "Staged (simulation)" }]} />}</Field>
          {kind === "web_page" || kind === "feed" ? <Field label="Address">{(id) => <TextInput id={id} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" />}</Field> : null}
          <Field label="Check every (minutes)">{(id) => <TextInput id={id} type="number" min={5} value={mins} onChange={(e) => setMins(Number(e.target.value))} />}</Field>
          <Field label="Lowest severity" hint="Notices from this source never rank below it. The pack can only raise it.">{(id) => <Select id={id} value={floor} onChange={(e) => setFloor(e.target.value)} options={[{ value: "", label: "Set by the pack" }, { value: "review", label: "Review" }, { value: "urgent", label: "Urgent" }]} />}</Field>
          <Field label="Notes" hint="Optional.">{(id, d) => <TextInput id={id} aria-describedby={d} value={notes} onChange={(e) => setNotes(e.target.value)} />}</Field>
        </div>
      }
      onConfirm={async () => {
        await api.createWatchSource({ regulator: regulator.trim(), kind, url: url.trim() || null, check_every_minutes: mins, severity_floor: floor || null, notes: notes.trim() || null });
      }}
    />
  );
}
