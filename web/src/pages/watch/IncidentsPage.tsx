// Incidents: a burst, such as one site failure matching many licences, is grouped as
// one incident so it is handled once instead of as many separate alerts.
import { useEffect, useMemo } from "react";
import { useLocation, Link } from "react-router-dom";
import { api, type WatchIncident, type WatchMatch } from "../../api";
import { useSession } from "../../app/session";
import { EmptyState, ErrorState, Icon, PageHeader, Pill, SeverityBadge, SkeletonBlock } from "../../components";
import { useApi } from "../../hooks/useApi";
import { formatDate } from "../../lib/format";
import { ConfidenceChip } from "./MatchesPage";
import { MatchActions, MatchStatusPill } from "./shared";
import "./incidents.css";
import { actsAs } from "../../lib/roles";

const COLS = "minmax(0, 1fr) 110px 190px 250px";

export default function IncidentsPage() {
  const { view } = useSession();
  const { hash } = useLocation();
  const incidents = useApi(() => api.listIncidents({ limit: 200 }), []);
  const matches = useApi(() => api.listMatches({ limit: 200 }), []);
  const notices = useApi(() => api.listNotices({ limit: 200 }), []);
  const licences = useApi(() => api.listLicences({ limit: 200 }), []);
  const medicines = useApi(() => api.listMedicines({ limit: 200 }), []);
  const byNotice = useMemo(() => new Map((notices.data?.items ?? []).map((n) => [n.id, n])), [notices.data]);
  const medName = useMemo(() => {
    const med = new Map((medicines.data?.items ?? []).map((m) => [m.id, m.name]));
    return new Map((licences.data?.items ?? []).map((l) => [l.id, med.get(l.medicine_id)]));
  }, [licences.data, medicines.data]);
  const items = incidents.data?.items ?? [];
  const canAct = actsAs(view, "case_officer");

  useEffect(() => {
    if (!hash || !incidents.data) return;
    document.getElementById(hash.slice(1))?.scrollIntoView({ block: "start" });
  }, [hash, incidents.data]);

  return (
    <div className="in-page">
      <PageHeader title="Incidents" subtitle="One event that touches many licences is handled as one incident, not a pile of separate alerts." />
      {incidents.error ? <ErrorState error={incidents.error} onRetry={incidents.reload} /> : null}
      {!incidents.data && !incidents.error ? <SkeletonBlock height={260} /> : null}
      {incidents.data && !items.length ? (
        <section className="card">
          <EmptyState title="No incidents" icon="layers">A burst of matches from one notice is grouped here.</EmptyState>
        </section>
      ) : null}
      {items.map((inc) => (
        <IncidentCard
          key={inc.id}
          inc={inc}
          matches={(matches.data?.items ?? []).filter((m) => m.notice_id === inc.notice_id)}
          loading={matches.loading && !matches.data}
          notice={byNotice.get(inc.notice_id)}
          medName={medName}
          canAct={canAct}
        />
      ))}
      {items.length ? (
        <div className="in-note">
          <Icon name="layers" size={18} />
          <span>Grouping keeps the burst together. Each licence still needs its own decision from a person.</span>
        </div>
      ) : null}
    </div>
  );
}

function IncidentCard({
  inc,
  matches,
  loading,
  notice,
  medName,
  canAct,
}: {
  inc: WatchIncident;
  matches: WatchMatch[];
  loading: boolean;
  notice?: { title: string; regulator: string; published_on?: string | null };
  medName: Map<string, string | undefined>;
  canAct: boolean;
}) {
  const waiting = matches.filter((m) => m.status === "open").length;
  const heading = notice?.title ?? inc.notice_id;
  return (
    <section className="card in-card" id={inc.id} aria-label={`Incident ${inc.id}`}>
      <div className="in-head">
        <div className="in-head-main">
          <span className="in-chips">
            <SeverityBadge severity={inc.severity} />
            <Pill tone="neutral" size="sm">{inc.status === "open" ? "Open" : "Closed"}</Pill>
            <span className="in-code">{inc.id}</span>
          </span>
          <h2 className="serif in-title">{heading}</h2>
          <Link to={`/watch/notices/${inc.notice_id}`} className="sub truncate">
            {notice ? `${inc.site ? `${inc.site} · ` : ""}${notice.regulator}${notice.published_on ? ` · ${formatDate(notice.published_on)}` : ""}` : inc.notice_id}
          </Link>
        </div>
        <div className="in-nums">
          <span className="serif in-num">{inc.match_count}</span>
          <span className={`serif in-num ${waiting ? "in-num-look" : ""}`}>{loading ? "–" : waiting}</span>
          <span className="sub">licences matched</span>
          <span className="sub">waiting for a person</span>
        </div>
      </div>
      <div className="tbl" style={{ ["--tbl-cols" as string]: COLS }}>
        <div className="tbl-head">
          <span>Licence or case</span>
          <span>Confidence</span>
          <span>Status</span>
          <span style={{ textAlign: "right" }}>Your decision</span>
        </div>
        {loading ? <SkeletonBlock height={64} /> : null}
        {!loading && !matches.length ? <EmptyState title="No matches in this incident" /> : null}
        {matches.map((m) => {
          const med = m.target_type === "licence" && m.target_id ? medName.get(m.target_id) : undefined;
          return (
            <div key={m.id} className="tbl-row hov">
              <span className="in-cell">
                <span className="in-name truncate">
                  {m.target_type === "case" && m.target_id ? (
                    <Link to={`/cases/${m.target_id}`}>Case {m.target_id}</Link>
                  ) : m.target_id ? (
                    `${m.target_type === "licence" ? "Licence" : "Site"} ${m.target_id}`
                  ) : (
                    "No match, stored only"
                  )}
                </span>
                <span className="sub truncate" title={med ?? m.match_basis.join(" · ")}>
                  {med ?? (m.match_basis.join(" · ") || "No basis recorded")}
                </span>
              </span>
              <span>
                <ConfidenceChip c={m.match_confidence} />
              </span>
              <span>
                <MatchStatusPill s={m.status} />
              </span>
              <span className="in-act">
                <MatchActions match={m} noticeTitle={notice?.title} canAct={canAct} />
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );
}
