// Document reviews: versions waiting for a person to accept them into the library.
// A reviewer sees the quality report and its flags, then approves, approves with notes,
// asks for an update or rejects. Nobody reviews a version they added.
import { useState } from "react";
import { api, ApiError } from "../../api";
import type { Document, DocumentVersion, GuardResult, QualityReport } from "../../api/types";
import { useSession } from "../../app/session";
import { Button, Callout, Drawer, EmptyState, ErrorState, Field, GuardList, Icon, KeyValue, PageHeader, Panel, Pill, Skeleton, TextArea, useToast } from "../../components";
import { useApi } from "../../hooks/useApi";
import { formatBytes, formatDate, formatDateTime } from "../../lib/format";
import { humanize } from "../../lib/labels";
import { QualityPill, usePersonName } from "./ownerShared";
import "./reviews.css";
import { DECISION_DONE, DECISION_LABEL, needsNotes, REVIEW_STATUS_LABEL, type ReviewDecision, reviewReadiness } from "./reviewLogic";

interface Row {
  doc: Document;
  version: DocumentVersion;
  quality: QualityReport | null;
}

type ReviewStatus = DocumentVersion["review_status"];
type Tab = "waiting" | "update" | "accepted" | "rejected";
const TABS: { value: Tab; label: string; statuses: ReviewStatus[]; empty: string }[] = [
  { value: "waiting", label: "Waiting", statuses: ["unreviewed"], empty: "Every document version has been reviewed." },
  { value: "update", label: "Needs an update", statuses: ["needs_update"], empty: "No versions are waiting for a new file." },
  { value: "accepted", label: "Accepted", statuses: ["approved", "approved_with_notes"], empty: "Nothing has been accepted yet." },
  { value: "rejected", label: "Rejected", statuses: ["rejected"], empty: "Nothing has been rejected." },
];
const COLS = "minmax(0, 1fr) 190px 100px 170px 96px";

async function load(statuses: ReviewStatus[]): Promise<Row[]> {
  const lists = await Promise.all(statuses.map((s) => api.listDocuments({ review_status: s, limit: 200 })));
  const docs = lists.flatMap((l) => l.items).filter((d) => d.latest_version_id);
  return Promise.all(
    docs.map(async (doc) => {
      const [version, quality] = await Promise.all([api.getDocumentVersion(doc.latest_version_id!), api.getQualityReport(doc.latest_version_id!).catch(() => null)]);
      return { doc, version, quality };
    }),
  );
}

/** How many documents sit in each tab. A list call per status; no totals exist on the API. */
async function loadCounts(): Promise<Record<Tab, string>> {
  const out = {} as Record<Tab, string>;
  await Promise.all(
    TABS.map(async (t) => {
      const lists = await Promise.all(t.statuses.map((s) => api.listDocuments({ review_status: s, limit: 200 })));
      const n = lists.reduce((sum, l) => sum + l.items.filter((d) => d.latest_version_id).length, 0);
      out[t.value] = lists.some((l) => l.next_cursor) ? `${n}+` : String(n);
    }),
  );
  return out;
}

function QualityChip({ status }: { status: DocumentVersion["quality_status"] }) {
  if (status === "pass") return <Pill tone="pass" size="sm">Passed</Pill>;
  if (status === "attention") return <Pill tone="look" size="sm">Attention</Pill>;
  if (status === "fail") return <Pill tone="held" size="sm">Failed</Pill>;
  return <Pill tone="neutral" size="sm">Not checked</Pill>;
}

