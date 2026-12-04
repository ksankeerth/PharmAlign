// Notice detail: revisions, matches with their basis and confidence, and the agent's
// explanation, shown as what it is: a later note that arrived after the alert.
import { Link, useParams } from "react-router-dom";
import { api, type NoticeDetail } from "../../api";
import { ButtonLink, Callout, EmptyState, ErrorState, EvidenceQuote, KeyValue, PageHeader, Pill, SeverityBadge, SkeletonLines } from "../../components";
import { useApi } from "../../hooks/useApi";
import { useSession } from "../../app/session";
import { formatDate, formatDateTime, shortFingerprint } from "../../lib/format";
import { humanize } from "../../lib/labels";
import { Basis, ConfidencePill, MatchActions, MatchStatusPill, TargetLabel } from "./shared";
import "./watch.css";
import "./notices.css";
import { actsAs } from "../../lib/roles";

const RANK: Record<string, number> = { info: 0, review: 1, urgent: 2 };

export default function NoticeDetailPage() {
  const { noticeId = "" } = useParams();
  const { view } = useSession();
  const { data, error, loading, reload } = useApi(() => api.getNotice(noticeId), [noticeId]);
  const crumbs = [{ label: "Foreign watch" }, { label: "Foreign notices", to: "/watch/notices" }, { label: noticeId }];

  if (error) return (
    <div className="nt-page">
      <PageHeader title="Notice" breadcrumbs={crumbs} />
      <ErrorState error={error} onRetry={reload} />
    </div>
  );
  if (!data) return (
    <div className="nt-page">
      <PageHeader title="Notice" breadcrumbs={crumbs} />
      {loading ? <SkeletonLines lines={6} /> : null}
    </div>
  );
  return <Detail n={data} crumbs={crumbs} canAct={actsAs(view, "case_officer")} />;
}

