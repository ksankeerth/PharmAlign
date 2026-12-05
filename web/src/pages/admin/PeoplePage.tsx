// People and roles: people, role grants with dates, delegations and conflict declarations.
import { useEffect, useState } from "react";
import { api } from "../../api";
import type { Person, RoleType, View } from "../../api/types";
import { Button, Callout, ConfirmModal, EmptyState, ErrorState, Field, FillFromJson, PageHeader, Pill, Select, Skeleton, Tabs, TextArea, TextInput, useToast } from "../../components";
import { useSession } from "../../app/session";
import { useApi } from "../../hooks/useApi";
import { pickFields, type FieldMap } from "../../lib/fillJson";
import { formatDate } from "../../lib/format";
import { ROLE_LABEL, humanize } from "../../lib/labels";
import { AddPersonDialog, VIEW_ROLE } from "./AddPersonDialog";
import "./admin.css";
import "./people.css";

const ROLES = Object.keys(ROLE_LABEL) as RoleType[];
const today = () => new Date().toISOString().slice(0, 10);

const GRANT_COLS = "minmax(0,1fr) 180px 180px 120px 100px 90px";
const DELEG_COLS = "minmax(0,1fr) minmax(0,1fr) 140px 210px 90px minmax(0,1.3fr)";
const CONFLICT_COLS = "minmax(0,1fr) minmax(0,1.2fr) minmax(0,1.6fr) 120px";
const initials = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("") || "?";

type Dialog = null | "add" | "grant" | "delegate" | "conflict";

