// Packs and versions: every version of this country's pack, who wrote and approved it,
// and the hash that identifies its exact content. A rollback is a new draft based on an
// older version, never an edit of history.
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, ApiError } from "../../api";
import type { PackVersionSummary } from "../../api/types";
import { useSession } from "../../app/session";
import { Button, ButtonLink, Callout, ConfirmModal, EmptyState, ErrorState, Field, Icon, KeyValue, Modal, PageHeader, Select, Skeleton, useToast } from "../../components";
import { useApi } from "../../hooks/useApi";
import { formatDateTime, shortFingerprint } from "../../lib/format";
import { HashText, PackStatePill, usePersonName } from "./ownerShared";
import "./packs.css";

const TEMPLATES = [{ value: "standard_registration", label: "Standard medicine registration (starter)" }];

export default function PacksPage() {
  const { workspace } = useSession();
  const ws = workspace?.id ?? "";
  const navigate = useNavigate();
  const toast = useToast();
  const name = usePersonName();
  const { data, error, loading, reload } = useApi(() => api.listPackVersions(ws), [ws], { enabled: Boolean(ws) });
  const versions = data?.items ?? [];
  const active = versions.find((v) => v.state === "active");
  const [from, setFrom] = useState<PackVersionSummary | null>(null);
  const [newOpen, setNewOpen] = useState(false);
  const [source, setSource] = useState<"version" | "template">("version");
  const [baseId, setBaseId] = useState("");
  const [template, setTemplate] = useState(TEMPLATES[0].value);
  const [createErr, setCreateErr] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const createDraft = async (body: { based_on_version_id?: string; template?: string }) => {
    const d = await api.createPackDraft(ws, body);
    toast.success(`Draft v${d.version} created`);
    navigate(`/owner/packs/${d.id}`);
  };

  const openNew = () => {
    setBaseId(active?.id ?? versions[0]?.id ?? "");
    setSource("version");
    setCreateErr(null);
    setNewOpen(true);
  };

  const byId = new Map(versions.map((v) => [v.id, v]));
  const COLS = "72px 116px 170px 170px minmax(0, 1fr) 176px";
  const sorted = [...versions].sort((a, b) => b.version - a.version);

  return (
    <div className="pk-page">
      <PageHeader
        title="Packs and versions"
        subtitle={<>The {workspace?.name ?? "country"} pack: case types, routes, steps, checks and settings. Every change is a new version, and a second person approves it.</>}
        actions={
          <Button variant="primary" icon="plus" onClick={openNew} disabled={!versions.length}>
            New draft
          </Button>
        }
      />

      <div className="card stats pk-stats">
        <div className="stat pk-active">
          <span className="stat-value">{loading && !data ? "…" : active ? `v${active.version}` : "None"}</span>
          <span className="stat-label">Active for new cases</span>
        </div>
        <div className="stat pk-draft">
          <span className="stat-value">{versions.filter((v) => v.state === "draft").length}</span>
          <span className="stat-label">Draft</span>
        </div>
        <div className="stat">
          <span className="stat-value">{versions.filter((v) => v.state === "simulated").length}</span>
          <span className="stat-label">Waiting for approval</span>
        </div>
        <div className="stat">
          <span className="stat-value">{versions.filter((v) => v.state === "approved").length}</span>
          <span className="stat-label">Approved, not yet active</span>
        </div>
      </div>

      <div className="pk-note">
        <Icon name="layers" size={18} />
        <span style={{ flex: 1, minWidth: 0 }}>A case keeps the pack version it started with. Activating a new version only affects cases opened afterwards.</span>
      </div>

      <section className="card pk-table" aria-label="Pack versions" data-tour="packs">
        {error ? (
          <div className="pk-empty">
            <ErrorState error={error} onRetry={reload} />
          </div>
        ) : (
          <div className="tbl" style={{ ["--tbl-cols" as string]: COLS }}>
            <div className="tbl-head" aria-hidden="true">
              <span>Version</span>
              <span>State</span>
              <span>Author</span>
              <span>Approved by</span>
              <span>Content hash</span>
              <span />
            </div>
            {!data || loading ? (
              Array.from({ length: 3 }, (_, i) => (
                <div key={i} className="tbl-row" style={{ height: 71 }}>
                  <Skeleton height={14} />
                </div>
              ))
            ) : sorted.length === 0 ? (
              <div className="pk-empty">
                <EmptyState title="No versions yet">Create the first draft from a template.</EmptyState>
              </div>
            ) : (
              sorted.map((r) => {
                const base = r.based_on_version_id ? byId.get(r.based_on_version_id) : undefined;
                const authored = name(r.created_by);
                const approver = r.approved_by ? name(r.approved_by) : "";
                return (
                  <div key={r.id} className="tbl-row hov">
                    <span className="pk-ver">
                      <Link to={`/owner/packs/${r.id}`} className="serif" aria-label={`Open version ${r.version}`}>
                        v{r.version}
                      </Link>
                      {base ? (
                        <Link to={`/owner/packs/${r.id}/diff`} className="sub nowrap" title={`Compare with v${base.version}`}>
                          from v{base.version}
                        </Link>
                      ) : null}
                    </span>
                    <span>
                      <PackStatePill state={r.state} size="sm" />
                    </span>
                    <span className="pk-who">
                      <span className="truncate name" title={authored}>{authored}</span>
                      <span className="truncate sub">{formatDateTime(r.created_at)}</span>
                    </span>
                    <span className="pk-who">
                      {r.approved_by ? (
                        <>
                          <span className="truncate name" title={approver}>{approver}</span>
                          <span className="truncate sub">{formatDateTime(r.approved_at)}</span>
                        </>
                      ) : (
                        <span className="sub">Not yet</span>
                      )}
                    </span>
                    <span title={r.content_hash}>
                      <span className="pk-hash">{shortFingerprint(r.content_hash, 10)}</span>
                    </span>
                    <span className="pk-acts">
                      <ButtonLink size="sm" variant="ghost" to={`/owner/packs/${r.id}`}>
                        {r.state === "draft" || r.state === "simulated" ? "Edit" : "View"}
                      </ButtonLink>
                      <Button size="sm" variant="ghost" onClick={() => setFrom(r)} aria-label={`${active && r.version < active.version ? "Roll back to" : "New draft from"} version ${r.version}`}>
                        {active && r.version < active.version ? "Roll back" : "New draft"}
                      </Button>
                    </span>
                  </div>
                );
              })
            )}
          </div>
        )}
      </section>

      <ConfirmModal
        open={Boolean(from)}
        onClose={() => setFrom(null)}
        title={from && active && from.version < active.version ? `Roll back to v${from.version}` : `New draft from v${from?.version ?? ""}`}
        confirmLabel="Create draft"
        summary={
          from ? (
            <div className="stack-sm">
              <KeyValue items={[{ label: "Copies", value: `v${from.version} (${from.state})` }, { label: "Content hash", value: <HashText hash={from.content_hash} chars={14} /> }]} />
              <p className="small">
                {active && from.version < active.version
                  ? `This does not change history. It makes a new draft with the content of v${from.version}. It must be simulated, approved by a second person and activated before new cases use it.`
                  : "The draft starts with the same content. Edit it, run a simulation, then ask a second person to approve it."}
              </p>
            </div>
          ) : null
        }
        onConfirm={async () => {
          if (from) await createDraft({ based_on_version_id: from.id });
        }}
      />

      <Modal
        open={newOpen}
        onClose={() => setNewOpen(false)}
        title="New draft"
        footer={
          <>
            <Button variant="ghost" onClick={() => setNewOpen(false)}>Cancel</Button>
            <Button
              variant="primary"
              loading={creating}
              disabled={source === "version" ? !baseId : !template}
              onClick={async () => {
                setCreating(true);
                setCreateErr(null);
                try {
                  await createDraft(source === "version" ? { based_on_version_id: baseId } : { template });
                  setNewOpen(false);
                } catch (e) {
                  setCreateErr(e instanceof ApiError ? e.message : "The draft could not be created.");
                } finally {
                  setCreating(false);
                }
              }}
            >
              Create draft
            </Button>
          </>
        }
      >
        <div className="stack">
          <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
            <legend className="pk-legend">Start from</legend>
            <div className="pk-radios">
              <label className="pk-radio"><input type="radio" name="src" checked={source === "version"} onChange={() => setSource("version")} /><span>An existing version<small>Copy its content, including an older one to roll back.</small></span></label>
              <label className="pk-radio"><input type="radio" name="src" checked={source === "template"} onChange={() => setSource("template")} /><span>A template<small>A starting point with the required steps in place.</small></span></label>
            </div>
          </fieldset>
          {source === "version" ? (
            <Field label="Version">
              {(id) => <Select id={id} value={baseId} onChange={(e) => setBaseId(e.target.value)} options={versions.map((v) => ({ value: v.id, label: `v${v.version} (${v.state})` }))} />}
            </Field>
          ) : (
            <Field label="Template">
              {(id) => <Select id={id} value={template} onChange={(e) => setTemplate(e.target.value)} options={TEMPLATES} />}
            </Field>
          )}
          {createErr ? <Callout tone="held" title="Not created">{createErr}</Callout> : null}
        </div>
      </Modal>
    </div>
  );
}
