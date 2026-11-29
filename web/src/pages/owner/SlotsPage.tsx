// Required slots: the kinds of document this country needs (medicines law, fee schedule,
// stability guideline ...) and whether each is filled. A slot marked missing becomes a
// gap candidate for review.
import { useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../../api";
import { toProblem } from "../../api/errors";
import type { Document, Slot } from "../../api/types";
import { useSession } from "../../app/session";
import {
  Button,
  Callout,
  EmptyState,
  ErrorState,
  Field,
  Modal,
  PageHeader,
  Pill,
  Select,
  Skeleton,
  TextArea,
  useToast,
  type Tone,
} from "../../components";
import type { IconName } from "../../components";
import { useApi, useMutation } from "../../hooks/useApi";
import { loadAll } from "./ownerShared";
import "./slots.css";
import { actsAs } from "../../lib/roles";

const STATUS: Record<
  Slot["status"],
  { label: string; tone: Tone; icon: IconName; hint: string }
> = {
  filled: {
    label: "Filled",
    tone: "pass",
    icon: "check",
    hint: "A document is linked and accepted.",
  },
  replace: {
    label: "Replace",
    tone: "look",
    icon: "refresh",
    hint: "A copy is linked but a better one should replace it.",
  },
  bad_copy: {
    label: "Bad copy",
    tone: "look",
    icon: "alert-triangle",
    hint: "The linked copy is damaged or unreadable.",
  },
  missing: {
    label: "Missing",
    tone: "held",
    icon: "alert-octagon",
    hint: "No document. A gap candidate is raised.",
  },
};

/** Documents whose latest version a Process Owner has approved. Only these can fill a slot. */
async function loadApproved(): Promise<Document[]> {
  const [approved, withNotes] = await Promise.all(
    (["approved", "approved_with_notes"] as const).map((review_status) =>
      loadAll((cursor) =>
        api.listDocuments({ review_status, cursor, limit: 200 }),
      ),
    ),
  );
  return [...approved, ...withNotes].sort((a, b) =>
    a.title.localeCompare(b.title),
  );
}

function LinkDocumentModal({
  slot,
  onClose,
  onDone,
}: {
  slot: Slot;
  onClose: () => void;
  onDone: () => void;
}) {
  const toast = useToast();
  const approved = useApi(loadApproved, []);
  const [documentId, setDocumentId] = useState(slot.document_id ?? "");
  const [notes, setNotes] = useState("");
  const link = useMutation((body: Parameters<typeof api.updateSlot>[1]) =>
    api.updateSlot(slot.id, body),
  );
  const options = (approved.data ?? []).map((d) => ({
    value: d.id,
    label: `${d.id}: ${d.title}`,
  }));
  const changing = slot.status !== "missing";
  const problem = link.error ? toProblem(link.error) : null;

  const submit = async () => {
    try {
      // The slot holds the document, and the document's latest approved version is what checks cite.
      await link.run({
        status: "filled",
        document_id: documentId,
        notes: notes.trim() || null,
      });
      toast.success(`${slot.label} now holds ${documentId}.`);
      onDone();
      onClose();
    } catch {
      /* shown in the dialog */
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      busy={link.pending}
      title={
        changing
          ? `Change the document for ${slot.label}`
          : `Link a document to ${slot.label}`
      }
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={link.pending}>
            Cancel
          </Button>
          <Button
            variant="primary"
            icon="check"
            loading={link.pending}
            disabled={
              !documentId ||
              (slot.status === "filled" && documentId === slot.document_id)
            }
            onClick={() => void submit()}
          >
            {changing ? "Change document" : "Link document"}
          </Button>
        </>
      }
    >
      <div className="stack">
        {approved.error ? (
          <ErrorState error={approved.error} onRetry={approved.reload} />
        ) : (
          <Field
            label="Document"
            required
            hint="Only documents with an approved version are listed."
          >
            {(id, d) => (
              <Select
                id={id}
                aria-describedby={d}
                value={documentId}
                onChange={(e) => setDocumentId(e.target.value)}
                options={options}
                placeholder={
                  approved.data
                    ? options.length
                      ? "Choose a document"
                      : "No document has an approved version yet"
                    : "Loading documents"
                }
                disabled={!approved.data}
              />
            )}
          </Field>
        )}
        <Field label="Note" hint="Optional. Saved with the slot.">
          {(id, d) => (
            <TextArea
              id={id}
              aria-describedby={d}
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          )}
        </Field>
        {problem ? (
          <Callout tone="held" title={problem.title}>
            {problem.detail}
          </Callout>
        ) : null}
      </div>
    </Modal>
  );
}

function MarkMissingModal({
  slot,
  onClose,
  onDone,
}: {
  slot: Slot;
  onClose: () => void;
  onDone: () => void;
}) {
  const toast = useToast();
  const [reason, setReason] = useState("");
  const mark = useMutation((body: Parameters<typeof api.updateSlot>[1]) =>
    api.updateSlot(slot.id, body),
  );
  const problem = mark.error ? toProblem(mark.error) : null;

  const submit = async () => {
    try {
      await mark.run({
        status: "missing",
        document_id: null,
        notes: reason.trim(),
      });
      toast.success(
        `${slot.label} marked missing. A gap candidate is raised for review.`,
      );
      onDone();
      onClose();
    } catch {
      /* shown in the dialog */
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      busy={mark.pending}
      title={`Mark ${slot.label} missing`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={mark.pending}>
            Cancel
          </Button>
          <Button
            variant="danger"
            icon="alert-octagon"
            loading={mark.pending}
            disabled={!reason.trim()}
            onClick={() => void submit()}
          >
            Mark missing
          </Button>
        </>
      }
    >
      <div className="stack">
        <p className="small" style={{ margin: 0 }}>
          {slot.document_id
            ? `The link to ${slot.document_id} is removed. `
            : ""}
          A missing slot becomes a gap candidate for a person to review.
        </p>
        <Field
          label="Reason"
          required
          hint="For example: no official text has been published. Saved in the audit log."
        >
          {(id, d) => (
            <TextArea
              id={id}
              aria-describedby={d}
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              data-autofocus
            />
          )}
        </Field>
        {problem ? (
          <Callout tone="held" title={problem.title}>
            {problem.detail}
          </Callout>
        ) : null}
      </div>
    </Modal>
  );
}

const COLS = "minmax(0, 1fr) 110px minmax(0, 1.1fr) 260px";
const STAT_COLOUR: Record<Slot["status"], string> = {
  filled: "var(--pass)",
  replace: "var(--look)",
  bad_copy: "var(--held)",
  missing: "var(--held)",
};

export default function SlotsPage() {
  const { workspace, view } = useSession();
  const ws = workspace?.id ?? "";
  // The Platform Admin links documents to slots. The Process Owner reviews them here.
  const canEdit = actsAs(view, "platform_admin");
  const slots = useApi(
    () => loadAll((cursor) => api.listSlots(ws, { cursor, limit: 200 })),
    [ws],
    { enabled: Boolean(ws) },
  );
  // Loaded once; titles are joined to the slots in the browser (no per-row lookups).
  // TODO(api): reference code (A-01) and a version label per document are not returned — see docs/implementation/BACKEND_GAPS.md
  const docs = useApi(
    () => loadAll((cursor) => api.listDocuments({ cursor, limit: 200 })),
    [ws],
    { enabled: Boolean(ws) },
  );
  const gaps = useApi(() => api.listGaps(ws), [ws], {
    enabled: Boolean(ws) && !canEdit,
  });
  const docById = new Map((docs.data ?? []).map((d) => [d.id, d]));
  const title = (id: string | null | undefined) =>
    (id ? docById.get(id)?.title : undefined) ?? "";
  const gapOf = (id: string | null | undefined) =>
    gaps.data?.items.find((g) => g.id === id) ?? null;
  const [action, setAction] = useState<{
    kind: "link" | "missing";
    slot: Slot;
  } | null>(null);
  const rows = slots.data ?? [];
  const count = (s: Slot["status"]) =>
    rows.filter((r) => r.status === s).length;
  const mustOpen = rows.filter(
    (r) => r.importance === "must" && r.status !== "filled",
  );
  return (
    <>
      <PageHeader
        title="Required slots"
        subtitle={
          <>
            The documents {workspace?.name ?? "this country"} needs before
            checks can cite a rule. Each slot holds one accepted document.
          </>
        }
      />
      <div className="sl-page">
        {slots.data ? (
          mustOpen.length ? (
            <Callout
              tone="look"
              title={`${mustOpen.length} must-have slot${mustOpen.length === 1 ? " is" : "s are"} not filled`}
            >
              {mustOpen.map((s) => s.label).join("; ")}. Must-have slots block
              setup until they are filled or a person accepts the gap.
            </Callout>
          ) : (
            <Callout tone="pass" title="Every must-have slot is filled" />
          )
        ) : null}
        <div className="card stats" role="group" aria-label="Slots by status">
          {(Object.keys(STATUS) as Slot["status"][]).map((s) => (
            <div className="stat" key={s}>
              <span className="stat-value" style={{ color: STAT_COLOUR[s] }}>
                {slots.data ? count(s) : "–"}
              </span>
              <span className="stat-label" title={STATUS[s].hint}>
                {STATUS[s].label}
              </span>
            </div>
          ))}
        </div>
        {slots.error ? (
          <div className="card sl-pad">
            <ErrorState error={slots.error} onRetry={slots.reload} />
          </div>
        ) : (
          <section className="card sl-table" aria-label="Required document slots">
            <div
              className="tbl"
              role="table"
              aria-label="Required document slots"
              style={{ ["--tbl-cols" as string]: COLS }}
            >
              <div className="tbl-head" role="row">
                <span role="columnheader">Slot</span>
                <span role="columnheader">Status</span>
                <span role="columnheader">Document</span>
                <span role="columnheader">
                  <span className="visually-hidden">Actions</span>
                </span>
              </div>
              {slots.loading || !slots.data ? (
                Array.from({ length: 5 }, (_, i) => (
                  <div key={i} className="tbl-row sl-skel">
                    <Skeleton height={14} />
                  </div>
                ))
              ) : rows.length === 0 ? (
                <div className="sl-empty">
                  <EmptyState title="No slots" icon="list-checks">
                    This country has no required document types yet.
                  </EmptyState>
                </div>
              ) : (
                rows.map((r) => {
                  const st = STATUS[r.status];
                  const g = gapOf(r.gap_id);
                  const docTitle = title(r.document_id);
                  return (
                    <div className="tbl-row hov" role="row" key={r.id}>
                      <span className="sl-cell" role="cell">
                        <span className="truncate sl-name" title={r.label}>
                          {r.label}
                        </span>
                        <span className="truncate sub">
                          {r.importance === "must" ? "Must have" : "Nice to have"}
                        </span>
                      </span>
                      <span role="cell">
                        <Pill tone={st.tone} size="sm" title={st.hint}>
                          {st.label}
                        </Pill>
                      </span>
                      <span className="sl-cell" role="cell">
                        {r.document_id ? (
                          <>
                            <span
                              className="truncate sl-name"
                              title={docTitle || r.document_id}
                            >
                              {docTitle || r.document_id}
                            </span>
                            <span className="truncate sub" title={r.notes ?? undefined}>
                              <span className="mono sl-code">{r.document_id}</span>
                              {r.notes ? ` · ${r.notes}` : ""}
                            </span>
                          </>
                        ) : (
                          <>
                            <span className="sl-name sl-none">No document yet</span>
                            <span className="truncate sub" title={r.notes ?? undefined}>
                              {g ? (
                                <Link to={`/owner/gaps?gap=${g.id}`}>
                                  Gap candidate: {g.title}
                                </Link>
                              ) : (
                                (r.notes ??
                                (r.status === "missing"
                                  ? "No gap candidate raised yet"
                                  : "No document linked"))
                              )}
                            </span>
                          </>
                        )}
                      </span>
                      <span className="sl-actions" role="cell">
                        {canEdit ? (
                          <>
                            <Button
                              size="sm"
                              variant={r.status === "filled" ? "ghost" : "secondary"}
                              onClick={() => setAction({ kind: "link", slot: r })}
                            >
                              {r.status === "missing" ? "Link a document" : "Change"}
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => setAction({ kind: "missing", slot: r })}
                            >
                              Mark missing
                            </Button>
                          </>
                        ) : null}
                      </span>
                    </div>
                  );
                })
              )}
            </div>
          </section>
        )}
        <p className="muted small" style={{ margin: 0 }}>
          {canEdit
            ? "A missing must-have slot appears under Gaps as a candidate for the Process Owner to review."
            : "The Platform Admin links documents to slots. A missing must-have slot appears under Gaps as a candidate for you to review."}
        </p>
        {action?.kind === "link" ? (
          <LinkDocumentModal
            key={action.slot.id}
            slot={action.slot}
            onClose={() => setAction(null)}
            onDone={slots.reload}
          />
        ) : null}
        {action?.kind === "missing" ? (
          <MarkMissingModal
            key={action.slot.id}
            slot={action.slot}
            onClose={() => setAction(null)}
            onDone={slots.reload}
          />
        ) : null}
      </div>
    </>
  );
}