export default function PeoplePage() {
  const { workspace } = useSession();
  // People, delegations and conflicts belong to the active workspace, so they reload after a switch.
  const wsId = workspace?.id ?? "";
  const people = useApi(() => api.listPeople({ limit: 200 }), [wsId]);
  const delegations = useApi(() => api.listDelegations({ limit: 200 }), [wsId]);
  const conflicts = useApi(() => api.listConflicts({ limit: 200 }), [wsId]);
  const toast = useToast();
  const [tab, setTab] = useState("people");
  const [dialog, setDialog] = useState<Dialog>(null);
  const [added, setAdded] = useState<Person | null>(null);
  const [addedView, setAddedView] = useState<View>("case_officer");
  const [revoke, setRevoke] = useState<{ person: Person; grantId: string; role: RoleType } | null>(null);
  const ps = people.data?.items ?? [];
  const name = (id: string | null | undefined) => ps.find((p) => p.id === id)?.display_name ?? (id ?? "Nobody");
  const now = today();
  const ds = delegations.data?.items ?? [];
  const cs = conflicts.data?.items ?? [];
  const grants = ps.flatMap((p) => p.grants);
  // The list may not have reloaded yet when the grant dialog opens for a new person.
  const grantPeople = added && !ps.some((p) => p.id === added.id) ? [...ps, added] : ps;

  if (people.error) return <ErrorState error={people.error} onRetry={people.reload} />;
  const loading = people.loading || !people.data;
  const activeDelegations = ds.filter((d) => d.valid_from <= now && d.valid_to >= now).length;
  const expired = grants.filter((g) => g.valid_to && g.valid_to < now).length;
  const stats: { label: string; value: string | number; note?: string; warn?: boolean }[] = [
    { label: "People", value: people.data ? ps.length : "–" },
    { label: "Role grants", value: people.data ? grants.length : "–", note: people.data ? `${expired} expired` : undefined },
    { label: "Active delegations", value: delegations.data ? activeDelegations : "–" },
    { label: cs.length === 1 ? "Declared conflict" : "Declared conflicts", value: conflicts.data ? cs.length : "–", note: "Each blocks assignment", warn: cs.length > 0 },
  ];
  const skeletons = (cls: string) => Array.from({ length: 4 }, (_, i) => <div key={i} className={`tbl-row ${cls}`}><Skeleton height={14} /></div>);
  return (
    <>
      <PageHeader
        title="People and roles"
        subtitle="Who holds which role, for how long, who covers for whom, and who declared a conflict. Every change is audited."
      />
      <div className="pp-page">
        <div className="pp-actions">
          <Button size="sm" icon="plus" onClick={() => setDialog("add")}>Add a person</Button>
          <Button size="sm" icon="plus" onClick={() => { setAdded(null); setDialog("grant"); }}>Grant a role</Button>
          <Button size="sm" icon="plus" onClick={() => setDialog("delegate")}>Delegate</Button>
          <Button size="sm" icon="plus" onClick={() => setDialog("conflict")}>Record a conflict</Button>
        </div>
        <div className="card stats" role="group" aria-label="People and roles in numbers">
          {stats.map((s) => (
            <div className="stat" key={s.label}>
              <span className="stat-value" style={s.warn ? { color: "var(--look-ink)" } : undefined}>{s.value}</span>
              <span className="stat-label">{s.label}</span>
              {s.note ? <span className="sub">{s.note}</span> : null}
            </div>
          ))}
        </div>

        <Tabs
          label="People and roles sections"
          value={tab}
          onChange={setTab}
          tabs={[{ id: "people", label: "People and grants", badge: grants.length }, { id: "delegations", label: "Delegations", badge: ds.length }, { id: "conflicts", label: "Conflicts", badge: cs.length }]}
        >
          {tab === "people" ? (
            <section className="card pp-card" aria-label="Role grants" data-tour="people">
              <div className="tbl" role="table" aria-label="Role grants" style={{ ["--tbl-cols" as string]: GRANT_COLS }}>
                <div className="tbl-head" role="row">
                  <span role="columnheader">Person</span>
                  <span role="columnheader">Role</span>
                  <span role="columnheader">Scope</span>
                  <span role="columnheader">From</span>
                  <span role="columnheader">State</span>
                  <span role="columnheader"><span className="visually-hidden">Actions</span></span>
                </div>
                {loading ? skeletons("pp-skel") : grants.length === 0 ? (
                  <div className="pp-pad"><EmptyState title="No grants" icon="users">Grant a role to a person to start.</EmptyState></div>
                ) : (
                  [...grants].sort((a, b) => name(a.person_id).localeCompare(name(b.person_id)) || a.valid_from.localeCompare(b.valid_from)).map((g) => {
                    const who = name(g.person_id);
                    const role = ROLE_LABEL[g.role] + (g.discipline ? ` · ${humanize(g.discipline)}` : "");
                    const scope = g.scope ?? "Everywhere";
                    return (
                      <div className="tbl-row hov" role="row" key={g.id}>
                        <span className="pp-who" role="cell">
                          <span className="ic pp-av" aria-hidden="true">{initials(who)}</span>
                          <span className="truncate pp-name" title={who}>{who}</span>
                        </span>
                        <span role="cell"><span className="truncate sub pp-line" title={role}>{role}</span></span>
                        <span role="cell"><span className="truncate sub pp-line" title={scope}>{scope}</span></span>
                        <span className="pp-cell" role="cell">
                          <span className="sub nowrap">{formatDate(g.valid_from)}</span>
                          <span className="sub nowrap pp-until">{g.valid_to ? `Until ${formatDate(g.valid_to)}` : "No end date"}</span>
                        </span>
                        <span role="cell">
                          {g.valid_to && g.valid_to < now ? <Pill tone="neutral" size="sm">Expired</Pill> : g.valid_from > now ? <Pill tone="look" size="sm">Starts later</Pill> : <Pill tone="pass" size="sm">Active</Pill>}
                        </span>
                        <span role="cell">
                          <Button size="sm" variant="ghost" aria-label={`Remove ${ROLE_LABEL[g.role]} from ${who}`} onClick={() => { const person = ps.find((p) => p.id === g.person_id); if (person) setRevoke({ person, grantId: g.id, role: g.role }); }}>Remove</Button>
                        </span>
                      </div>
                    );
                  })
                )}
              </div>
            </section>
          ) : null}

          {tab === "delegations" ? (
            <section className="card pp-card" aria-label="Delegations">
              <div className="tbl" role="table" aria-label="Delegations" style={{ ["--tbl-cols" as string]: DELEG_COLS }}>
                <div className="tbl-head" role="row">
                  <span role="columnheader">Covered person</span>
                  <span role="columnheader">Covers</span>
                  <span role="columnheader">Role</span>
                  <span role="columnheader">Period</span>
                  <span role="columnheader">State</span>
                  <span role="columnheader">Reason</span>
                </div>
                {delegations.loading || !delegations.data ? skeletons("pp-skel") : ds.length === 0 ? (
                  <div className="pp-pad"><EmptyState title="No delegations" icon="users">A delegation lets one person cover a role for another for a set period.</EmptyState></div>
                ) : (
                  ds.map((d) => (
                    <div className="tbl-row hov" role="row" key={d.id}>
                      <span role="cell"><span className="truncate pp-name" title={name(d.from_person_id)}>{name(d.from_person_id)}</span></span>
                      <span role="cell"><span className="truncate pp-name" title={name(d.to_person_id)}>{name(d.to_person_id)}</span></span>
                      <span role="cell"><span className="truncate sub pp-line" title={ROLE_LABEL[d.role]}>{ROLE_LABEL[d.role]}</span></span>
                      <span role="cell"><span className="sub nowrap">{formatDate(d.valid_from)} to {formatDate(d.valid_to)}</span></span>
                      <span role="cell">
                        {d.valid_to < now ? <Pill tone="neutral" size="sm">Ended</Pill> : d.valid_from > now ? <Pill tone="look" size="sm">Planned</Pill> : <Pill tone="pass" size="sm">Active</Pill>}
                      </span>
                      <span className="pp-cell" role="cell">
                        <span className="clamp2 sub pp-reason" title={d.reason}>{d.reason}</span>
                        <span className="truncate sub pp-until">Set by {name(d.created_by)}</span>
                      </span>
                    </div>
                  ))
                )}
              </div>
            </section>
          ) : null}

          {tab === "conflicts" ? (
            <div className="pp-stack">
              <Callout tone="neutral" title="A declared conflict blocks assignment">The person cannot be assigned the case or any case from that company, and cannot sign it. Declaring is always allowed and never needs approval.</Callout>
              <section className="card pp-card" aria-label="Conflict declarations">
                <div className="tbl" role="table" aria-label="Conflict declarations" style={{ ["--tbl-cols" as string]: CONFLICT_COLS }}>
                  <div className="tbl-head" role="row">
                    <span role="columnheader">Person</span>
                    <span role="columnheader">Concerns</span>
                    <span role="columnheader">Reason</span>
                    <span role="columnheader">Declared</span>
                  </div>
                  {conflicts.loading || !conflicts.data ? skeletons("pp-skel") : cs.length === 0 ? (
                    <div className="pp-pad"><EmptyState title="No conflicts declared" icon="shield" /></div>
                  ) : (
                    cs.map((c) => (
                      <div className="tbl-row hov" role="row" key={c.id}>
                        <span role="cell"><span className="truncate pp-name" title={name(c.person_id)}>{name(c.person_id)}</span></span>
                        <span role="cell" className="sub pp-line">{c.case_id ? <>Case <code>{c.case_id}</code></> : c.party_id ? <>Company <code>{c.party_id}</code> (synthetic)</> : "Not specified"}</span>
                        <span role="cell"><span className="clamp2 sub pp-reason" title={c.reason}>{c.reason}</span></span>
                        <span role="cell"><span className="sub nowrap">{formatDate(c.declared_at)}</span></span>
                      </div>
                    ))
                  )}
                </div>
              </section>
            </div>
          ) : null}
        </Tabs>
      </div>

      <AddPersonDialog
        open={dialog === "add"}
        onClose={() => setDialog((d) => (d === "add" ? null : d))}
        onCreated={(person, view) => {
          toast.success(`${person.display_name} added`);
          setAdded(person);
          setAddedView(view);
          setDialog("grant");
        }}
      />
      <GrantDialog
        open={dialog === "grant"}
        onClose={() => setDialog(null)}
        people={grantPeople}
        preset={added ? { person: added.id, role: VIEW_ROLE[addedView] } : undefined}
        onDone={() => toast.success("Role granted")}
      />
      <DelegateDialog open={dialog === "delegate"} onClose={() => setDialog(null)} people={ps} onDone={() => { setTab("delegations"); toast.success("Delegation created"); }} />
      <ConflictDialog open={dialog === "conflict"} onClose={() => setDialog(null)} people={ps} onDone={() => { setTab("conflicts"); toast.success("Conflict recorded"); }} />
      <ConfirmModal
        open={revoke !== null}
        onClose={() => setRevoke(null)}
        title="Remove a role grant"
        variant="danger"
        confirmLabel="Remove grant"
        summary={revoke ? <p className="small">Remove <strong>{ROLE_LABEL[revoke.role]}</strong> from <strong>{revoke.person.display_name}</strong>. The history stays in the audit log. You cannot remove your own Platform Admin grant.</p> : null}
        onConfirm={async () => { if (revoke) await api.deleteRoleGrant(revoke.grantId); }}
        onDone={() => toast.success("Grant removed")}
      />
    </>
  );
}

