// How long an assistant answer took, step by step, from the status lines the agent sends while it works.
import type { AssistantEvent } from "../api/types";

type Status = Extract<AssistantEvent, { type: "status" }>;
export type Stage = Status["stage"];

/** Seconds per step: each step lasts until the next one starts, the last until the answer arrived. A step that ran twice (a retry) adds up. */
export function stepTimes(statuses: Status[], totalSeconds: number): { stage: Stage; seconds: number }[] {
  const out: { stage: Stage; seconds: number }[] = [];
  statuses.forEach((st, i) => {
    const end = i + 1 < statuses.length ? statuses[i + 1].seconds : Math.max(st.seconds, totalSeconds);
    const took = Math.max(0, end - st.seconds);
    const same = out.find((o) => o.stage === st.stage);
    if (same) same.seconds += took;
    else out.push({ stage: st.stage, seconds: took });
  });
  return out;
}

/** "0.8 s", "7.4 s", "23 s". */
export function seconds(n: number): string {
  return `${n < 10 ? n.toFixed(1) : Math.round(n)} s`;
}
