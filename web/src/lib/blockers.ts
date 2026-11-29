// What still blocks a case, as plain sentences people can act on. The server names its rules
// for what must hold ("Blocking checks clear"); read on their own those sound like good news.
// A failed rule is said as the problem instead, and rules of one kind are grouped: one line
// for all the checks, one for the company questions, one for the review threads.
import type { GuardResult } from "../api/types";
import { GUARD_FAILED } from "./labels";

export type BlockerLink = "checks" | "questions" | "threads";

export interface Blocker {
  key: string;
  /** The problem in one sentence, such as "2 questions are waiting for the company's answer". */
  title: string;
  /** The case tab that resolves it. */
  link?: BlockerLink;
  /** One line per item, for checks: "LBL-02 Leaflet dose in every language · Skipped". */
  items: { text: string; checkId: string | null }[];
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "LBL-02 Leaflet dose in every language is Skipped." -> "LBL-02 Leaflet dose in every language · Skipped" */
export function checkLine(detail: string | null | undefined): string {
  if (!detail) return "A blocking check";
  const m = detail.match(/^(.*) is ([^.]+)\.?$/);
  return m ? `${m[1]} · ${m[2]}` : detail.replace(/\.$/, "");
}

export function blockersOf(guards: GuardResult[]): Blocker[] {
  const failed = guards.filter((g) => !g.passed);
  const out: Blocker[] = [];

  const checks = failed.filter((g) => g.guard === "blocking_checks_clear");
  if (checks.length) {
    out.push({
      key: "checks",
      title: `${plural(checks.length, "check still needs", "checks still need")} a person`,
      link: "checks",
      items: checks.map((g) => ({ text: checkLine(g.detail), checkId: g.check_id ?? null })),
    });
  }

  const questions = failed.filter((g) => g.guard === "no_open_questions");
  if (questions.length) {
    const drafts = questions.filter((g) => /draft/i.test(g.detail ?? "")).length;
    const waiting = questions.length - drafts;
    const parts = [
      waiting ? `${plural(waiting, "question is", "questions are")} waiting for the company's answer` : null,
      drafts ? `${plural(drafts, "drafted question is", "drafted questions are")} not sent or closed yet` : null,
    ].filter(Boolean);
    out.push({ key: "questions", title: parts.join(", and ").replace(/^./, (c) => c.toUpperCase()), link: "questions", items: [] });
  }

  const threads = failed.filter((g) => g.guard === "no_open_threads");
  if (threads.length) {
    out.push({ key: "threads", title: `${plural(threads.length, "review thread is", "review threads are")} still open`, link: "threads", items: [] });
  }

  for (const g of failed) {
    if (["blocking_checks_clear", "no_open_questions", "no_open_threads"].includes(g.guard)) continue;
    out.push({
      key: `${g.guard}-${out.length}`,
      title: GUARD_FAILED[g.guard] ?? g.detail ?? g.guard,
      items: g.detail && GUARD_FAILED[g.guard] ? [{ text: g.detail, checkId: g.check_id ?? null }] : [],
    });
  }
  return out;
}
