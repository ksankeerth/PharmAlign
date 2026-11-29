// Document library: every public document, filtered by shelf, slot, review status,
// legal status and due-for-check, with clear flags.
import { useMemo, useState } from "react";
import { Link, useNavigate, useOutletContext } from "react-router-dom";
import { api } from "../../api";
import { toProblem } from "../../api/errors";
import type { Adoption, Document, LegalStatus, Slot } from "../../api/types";
import { Button, Callout, EmptyState, ErrorState, Field, FillFromJson, Icon, Modal, PageHeader, PrototypeNotice, Select, Skeleton, TextInput, Checkbox, useToast } from "../../components";
import { useSession } from "../../app/session";
import { useApi, useMutation } from "../../hooks/useApi";
import { formatDate } from "../../lib/format";
import { humanize } from "../../lib/labels";
import { pickFields, type FieldMap } from "../../lib/fillJson";
import { DOC_TYPE_LABEL, LEGAL_LABEL, LegalPill, REVIEW_LABEL, ReviewPill } from "./shared";
import { actsAs } from "../../lib/roles";
import { documentCategory, LibraryOverview } from "./LibraryOverview";
import type { TourAnchors } from "../../app/WorkspaceTour";
import "./library.css";

const REVIEW_STATUSES = ["unreviewed", "approved", "approved_with_notes", "rejected", "needs_update"] as const;
const PAGE = 40;

const SHELVES = ["shared", "country"] as const;
const UPDATE_PATTERNS = ["fixed", "versioned", "periodic", "living", "point_in_time", "draft"] as const;
const SHARING = ["yes", "no", "unknown"] as const;

const FIELDS: FieldMap = {
  title: "string",
  title_local: "string",
  issuer: "string",
  jurisdiction: "string",
  shelf: "string",
  doc_type: "string",
  language: "string",
  source_url: "string",
  watch_url: "string",
  update_pattern: "string",
  sharing_rights: "string",
  slot_id: "string",
};

const EMPTY_FORM = {
  title: "",
  title_local: "",
  issuer: "",
  jurisdiction: "",
  shelf: "country",
  doc_type: "",
  language: "en",
  source_url: "",
  watch_url: "",
  update_pattern: "fixed",
  sharing_rights: "unknown",
  slot_id: "",
};
type Form = typeof EMPTY_FORM;

/** Keeps a value only if the list allows it, so a file with an unknown choice leaves the default. */
function oneOf(value: unknown, allowed: readonly string[]): string | undefined {
  return typeof value === "string" && allowed.includes(value) ? value : undefined;
}

function RegisterDocumentModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const nav = useNavigate();
  const toast = useToast();
  const { workspace } = useSession();
  const ws = workspace?.id ?? "";
  const slots = useApi(() => api.listSlots(ws, { limit: 200 }).then((r) => r.items), [ws], { enabled: open && Boolean(ws) });
  const [form, setForm] = useState<Form>(EMPTY_FORM);
  const create = useMutation((body: Parameters<typeof api.createDocument>[0]) => api.createDocument(body));
  const set = (k: keyof Form) => (v: string) => setForm((f) => ({ ...f, [k]: v }));

  const close = () => {
    setForm(EMPTY_FORM);
    create.reset();
    onClose();
  };
  const fill = (value: unknown) => {
    const got = pickFields(value, FIELDS) as Partial<Form>;
    setForm({
      ...EMPTY_FORM,
      ...got,
      shelf: oneOf(got.shelf, SHELVES) ?? EMPTY_FORM.shelf,
      update_pattern: oneOf(got.update_pattern, UPDATE_PATTERNS) ?? EMPTY_FORM.update_pattern,
      sharing_rights: oneOf(got.sharing_rights, SHARING) ?? EMPTY_FORM.sharing_rights,
    });
    create.reset();
  };

  const docType = form.doc_type.trim();
  const language = form.language.trim();
  const typeOk = /^[a-z][a-z0-9_-]{0,63}$/.test(docType);
  const languageOk = /^[a-z]{2}(-[A-Z]{2})?$/.test(language);
  const canCreate = form.title.trim() !== "" && form.issuer.trim() !== "" && form.jurisdiction.trim() !== "" && typeOk && languageOk;
  const optional = (v: string) => v.trim() || null;

  const submit = async () => {
    try {
      const doc = await create.run({
        title: form.title.trim(),
        title_local: optional(form.title_local),
        issuer: form.issuer.trim(),
        jurisdiction: form.jurisdiction.trim(),
        shelf: form.shelf as (typeof SHELVES)[number],
        doc_type: docType,
        language,
        source_url: optional(form.source_url),
        watch_url: optional(form.watch_url),
        update_pattern: form.update_pattern as (typeof UPDATE_PATTERNS)[number],
        sharing_rights: form.sharing_rights as (typeof SHARING)[number],
        slot_id: optional(form.slot_id),
      });
      toast.success(`Document ${doc.id} registered. Add its first version on the next page.`);
      close();
      nav(`/admin/library/${doc.id}`);
    } catch {
      /* shown in the dialog */
    }
  };

  const slotOptions = [{ value: "", label: "None" }, ...(slots.data ?? []).map((s) => ({ value: s.id, label: s.label }))];
  if (form.slot_id && !slotOptions.some((o) => o.value === form.slot_id)) slotOptions.push({ value: form.slot_id, label: form.slot_id });
  const problem = create.error ? toProblem(create.error) : null;

  return (
    <Modal
      open={open}
      onClose={close}
      busy={create.pending}
      size="lg"
      title="Register a document"
      footer={
        <>
          <Button variant="ghost" onClick={close} disabled={create.pending}>Cancel</Button>
          <Button variant="primary" icon="plus" loading={create.pending} disabled={!canCreate} onClick={() => void submit()}>
            Register document
          </Button>
        </>
      }
    >
      <div className="stack">
        <div className="row">
          <FillFromJson onFill={fill} />
          <span className="xsmall muted">Fills this form from a file. Check the values before you register.</span>
        </div>
        <div className="adm-opts">
          <div className="span-2">
            <Field label="Title" required>{(id) => <TextInput id={id} value={form.title} onChange={(e) => set("title")(e.target.value)} />}</Field>
          </div>
          <div className="span-2">
            <Field label="Title in the local language" hint="Optional.">{(id, d) => <TextInput id={id} aria-describedby={d} value={form.title_local} onChange={(e) => set("title_local")(e.target.value)} />}</Field>
          </div>
          <Field label="Issuer" required>{(id) => <TextInput id={id} value={form.issuer} onChange={(e) => set("issuer")(e.target.value)} />}</Field>
          <Field label="Jurisdiction" required>{(id) => <TextInput id={id} value={form.jurisdiction} onChange={(e) => set("jurisdiction")(e.target.value)} />}</Field>
          <Field
            label="Shelf"
            hint={form.shelf === "country" ? `Only ${workspace?.name ?? "this country"} sees it.` : "Every country sees it."}
          >
            {(id, d) => (
              <Select id={id} aria-describedby={d} value={form.shelf} onChange={(e) => set("shelf")(e.target.value)} options={[{ value: "country", label: "Country" }, { value: "shared", label: "Shared" }]} />
            )}
          </Field>
          <Field label="Type" required hint="One lowercase word, such as law or guideline." error={docType && !typeOk ? "Use lowercase letters, digits, dashes or underscores, starting with a letter." : undefined}>
            {(id, d) => <TextInput id={id} aria-describedby={d} value={form.doc_type} onChange={(e) => set("doc_type")(e.target.value)} placeholder="law" />}
          </Field>
          <Field label="Language" required hint="A two-letter code, such as en." error={language && !languageOk ? "Use a code like en or pt-BR." : undefined}>
            {(id, d) => <TextInput id={id} aria-describedby={d} value={form.language} onChange={(e) => set("language")(e.target.value)} />}
          </Field>
          <Field label="Update pattern" hint="How often the text changes. It sets when the next check is due.">
            {(id, d) => (
              <Select id={id} aria-describedby={d} value={form.update_pattern} onChange={(e) => set("update_pattern")(e.target.value)} options={UPDATE_PATTERNS.map((p) => ({ value: p, label: humanize(p) }))} />
            )}
          </Field>
          <div className="span-2">
            <Field label="Source URL" hint="The official page or file. Optional.">{(id, d) => <TextInput id={id} aria-describedby={d} value={form.source_url} onChange={(e) => set("source_url")(e.target.value)} inputMode="url" placeholder="https://" />}</Field>
          </div>
          <div className="span-2">
            <Field label="Watch page" hint="The page to check for changes. Optional.">{(id, d) => <TextInput id={id} aria-describedby={d} value={form.watch_url} onChange={(e) => set("watch_url")(e.target.value)} inputMode="url" placeholder="https://" />}</Field>
          </div>
          <Field label="Sharing rights" hint="Whether the publisher allows redistribution.">
            {(id, d) => (
              <Select id={id} aria-describedby={d} value={form.sharing_rights} onChange={(e) => set("sharing_rights")(e.target.value)} options={SHARING.map((r) => ({ value: r, label: humanize(r) }))} />
            )}
          </Field>
          <Field label="Slot" hint="The required slot this document is meant to fill. Optional.">
            {(id, d) => <Select id={id} aria-describedby={d} value={form.slot_id} onChange={(e) => set("slot_id")(e.target.value)} options={slotOptions} />}
          </Field>
        </div>
        {problem ? (
          <Callout tone="held" title={problem.title}>
            {problem.detail}
          </Callout>
        ) : null}
      </div>
    </Modal>
  );
}