export default function DocumentReviewsPage() {
  const { me } = useSession();
  const name = usePersonName();
  const [tab, setTab] = useState<Tab>("waiting");
  const current = TABS.find((t) => t.value === tab)!;
  const { data, error, loading, reload } = useApi(() => load(current.statuses), [tab]);
  const counts = useApi(loadCounts, [], { live: false });
  const [openId, setOpenId] = useState<string | null>(null);
  const open = data?.find((r) => r.version.id === openId) ?? null;
  const failed = tab === "waiting" && data ? data.filter((r) => r.version.quality_status === "fail").length : 0;
  const mine = data ? data.filter((r) => r.version.added_by === me?.person_id).length : 0;
  return (
    <div className="rv-page">
      <PageHeader
        title="Document reviews"
        subtitle="A document enters this country's library only after a second person has read its quality report and accepted it."
        actions={
          <div className="seg rv-seg" role="group" aria-label="Show">
            {TABS.map((t) => (
              <button key={t.value} type="button" className={`seg-item${tab === t.value ? " on" : ""}`} aria-pressed={tab === t.value} onClick={() => { setTab(t.value); setOpenId(null); }}>
                {t.label}
                {counts.data ? <span className="seg-count">{counts.data[t.value]}</span> : null}
              </button>
            ))}
          </div>
        }
      />
      {failed > 0 ? (
        <div className="rv-note" role="note">
          <Icon name="alert-triangle" size={18} />
          <span><b>{failed === 1 ? "1 of the waiting documents failed the quality check." : `${failed} of the waiting documents failed the quality check.`}</b> Read the report before accepting; a garbled text can make an agent quote nonsense.</span>
        </div>
      ) : null}
      {error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : (
        <section className="card rv-list" data-tour="document-reviews" aria-label={`Document versions: ${current.label}`}>
          <div className="tbl" role="table" aria-label="Document versions" style={{ ["--tbl-cols" as string]: COLS }}>
            <div className="tbl-head" role="row">
              <span role="columnheader">Document</span>
              <span role="columnheader">Issuer</span>
              <span role="columnheader">Quality</span>
              <span role="columnheader">Flags</span>
              <span role="columnheader"><span className="rv-sr">Action</span></span>
            </div>
            {loading || !data ? (
              Array.from({ length: 5 }, (_, i) => (
                <div key={i} className="tbl-row" style={{ height: 69 }}><Skeleton height={14} /></div>
              ))
            ) : data.length === 0 ? (
              <div className="rv-empty"><EmptyState title="Nothing here">{current.empty}</EmptyState></div>
            ) : (
              data.map((r) => (
                <div
                  key={r.version.id}
                  role="row"
                  tabIndex={0}
                  className="tbl-row hov rv-row"
                  aria-selected={openId === r.version.id}
                  onClick={() => setOpenId(r.version.id)}
                  onKeyDown={(e) => {
                    if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
                      e.preventDefault();
                      setOpenId(r.version.id);
                    }
                  }}
                >
                  <span role="cell" className="rv-cell">
                    <span className="truncate rv-title" title={r.doc.title}>{r.doc.title}</span>
                    {/* TODO(api): reference code (B-08, C-512) — the opaque document id is shown until Document has one, see docs/implementation/BACKEND_GAPS.md */}
                    <span className="truncate rv-sub" title={`${r.doc.id} · ${humanize(r.doc.doc_type)}`}><span className="rv-code">{r.doc.id}</span> · {r.version.version_label ? `${r.version.version_label} · ` : ""}{humanize(r.doc.doc_type)}{tab === "accepted" ? ` · ${REVIEW_STATUS_LABEL[r.version.review_status]}` : ""}</span>
                  </span>
                  <span role="cell" className="rv-cell">
                    <span className="truncate rv-sub" title={r.doc.issuer}>{r.doc.issuer}</span>
                    <span className="truncate rv-sub" title={`Added by ${name(r.version.added_by)}, ${formatDateTime(r.version.added_at)}`}>Added by {name(r.version.added_by)}, {formatDate(r.version.added_at)}</span>
                  </span>
                  <span role="cell"><QualityChip status={r.version.quality_status} /></span>
                  <span role="cell" className="rv-flags">
                    <FlagSummary q={r.quality} />
                    {r.version.held ? <Pill tone="held" size="sm" title="Hidden text with an instruction was found. A person looks before approval.">Held</Pill> : null}
                  </span>
                  <span role="cell" className="rv-act">
                    <Button variant="ghost" size="sm" tabIndex={-1} aria-label={`Review ${r.doc.title}`} onClick={(e) => { e.stopPropagation(); setOpenId(r.version.id); }}>Review</Button>
                  </span>
                </div>
              ))
            )}
          </div>
        </section>
      )}
      <p className="rv-sub rv-foot">
        {mine > 0 ? `You added ${mine === 1 ? "1 of these" : `${mine} of these`}, so someone else has to accept ${mine === 1 ? "it" : "them"}. ` : ""}The person who added a document cannot also accept it.
      </p>
      <Drawer open={Boolean(open)} onClose={() => setOpenId(null)} title={open ? `${open.doc.id}: ${open.doc.title}` : ""} subtitle={open ? `Version ${open.version.version_label ?? open.version.id}` : undefined} width={620}>
        {open ? <ReviewForm row={open} onDone={() => { setOpenId(null); reload(); counts.reload(); }} /> : null}
      </Drawer>
    </div>
  );
}

function FlagSummary({ q }: { q: QualityReport | null }) {
  if (!q) return <span className="rv-sub">No report</span>;
  const flagged = q.checks.filter((c) => c.status !== "pass");
  if (!flagged.length) return <span className="rv-sub">None</span>;
  return (
    <span className="rv-sub" title={flagged.map((c) => humanize(c.key)).join(", ")}>
      {flagged.slice(0, 2).map((c) => humanize(c.key)).join(", ")}
      {flagged.length > 2 ? ` and ${flagged.length - 2} more` : ""}
    </span>
  );
}

