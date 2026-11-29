// Case page layout: the case header (product, company, status, actions), the section tabs
// and the outlet for the active tab. It also tells the Knowledge Assistant which case is open (its panel is in the shell).
import { Link, Outlet, useMatch, useParams } from "react-router-dom";
import { api } from "../../api";
import { useSession } from "../../app/session";
import { useAssistant, useAssistantCase } from "../../app/assistant/AssistantContext";
import { Button, ButtonLink, CaseStatusPill, ErrorState, Icon, NavTabs, Skeleton } from "../../components";
import { useApi } from "../../hooks/useApi";
import { formatRelative } from "../../lib/format";
import { humanize } from "../../lib/labels";
import { actsAs } from "../../lib/roles";
import { StartChecksButton } from "./StartChecks";

const PROMOTABLE = new Set(["in_review", "held", "with_company", "in_pipeline"]);

export default function CaseLayout() {
  const { caseId = "" } = useParams();
  const { view } = useSession();
  const assistant = useAssistant();
  const onCheck = useMatch("/cases/:caseId/checks/:checkResultId");
  useAssistantCase(caseId, onCheck?.params.checkResultId ?? null);
  const c = useApi(() => api.getCase(caseId), [caseId]);
  const medicine = useApi(() => (c.data ? api.getMedicine(c.data.medicine_id) : Promise.resolve(null)), [c.data?.medicine_id]);
  const parties = useApi(() => api.listParties(), []);
  const threads = useApi(() => api.listThreads(caseId, { status: "open" }), [caseId]);
  const questions = useApi(() => api.listQuestions(caseId), [caseId]);

  if (c.error) return <ErrorState error={c.error} onRetry={c.reload} />;
  if (!c.data) {
    return (
      <div className="case-page" aria-busy="true">
        <div className="case-head">
          <Skeleton width={160} height={16} />
          <Skeleton width="60%" height={44} />
          <Skeleton width="45%" height={18} />
        </div>
      </div>
    );
  }
  const d = c.data;
  const party = parties.data?.items.find((p) => p.id === d.applicant_party_id);
  const openQuestions = questions.data?.items.filter((q) => q.status !== "closed").length;
  const base = `/cases/${d.id}`;
  const title = medicine.data?.name ?? "Loading product";
  const open = d.status !== "closed" && d.status !== "recording" && d.status !== "signed";
  const days = d.next_deadline && open ? Math.floor((Date.now() - Date.parse(d.next_deadline)) / 86_400_000) : null;

  return (
    <div className="case-page">
      <header className="case-head">
        <nav aria-label="Breadcrumb" className="crumbs">
          <ol>
            <li>
              <Link to="/cases">Cases</Link>
              <Icon name="chevron-right" size={12} />
            </li>
            <li>
              <span aria-current="page" className="case-head-code">
                {d.id}
              </span>
            </li>
          </ol>
        </nav>
        <div className="case-head-main">
          <div className="case-head-titles">
            <h1 className="case-head-title serif clamp2" title={title}>
              {title}
            </h1>
            <p className="case-head-meta">
              <CaseStatusPill status={d.status} />
              <span className="case-head-company" title={party?.name ?? d.applicant_party_id}>
                {party?.name ?? d.applicant_party_id}
              </span>
              <span>
                {humanize(d.case_type)} · {d.route ? `${humanize(d.route)} route` : "No route yet"}
              </span>
              {d.days_used !== null ? <span className="num nowrap">Day {d.days_used}</span> : null}
              {days !== null && days >= 0 ? (
                <span className="case-head-overdue nowrap">{days === 0 ? "Due today" : `${days} ${days === 1 ? "day" : "days"} overdue`}</span>
              ) : d.next_deadline && open ? (
                <span className="nowrap">Deadline {formatRelative(d.next_deadline)}</span>
              ) : null}
              {!d.clock_running && open ? (
                <span className="nowrap">
                  <Icon name="pause" size={12} /> Clock stopped
                </span>
              ) : null}
            </p>
          </div>
          <div className="case-head-actions">
            <Button icon="message" onClick={() => assistant.setOpen(true)}>
              Ask about this case
            </Button>
            <StartChecksButton caseId={d.id} status={d.status} onStarted={c.reload} />
            {d.decision_id ? (
              <ButtonLink to={`/cases/decisions/${d.decision_id}`} icon="stamp">
                Decision
              </ButtonLink>
            ) : null}
            {actsAs(view, "case_officer") && PROMOTABLE.has(d.status) ? (
              <ButtonLink to={`${base}/promote`} variant="primary" icon="lock">
                Promote
              </ButtonLink>
            ) : null}
            {d.status === "promoted" && (actsAs(view, "case_officer") || actsAs(view, "decision_maker")) ? (
              <ButtonLink to={`${base}/signing`} variant={actsAs(view, "decision_maker") ? "primary" : "secondary"} icon="pen">
                Signing package
              </ButtonLink>
            ) : null}
          </div>
        </div>
        <NavTabs
          label="Case sections"
          items={[
            { to: base, label: "Overview", end: true },
            { to: `${base}/checks`, label: "Checks", badge: d.blocking_checks_open || undefined },
            { to: `${base}/evidence`, label: "Evidence" },
            { to: `${base}/threads`, label: "Review threads", badge: threads.data?.items.length || undefined },
            { to: `${base}/questions`, label: "Questions", badge: openQuestions || undefined },
            { to: `${base}/timeline`, label: "Timeline" },
          ]}
        />
      </header>
      <Outlet />
    </div>
  );
}
