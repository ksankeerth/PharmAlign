// What the agents know: the library at a glance, for someone with no regulatory background.
// Built from the documents the library page already loads: kind, source, language and legal status.
import type { Document } from "../../api/types";
import type { RefCallback } from "react";
import "./library.css";

interface Item {
  doc: Document;
  legal: string | null;
}

const KIND: [string, (t: string) => boolean][] = [
  ["Laws and regulations", (t) => /law|regulation|decree|resolution/.test(t)],
  ["Guidelines and standards", (t) => /guideline|standard/.test(t)],
  ["Procedures and policies", (t) => /procedure|policy|service_card|form/.test(t)],
];
const OTHER_KIND = "Reports, labels and references";

const UAE = /^(uae|dubai|abu dhabi|sharjah)/i;
const GULF = /^(gcc|arab league|saudi|bahrain|oman|kuwait|qatar)/i;

function source(j: string): string {
  if (UAE.test(j)) return "UAE, federal and emirates";
  if (GULF.test(j)) return "Gulf and Arab region";
  if (/^international/i.test(j)) return "International (WHO, ICH and others)";
  return "Other regulators (EU, US, UK and others)";
}

export function documentCategory(t: string): string {
  return KIND.find(([, test]) => test(t))?.[0] ?? OTHER_KIND;
}

function tally(values: string[]): [string, number][] {
  const m = new Map<string, number>();
  values.forEach((v) => m.set(v, (m.get(v) ?? 0) + 1));
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
}

function Bars({ title, rows, total }: { title: string; rows: [string, number][]; total: number }) {
  return (
    <section className="card lib-card" aria-label={title}>
      <span className="lbl">{title}</span>
      {rows.map(([label, n]) => (
        <div key={label} className="lib-bar">
          <span className="truncate" title={label}>{label}</span>
          <span className="lib-track" aria-hidden="true">
            <span style={{ width: `${Math.max(3, (n / total) * 100)}%` }} />
          </span>
          <span className="lib-n">{n}</span>
        </div>
      ))}
    </section>
  );
}

/** Four count tiles, the category picker and where the documents come from. */
export function LibraryOverview({ items, category, onCategory, categoryAnchor, country = "the active country" }: {
  items: Item[] | null;
  category: string;
  onCategory: (category: string) => void;
  categoryAnchor?: RefCallback<HTMLElement>;
  country?: string;
}) {
  const docs = items ?? [];
  const total = docs.length;
  const inForce = docs.filter((r) => r.legal === "in_force").length;
  const publishers = new Set(docs.map((r) => r.doc.issuer)).size;
  const arabic = docs.filter((r) => r.doc.language === "ar").length;
  const categories = new Map(tally(docs.map((r) => documentCategory(r.doc.doc_type))));
  const labels = [...KIND.map(([label]) => label), OTHER_KIND];
  const top = Math.max(1, ...labels.map((l) => categories.get(l) ?? 0));
  const n = (v: number) => (items ? v.toLocaleString() : "…");

  return (
    <>
      <div className="card stats" role="group" aria-label="Library in numbers">
        <div className="stat">
          <span className="stat-value">{n(total)}</span>
          <span className="stat-label">Public documents</span>
        </div>
        <div className="stat">
          <span className="stat-value" style={{ color: "var(--pass)" }}>{n(inForce)}</span>
          <span className="stat-label">In force in {country}</span>
        </div>
        <div className="stat">
          <span className="stat-value">{n(publishers)}</span>
          <span className="stat-label">Publishers and regulators</span>
        </div>
        <div className="stat">
          <span className="stat-value">{items ? (arabic ? 2 : 1) : "…"}</span>
          <span className="stat-label">{arabic ? "Languages: English and Arabic" : "Language: English"}</span>
        </div>
      </div>

      <div className="lib-grid2">
        {items ? (
          <Bars title="Where they come from" rows={tally(docs.map((r) => source(r.doc.jurisdiction)))} total={total} />
        ) : (
          <section className="card lib-card" aria-hidden="true"><span className="lbl">Where they come from</span></section>
        )}
        <section ref={categoryAnchor} className="card lib-card" tabIndex={-1} aria-label="Document categories">
          <span className="lbl">What kind they are</span>
          {labels.map((label) => {
            const count = categories.get(label) ?? 0;
            return (
              <button type="button" key={label} className="lib-bar" aria-pressed={category === label}
                disabled={count === 0 && category !== label}
                onClick={() => onCategory(category === label ? "" : label)}>
                <span className="truncate" title={label}>{label}</span>
                <span className="lib-track" aria-hidden="true"><span style={{ width: `${count ? Math.max(3, (count / top) * 100) : 0}%` }} /></span>
                <span className="lib-n">{n(count)}</span>
              </button>
            );
          })}
        </section>
      </div>
    </>
  );
}
