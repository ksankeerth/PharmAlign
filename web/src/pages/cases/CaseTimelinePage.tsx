// Timeline: everything that happened on the case, by day: runs, comments, questions,
// recommendation versions and decisions, with who acted (person, agent or system).
import { useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api } from "../../api";
import type { TimelineEvent } from "../../api/types";
import { EmptyState, ErrorState, Icon, SkeletonLines, type IconName } from "../../components";
import { useApi } from "../../hooks/useApi";
import { formatDate, formatDateTime } from "../../lib/format";
import { useNames } from "./shared";
import "./timeline.css";

type Category = "all" | "runs" | "comments" | "questions" | "recommendations" | "decisions" | "foreign";
type Tone = "default" | "pass" | "look" | "held" | "error";

const CATEGORIES: { id: Category; label: string }[] = [
  { id: "all", label: "Everything" },
  { id: "runs", label: "Runs and checks" },
  { id: "comments", label: "Comments" },
  { id: "questions", label: "Questions" },
  { id: "recommendations", label: "Recommendations" },
  { id: "decisions", label: "Decisions" },
  { id: "foreign", label: "Foreign notices" },
];

function categoryOf(kind: string): Exclude<Category, "all"> {
  if (kind === "comment" || kind === "thread_resolved") return "comments";
  if (kind.startsWith("question") || kind === "notice_drafted") return "questions";
  if (kind === "recommendation") return "recommendations";
  if (kind === "promoted" || kind.startsWith("decision") || kind.startsWith("record") || kind === "applicant_told") return "decisions";
  if (kind === "foreign_notice" || kind === "rereview_opened") return "foreign";
  return "runs";
}

function toneOf(kind: string): Tone {
  if (kind === "check_held" || kind === "gate_refused" || kind === "decision_on_hold" || kind === "record_rejected" || kind === "decision_revoked") return "held";
  if (kind === "check_error") return "error";
  if (kind === "check_look" || kind === "challenge_disputed" || kind === "record_unknown" || kind === "foreign_notice" || kind === "no_source") return "look";
  if (kind === "decision_signed" || kind === "record_acknowledged" || kind === "promoted") return "pass";
  return "default";
}

function iconOf(e: TimelineEvent, tone: Tone): { name: IconName; cls: string } {
  if (tone === "held" || tone === "error") return { name: "alert-triangle", cls: tl(tone) };
  if (tone === "look") return { name: "sparkle", cls: tl("look") };
  if (tone === "pass") return { name: "check-double", cls: tl("pass") };
  if (categoryOf(e.kind) === "comments") return { name: "message", cls: "" };
  if (e.actor_type === "agent") return { name: "sparkle", cls: tl("accent") };
  if (e.actor_type === "person") return { name: "user", cls: tl("accent") };
  return { name: "settings", cls: "" };
}
const tl = (t: string) => `tl-ic-${t}`;

function hrefOf(caseId: string, ref: string | null): string | null {
  if (!ref) return null;
  if (ref.startsWith("cr-")) return `/cases/${caseId}/checks/${ref}`;
  if (ref.startsWith("th-")) return `/cases/${caseId}/threads`;
  if (ref.startsWith("q-")) return `/cases/${caseId}/questions`;
  if (ref.startsWith("dec-")) return `/cases/decisions/${ref}`;
  if (ref.startsWith("d-")) return `/cases/${caseId}/evidence?doc=${encodeURIComponent(ref)}&page=1`;
  if (/^n-\d/.test(ref)) return `/watch/notices/${ref}`;
  return null;
}

const ACTOR_KIND = { person: "", agent: "AI", system: "System" } as const;

/** Follows `next_cursor` until every event is loaded (filters and ordering run in the browser). */
async function loadAllEvents(caseId: string): Promise<TimelineEvent[]> {
  const all: TimelineEvent[] = [];
  let cursor: string | undefined;
  for (let i = 0; i < 100; i++) {
    const r = await api.getCaseTimeline(caseId, { limit: 200, ...(cursor ? { cursor } : {}) });
    all.push(...r.items);
    if (!r.next_cursor) break;
    cursor = r.next_cursor;
  }
  return all;
}

export default function CaseTimelinePage() {
  const { caseId = "" } = useParams();
  const names = useNames();
  const { data, error, reload } = useApi(() => loadAllEvents(caseId), [caseId]);
  const [category, setCategory] = useState<Category>("all");
  const [newestFirst, setNewestFirst] = useState(false);

  const days = useMemo(() => {
    const events = (data ?? []).filter((e) => category === "all" || categoryOf(e.kind) === category);
    const ordered = newestFirst ? [...events].reverse() : events;
    const map = new Map<string, TimelineEvent[]>();
    for (const e of ordered) {
      const day = formatDate(e.at);
      map.set(day, [...(map.get(day) ?? []), e]);
    }
    return [...map.entries()];
  }, [data, category, newestFirst]);

  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return <SkeletonLines lines={8} />;

  return (
    <div className="tl-page" data-tour="case-timeline">
      <div className="tl-bar">
        <div className="tl-chips" role="group" aria-label="Filter events">
          {CATEGORIES.map((c) => (
            <button key={c.id} type="button" className="filter-chip" aria-pressed={category === c.id} onClick={() => setCategory(c.id)}>
              {c.label}
            </button>
          ))}
        </div>
        <button type="button" className="tl-sort" onClick={() => setNewestFirst((v) => !v)} aria-label={`Order: ${newestFirst ? "newest first" : "oldest first"}. Switch order`}>
          {newestFirst ? "Newest first" : "Oldest first"}
          <Icon name={newestFirst ? "chevron-up" : "chevron-down"} size={14} />
        </button>
      </div>
      {days.length === 0 ? (
        <EmptyState title={data.length === 0 ? "Nothing has happened on this case yet" : "Nothing of this kind yet"}>
          {data.length === 0 ? "Events appear here as the case moves." : "Pick another filter to see other events."}
        </EmptyState>
      ) : null}
      <ol className="tl-days">
        {days.map(([day, events]) => (
          <li key={day} className="tl-day">
            <h2 className="tl-date">{day}</h2>
            <ul className="card tl-card" aria-label={day}>
              {events.map((e) => {
                const href = hrefOf(caseId, e.object_ref);
                const { name, cls } = iconOf(e, toneOf(e.kind));
                const kind = ACTOR_KIND[e.actor_type];
                const body = (
                  <>
                    <span className={`ic ${cls || "tl-ic"}`} aria-hidden="true">
                      <Icon name={name} size={15} />
                    </span>
                    <div className="tl-main">
                      <p className="tl-text">{e.summary}</p>
                      <p className="sub tl-who">
                        {names(e.actor_id)}
                        {kind ? ` · ${kind}` : ""} ·{" "}
                        <time className="tl-time" dateTime={e.at} title={formatDateTime(e.at)}>
                          {new Date(e.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                        </time>
                      </p>
                    </div>
                    <span className="tl-go" aria-hidden="true">
                      {href ? <Icon name="chevron-right" size={14} /> : null}
                    </span>
                  </>
                );
                return (
                  <li key={e.id} style={{ listStyle: "none" }}>
                    {href ? (
                      <Link to={href} className="tl-row">
                        {body}
                      </Link>
                    ) : (
                      <div className="tl-row">{body}</div>
                    )}
                  </li>
                );
              })}
            </ul>
          </li>
        ))}
      </ol>
    </div>
  );
}
