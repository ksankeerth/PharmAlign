// Matches: what a notice may affect. Each open match waits for a person, who dismisses
// it with a reason or opens a reliance re-review (which creates a case). Low-confidence
// matches are never closed by code.
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api, type CaseDetail, type WatchMatch } from "../../api";
import { useSession } from "../../app/session";
import { EmptyState, ErrorState, Icon, PageHeader, Pill, SkeletonBlock } from "../../components";
import { useApi } from "../../hooks/useApi";
import { formatDateTime } from "../../lib/format";
import { MatchActions } from "./shared";
import "./matches.css";
import { actsAs } from "../../lib/roles";

type Filter = "open" | "all" | "dismissed" | "rereview_opened";

const COLS = "minmax(0, 1fr) minmax(0, 1fr) 110px 250px";
const FILTERS: { key: Filter; label: string }[] = [
  { key: "open", label: "Open" },
  { key: "rereview_opened", label: "Re-review opened" },
  { key: "dismissed", label: "Dismissed" },
  { key: "all", label: "All" },
];

/** Confidence as the board draws it: one word and a dot. Exported for the Incidents page. */
export function ConfidenceChip({ c }: { c: WatchMatch["match_confidence"] }) {
  if (c === "low") return <Pill tone="held" size="sm" title="Low confidence. Code never closes this match; a person decides.">Low</Pill>;
  if (c === "medium") return <Pill tone="look" size="sm" title="Medium confidence">Medium</Pill>;
  return <Pill tone="pass" size="sm" title="High confidence">High</Pill>;
}

/** The approval each case or licence target relies on, joined in the browser from the reliance basis lists. */
export function useRelianceFor(matches: WatchMatch[]) {
  const targets = useMemo(() => {
    const seen = new Map<string, WatchMatch>();
    for (const m of matches) if ((m.target_type === "case" || m.target_type === "licence") && m.target_id) seen.set(`${m.target_type}:${m.target_id}`, m);
    return [...seen.entries()];
  }, [matches]);
  const key = targets.map(([k]) => k).join(",");
  const rel = useApi(
    async () => {
      const out = new Map<string, string>();
      await Promise.all(
        targets.map(async ([k, m]) => {
          try {
            const page = m.target_type === "case" ? await api.listCaseRelianceBasis(m.target_id!) : await api.listLicenceRelianceBasis(m.target_id!);
            if (page.items.length) out.set(k, page.items.map((b) => `${b.regulator} ${b.approval_ref}`).join(", "));
          } catch {
            // The page still works without the join; the line just stays out.
          }
        }),
      );
      return out;
    },
    [key],
    { enabled: targets.length > 0 },
  );
  return rel.data;
}