function personOptions(people: Person[]) {
  return [{ value: "", label: "Choose a person" }, ...people.map((p) => ({ value: p.id, label: p.display_name }))];
}
const roleOptions = ROLES.map((r) => ({ value: r, label: ROLE_LABEL[r] }));
// A grant file names the person by display name, because person ids are made by the server.
const GRANT_FIELDS: FieldMap = { display_name: "string", role: "string", discipline: "string", scope: "string", valid_from: "string", valid_to: "string" };

function GrantDialog({ open, onClose, people, preset, onDone }: { open: boolean; onClose: () => void; people: Person[]; preset?: { person: string; role: RoleType }; onDone: () => void }) {
  const [person, setPerson] = useState("");
  const [role, setRole] = useState<RoleType>("assessor");
  useEffect(() => {
    if (open && preset) {
      setPerson(preset.person);
      setRole(preset.role);
    }
  }, [open, preset?.person, preset?.role]);
  const [discipline, setDiscipline] = useState("");
  const [scope, setScope] = useState("");
  const [from, setFrom] = useState(today());
  const [to, setTo] = useState("");
  const fill = (item: unknown) => {
    const f = pickFields(item, GRANT_FIELDS);
    const who = people.find((p) => p.display_name === f.display_name);
    if (who) setPerson(who.id);
    if (typeof f.role === "string" && (ROLES as string[]).includes(f.role)) setRole(f.role as RoleType);
    setDiscipline(typeof f.discipline === "string" ? f.discipline : "");
    setScope(typeof f.scope === "string" ? f.scope : "");
    if (typeof f.valid_from === "string") setFrom(f.valid_from);
    setTo(typeof f.valid_to === "string" ? f.valid_to : "");
  };
  return (
    <ConfirmModal
      open={open}
      onClose={onClose}
      title="Grant a role"
      confirmLabel="Grant role"
      summary={
        <div className="stack-sm">
          <div>
            <FillFromJson pick={{ key: "grants" }} onFill={fill} />
          </div>
          <Field label="Person" required>{(id) => <Select id={id} value={person} onChange={(e) => setPerson(e.target.value)} options={personOptions(people)} />}</Field>
          <Field label="Role" required>{(id) => <Select id={id} value={role} onChange={(e) => setRole(e.target.value as RoleType)} options={roleOptions} />}</Field>
          <Field label="Discipline" hint="For assessors, such as quality or labelling.">{(id, d) => <TextInput id={id} aria-describedby={d} value={discipline} onChange={(e) => setDiscipline(e.target.value)} />}</Field>
          <Field label="Scope" hint="Optional. Blank for everywhere.">{(id, d) => <TextInput id={id} aria-describedby={d} value={scope} onChange={(e) => setScope(e.target.value)} />}</Field>
          <div className="adm-opts">
            <Field label="From" required>{(id) => <TextInput id={id} type="date" value={from} onChange={(e) => setFrom(e.target.value)} />}</Field>
            <Field label="Until" hint="Blank for no end date." error={to && from && to < from ? "The end date is before the start date." : undefined}>
              {(id, d) => <TextInput id={id} aria-describedby={d} type="date" min={from || undefined} value={to} onChange={(e) => setTo(e.target.value)} />}
            </Field>
          </div>
        </div>
      }
      onConfirm={async () => {
        await api.createRoleGrant({ person_id: person, role, discipline: discipline.trim() || null, scope: scope.trim() || null, valid_from: from, valid_to: to || null });
        onDone();
      }}
    />
  );
}

