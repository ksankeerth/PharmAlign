// GuardList: shows the guards behind an action. Pass the `failed` list from a 409
// (ApiError.failed) to explain a refusal, or a full list (PromotionCheck.guards,
// SigningPackage.guards) to show what is clear and what still blocks.
// Each guard links to its check when it carries a check id and `checkHref` is given.
import { Link } from "react-router-dom";
import type { GuardResult } from "../api/types";
import { GUARD_FAILED, GUARD_LABEL, humanize } from "../lib/labels";
import { Icon } from "./Icon";

export interface GuardListProps {
  guards: GuardResult[];
  title?: string;
  /** Builds a link for a guard tied to a check result. */
  checkHref?: (checkResultId: string) => string;
  /** Hide passing guards (default false). */
  onlyFailed?: boolean;
}

/** A detail that only repeats the name ("Promoted by a case officer.") is left out. */
function sameWords(a: string, b: string): boolean {
  const norm = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  return norm(a) === norm(b);
}

export function GuardList({ guards, title, checkHref, onlyFailed }: GuardListProps) {
  const nameOf = (g: GuardResult) => (!g.passed && GUARD_FAILED[g.guard]) || GUARD_LABEL[g.guard] || humanize(g.guard);
  // Two rules can say the same thing (open threads and open comments); a passing pair is shown once.
  const seen = new Set<string>();
  const shown = (onlyFailed ? guards.filter((g) => !g.passed) : guards).filter((g) => {
    if (!g.passed) return true;
    const key = nameOf(g);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const failed = guards.filter((g) => !g.passed).length;
  return (
    <section className={`guards ${failed ? "guards-failed" : "guards-ok"}`} aria-label={title ?? "Guards"} role={failed ? "alert" : undefined}>
      <div className="guards-head">
        <Icon name={failed ? "lock" : "check"} />
        <strong>{title ?? (failed ? `${failed} guard${failed === 1 ? "" : "s"} failed` : "Every guard passes")}</strong>
      </div>
      <ul>
        {shown.map((g, i) => (
          <li key={`${g.guard}-${g.check_id ?? i}`} className={g.passed ? "guard-pass" : "guard-fail"}>
            <Icon name={g.passed ? "check" : "x"} label={g.passed ? "Passed" : "Failed"} />
            <div>
              <div className="guard-name">{nameOf(g)}</div>
              {g.detail && !sameWords(g.detail, (!g.passed && GUARD_FAILED[g.guard]) || GUARD_LABEL[g.guard] || "") ? (
                <div className="guard-detail">
                  {g.detail}
                  {g.check_id && checkHref ? (
                    <>
                      {" "}
                      <Link to={checkHref(g.check_id)}>Open check</Link>
                    </>
                  ) : null}
                </div>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
