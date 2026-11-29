// "Where every application is": six stages from a company's submission to a licence on record, as one strip.
// Each number is a count of cases. Choosing a stage filters the queue below. Held files, files waiting for the company
// and the record outcomes sit under the strip as small filters. It uses only what the queue already loads, so no new API.
import { useOutletContext } from "react-router-dom";
import type { TourAnchors } from "../../app/WorkspaceTour";

export type JourneyState =
  | "intake"
  | "running"
  | "review"
  | "held"
  | "company"
  | "ready"
  | "awaiting"
  | "recording"
  | "recorded"
  | "on_hold"
  | "unknown"
  | "rejected"
  | "closed";

/** One case, as the journey needs it. */
export interface JourneyCase {
  state: JourneyState;
}

interface Stage {
  state: JourneyState;
  label: string;
  /** Completes "N cases ..." for the accessible name. */
  said: string;
}

const STAGES: Stage[] = [
  { state: "intake", label: "Received", said: "received" },
  { state: "running", label: "AI checks", said: "in AI checks" },
  { state: "review", label: "Officer review", said: "in officer review" },
  { state: "ready", label: "Ready to decide", said: "ready to decide" },
  { state: "awaiting", label: "To be signed", said: "to be signed" },
  { state: "recorded", label: "Licensed", said: "licensed" },
];

/** Branches off the main path. Each shows only when a case is there (or it is the filter in use): a 0 reads as a problem. */
const SIDE: { state: JourneyState; label: string; always?: boolean }[] = [
  { state: "held", label: "Held" },
  { state: "company", label: "Waiting for the company" },
  { state: "recording", label: "Being entered in the register" },
  { state: "on_hold", label: "Decision on hold" },
  { state: "unknown", label: "Register outcome unknown" },
  { state: "rejected", label: "Register refused the record" },
  { state: "closed", label: "Closed" },
];

interface Props {
  cases: JourneyCase[] | null;
  active: string;
  onPick: (s: JourneyState) => void;
}

export function CaseJourney({ cases, active, onPick }: Props) {
  const tour = useOutletContext<TourAnchors | null>();
  const n = (s: JourneyState) => (cases ? cases.filter((c) => c.state === s).length : null);
  const inProgress = cases ? cases.filter((c) => c.state !== "recorded" && c.state !== "closed").length : null;
  const side = SIDE.filter((s) => s.always || (n(s.state) ?? 0) > 0 || active === s.state);

  return (
    <section className="queue-section" aria-labelledby="queue-pipe" ref={tour?.journey} tabIndex={-1}>
      <div className="queue-section-head">
        <h2 id="queue-pipe">Where every application is</h2>
        <span className="sub">{inProgress === null || !cases ? "Counting cases" : `${cases.length} ${cases.length === 1 ? "case" : "cases"}, ${inProgress} still in progress`}</span>
      </div>
      <div className="card queue-strip">
        {STAGES.map((s) => {
          const count = n(s.state);
          return (
            <button
              key={s.state}
              type="button"
              className="queue-stage"
              aria-pressed={active === s.state}
              aria-label={count === null ? `${s.label}, counting` : `${count} ${count === 1 ? "case" : "cases"} ${s.said}`}
              onClick={() => onPick(s.state)}
            >
              <span className="queue-stage-label" aria-hidden="true">
                {s.label}
              </span>
              <span className="queue-stage-count" aria-hidden="true">
                <span className="queue-stage-n">{count ?? "…"}</span>
                {count === null ? null : <span className="queue-stage-unit">{count === 1 ? "case" : "cases"}</span>}
              </span>
            </button>
          );
        })}
      </div>
      <div className="queue-side" role="group" aria-label="Other places a case can be">
        {side.map((s) => (
          <button key={s.state} type="button" className="filter-chip" aria-pressed={active === s.state} onClick={() => onPick(s.state)}>
            {s.label} <strong>{n(s.state) ?? "…"}</strong>
          </button>
        ))}
      </div>
    </section>
  );
}
