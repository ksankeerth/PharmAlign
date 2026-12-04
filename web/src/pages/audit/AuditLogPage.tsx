// Audit log: the filtered, hash-chained record of every change. Read only.
// Filter by case, actor, action or object; open a row to see who acted with which
// role, what changed (before and after), the reason and the row hash.
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api, type AuditEvent } from "../../api";
import { Button, Callout, DiffView, Drawer, EmptyState, ErrorState, Icon, KeyValue, PageHeader, Pill, Skeleton } from "../../components";
import { useApi } from "../../hooks/useApi";
import { formatDateTime } from "../../lib/format";
import { jsonDiff } from "../../lib/jsonDiff";
import { humanize, ROLE_LABEL } from "../../lib/labels";
import { ACTOR_LABEL, type ActorType, usePeopleNames } from "./actors";
import "./auditlog.css";

const PAGE = 50;
const COLS = "120px 170px 200px minmax(0, 1fr) 110px 90px";
const NO_FILTERS = { caseId: "", actorId: "", action: "", objectId: "" };

function isObj(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

/** Before and after as a list of changed paths. A missing side is treated as empty. */
export function changesOf(before: unknown, after: unknown) {
  if ((before ?? null) === null && (after ?? null) === null) return [];
  const b = before ?? (isObj(after) ? {} : null);
  const a = after ?? (isObj(before) ? {} : null);
  return jsonDiff(b, a);
}

const roleLabel = (r: string | null | undefined) => (r ? ((ROLE_LABEL as Record<string, string>)[r] ?? humanize(r)) : "");

export default function AuditLogPage() {
  const [params, setParams] = useSearchParams();
  const { name } = usePeopleNames();
  const [filters, setFilters] = useState({ ...NO_FILTERS, caseId: params.get("case") ?? "" });
  const [objectDraft, setObjectDraft] = useState("");
  const [extra, setExtra] = useState<AuditEvent[]>([]);
  const [cursor, setCursor] = useState<string | null | undefined>(undefined);
  const [loadingMore, setLoadingMore] = useState(false);
  const [open, setOpen] = useState<AuditEvent | null>(null);

  // Unfiltered recent rows give the filter lists their options.
  const options = useApi(() => api.listAuditEvents({ limit: 200 }), []);
  const cases = useApi(() => api.listCases({ limit: 200 }), []);
  // Chain check: read only, run on open and again on request (not on every background change).
  const verify = useApi(() => api.verifyAuditLog(), [], { live: false });
  const query = useMemo(
    () => ({ limit: PAGE, ...(filters.caseId ? { case_id: filters.caseId } : {}), ...(filters.actorId ? { actor_id: filters.actorId } : {}), ...(filters.action ? { action: filters.action } : {}), ...(filters.objectId ? { object_id: filters.objectId } : {}) }),
    [filters],
  );
  const { data, error, reload } = useApi(() => api.listAuditEvents(query), [query]);

  useEffect(() => {
    setExtra([]);
    setCursor(undefined);
  }, [query]);

  // The object id applies shortly after typing stops, or at once on Enter.
  useEffect(() => {
    const v = objectDraft.trim();
    if (v === filters.objectId) return;
    const t = window.setTimeout(() => setFilters((f) => ({ ...f, objectId: v })), 400);
    return () => window.clearTimeout(t);
  }, [objectDraft, filters.objectId]);

  // Opened from the verification screen: show the named row.
  const rowParam = params.get("row");
  useEffect(() => {
    if (!rowParam || !options.data) return;
    const found = options.data.items.find((e) => e.id === rowParam);
    if (found) setOpen(found);
  }, [rowParam, options.data]);

  const rows = data ? [...data.items, ...extra] : undefined;
  const nextCursor = cursor === undefined ? (data?.next_cursor ?? null) : cursor;

  const loadMore = async () => {
    if (!nextCursor) return;
    setLoadingMore(true);
    try {
      const page = await api.listAuditEvents({ ...query, cursor: nextCursor });
      setExtra((e) => [...e, ...page.items]);
      setCursor(page.next_cursor ?? null);
    } finally {
      setLoadingMore(false);
    }
  };

  const actorOptions = useMemo(() => {
    const seen = new Map<string, string>();
    for (const e of options.data?.items ?? []) if (!seen.has(e.actor_id)) seen.set(e.actor_id, name(e.actor_type, e.actor_id));
    return [...seen].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label));
  }, [options.data, name]);
  // TODO(api): no endpoint lists the action values, so the Action filter offers the ones in the latest 200 rows — see docs/implementation/BACKEND_GAPS.md
  const actionOptions = useMemo(() => [...new Set((options.data?.items ?? []).map((e) => e.action))].sort().map((a) => ({ value: a, label: humanize(a) })), [options.data]);

  const filtered = Boolean(filters.caseId || filters.actorId || filters.action || filters.objectId || objectDraft);
  const clear = () => {
    setObjectDraft("");
    setFilters(NO_FILTERS);
  };
  const setF = (k: keyof typeof NO_FILTERS) => (e: React.ChangeEvent<HTMLSelectElement>) => setFilters((f) => ({ ...f, [k]: e.target.value }));

  const chain = verify.data;
  const verifying = verify.loading;

  return (
    <>
      <PageHeader
        title="Audit log"
        subtitle="Every change is written here once, in order, and linked to the row before it. You can read it; no one can change it."
        actions={
          <div className="al-verify" role="status" aria-live="polite">
            {verifying ? (
              <Pill tone="neutral">Verifying the chain…</Pill>
            ) : verify.error ? (
              <Pill tone="look">Could not verify the chain</Pill>
            ) : chain?.ok ? (
              <Pill tone="pass">Chain verified</Pill>
            ) : chain ? (
              <Pill tone="held">Chain broken{chain.first_bad_row ? ` at ${chain.first_bad_row}` : ""}</Pill>
            ) : null}
            <Button size="sm" variant="ghost" icon="shield" loading={verifying} onClick={verify.reload}>
              Verify again
            </Button>
          </div>
        }
      />

      <div className="al-page">
        <form className="al-filters" role="search" aria-label="Filter the audit log" onSubmit={(e) => { e.preventDefault(); setFilters((f) => ({ ...f, objectId: objectDraft.trim() })); }}>
          <label className="al-sel">
            <span className="sub">Case</span>
            <select value={filters.caseId} onChange={setF("caseId")}>
              <option value="">Any</option>
              {(cases.data?.items ?? []).map((c) => (
                <option key={c.id} value={c.id}>{c.id}</option>
              ))}
            </select>
            <Icon name="chevron-down" size={14} />
          </label>
          <label className="al-sel">
            <span className="sub">Actor</span>
            <select value={filters.actorId} onChange={setF("actorId")}>
              <option value="">Any</option>
              {actorOptions.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
            <Icon name="chevron-down" size={14} />
          </label>
          <label className="al-sel">
            <span className="sub">Action</span>
            <select value={filters.action} onChange={setF("action")}>
              <option value="">Any</option>
              {actionOptions.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
            <Icon name="chevron-down" size={14} />
          </label>
          <label className="search-field al-search">
            <Icon name="search" size={16} />
            <span className="visually-hidden">Object id</span>
            <input type="search" value={objectDraft} onChange={(e) => setObjectDraft(e.target.value)} placeholder="Exact object id, such as cr-1042-qual-07" />
          </label>
          {filtered ? (
            <Button size="sm" variant="ghost" onClick={clear}>
              Clear
            </Button>
          ) : null}
        </form>

        {rowParam && !open && options.data && !options.data.items.some((e) => e.id === rowParam) ? <Callout tone="look">Row {rowParam} is not among the latest 200 rows. Filter by its case or object to find it.</Callout> : null}

        {error ? (
          <div className="card al-pad">
            <ErrorState error={error} onRetry={reload} />
          </div>
        ) : (
          <section className="card al-card" aria-label="Audit events, newest first" data-tour="audit-log">
            <div className="tbl" role="table" aria-label="Audit events, newest first" style={{ ["--tbl-cols" as string]: COLS }}>
              <div className="tbl-head" role="row">
                <span role="columnheader">When</span>
                <span role="columnheader">Actor</span>
                <span role="columnheader">Action</span>
                <span role="columnheader">Object</span>
                <span role="columnheader">Case</span>
                <span role="columnheader">
                  <span className="visually-hidden">Details</span>
                </span>
              </div>
              {!rows ? (
                Array.from({ length: 6 }, (_, i) => (
                  <div key={i} className="tbl-row al-skel">
                    <Skeleton height={14} />
                  </div>
                ))
              ) : rows.length === 0 ? (
                <div className="al-empty">
                  <EmptyState title={filtered ? "No events match these filters" : "No events yet"}>{filtered ? "Clear a filter to see more." : "Changes appear here as they happen."}</EmptyState>
                </div>
              ) : (
                rows.map((r) => (
                  <div className={`tbl-row hov al-row${open?.id === r.id ? " is-open" : ""}`} role="row" key={r.id} onClick={() => setOpen(r)}>
                    <span role="cell" className="sub nowrap truncate" title={r.at}>
                      {formatDateTime(r.at)}
                    </span>
                    <span role="cell" className="al-cell">
                      <span className="truncate al-name" title={name(r.actor_type, r.actor_id)}>{name(r.actor_type, r.actor_id)}</span>
                      <span className="truncate sub">{roleLabel(r.role_used) || ACTOR_LABEL[r.actor_type as ActorType] || humanize(r.actor_type)}</span>
                    </span>
                    <span role="cell" className="al-cell">
                      <span className="truncate" title={r.action}>{humanize(r.action)}</span>
                    </span>
                    <span role="cell" className="al-cell">
                      <span className="truncate mono al-code" title={r.object_id}>{r.object_id}</span>
                      <span className="truncate sub">{humanize(r.object_type)}</span>
                    </span>
                    <span role="cell" className={`nowrap truncate${r.case_id ? " mono al-code" : " sub"}`}>
                      {r.case_id ?? "No case"}
                    </span>
                    <span role="cell" className="al-act">
                      <Button size="sm" variant="ghost" onClick={(e) => { e.stopPropagation(); setOpen(r); }} aria-label={`Details of ${humanize(r.action)}, row ${r.id}`}>
                        Details
                      </Button>
                    </span>
                  </div>
                ))
              )}
            </div>
            {nextCursor ? (
              <div className="al-more">
                <span className="sub">Newest first. More rows are available.</span>
                <Button size="sm" onClick={loadMore} loading={loadingMore}>
                  Load {PAGE} more
                </Button>
              </div>
            ) : null}
          </section>
        )}

        <EventDrawer event={open} onClose={() => { setOpen(null); if (rowParam) { params.delete("row"); setParams(params, { replace: true }); } }} name={name} />
      </div>
    </>
  );
}

function EventDrawer({ event, onClose, name }: { event: AuditEvent | null; onClose: () => void; name: (type: string, id: string) => string }) {
  const changes = event ? changesOf(event.before, event.after) : [];
  return (
    <Drawer open={Boolean(event)} onClose={onClose} title={event ? humanize(event.action) : ""} subtitle={event ? `Row ${event.id} · ${formatDateTime(event.at)}` : undefined} width={680}>
      {event ? (
        <div className="stack">
          <KeyValue
            columns={2}
            items={[
              { label: "Actor", value: <span>{name(event.actor_type, event.actor_id)} <span className="muted small">{ACTOR_LABEL[event.actor_type as ActorType] ?? event.actor_type}</span></span> },
              { label: "Account", value: event.account_id, mono: true },
              { label: "Role used", value: roleLabel(event.role_used) },
              { label: "Action", value: <code>{event.action}</code> },
              { label: "Object", value: <span>{humanize(event.object_type)} <code>{event.object_id}</code></span> },
              { label: "Case", value: event.case_id ? <code>{event.case_id}</code> : null },
            ]}
          />
          <div>
            <h3 style={{ margin: "0 0 var(--sp-2)", fontSize: "var(--fs-md)" }}>What changed</h3>
            <DiffView changes={changes} empty={<p className="muted small">This row records an action without a before and after.</p>} />
          </div>
          <KeyValue items={[{ label: "Reason", value: event.reason }]} />
          <div>
            <div className="muted small">Row hash</div>
            <div className="al-hash">{event.row_hash ?? "None"}</div>
            <p className="muted xsmall" style={{ margin: "var(--sp-1) 0 0" }}>
              Computed from this row and the row before it, so changing either breaks the chain.
            </p>
          </div>
        </div>
      ) : null}
    </Drawer>
  );
}
