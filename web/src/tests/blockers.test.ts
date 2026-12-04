import { describe, expect, it } from "vitest";
import { blockersOf, checkLine } from "../lib/blockers";

const fail = (guard: string, detail: string, check_id: string | null = null) => ({ guard, passed: false, detail, check_id });
const pass = (guard: string) => ({ guard, passed: true, detail: null, check_id: null });

describe("blockersOf", () => {
  it("groups checks, questions and threads into one line each, said as the problem", () => {
    const groups = blockersOf([
      fail("blocking_checks_clear", "LBL-02 Leaflet dose in every language is Skipped.", "cr-1"),
      fail("blocking_checks_clear", "QUAL-03 Stability report present is Held.", "cr-2"),
      fail("no_open_questions", "Question q-1 is sent."),
      fail("no_open_questions", "Question q-2 is sent."),
      fail("no_open_threads", "Open comment on QUAL-07.", "cr-2"),
      pass("current_recommendation"),
    ]);
    expect(groups.map((g) => g.title)).toEqual([
      "2 checks still need a person",
      "2 questions are waiting for the company's answer",
      "1 review thread is still open",
    ]);
    expect(groups[0].items).toEqual([
      { text: "LBL-02 Leaflet dose in every language · Skipped", checkId: "cr-1" },
      { text: "QUAL-03 Stability report present · Held", checkId: "cr-2" },
    ]);
    expect(groups.map((g) => g.link)).toEqual(["checks", "questions", "threads"]);
  });
  it("tells drafts apart from questions waiting for an answer", () => {
    const [q] = blockersOf([fail("no_open_questions", "Question q-1 is a draft not yet sent or closed."), fail("no_open_questions", "Question q-2 is sent.")]);
    expect(q.title).toBe("1 question is waiting for the company's answer, and 1 drafted question is not sent or closed yet");
  });
  it("says other rules as the problem", () => {
    const [b] = blockersOf([fail("current_recommendation", "Recommendation v1 is older than the latest checks.")]);
    expect(b.title).toBe("The AI's recommendation is out of date");
    expect(blockersOf([pass("current_recommendation")])).toEqual([]);
  });
  it("reads a check line without inventing one", () => {
    expect(checkLine("Something else.")).toBe("Something else");
    expect(checkLine(null)).toBe("A blocking check");
  });
});
