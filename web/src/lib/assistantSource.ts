// The label on a case answer that says where it came from.
import type { AssistantEvent } from "../api/types";

type Citation = Extract<AssistantEvent, { type: "message" }>["citations"][number];

/** Where a case answer came from, by its citations' real source: the knowledge base, a foreign notice, or both. A notice is
 * not the knowledge base: it is a foreign regulator's notice, context and not a requirement here. Anything read from the case
 * file (or no citation at all) is a new reading, so this gives null and the caller says so. */
export function sourceLabel(citations: Citation[]): { label: string; icon: "book" | "radar" } | null {
  if (!citations.length || citations.some((c) => c.source === "case_file")) return null;
  const knowledge = citations.some((c) => c.source === "knowledge");
  const notice = citations.some((c) => c.source === "notice");
  if (knowledge && notice) return { label: "From the knowledge base and a foreign notice", icon: "book" };
  if (notice) return { label: "From a foreign notice", icon: "radar" };
  return { label: "From the knowledge base", icon: "book" };
}
