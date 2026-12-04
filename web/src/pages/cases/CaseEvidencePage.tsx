// Evidence: the dossier beside the law. Documents by module, one page with its cited
// quotes marked, and on the right every check that cites it with the clause it rests on.
// A suspect page shows its hidden text separately, apart from what agents read.
import { useMemo } from "react";
import "./evidence.css";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { api } from "../../api";
import type { CheckDetail, DossierDocument, Evidence } from "../../api/types";
import { Callout, EmptyState, ErrorState, Icon, SeverityBadge, SkeletonBlock, StatusPill } from "../../components";
import { useApi } from "../../hooks/useApi";
import { DossierPageView, SourceCard } from "./EvidenceViewer";
import { parseAnchor, useCaseDocs, useSourceTitles } from "./shared";

/** The pages of one file worth jumping to: those a check cites, and those that held hidden text. */
function markedPagesOf(doc: DossierDocument | undefined, citedPages: Map<string, number[]>): { page: number; suspect: boolean }[] {
  if (!doc) return [];
  const pages = [...new Set([...doc.suspect_pages, ...(citedPages.get(doc.id) ?? [])])].sort((a, b) => a - b);
  return pages.map((page) => ({ page, suspect: doc.suspect_pages.includes(page) }));
}

interface Citation {
  check: CheckDetail;
  evidence: Evidence;
}

function citationsOf(checks: CheckDetail[]): Citation[] {
  const out: Citation[] = [];
  for (const check of checks) {
    const seen = new Set<string>();
    for (const e of [...check.evidence, ...check.extracted.flatMap((f) => f.evidence), ...(check.challenge?.evidence ?? [])]) {
      const key = e.anchor + e.quote;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ check, evidence: e });
    }
  }
  return out;
}

function DocumentList({
  docs,
  citedPages,
  citedBy,
  documentId,
  onOpen,
}: {
  docs: DossierDocument[];
  citedPages: Map<string, number[]>;
  citedBy: Map<string, number>;
  documentId: string;
  onOpen: (doc: string, page: number) => void;
}) {
  const cited = docs.filter((d) => citedBy.has(d.id)).length;
  return (
    <section className="card" aria-label="Dossier documents">
      <div className="ev-files-head">
        <span>
          {docs.length} file{docs.length === 1 ? "" : "s"}
        </span>
        <span className="sub">{cited} cited</span>
      </div>
      <nav className="tbl" aria-label="Dossier files">
        {docs.map((d) => {
          const pages = [...new Set([...d.suspect_pages, ...(citedPages.get(d.id) ?? [])])].sort((a, b) => a - b);
          const n = citedBy.get(d.id) ?? 0;
          const suspect = d.suspect_pages.length > 0;
          const meta = [d.module ? `Module ${d.module}` : "No module", d.pages ? `${d.pages} page${d.pages === 1 ? "" : "s"}` : null, d.language === "ar" ? "Arabic" : null, d.sequence > 1 ? `sequence ${d.sequence}` : null].filter(Boolean).join(" · ");
          return (
            <div key={d.id}>
              <button type="button" className="ev-file" aria-current={d.id === documentId} onClick={() => onOpen(d.id, pages[0] ?? 1)}>
                <Icon name="file-text" size={16} />
                <span className="ev-file-text">
                  <span className="ev-file-name truncate" title={d.filename}>
                    {d.filename}
                  </span>
                  <span className="ev-file-meta truncate" title={meta}>
                    {meta}
                  </span>
                </span>
                <span className="ev-file-end">
                  {suspect ? <Icon name="eye-off" size={14} className="ev-suspect-ic" label="Has suspect pages" /> : null}
                  {n ? (
                    <span className="count" title={`${n} check${n === 1 ? "" : "s"} cite this file`}>
                      {n}
                    </span>
                  ) : null}
                </span>
              </button>
            </div>
          );
        })}
      </nav>
    </section>
  );
}

function CitationsPanel({ caseId, citations, anchor }: { caseId: string; citations: Citation[]; anchor: string }) {
  const detail = useApi(() => api.getCase(caseId), [caseId], { live: false });
  const sourceOf = useSourceTitles(detail.data?.kb_snapshot_id);
  const onPage = citations.filter((c) => c.evidence.anchor === anchor);
  const checks = [...new Map(onPage.map((c) => [c.check.id, c.check])).values()];
  return (
    <aside className="card ev-aside" aria-label="Citations">
      <h2>Cited on this page{onPage.length ? ` (${onPage.length})` : ""}</h2>
      {onPage.length ? (
        onPage.map((c) => (
          <Link key={c.check.id + c.evidence.quote} to={`/cases/${caseId}/checks/${c.check.id}`} className="ev-cite">
            <span className="ev-cite-top">
              <StatusPill status={c.check.status} size="sm" />
              <span className="ev-cite-code">{c.check.check_id}</span>
            </span>
            <span className="ev-cite-name">{c.check.name}</span>
            <q className="ev-cite-quote">{c.evidence.quote}</q>
          </Link>
        ))
      ) : (
        <p className="sub" style={{ margin: 0 }}>
          No check cites this page.
        </p>
      )}
      <p className="sub" style={{ margin: 0 }}>
        Opening a check&rsquo;s evidence is recorded, so the case shows who read it.
      </p>

      {checks.length ? (
        <div className="ev-basis">
          <h2>The law these checks rest on</h2>
          {checks.map((check) => {
            const external = citations.filter((c) => c.check.id === check.id && parseAnchor(c.evidence.anchor).kind !== "dossier");
            const src = check.source ? sourceOf(check.source.doc_id) : null;
            return (
              <div key={check.id} className="ev-basis">
                <div className="ev-basis-line">
                  <code>{check.check_id}</code>
                  {check.source ? (
                    <span className="truncate" title={`${check.source.doc_id}${src ? ` ${src.title}` : ""}`}>
                      {src ? src.title : check.source.doc_id}
                      {check.source.clause ? `, clause ${check.source.clause}` : ""}
                    </span>
                  ) : (
                    <span className="sub">No source clause</span>
                  )}
                  <SeverityBadge severity={check.legal_force === "binding" ? "blocking" : check.legal_force === "guidance" ? "review" : "info"} label={check.legal_force === "binding" ? "Binding law" : check.legal_force === "guidance" ? "Guidance" : "Local practice"} />
                </div>
                {external.map((c) => (
                  <SourceCard key={c.evidence.anchor + c.evidence.quote} anchor={c.evidence.anchor} quote={c.evidence.quote} />
                ))}
              </div>
            );
          })}
        </div>
      ) : null}
    </aside>
  );
}