export default function MatchesPage() {
  const { view } = useSession();
  const canAct = actsAs(view, "case_officer");
  const [filter, setFilter] = useState<Filter>("open");
  const [opened, setOpened] = useState<CaseDetail | null>(null);
  const matches = useApi(() => api.listMatches({ limit: 200 }), []);
  const notices = useApi(() => api.listNotices({ limit: 200 }), []);
  const byNotice = useMemo(() => new Map((notices.data?.items ?? []).map((n) => [n.id, n])), [notices.data]);
  const all = matches.data?.items ?? [];
  const reliance = useRelianceFor(all);
  const rows = all.filter((m) => filter === "all" || m.status === filter);
  const open = all.filter((m) => m.status === "open");
  const low = open.filter((m) => m.match_confidence === "low");
  const countOf = (f: Filter) => (f === "all" ? all.length : all.filter((m) => m.status === f).length);

  return (
    <div className="mt-page">
      <PageHeader
        title="Matches"
        subtitle="Where a foreign notice may affect a licence or a case. A person decides every match."
        actions={
          <span className="seg mt-seg" role="group" aria-label="Filter matches">
            {FILTERS.map((f) => (
              <button key={f.key} type="button" className="seg-item" aria-pressed={filter === f.key} onClick={() => setFilter(f.key)}>
                {f.label}
                {matches.data ? <span className="seg-count">{countOf(f.key)}</span> : null}
              </button>
            ))}
          </span>
        }
      />
      {opened ? (
        <div className="mt-note mt-note-pass" role="status">
          <Icon name="check" size={18} />
          <span>
            <b>Re-review opened as {opened.id}.</b> The case re-runs the checks that relied on the foreign approval. <Link to={`/cases/${opened.id}`}>Open {opened.id}</Link>
          </span>
        </div>
      ) : null}
      {!canAct ? (
        <div className="mt-note mt-note-neutral">
          <Icon name="info" size={18} />
          <span>You can read matches here. Case Officers dismiss them or open a re-review.</span>
        </div>
      ) : null}
      {low.length ? (
        <div className="mt-note mt-note-look">
          <Icon name="eye" size={18} />
          <span>
            <b>
              {low.length} low-confidence match{low.length === 1 ? "" : "es"} need{low.length === 1 ? "s" : ""} a person.
            </b>{" "}
            The notice names something similar but not certain. Code never closes these.
          </span>
        </div>
      ) : null}
      {matches.error ? (
        <ErrorState error={matches.error} onRetry={matches.reload} />
      ) : (
        <section className="card mt-list" aria-label="Matches">
          <div className="tbl" style={{ ["--tbl-cols" as string]: COLS }}>
            <div className="tbl-head">
              <span>Notice</span>
              <span>May affect</span>
              <span>Confidence</span>
              <span style={{ textAlign: "right" }}>Your decision</span>
            </div>
            {matches.loading && !matches.data ? (
              <>
                <SkeletonBlock height={64} />
                <SkeletonBlock height={64} />
                <SkeletonBlock height={64} />
              </>
            ) : null}
            {matches.data && !rows.length ? (
              <EmptyState title={filter === "open" ? "No open matches" : "No matches"} icon="link">
                {filter === "open" ? "Every match has been decided." : "Nothing in this view."}
              </EmptyState>
            ) : null}
            {rows.map((m) => {
              const n = byNotice.get(m.notice_id);
              const relied = m.target_id ? reliance?.get(`${m.target_type}:${m.target_id}`) : undefined;
              const noTarget = m.target_type === "none" || !m.target_id;
              const basis = m.match_basis.join(" · ");
              return (
                <div key={m.id} className="tbl-row hov">
                  <span className="mt-cell">
                    <Link to={`/watch/notices/${m.notice_id}`} className="mt-title truncate mt-link" title={n?.title ?? m.notice_id}>
                      {n?.title ?? m.notice_id}
                    </Link>
                    <span className="sub truncate" title={n?.regulator}>
                      {n?.regulator ?? "Notice details loading"}
                    </span>
                  </span>
                  <span className="mt-cell">
                    {/* TODO(api): the board's "Manufacturing site: Example Pharma, Plant 7" needs a site name on the match — see docs/implementation/BACKEND_GAPS.md */}
                    {noTarget ? (
                      <span className="mt-title truncate">No match, stored only</span>
                    ) : m.target_type === "case" ? (
                      <span className="mt-title truncate" title={relied ? `Approval relied on: ${relied}` : undefined}>
                        <Link to={`/cases/${m.target_id}`}>{m.target_id}</Link>
                        {relied ? " · approval relied on" : ""}
                      </span>
                    ) : (
                      <span className="mt-title truncate" title={relied ? `Approval relied on: ${relied}` : undefined}>
                        {m.target_type === "licence" ? "Licence " : "Site "}
                        {m.target_id}
                        {relied ? " · approval relied on" : ""}
                      </span>
                    )}
                    <span className="sub truncate" title={[relied, basis].filter(Boolean).join(" · ")}>
                      {relied ? `${relied} · ` : ""}
                      {basis || "No basis recorded"}
                    </span>
                  </span>
                  <span>
                    <ConfidenceChip c={m.match_confidence} />
                  </span>
                  <span className="mt-act">
                    {m.status === "open" ? (
                      <MatchActions match={m} noticeTitle={n?.title} canAct={canAct} onRereview={(c) => setOpened(c)} />
                    ) : (
                      <span className="sub clamp2" title={m.reason ?? undefined}>
                        {m.status === "dismissed" ? "Dismissed" : "Re-review opened"}
                        {m.decided_at ? ` ${formatDateTime(m.decided_at)}` : ""}
                        {m.reason ? ` · ${m.reason}` : ""}{" "}
                        {m.rereview_case_id ? <Link to={`/cases/${m.rereview_case_id}`}>Open {m.rereview_case_id}</Link> : null}
                      </span>
                    )}
                  </span>
                </div>
              );
            })}
          </div>
        </section>
      )}
      <p className="sub mt-foot">Decided matches keep their reason in the audit log.</p>
    </div>
  );
}