interface Row {
  doc: Document;
  review: string;
  legal: LegalStatus | null;
  slot: Slot | null;
  due: boolean;
  flags: { key: string; label: string; tone: "held" | "look" | "neutral"; title: string }[];
}

async function loadAll(workspaceId: string): Promise<Row[]> {
  const pages = async (q: Parameters<typeof api.listDocuments>[0]) => {
    const out: Document[] = [];
    let cursor: string | undefined;
    do {
      const r = await api.listDocuments({ ...q, limit: 200, cursor });
      out.push(...r.items);
      cursor = r.next_cursor ?? undefined;
    } while (cursor);
    return out;
  };
  const [all, due, adoptions, slots, ...byReview] = await Promise.all([
    pages({}),
    pages({ due_for_check: true }),
    api.listAdoptions(workspaceId, { limit: 200 }).then(async (r) => {
      const items: Adoption[] = [...r.items];
      let cursor = r.next_cursor;
      while (cursor) {
        const n = await api.listAdoptions(workspaceId, { limit: 200, cursor });
        items.push(...n.items);
        cursor = n.next_cursor;
      }
      return items;
    }),
    api.listSlots(workspaceId, { limit: 200 }).then((r) => r.items).catch(() => [] as Slot[]),
    ...REVIEW_STATUSES.map((s) => pages({ review_status: s })),
  ]);
  const review = new Map<string, string>();
  byReview.forEach((docs, i) => docs.forEach((d) => review.set(d.id, REVIEW_STATUSES[i])));
  const dueIds = new Set(due.map((d) => d.id));
  const legal = new Map(adoptions.map((a) => [a.document_version_id, a.legal_status]));
  const slotOf = new Map(slots.filter((s) => s.document_id).map((s) => [s.document_id as string, s]));
  return all.map((doc) => {
    const l = legal.get(doc.latest_version_id ?? "") ?? null;
    const slot = slotOf.get(doc.id) ?? null;
    const flags: Row["flags"] = [];
    if (slot?.status === "replace") flags.push({ key: "nonofficial", label: "Unofficial copy", tone: "look", title: slot.notes ?? "Replace with the official text." });
    if (slot?.status === "bad_copy") flags.push({ key: "badcopy", label: "Bad copy", tone: "held", title: slot.notes ?? "The copy is unusable." });
    if (l === "superseded") flags.push({ key: "superseded", label: "Superseded", tone: "held", title: "Replaced by a newer text. Cannot back a requirement." });
    if (l === "review_needed") flags.push({ key: "review", label: "Status under review", tone: "look", title: "Legal status needs a decision." });
    if (doc.sharing_rights === "unknown") flags.push({ key: "rights", label: "Rights unknown", tone: "neutral", title: "Sharing rights have not been checked." });
    if (doc.sharing_rights === "no") flags.push({ key: "norights", label: "Not shareable", tone: "look", title: "The publisher does not allow redistribution." });
    if (!doc.source_url) flags.push({ key: "nosource", label: "No source link", tone: "look", title: "No source URL is recorded." });
    return { doc, review: review.get(doc.id) ?? "unreviewed", legal: l, slot, due: dueIds.has(doc.id), flags };
  });
}