function DelegateDialog({ open, onClose, people, onDone }: { open: boolean; onClose: () => void; people: Person[]; onDone: () => void }) {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [role, setRole] = useState<RoleType>("case_manager");
  const [start, setStart] = useState(today());
  const [end, setEnd] = useState("");
  return (
    <ConfirmModal
      open={open}
      onClose={onClose}
      title="Delegate a role for a period"
      confirmLabel="Create delegation"
      requireReason
      summary={
        <div className="stack-sm">
          <Field label="Covered person" required>{(id) => <Select id={id} value={from} onChange={(e) => setFrom(e.target.value)} options={personOptions(people)} />}</Field>
          <Field label="Covered by" required>{(id) => <Select id={id} value={to} onChange={(e) => setTo(e.target.value)} options={personOptions(people)} />}</Field>
          <Field label="Role">{(id) => <Select id={id} value={role} onChange={(e) => setRole(e.target.value as RoleType)} options={roleOptions} />}</Field>
          <div className="adm-opts">
            <Field label="From" required>{(id) => <TextInput id={id} type="date" value={start} onChange={(e) => setStart(e.target.value)} />}</Field>
            <Field label="Until" required error={end && start && end < start ? "The end date is before the start date." : undefined}>
              {(id) => <TextInput id={id} type="date" min={start || undefined} value={end} onChange={(e) => setEnd(e.target.value)} />}
            </Field>
          </div>
        </div>
      }
      onConfirm={async (reason) => {
        await api.createDelegation({ from_person_id: from, to_person_id: to, role, valid_from: start, valid_to: end, reason });
        onDone();
      }}
    />
  );
}