function ReviewForm({ row, onDone }: { row: Row; onDone: () => void }) {
  const { me } = useSession();
  const name = usePersonName();
  const toast = useToast();
  const { doc, version, quality } = row;
  const [decision, setDecision] = useState<ReviewDecision>("approved");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<GuardResult[] | null>(null);
  const [fail, setFail] = useState<string | null>(null);
  const readiness = reviewReadiness(version, me?.person_id, decision, notes);
  const blocked = readiness.filter((g) => !g.passed);
  const official = quality?.checks.find((c) => c.key === "official_source");

  const submit = async () => {
    setBusy(true);
    setRefused(null);
    setFail(null);
    try {
      await api.reviewDocumentVersion(version.id, { decision, notes: notes.trim() || null });
      toast.success(`${doc.id} ${DECISION_DONE[decision]}`);
      onDone();
    } catch (e) {
      if (e instanceof ApiError && e.failed.length) setRefused(e.failed);
      else setFail(e instanceof Error ? e.message : "The review was not saved.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack">
      <KeyValue
        columns={2}
        items={[
          { label: "Issuer", value: doc.issuer },
          { label: "Jurisdiction", value: doc.jurisdiction },
          { label: "Shelf", value: doc.shelf === "shared" ? "Shared across countries" : "This country only" },
          { label: "File", value: <>{version.filename} <span className="muted small">({formatBytes(version.size_bytes)})</span></> },
          { label: "Published", value: formatDate(version.published_on) },
          { label: "Added", value: `${name(version.added_by)}, ${formatDateTime(version.added_at)}` },
          { label: "Source", value: doc.source_url ? <a href={doc.source_url} target="_blank" rel="noreferrer">Open the source</a> : "No link" },
          { label: "Sharing rights", value: humanize(doc.sharing_rights) },
        ]}
      />

      <Panel title="Quality report" actions={<><QualityPill status={quality?.status ?? version.quality_status} />{quality?.held || version.held ? <Pill tone="held">Held for a person</Pill> : null}</>}>
        {quality ? (
          <div className="stack-sm">
            <ul className="ow-order" aria-label="Quality checks">
              {quality.checks.map((c) => (
                <li key={c.key}>
                  <span style={{ width: 96 }}><QualityPill status={c.status} /></span>
                  <span className="ow-grow"><strong>{humanize(c.key)}</strong>{c.detail ? <div className="small muted">{c.detail}</div> : null}</span>
                </li>
              ))}
            </ul>
            {quality.flagged_pages.length ? (
              <div>
                <div className="ow-section">Flagged pages</div>
                <div className="ow-chips">
                  {quality.flagged_pages.map((f) => <Pill key={f.page} tone="look" size="sm" title={f.detail ?? undefined}>{`Page ${f.page}: ${humanize(f.reason)}`}</Pill>)}
                </div>
              </div>
            ) : null}
            {quality.expected_articles ? <p className="small muted" style={{ margin: 0 }}>Articles found: {quality.found_articles} of {quality.expected_articles}. Words lost: {quality.words_lost ?? 0}.</p> : null}
          </div>
        ) : (
          <p className="muted small">No quality report yet. Run a trial ingest from the library first.</p>
        )}
      </Panel>

      {official && official.status !== "pass" ? <Callout tone="look" title="Not an official copy">{official.detail} A person must accept it explicitly before it can be cited.</Callout> : null}

      <Panel title="Your decision">
        <div className="stack">
          <div className="ow-autonomy" role="radiogroup" aria-label="Decision">
            {(Object.keys(DECISION_LABEL) as ReviewDecision[]).map((d) => (
              <label className="ow-radio" key={d}>
                <input type="radio" name="decision" checked={decision === d} onChange={() => { setDecision(d); setRefused(null); }} />
                <span>{DECISION_LABEL[d]}<small>{needsNotes(d) ? "Notes required." : "No notes needed."}</small></span>
              </label>
            ))}
          </div>
          <Field label={needsNotes(decision) ? "Notes" : "Notes (optional)"} required={needsNotes(decision)} hint="Saved with your name in the audit log.">
            {(id, d) => <TextArea id={id} aria-describedby={d} rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />}
          </Field>
          <GuardList guards={readiness.map((g) => ({ ...g, check_id: null }))} title={blocked.length ? `${blocked.length} thing${blocked.length === 1 ? "" : "s"} to sort out` : "Ready to submit"} />
          {refused ? <GuardList guards={refused} title="The server refused this review" onlyFailed /> : null}
          {fail ? <Callout tone="held" title="Not saved">{fail}</Callout> : null}
          <div className="ow-actions">
            <Button variant="primary" loading={busy} disabled={!readiness.find((g) => g.guard === "notes_given")?.passed} onClick={submit}>{`Submit: ${DECISION_LABEL[decision].toLowerCase()}`}</Button>
          </div>
        </div>
      </Panel>
    </div>
  );
}