export default function CaseEvidencePage() {
  const { caseId = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const docs = useCaseDocs(caseId);
  const checks = useApi(async () => {
    const list = await api.listCaseChecks(caseId);
    return Promise.all(list.items.filter((c) => c.is_current).map((c) => api.getCheck(c.id)));
  }, [caseId]);

  const citations = useMemo(() => citationsOf(checks.data ?? []), [checks.data]);
  // TODO(api): each citation should name its file and page (Evidence.document_id, page); today both are parsed from the anchor — see docs/implementation/BACKEND_GAPS.md
  const citedBy = useMemo(() => {
    const m = new Map<string, Set<string>>();
    for (const c of citations) {
      const a = parseAnchor(c.evidence.anchor);
      if (a.kind === "dossier") m.set(a.doc, (m.get(a.doc) ?? new Set()).add(c.check.id));
    }
    return new Map([...m].map(([k, v]) => [k, v.size]));
  }, [citations]);
  const citedPages = useMemo(() => {
    const m = new Map<string, number[]>();
    for (const c of citations) {
      const a = parseAnchor(c.evidence.anchor);
      if (a.kind === "dossier" && a.page) m.set(a.doc, [...(m.get(a.doc) ?? []), a.page]);
    }
    return m;
  }, [citations]);

  if (docs.error) return <ErrorState error={docs.error} onRetry={docs.reload} />;
  if (!docs.data)
    return (
      <div className="ev-grid" role="status" aria-label="Loading">
        <SkeletonBlock height={420} />
        <SkeletonBlock height={560} />
        <SkeletonBlock height={200} />
      </div>
    );
  const items = docs.data.items;
  if (!items.length) {
    return (
      <EmptyState title="No documents" icon="file-text">
        The company has not sent a dossier for this case yet.
      </EmptyState>
    );
  }

  const suspect = items.flatMap((d) => d.suspect_pages.map((p) => ({ doc: d, page: p })));
  const firstCited = citations.map((c) => parseAnchor(c.evidence.anchor)).find((a) => a.kind === "dossier" && a.page && items.some((d) => d.id === a.doc));
  const documentId = params.get("doc") ?? suspect[0]?.doc.id ?? firstCited?.doc ?? items[0].id;
  const page = Number(params.get("page")) || suspect[0]?.page || (firstCited?.doc === documentId ? firstCited.page : null) || 1;
  const doc = items.find((d) => d.id === documentId);
  const anchor = `${documentId}:${doc?.version ?? "v1"}:p${page}`;
  const quotes = citations.filter((c) => c.evidence.anchor === anchor).map((c) => c.evidence.quote);
  const open = (d: string, p: number) => setParams({ doc: d, page: String(p) }, { replace: true });

  return (
    <div className="ev-stack">
      {suspect.length ? (
        <Callout tone="held" icon="eye-off" title={`${suspect.length} suspect page${suspect.length === 1 ? "" : "s"} in this dossier`}>
          Hidden text was removed from what agents read. Later stages wait for an officer.{" "}
          {suspect.map((s) => (
            <button key={s.doc.id + s.page} type="button" className="ev-page-chip ev-page-chip-suspect" onClick={() => open(s.doc.id, s.page)}>
              {s.doc.filename}, page {s.page}
            </button>
          ))}
        </Callout>
      ) : null}
      <div className="ev-grid">
        <DocumentList docs={items} citedPages={citedPages} citedBy={citedBy} documentId={documentId} onOpen={open} />
        <DossierPageView key={documentId} documentId={documentId} page={page} docs={items} quotes={quotes} onNavigate={(p) => open(documentId, p)}
          markedPages={markedPagesOf(items.find((d) => d.id === documentId), citedPages)} />
        {checks.error ? <ErrorState error={checks.error} onRetry={checks.reload} /> : <CitationsPanel caseId={caseId} citations={citations} anchor={anchor} />}
      </div>
    </div>
  );
}
