import { describe, expect, it } from "vitest";
import { sourceLabel } from "../lib/assistantSource";

const cite = (source: "knowledge" | "case_file" | "notice") =>
  ({ anchor: "a:v1:c1", quote: "q", source, title: "t", document_id: "d", document_version_id: null, legal_status: null, article: null, page: null }) as never;

describe("where a case answer came from", () => {
  it("says knowledge base only when every source is the knowledge base", () => {
    expect(sourceLabel([cite("knowledge"), cite("knowledge")])?.label).toBe("From the knowledge base");
  });
  it("says foreign notice when the source is a notice", () => {
    expect(sourceLabel([cite("notice")])).toEqual({ label: "From a foreign notice", icon: "radar" });
  });
  it("names both when an answer cites both", () => {
    expect(sourceLabel([cite("knowledge"), cite("notice")])?.label).toBe("From the knowledge base and a foreign notice");
  });
  it("leaves a case-file answer, or one without citations, to the new-reading label", () => {
    expect(sourceLabel([cite("knowledge"), cite("case_file")])).toBeNull();
    expect(sourceLabel([])).toBeNull();
  });
});
