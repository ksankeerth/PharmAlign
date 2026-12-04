// The dossier page beside its citations. DossierPageView shows one page with cited
// quotes marked, and any hidden text apart from what agents read. SourceCard shows a
// passage from outside the dossier: a clause, a reference approval or a foreign notice.
import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { api } from "../../api";
import type { DossierDocument } from "../../api/types";
import { Button, ErrorState, Icon, Pill, SkeletonLines, TextInput } from "../../components";
import { useApi } from "../../hooks/useApi";
import "./evidence.css";
import { describeSource, parseAnchor } from "./shared";

/** Marks each quote that appears on the page. A quote not found is listed by the caller. */
function Marked({ text, quotes }: { text: string; quotes: string[] }): ReactNode {
  const usable = quotes.filter((q) => q.trim() && text.includes(q));
  if (!usable.length) return text;
  const pattern = new RegExp(`(${usable.map((q) => q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "g");
  return text.split(pattern).map((part, i) => (i % 2 === 1 ? <mark key={i} className="hl">{part}</mark> : part));
}

export function HiddenText({ text }: { text: string }) {
  return (
    <section className="cw-hidden-text" aria-label="Hidden text found on this page">
      <div className="cw-hidden-text-head">
        <Icon name="eye-off" />
        <span>Hidden text. Not part of the visible page</span>
      </div>
      <div className="small">It was removed from what agents read, and is shown here only for a person to review. It has no effect on any check.</div>
      <pre>{text}</pre>
    </section>
  );
}

export interface DossierPageViewProps {
  documentId: string;
  page: number;
  docs?: DossierDocument[];
  /** Quotes to mark on this page. */
  quotes?: string[];
  /** Lets the person move through the document. Without it the page is fixed. */
  onNavigate?: (page: number) => void;
  /** Pages of this document a check cites, or that hold hidden text. Offered in the header to jump to. */
  markedPages?: { page: number; suspect: boolean }[];
}

export function DossierPageView({ documentId, page, docs, quotes = [], onNavigate, markedPages = [] }: DossierPageViewProps) {
  const doc = docs?.find((d) => d.id === documentId);
  const { data, error, loading, reload } = useApi(() => api.getDossierPage(documentId, page), [documentId, page], { live: false });
  const [pageInput, setPageInput] = useState(String(page));
  useEffect(() => setPageInput(String(page)), [page]);
  const last = doc?.pages ?? null;
  const arabic = doc?.language === "ar";
  const go = () => {
    const n = Number(pageInput);
    if (Number.isInteger(n) && n >= 1 && (last === null || n <= last)) onNavigate?.(n);
    else setPageInput(String(page));
  };
  const missing = data ? quotes.filter((q) => q.trim() && !data.text.includes(q)).length : 0;

  return (
    <section className="ev-viewer" aria-label={`${doc?.filename ?? documentId}, page ${page}`}>
      <div className="ev-viewer-head">
        <span className="ev-viewer-name">
          <Icon name="file-text" size={16} />
          <span className="truncate" title={doc?.filename ?? documentId}>
            {doc?.filename ?? documentId}
          </span>
          {arabic ? <span className="chip">Arabic</span> : null}
          {data?.suspect ? (
            <Pill tone="held" size="sm">
              Suspect page
            </Pill>
          ) : null}
        </span>
        {onNavigate && markedPages.length ? (
          <label className="ev-cited-pages">
            <span className="sub nowrap">Cited pages</span>
            <select
              className="input select ev-cited-select"
              value={markedPages.some((m) => m.page === page) ? String(page) : ""}
              onChange={(e) => e.target.value && onNavigate(Number(e.target.value))}
            >
              {markedPages.some((m) => m.page === page) ? null : <option value="">Page {page}</option>}
              {markedPages.map((m) => (
                <option key={m.page} value={m.page}>
                  Page {m.page}
                  {m.suspect ? " · hidden text" : " · cited"}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <span className="sub nowrap num">
            Page {page}
            {last ? ` of ${last}` : ""}
          </span>
        )}
      </div>
      <article className="ev-sheet">
        <span className="ev-sheet-label">
          {doc?.module ? `Module ${doc.module} · ` : ""}Page {page} · as stored
        </span>
        {error ? (
          <ErrorState error={error} onRetry={reload} />
        ) : !data ? (
          loading ? <SkeletonLines lines={6} /> : null
        ) : (
          <>
            <div className={`ev-sheet-body${arabic ? " ar" : ""}`} {...(arabic ? { dir: "rtl", lang: "ar" } : {})}>
              {data.text.trim() ? <Marked text={data.text} quotes={quotes} /> : <span className="sub">This page has no readable text.</span>}
            </div>
            {missing && data.text.trim() ? <p className="ev-note">{missing === 1 ? "One quote is" : `${missing} quotes are`} not found word for word on this page.</p> : null}
            {data.hidden_text ? <HiddenText text={data.hidden_text} /> : null}
          </>
        )}
      </article>
      {onNavigate ? (
        <nav className="ev-pager ev-pager-foot" aria-label="Pages">
          <Button size="sm" variant="ghost" icon="chevron-left" aria-label="Previous page" disabled={page <= 1} onClick={() => onNavigate(page - 1)} />
          <label className="nowrap" htmlFor={`pg-${documentId}`}>
            Page
          </label>
          <TextInput
            id={`pg-${documentId}`}
            inputMode="numeric"
            value={pageInput}
            onChange={(e) => setPageInput(e.target.value)}
            onBlur={go}
            onKeyDown={(e) => {
              if (e.key === "Enter") go();
            }}
          />
          <span className="nowrap num">of {last ?? "?"}</span>
          <Button size="sm" variant="ghost" icon="chevron-right" aria-label="Next page" disabled={last !== null && page >= last} onClick={() => onNavigate(page + 1)} />
        </nav>
      ) : null}
    </section>
  );
}

/** A cited passage from outside the dossier, shown beside the page. */
export function SourceCard({ anchor, quote, children }: { anchor: string; quote: string; children?: ReactNode }) {
  const a = parseAnchor(anchor);
  return (
    <div className="cw-source-card">
      <div className="row">
        <Icon name={a.kind === "notice" ? "globe" : "book"} size={14} />
        <strong>{describeSource(anchor)}</strong>
        {a.kind === "notice" ? <Link to={`/watch/notices/${a.doc}`}>Open notice</Link> : null}
      </div>
      <blockquote className="evidence-quote">{quote}</blockquote>
      <code className="xsmall muted cw-clip">{anchor}</code>
      {children}
    </div>
  );
}
