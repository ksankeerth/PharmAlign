import { describe, expect, it } from "vitest";
import { seconds, stepTimes } from "../lib/assistantTimings";

const status = (stage: "understanding" | "searching" | "writing" | "checking", s: number) => ({ type: "status" as const, stage, seconds: s });

describe("assistant step times", () => {
  it("gives each step the time until the next one, and the last until the answer came", () => {
    const steps = stepTimes([status("understanding", 0), status("searching", 1.2), status("writing", 2.5), status("checking", 6.1)], 7);
    expect(steps.map((s) => [s.stage, Number(s.seconds.toFixed(1))])).toEqual([
      ["understanding", 1.2],
      ["searching", 1.3],
      ["writing", 3.6],
      ["checking", 0.9],
    ]);
  });

  it("adds up a step that ran twice", () => {
    const steps = stepTimes([status("writing", 1), status("checking", 3), status("writing", 4), status("checking", 6)], 7);
    expect(steps.map((s) => [s.stage, s.seconds])).toEqual([
      ["writing", 4],
      ["checking", 2],
    ]);
  });

  it("is empty without status lines, and prints seconds plainly", () => {
    expect(stepTimes([], 5)).toEqual([]);
    expect([seconds(0.84), seconds(7.4), seconds(23.4)]).toEqual(["0.8 s", "7.4 s", "23 s"]);
  });
});
