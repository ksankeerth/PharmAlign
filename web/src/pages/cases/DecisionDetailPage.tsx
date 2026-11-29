// One decision: signers, the signed fingerprint, and where the government record stands.
// An unknown outcome needs a read-back, recorded by a Case Officer. A decision put on
// hold by a foreign notice after signing must be reconfirmed or revoked by a Decision Maker.
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api } from "../../api";
import type { Proposal } from "../../api/types";
import { useSession } from "../../app/session";
import { Button, ButtonLink, Callout, ErrorState, Field, FingerprintNote, KeyValue, PageHeader, Select, SkeletonLines, TextArea, TextInput, useToast } from "../../components";
import { useApi } from "../../hooks/useApi";
import { formatDateTime, formatRelative } from "../../lib/format";
import { humanize, ROLE_LABEL } from "../../lib/labels";
import { ActionDialog, DECISION_TYPE, DecisionStatePill, LEGAL_EFFECT, Refusal, useNames } from "./shared";
import { actsAs } from "../../lib/roles";
import "./decisions.css";

// TODO(api): an automatic "read the record back" action has no endpoint (POST /api/v1/proposals/{id}/read-back) — see docs/implementation/BACKEND_GAPS.md.

/** queued, sent, then acknowledged, unknown or rejected. */
function RecordSteps({ proposal }: { proposal: Proposal }) {
  const s = proposal.state;
  const sent = s !== "queued";
  return (
    <ol className="dc-steps" aria-label="Government record progress">
      <li className={s === "queued" ? "now" : "done"}>Queued</li>
      <li className={s === "sent" ? "now" : sent ? "done" : ""}>Sent</li>
      {s === "unknown" ? <li className="unknown">Outcome unknown</li> : s === "rejected" ? <li className="bad">Rejected</li> : <li className={s === "acknowledged" ? "done" : ""}>Acknowledged</li>}
    </ol>
  );
}

function ReadBack({ proposal }: { proposal: Proposal }) {
  const toast = useToast();
  const [outcome, setOutcome] = useState<"applied" | "rejected">("applied");
  const [govRef, setGovRef] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const ready = !busy && (outcome === "rejected" || govRef.trim());
  return (
    <form
      className="stack-sm"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!ready) return;
        setBusy(true);
        setError(null);
        try {
          await api.recordManualAck(proposal.id, { outcome, gov_ref: govRef.trim() || null, note: note.trim() || null });
          toast.success("Outcome recorded");
        } catch (err) {
          setError(err);
        } finally {
          setBusy(false);
        }
      }}
    >
      <p className="sub" style={{ margin: 0 }}>
        Read the government record, then record what it says. Nothing is retried until a person has checked: a blind retry could apply it twice.
      </p>
      <div className="grid-2">
        <Field label="What the record says">
          {(id) => (
            <Select
              id={id}
              value={outcome}
              onChange={(e) => setOutcome(e.target.value as "applied" | "rejected")}
              options={[
                { value: "applied", label: "Applied" },
                { value: "rejected", label: "Not applied" },
              ]}
            />
          )}
        </Field>
        <Field label={outcome === "applied" ? "Government reference" : "Government reference (optional)"} required={outcome === "applied"}>
          {(id) => <TextInput id={id} value={govRef} onChange={(e) => setGovRef(e.target.value)} />}
        </Field>
      </div>
      <Field label="Note (optional)">{(id) => <TextArea id={id} rows={2} value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
      {error ? <Refusal error={error} /> : null}
      <div className="row">
        <Button type="submit" variant="primary" icon="check" disabled={!ready} loading={busy}>
          Record the outcome
        </Button>
      </div>
    </form>
  );
}

