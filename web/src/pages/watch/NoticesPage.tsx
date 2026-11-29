// Foreign notices: every notice from foreign regulators, including unmatched ones and
// retractions. Nothing is dropped. Severity is set first by code.
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api, type NoticeSummary } from "../../api";
import { EmptyState, ErrorState, Icon, PageHeader, Pill, SeverityBadge, SkeletonBlock, SyntheticTag } from "../../components";
import { useApi } from "../../hooks/useApi";
import { formatDate } from "../../lib/format";
import "./notices.css";

type Show = "all" | "urgent" | "review" | "unmatched" | "matched" | "changed";

const COLS = "110px minmax(0, 1fr) 150px 120px";

const FILTERS: { key: Show; label: string; test: (n: NoticeSummary) => boolean }[] = [
  { key: "all", label: "All", test: () => true },
  { key: "urgent", label: "Urgent", test: (n) => n.severity === "urgent" },
  { key: "review", label: "Review", test: (n) => n.severity === "review" },
  { key: "unmatched", label: "Unmatched", test: (n) => n.unmatched },
  { key: "matched", label: "Matched", test: (n) => !n.unmatched },
  { key: "changed", label: "Revised or retracted", test: (n) => n.retracted || n.latest_revision > 1 },
];

export default function NoticesPage() {
  const [show, setShow] = useState<Show>("all");
  const { data, error, loading, reload } = useApi(() => api.listNotices({ limit: 200 }), []);
  const all = data?.items ?? [];
  const rows = useMemo(() => {
    const f = FILTERS.find((x) => x.key === show)!;
    return all.filter(f.test).sort((a, b) => (b.published_on ?? b.fetched_at).localeCompare(a.published_on ?? a.fetched_at));
  }, [all, show]);
  const count = (f: (n: NoticeSummary) => boolean) => all.filter(f).length;
  const unmatched = count((n) => n.unmatched);

  return (
    <div className="nt-page">
      <PageHeader
        title="Foreign notices"
        subtitle="What foreign regulators published, as fetched. A notice that matches nothing stays here on purpose."
        status={<SyntheticTag label="Reference Agency A and B are fictional" />}
        actions={
          <span className="seg nt-seg" role="group" aria-label="Filter notices">
            {FILTERS.map((f) => (
              <button key={f.key} type="button" className="seg-item" aria-pressed={show === f.key} onClick={() => setShow(f.key)}>
                {f.label}
                {data ? <span className="seg-count">{count(f.test)}</span> : null}
              </button>
            ))}
          </span>
        }
      />
      <section className="card stats" aria-label="Notice counts">
        <div className="stat">
          <span className="stat-value nt-stat-num">{data ? all.length : "–"}</span>
          <span className="stat-label">Notices</span>
        </div>
        <div className="stat">
          <span className="stat-value nt-stat-num nt-held">{data ? count((n) => n.severity === "urgent") : "–"}</span>
          <span className="stat-label">Urgent</span>
        </div>
        <div className="stat">
          <span className={`stat-value nt-stat-num ${unmatched ? "nt-look" : ""}`}>{data ? unmatched : "–"}</span>
          <span className="stat-label">Unmatched, kept</span>
        </div>
        <div className="stat">
          <span className="stat-value nt-stat-num">{data ? count((n) => n.retracted || n.latest_revision > 1) : "–"}</span>
          <span className="stat-label">Revised or retracted</span>
        </div>
      </section>
      <div className="nt-note">
        <Icon name="shield" size={18} />
        <span>Severity is set by code first, so people are alerted at once. An explanation written later can raise it, never lower it.</span>
      </div>
      {error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : (
        <section className="card nt-list" aria-label="Foreign notices">
          <div className="tbl" style={{ ["--tbl-cols" as string]: COLS }}>
            <div className="tbl-head">
              <span>Severity</span>
              <span>Notice</span>
              <span>Matches</span>
              <span>Published</span>
            </div>
            {loading && !data ? (
              <>
                <SkeletonBlock height={64} />
                <SkeletonBlock height={64} />
                <SkeletonBlock height={64} />
              </>
            ) : null}
            {data && !rows.length ? <EmptyState title="No notices match" icon="radar">Choose another filter to see more.</EmptyState> : null}
            {rows.map((n) => (
              <Link key={n.id} to={`/watch/notices/${n.id}`} className="tbl-row hov">
                <span>
                  <SeverityBadge severity={n.severity} />
                </span>
                <span className="nt-name">
                  <span className="nt-title truncate" title={n.title}>
                    {n.title}
                  </span>
                  <span className="sub truncate" title={`${n.regulator} · ${n.id}`}>
                    {n.regulator} · {n.id}
                    {n.retracted ? " · retracted" : n.latest_revision > 1 ? " · revised" : ""}
                  </span>
                </span>
                {/* TODO(api): the board's row status ("Review" / "Dismissed") needs a review status on NoticeSummary — see docs/implementation/BACKEND_GAPS.md */}
                <span>
                  {n.unmatched ? (
                    <Pill tone="neutral" size="sm" title="No licence, case or site matched. Kept so it can be found later.">
                      No match, kept
                    </Pill>
                  ) : (
                    <Pill tone="accent" size="sm">
                      {n.match_count} match{n.match_count === 1 ? "" : "es"}
                    </Pill>
                  )}
                </span>
                <span className="sub nowrap">{formatDate(n.published_on)}</span>
              </Link>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