function Detail({ n, crumbs, canAct }: { n: NoticeDetail; crumbs: { label: string; to?: string }[]; canAct: boolean }) {
  const a = n.assessment;
  const raised = a && (RANK[a.suggested_severity] ?? 0) > (RANK[n.severity] ?? 0);
  const latest = n.revisions[n.revisions.length - 1];
  return (
    <div className="nt-page">
      <PageHeader
        eyebrow={<code>{n.id}</code>}
        title={n.title}
        breadcrumbs={crumbs}
        status={
          <>
            <SeverityBadge severity={n.severity} />
            {n.retracted ? <Pill tone="neutral" icon="ban">Retracted</Pill> : null}
            {n.unmatched ? <Pill tone="look" icon="eye">Unmatched</Pill> : null}
          </>
        }
        subtitle={`${n.regulator}${n.reference ? ` · ref ${n.reference}` : ""} · published ${formatDate(n.published_on)} · fetched ${formatDateTime(n.fetched_at)}`}
        actions={n.incident_id ? <ButtonLink to={`/watch/incidents#${n.incident_id}`} variant="secondary" icon="layers">View incident</ButtonLink> : undefined}
      />

      {n.retracted ? (
        <Callout tone="neutral" title="The regulator retracted this notice">
          The latest revision withdraws it. The notice and its earlier revisions stay on record, and matches already decided keep their reasons.
        </Callout>
      ) : null}
      {n.unmatched ? (
        <Callout tone="look" title="Nothing here matched">
          No licence, open case or site uses what this notice names. It is stored, not dropped, so it can be found if a licence or reliance link is added later.
        </Callout>
      ) : null}

      <section className="card" aria-label="Alert, then explanation">
        <div className="nt-sec-head"><h2>Alert, then explanation</h2></div>
        <ol className="nt-flow">
          <li className="nt-step">
            <span className="nt-num" aria-hidden="true">1</span>
            <div style={{ minWidth: 0 }}>
              <div className="strong">Alert, set by code <span className="sub">· {formatDateTime(n.fetched_at)}</span></div>
              <p style={{ margin: "4px 0 0" }}>
                The notice was stored and matched by rules. Severity was set to <strong>{humanize(n.severity).toLowerCase()}</strong> from the country pack, and the people responsible were alerted. No agent was needed for this.
              </p>
            </div>
          </li>
          <li className="nt-step nt-late">
            <span className="nt-num" aria-hidden="true">2</span>
            <div style={{ minWidth: 0 }}>
              <div className="strong">Explanation, written afterward</div>
              {a ? (
                <div className="nt-expl">
                  <p className="sub" style={{ margin: 0 }}>
                    Arrived after the alert · Reliance Watch agent · run <code>{a.run_id}</code>. Read it as an explanation, not as the alert.
                  </p>
                  <p style={{ margin: "6px 0" }}>{a.summary}</p>
                  <KeyValue
                    columns={2}
                    items={[
                      { label: "Change type", value: humanize(a.change_type) },
                      { label: "Suggested severity", value: <span className="row"><SeverityBadge severity={a.suggested_severity} />{raised ? <span className="sub">Higher than the alert. A person decides whether to act on it.</span> : <span className="sub">Agrees with the alert.</span>}</span> },
                    ]}
                  />
                  {a.evidence?.length ? (
                    <div className="stack-sm" style={{ marginTop: 8 }}>
                      {a.evidence.map((e) => (
                        <EvidenceQuote key={e.anchor} evidence={e} />
                      ))}
                    </div>
                  ) : null}
                  <p className="sub" style={{ margin: "8px 0 0" }}>An explanation can raise severity, never lower it.</p>
                </div>
              ) : (
                <p className="sub" style={{ margin: "4px 0 0" }}>No explanation has arrived yet. The alert stands without it.</p>
              )}
            </div>
          </li>
        </ol>
      </section>

      <section className="card nt-list" aria-label="Matches">
        <div className="nt-sec-head">
          <h2>Matches ({n.matches.length})</h2>
          <Link to="/watch/matches" className="sub">All matches</Link>
        </div>
        {n.matches.length ? (
          <div className="tbl" style={{ ["--tbl-cols" as string]: "minmax(0, 1fr) 150px 170px minmax(0, 1fr)" }}>
            <div className="tbl-head">
              <span>Matched to</span>
              <span>Confidence</span>
              <span>Status</span>
              <span>Decision</span>
            </div>
            {n.matches.map((m) => (
              <div key={m.id} className="tbl-row">
                <span className="nt-match-main">
                  <TargetLabel m={m} />
                  <Basis items={m.match_basis} />
                </span>
                <span><ConfidencePill c={m.match_confidence} /></span>
                <span><MatchStatusPill s={m.status} /></span>
                <span><MatchActions match={m} noticeTitle={n.title} canAct={canAct} /></span>
              </div>
            ))}
          </div>
        ) : (
          <EmptyState title="No matches" icon="link">Nothing used what this notice names.</EmptyState>
        )}
        {n.matches.some((m) => m.match_confidence === "low" && m.status === "open") ? (
          <div className="nt-foot">
            <p className="sub">Low-confidence matches are never closed by code. A person dismisses each one with a reason or opens a re-review.</p>
          </div>
        ) : null}
      </section>

      {latest?.text ? (
        <section className="card" aria-label="Notice text">
          <div className="nt-sec-head"><h2>Notice text</h2></div>
          <div className="nt-body">
            <p className="nt-text">{latest.text}</p>
            <p className="sub" style={{ margin: "8px 0 0" }}>Latest revision, as the regulator published it.</p>
          </div>
        </section>
      ) : null}

      <section className="card nt-list" aria-label="Revisions">
        <div className="nt-sec-head"><h2>Revisions ({n.revisions.length})</h2></div>
        <div className="tbl" style={{ ["--tbl-cols" as string]: "80px 120px 190px minmax(0, 1fr) 130px" }}>
          <div className="tbl-head">
            <span>Revision</span>
            <span>Kind</span>
            <span>Fetched</span>
            <span>Text anchor</span>
            <span>Content hash</span>
          </div>
          {n.revisions.map((r) => (
            <div key={r.revision} className="tbl-row">
              <span>r{r.revision}</span>
              <span>{r.is_retraction ? <Pill tone="neutral" icon="ban" size="sm">Retraction</Pill> : r.revision === 1 ? "Original" : "Revision"}</span>
              <span className="nowrap">{formatDateTime(r.fetched_at)}</span>
              <code className="nt-hash truncate" title={r.text_anchor}>{r.text_anchor}</code>
              <code className="nt-hash" title={r.content_hash}>{shortFingerprint(r.content_hash, 8)}</code>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