export default function DecisionDetailPage() {
  const { decisionId = "" } = useParams();
  const { view } = useSession();
  const names = useNames();
  const toast = useToast();
  const dec = useApi(() => api.getDecision(decisionId), [decisionId]);
  const proposalId = dec.data?.proposal_id;
  const proposal = useApi(() => (proposalId ? api.getProposal(proposalId) : Promise.resolve(null)), [proposalId]);
  const detail = useApi(() => (dec.data ? api.getCase(dec.data.case_id) : Promise.resolve(null)), [dec.data?.case_id]);
  const medicine = useApi(() => (detail.data ? api.getMedicine(detail.data.medicine_id) : Promise.resolve(null)), [detail.data?.medicine_id]);
  const [dialog, setDialog] = useState<"reconfirm" | "revoke" | null>(null);
  const [refusal, setRefusal] = useState<unknown>(null);

  if (dec.error) return <ErrorState error={dec.error} onRetry={dec.reload} />;
  if (!dec.data) return <SkeletonLines lines={8} />;
  const d = dec.data;
  const p = proposal.data;
  const onHold = d.state === "on_hold";
  const canHoldAct = actsAs(view, "decision_maker") && onHold;
  const canReadBack = actsAs(view, "case_officer") && p && (p.state === "unknown" || p.state === "sent");

  return (
    <div className="dc-page">
      <PageHeader
        eyebrow={d.id}
        breadcrumbs={[
          { label: "Decisions", to: "/cases/decisions" },
          { label: d.id },
        ]}
        title={`${DECISION_TYPE[d.type]}: ${medicine.data?.name ?? d.case_id}`}
        status={<DecisionStatePill state={d.state} />}
        subtitle={<Link to={`/cases/${d.case_id}`}>{d.case_id}</Link>}
        actions={<ButtonLink to={`/cases/${d.case_id}/timeline`} icon="history">Case timeline</ButtonLink>}
      />

      {refusal ? <Refusal error={refusal} onDismiss={() => setRefusal(null)} /> : null}

      {onHold ? (
        <Callout tone="held" icon="pause" title="On hold: a foreign notice arrived after signing">
          <div className="stack-sm">
            <span>The record update is paused. Nothing reaches the government system until a Decision Maker reconfirms or revokes this decision.</span>
            {canHoldAct ? (
              <div className="dc-actions">
                <Button variant="primary" icon="check" onClick={() => setDialog("reconfirm")}>
                  Reconfirm…
                </Button>
                <Button variant="danger" icon="ban" onClick={() => setDialog("revoke")}>
                  Revoke…
                </Button>
              </div>
            ) : actsAs(view, "case_officer") ? (
              <span className="small muted">Only a Decision Maker can act on this.</span>
            ) : null}
          </div>
        </Callout>
      ) : null}
      {d.record_status === "unknown" ? (
        <Callout tone="look" icon="alert-triangle" title="Record outcome unknown">
          The government system did not confirm the update. The record may or may not have changed.
          {!actsAs(view, "case_officer") ? " A Case Officer reads the record back and records the outcome." : ""}
        </Callout>
      ) : null}
      {d.record_status === "rejected" ? (
        <Callout tone="held" title="The record update did not apply">
          {p?.last_error ?? "A person must handle it."}
        </Callout>
      ) : null}
      {d.record_status === "acknowledged" ? (
        <Callout tone="pass" icon="check-double" title="Recorded">
          The government record confirmed the update{p?.gov_ref ? ` as ${p.gov_ref}` : ""}, and the applicant was told.
        </Callout>
      ) : null}

      <div className="dc-grid">
        <div className="dc-col">
          <section className="card" aria-labelledby="dc-decision">
            <div className="dc-card-head">
              <h2 id="dc-decision">Decision</h2>
            </div>
            <div className="dc-card-body">
              {d.reason ? <p className="serif dc-reason">{d.reason}</p> : null}
              <KeyValue
                columns={2}
                items={[
                  { label: "Type", value: DECISION_TYPE[d.type] },
                  { label: "Legal effect", value: LEGAL_EFFECT[d.legal_effect] },
                  { label: "Recommendation", value: `v${d.recommendation_version}: ${d.accepts_recommendation ? "accepted" : "overridden"}` },
                  ...(d.foreign_status_reason ? [{ label: "Why signed without foreign status", value: d.foreign_status_reason }] : []),
                  { label: "Conditions", value: d.conditions.length ? d.conditions.join("; ") : null },
                  { label: "Case status", value: detail.data ? humanize(detail.data.status) : null },
                ]}
              />
            </div>
          </section>

          <section className="card" aria-labelledby="dc-signers">
            <div className="dc-card-head">
              <h2 id="dc-signers">Signers ({d.signers.length})</h2>
            </div>
            <div className="tbl" style={{ ["--tbl-cols" as string]: "40px minmax(0, 1fr) 150px 220px" }}>
              <div className="tbl-head" aria-hidden="true">
                <span />
                <span>Person</span>
                <span>Role</span>
                <span>Signed</span>
              </div>
              {d.signers.length === 0 ? (
                <div className="tbl-row">
                  <span className="sub" style={{ gridColumn: "1 / -1" }}>Nobody has signed yet.</span>
                </div>
              ) : (
                d.signers.map((sg) => (
                  <div className="tbl-row" key={sg.person_id + sg.signed_at}>
                    <span className="dc-signer-av" aria-hidden="true">
                      {names(sg.person_id)
                        .split(" ")
                        .map((w) => w[0])
                        .slice(0, 2)
                        .join("")
                        .toUpperCase()}
                    </span>
                    <span className="truncate" style={{ fontWeight: 600 }} title={names(sg.person_id)}>
                      {names(sg.person_id)}
                    </span>
                    <span className="truncate">{ROLE_LABEL[sg.role]}</span>
                    <span className="sub truncate" title={formatDateTime(sg.signed_at)}>
                      {formatDateTime(sg.signed_at)} ({formatRelative(sg.signed_at)})
                    </span>
                  </div>
                ))
              )}
            </div>
          </section>

          <section className="card" aria-labelledby="dc-record">
            <div className="dc-card-head">
              <h2 id="dc-record">Government record</h2>
            </div>
            <div className="dc-card-body">
              {d.proposal_id && p ? (
                <>
                  <RecordSteps proposal={p} />
                  <KeyValue
                    columns={2}
                    items={[
                      { label: "Action", value: humanize(p.action) },
                      { label: "Government reference", value: p.gov_ref, mono: true },
                      { label: "Attempts", value: String(p.attempts) },
                      { label: "Idempotency key", value: p.idempotency_key, mono: true },
                      { label: "Last updated", value: formatDateTime(p.updated_at) },
                      { label: "Last error", value: p.last_error },
                    ]}
                  />
                  {canReadBack ? (
                    <div className="dc-sub-card">
                      <h3>Read back and record the outcome</h3>
                      {/* TODO(api): an automatic read-back (POST /api/v1/proposals/{id}/read-back) does not exist yet — see docs/implementation/BACKEND_GAPS.md. Until then a person reads the record and records what it says. */}
                      <div className="dc-actions">
                        <Button variant="ghost" icon="refresh" disabled title="Not available yet: the server cannot read the government record back by itself. Read it, then record the outcome below.">
                          Read the record back
                        </Button>
                        <span className="sub">Not available yet. Read the record yourself, then record what it says.</span>
                      </div>
                      <ReadBack proposal={p} />
                    </div>
                  ) : null}
                </>
              ) : d.proposal_id ? (
                <SkeletonLines lines={3} />
              ) : (
                <p className="sub">No government record is needed for this decision.</p>
              )}
            </div>
          </section>
        </div>

        <aside className="dc-col dc-aside" aria-label="Signed fingerprint">
          <section className="card" aria-labelledby="dc-signed">
            <div className="dc-card-head">
              <h2 id="dc-signed">What was signed</h2>
            </div>
            <div className="dc-card-body">
              <FingerprintNote fingerprint={d.signed_payload_hash} label="Signed fingerprint" />
              <p className="sub">This covers the checks, waivers, recommendation, pack and snapshot as they stood when it was signed. The case is frozen from then on: late results are stored and ignored.</p>
            </div>
          </section>
        </aside>
      </div>

      <ActionDialog
        open={dialog === "reconfirm"}
        onClose={() => setDialog(null)}
        title="Reconfirm this decision"
        confirmLabel="Reconfirm"
        summary={<p className="small" style={{ margin: 0 }}>You stand by the decision despite the foreign notice. The record update continues, and you are added as a signer.</p>}
        text={{ label: "Reason", required: true }}
        onConfirm={async (reason) => {
          await api.reconfirmDecision(d.id, { fingerprint: d.signed_payload_hash, reason });
          toast.success("Decision reconfirmed. The record update continues.");
        }}
        onRefused={setRefusal}
      />
      <ActionDialog
        open={dialog === "revoke"}
        onClose={() => setDialog(null)}
        title="Revoke this decision"
        confirmLabel="Revoke"
        variant="danger"
        summary={<p className="small" style={{ margin: 0 }}>The decision is withdrawn before the record changes, and the case closes. This can't be undone.</p>}
        text={{ label: "Reason", required: true }}
        onConfirm={async (reason) => {
          await api.revokeDecision(d.id, { fingerprint: d.signed_payload_hash, reason });
          toast.success("Decision revoked");
        }}
        onRefused={setRefusal}
      />
    </div>
  );
}
