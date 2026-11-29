// Promotion: what would block promotion now, guard by guard and live, and the promote
// action. The person can always try: if the server refuses, every failed guard is shown.
// Layout follows the Promote board: rules card (ring, still blocking, passing) and a
// sticky Promote card. A 409 with a stale fingerprint is shown, never retried silently.
// TODO(api): the open-question guard carries its count only inside the detail text — see docs/implementation/BACKEND_GAPS.md.
import { useState } from "react";
import { useParams } from "react-router-dom";
import { api } from "../../api";
import { useSession } from "../../app/session";
import { Button, ButtonLink, Callout, ErrorState, Field, FingerprintNote, Icon, PageHeader, Pill, SkeletonLines, TextArea, useToast } from "../../components";
import { useApi } from "../../hooks/useApi";
import { GUARD_LABEL, humanize, RECOMMENDATION_LABEL } from "../../lib/labels";
import { Blockers } from "./Blockers";
import { RECOMMENDATION_TONE, Refusal, useNames } from "./shared";
import "./promote.css";

export default function PromotionPage() {
  const { caseId = "" } = useParams();
  const { me } = useSession();
  const names = useNames();
  const toast = useToast();
  const detail = useApi(() => api.getCase(caseId), [caseId]);
  const medicine = useApi(() => (detail.data ? api.getMedicine(detail.data.medicine_id) : Promise.resolve(null)), [detail.data?.medicine_id]);
  const check = useApi(() => api.getPromotionCheck(caseId), [caseId, me?.person_id]);
  const recs = useApi(() => api.listRecommendations(caseId), [caseId]);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<unknown>(null);
  const [sentFingerprint, setSentFingerprint] = useState<string | undefined>(undefined);

  const header = (
    <PageHeader
      breadcrumbs={[
        { label: "Cases", to: "/cases" },
        { label: medicine.data?.name ?? caseId, to: `/cases/${caseId}` },
        { label: "Promote" },
      ]}
      title="Send to a Decision Maker"
      subtitle="A person promotes, against the fingerprint shown. The server checks every rule again when you press the button."
      actions={<ButtonLink to={`/cases/${caseId}`}>Back to the case</ButtonLink>}
    />
  );

  if (check.error) {
    return (
      <div className="pr-page">
        {header}
        <ErrorState error={check.error} onRetry={check.reload} />
      </div>
    );
  }
  if (!check.data || !detail.data) {
    return (
      <div className="pr-page">
        {header}
        <div className="pr-grid">
          <div className="card" style={{ padding: 24 }} aria-busy="true">
            <SkeletonLines lines={8} />
          </div>
          <div className="card" style={{ padding: 24 }}>
            <SkeletonLines lines={6} />
          </div>
        </div>
      </div>
    );
  }

  const p = check.data;
  const status = detail.data.status;
  const done = status === "promoted" || status === "signed" || status === "recording" || status === "closed";
  const current = recs.data?.items.find((r) => r.is_current);
  const failed = p.guards.filter((g) => !g.passed);

  const promote = async () => {
    setBusy(true);
    setRefusal(null);
    setSentFingerprint(p.fingerprint);
    try {
      await api.promoteCase(caseId, { fingerprint: p.fingerprint, reason: reason.trim() || null });
      toast.success(`${caseId} promoted to the Decision Maker`);
      setReason("");
    } catch (e) {
      setRefusal(e);
    } finally {
      setBusy(false);
    }
  };

  const passing = p.guards.filter((g) => g.passed);
  const total = p.guards.length;
  const R = 36;
  const C = 2 * Math.PI * R;
  const href = (id: string) => `/cases/${caseId}/checks/${id}`;
  const guardName = (g: { guard: string }) => GUARD_LABEL[g.guard] ?? humanize(g.guard);

  return (
    <div className="pr-page">
      {header}

      {done ? (
        <Callout tone="pass" icon="check-double" title={status === "promoted" ? "Promoted. Waiting for a Decision Maker" : "This case is past promotion"}>
          {status === "promoted" ? "The Decision Maker reads the signing package and signs against its fingerprint." : `It is now ${humanize(status).toLowerCase()}.`} Whoever assessed, waived or promoted a case can't sign it.
        </Callout>
      ) : null}

      {refusal ? <Refusal error={refusal} read={sentFingerprint} checkHref={href} onDismiss={() => setRefusal(null)} /> : null}

      <div className="pr-grid">
        <div className="pr-left">
          <section className="card" aria-label="Guards, live">
            <div className="pr-summary">
              <svg width="64" height="64" viewBox="0 0 88 88" role="img" aria-label={`${passing.length} of ${total} rules pass`}>
                <circle cx="44" cy="44" r={R} fill="none" strokeWidth="9" className="pr-ring-bg" />
                <circle cx="44" cy="44" r={R} fill="none" strokeWidth="9" strokeLinecap="round" className="pr-ring-fg" strokeDasharray={`${total ? (C * passing.length) / total : 0} ${C}`} transform="rotate(-90 44 44)" />
              </svg>
              <div>
                <p className="serif">{failed.length === 0 && total > 0 ? "Every guard passes" : `${passing.length} of ${total} rules pass`}</p>
                <p className="sub">These update by themselves as checks, threads and questions change.</p>
              </div>
            </div>
            {failed.length ? (
              <div className="pr-blockers">
                <div className="pr-th">What still blocks promotion</div>
                <Blockers guards={p.guards} caseId={caseId} />
              </div>
            ) : null}
            {passing.length ? (
              <div className="pr-passing">
                <span className="ic">
                  <Icon name="check" size={13} label="Passed" />
                </span>
                <span className="truncate" title={[...new Set(passing.map(guardName))].join(" · ")}>
                  Passing: {[...new Set(passing.map(guardName))].join(" · ")}
                </span>
              </div>
            ) : null}
            {!total ? <p className="sub" style={{ margin: 0, padding: 24 }}>No rules were returned for this case.</p> : null}
          </section>

          {current ? (
            <section className="card pr-rec" aria-label="Current recommendation">
              <h2>Current recommendation</h2>
              <div className="pr-rec-head">
                <code className="small">v{current.version}</code>
                <Pill tone={RECOMMENDATION_TONE[current.choice] ?? "neutral"} size="sm">
                  {RECOMMENDATION_LABEL[current.choice] ?? humanize(current.choice)}
                </Pill>
              </div>
              <p className="small clamp2" title={current.summary}>
                {current.summary}
              </p>
            </section>
          ) : null}
        </div>

        <aside className="card pr-aside" aria-label="Promote">
          <h2>Promote</h2>
          <dl className="pr-kv">
            <dt>Assigned to</dt>
            <dd>{names(detail.data.assigned_to)}</dd>
            <dt>Promoting as</dt>
            <dd>{names(me?.person_id)}</dd>
            <dt>Blocking checks</dt>
            <dd>{detail.data.blocking_checks_open} open</dd>
          </dl>
          <FingerprintNote fingerprint={p.fingerprint} label="Promote against this fingerprint" />
          {!done ? (
            <>
              <Field label="Reason (optional)" hint="Saved in the audit log and on the timeline.">
                {(id, describedBy) => <TextArea id={id} aria-describedby={describedBy} rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />}
              </Field>
              {p.can_promote ? (
                <Button variant="primary" icon="arrow-right" className="pr-act" onClick={promote} loading={busy}>
                  Promote to the Decision Maker
                </Button>
              ) : (
                <>
                  <Button icon="arrow-right" className="pr-act" onClick={promote} loading={busy}>
                    Try to promote
                  </Button>
                  <p className="sub pr-note">
                    {failed.length} rule{failed.length === 1 ? "" : "s"} still fail{failed.length === 1 ? "s" : ""}. The server will refuse and say why.
                  </p>
                </>
              )}
            </>
          ) : null}
        </aside>
      </div>
    </div>
  );
}