function ConflictDialog({ open, onClose, people, onDone }: { open: boolean; onClose: () => void; people: Person[]; onDone: () => void }) {
  const [person, setPerson] = useState("");
  const [party, setParty] = useState("");
  const [caseId, setCaseId] = useState("");
  const [reason, setReason] = useState("");
  return (
    <ConfirmModal
      open={open}
      onClose={onClose}
      title="Record a conflict of interest"
      confirmLabel="Record conflict"
      summary={
        <div className="stack-sm">
          <Field label="Person" required>{(id) => <Select id={id} value={person} onChange={(e) => setPerson(e.target.value)} options={personOptions(people)} />}</Field>
          <Field label="Company id" hint="Use this or a case id.">{(id, d) => <TextInput id={id} aria-describedby={d} value={party} onChange={(e) => setParty(e.target.value)} placeholder="For example pt-harbor" />}</Field>
          <Field label="Case id">{(id) => <TextInput id={id} value={caseId} onChange={(e) => setCaseId(e.target.value)} placeholder="For example CASE-1042" />}</Field>
          <Field label="Reason" required>{(id) => <TextArea id={id} rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />}</Field>
        </div>
      }
      onConfirm={async () => {
        await api.declareConflict({ person_id: person, party_id: party.trim() || null, case_id: caseId.trim() || null, reason: reason.trim() });
        onDone();
      }}
    />
  );
}