function SourceLine({ r, admin }: { r: Row; admin: boolean }) {
  const base = `${r.doc.issuer} · ${DOC_TYPE_LABEL(r.doc.doc_type)} · ${r.doc.language.toUpperCase()}`;
  // TODO(api): a one-line description per document (e.g. "Medical products, the pharmacy profession…") and "Replaced on <date>" — see docs/implementation/BACKEND_GAPS.md
  const flags = admin ? r.flags.filter((f) => f.tone !== "neutral") : [];
  if (!flags.length) return <span className="truncate" title={base}>{base}</span>;
  const title = flags.map((f) => `${f.label}: ${f.title}`).join(" ");
  return (
    <span className="truncate" title={`${base}. ${title}`}>
      {base} ·{" "}
      {flags.map((f, i) => (
        <span key={f.key} className={f.tone === "held" ? "lib-flag-held" : "lib-flag-look"}>{i ? ", " : ""}{f.label}</span>
      ))}
    </span>
  );
}

export default function LibraryPage() {
  const tourAnchors = useOutletContext<TourAnchors>();
  const { workspace, view } = useSession();
  const canManage = actsAs(view, "platform_admin");
  const wsId = workspace?.id ?? "ws-ae";
  const { data, error, loading, reload } = useApi(() => loadAll(wsId), [wsId]);
  const [q, setQ] = useState("");
  const [category, setCategory] = useState("");
  const [shelf, setShelf] = useState("");
  const [slot, setSlot] = useState("");
  const [review, setReview] = useState("");
  const [legal, setLegal] = useState("");
  const [due, setDue] = useState(false);
  const [flaggedOnly, setFlaggedOnly] = useState(false);
  const [page, setPage] = useState(0);
  const [registerOpen, setRegisterOpen] = useState(false);

  const slots = useMemo(() => {
    const m = new Map<string, Slot>();
    data?.forEach((r) => r.slot && m.set(r.slot.id, r.slot));
    return [...m.values()];
  }, [data]);

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    return (data ?? []).filter(
      (r) =>
        (!term || r.doc.id.toLowerCase().includes(term) || r.doc.title.toLowerCase().includes(term) || r.doc.issuer.toLowerCase().includes(term)) &&
        (!category || documentCategory(r.doc.doc_type) === category) &&
        (!shelf || r.doc.shelf === shelf) &&
        (!slot || (slot === "any" ? r.slot !== null : r.slot?.id === slot)) &&
        (!review || r.review === review) &&
        (!legal || (legal === "none" ? r.legal === null : r.legal === legal)) &&
        (!due || r.due) &&
        (!flaggedOnly || r.flags.some((f) => f.tone !== "neutral")),
    );
  }, [data, q, category, shelf, slot, review, legal, due, flaggedOnly]);

  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const cur = Math.min(page, pages - 1);
  const shown = rows.slice(cur * PAGE, cur * PAGE + PAGE);
  const moreActive = Boolean(shelf || slot || review || due || flaggedOnly);
  const filtered = Boolean(q || category || legal || moreActive);
  const clear = () => {
    setQ("");
    setCategory("");
    setShelf("");
    setSlot("");
    setReview("");
    setLegal("");
    setDue(false);
    setFlaggedOnly(false);
    setPage(0);
  };
  const upd = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setPage(0);
  };

  const all = data ?? [];
  const country = workspace?.name ?? "the active country";
  // Officers read where a document comes from; the admin manages shelf, review and checks.
  const cols = canManage ? "minmax(0, 1fr) 84px 110px 140px 150px 130px 20px" : "minmax(0, 1fr) 84px 160px 140px 20px";
  const count = (n: number) => (data ? n : "…");

  return (
    <div className="lib-page">
      <PageHeader
        title={canManage ? "Document library" : "What the agents know"}
        subtitle={
          canManage
            ? "The public laws and guidance the agents rely on. Company application files are never stored here."
            : "Every AI finding quotes a passage from these public documents, word for word, with its legal status. Company files are never stored here."
        }
        actions={
          canManage ? (
            <Button variant="primary" icon="plus" onClick={() => setRegisterOpen(true)}>
              Register a document
            </Button>
          ) : undefined
        }
      />
      <RegisterDocumentModal open={registerOpen} onClose={() => setRegisterOpen(false)} />
      <LibraryOverview items={data ?? null} category={category} onCategory={upd(setCategory)} categoryAnchor={tourAnchors.category} country={country} />
      {/* TODO(api): "Recently used by agents" (last cited documents) has no endpoint, so the list is left out — see docs/implementation/BACKEND_GAPS.md */}

      {canManage ? (
        <details className="lib-upkeep">
          <summary>Library upkeep: reviews, checks and rights</summary>
          <div className="card stats">
            <div className="stat"><span className="stat-value" style={{ color: "var(--look-ink)" }}>{count(all.filter((r) => r.review === "unreviewed").length)}</span><span className="stat-label">Awaiting review. Agents never see these.</span></div>
            <div className="stat"><span className="stat-value">{count(all.filter((r) => r.due).length)}</span><span className="stat-label">Due for a check</span></div>
            <div className="stat"><span className="stat-value" style={{ color: "var(--held)" }}>{count(all.filter((r) => r.flags.some((f) => f.key === "nonofficial" || f.key === "badcopy" || f.key === "superseded")).length)}</span><span className="stat-label">Need replacing: unofficial, bad copy or superseded</span></div>
            <div className="stat"><span className="stat-value">{count(all.filter((r) => r.doc.sharing_rights === "unknown").length)}</span><span className="stat-label">Rights unknown</span></div>
          </div>
        </details>
      ) : null}
      <PrototypeNotice />

      <div className="lib-head" role="search" aria-label="Filter documents">
        <h2>{data ? `${rows.length} of ${all.length} documents` : "Documents"}</h2>
        <div className="lib-tools">
          <label className="search-field">
            <Icon name="search" size={16} />
            <input type="search" aria-label="Search documents" value={q} onChange={(e) => upd(setQ)(e.target.value)} placeholder="Title, id or issuer" />
          </label>
          <Select
            ref={tourAnchors.status}
            aria-label="Legal status"
            value={legal}
            onChange={(e) => upd(setLegal)(e.target.value)}
            options={[{ value: "", label: "Any legal status" }, ...(Object.keys(LEGAL_LABEL) as LegalStatus[]).map((s) => ({ value: s, label: LEGAL_LABEL[s] })), { value: "none", label: "Not adopted" }]}
          />
        </div>
      </div>
      <details className="lib-more" open={moreActive || undefined}>
        <summary>More filters{filtered ? " (some on)" : ""}</summary>
        <div className="lib-more-body">
          <Field label="Shelf">
            {(id) => <Select id={id} value={shelf} onChange={(e) => upd(setShelf)(e.target.value)} options={[{ value: "", label: "All shelves" }, { value: "shared", label: "Shared" }, { value: "country", label: "This country" }]} />}
          </Field>
          <Field label="Slot">
            {(id) => <Select id={id} value={slot} onChange={(e) => upd(setSlot)(e.target.value)} options={[{ value: "", label: "Any" }, { value: "any", label: "Fills a slot" }, ...slots.map((s) => ({ value: s.id, label: s.label }))]} />}
          </Field>
          <Field label="Review status">
            {(id) => <Select id={id} value={review} onChange={(e) => upd(setReview)(e.target.value)} options={[{ value: "", label: "Any" }, ...REVIEW_STATUSES.map((s) => ({ value: s, label: REVIEW_LABEL[s] }))]} />}
          </Field>
          <div className="lib-checks">
            <Checkbox checked={due} onChange={(e) => upd(setDue)(e.target.checked)} label="Due for a check" />
            <Checkbox checked={flaggedOnly} onChange={(e) => upd(setFlaggedOnly)(e.target.checked)} label="Needs action" />
            {filtered ? (
              <Button variant="ghost" size="sm" icon="x" onClick={clear}>
                Clear filters
              </Button>
            ) : null}
          </div>
        </div>
      </details>

      {error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : (
        <section className="card" aria-label="Documents">
          <div className="tbl" style={{ ["--tbl-cols" as string]: cols }}>
            <div className="tbl-head" aria-hidden="true">
              <span>Document</span>
              <span>Id</span>
              {canManage ? <span>Shelf</span> : <span>From</span>}
              <span>Legal status</span>
              {canManage ? <span>Review</span> : null}
              {canManage ? <span>Next check</span> : null}
              <span />
            </div>
            {loading || !data ? (
              Array.from({ length: 6 }, (_, i) => (
                <div key={i} className="tbl-row" style={{ height: 69 }}>
                  <Skeleton height={14} />
                </div>
              ))
            ) : shown.length === 0 ? (
              <div className="lib-empty">
                <EmptyState title="No documents match" action={<Button onClick={clear}>Clear filters</Button>}>Change or clear a filter.</EmptyState>
              </div>
            ) : (
              shown.map((r) => (
                <Link key={r.doc.id} to={`/admin/library/${r.doc.id}`} className="tbl-row">
                  <span className="lib-name">
                    <span className="truncate" title={r.doc.title}>{r.doc.title}</span>
                    <SourceLine r={r} admin={canManage} />
                  </span>
                  {/* TODO(api): reference code (A-01, I-04) — the opaque document id is shown until Document has one */}
                  <span className="lib-code" title={r.doc.id}>{r.doc.id}</span>
                  {canManage ? (
                    <span className="lib-sub">{r.doc.shelf === "shared" ? "Shared" : "This country"}</span>
                  ) : (
                    <span className="lib-sub truncate" title={r.doc.jurisdiction}>{r.doc.jurisdiction}</span>
                  )}
                  <span><LegalPill status={r.legal} /></span>
                  {canManage ? <span><ReviewPill status={r.review} /></span> : null}
                  {canManage ? (
                    // TODO(api): "Updated" date of the latest version is not on the list row — the next check date is shown instead
                    <span className="lib-sub nowrap truncate">{r.doc.next_check_on ? `${formatDate(r.doc.next_check_on)}${r.due ? " (due)" : ""}` : "Not scheduled"}</span>
                  ) : null}
                  <Icon name="chevron-right" size={16} />
                </Link>
              ))
            )}
          </div>
          {rows.length > PAGE ? (
            <div className="lib-pager">
              <span>Page {cur + 1} of {pages}</span>
              <Button size="sm" icon="chevron-left" disabled={cur === 0} onClick={() => setPage(cur - 1)} aria-label="Previous page" />
              <Button size="sm" icon="chevron-right" disabled={cur >= pages - 1} onClick={() => setPage(cur + 1)} aria-label="Next page" />
            </div>
          ) : null}
        </section>
      )}
      <p className="lib-note">Legal status is the decision for {country}. Each country decides for itself.</p>
    </div>
  );
}
