// Case reconstruction index: pick a case, then read exactly what the saved records say.
// The search runs in the browser over the loaded cases (the list has no search parameter).
import { useMemo, useState } from "react";
import { api } from "../../api";
import { ButtonLink, Callout, CaseStatusPill, EmptyState, ErrorState, Icon, PageHeader, Skeleton } from "../../components";
import { useApi } from "../../hooks/useApi";
import { formatDate } from "../../lib/format";
import { CASE_STATUS_LABEL, humanize } from "../../lib/labels";
import "./reconstruct.css";

const COLS = "110px minmax(0, 1fr) 130px 80px 100px 150px";

export default function ReconstructionIndexPage() {
  const [q, setQ] = useState("");
  const cases = useApi(() => api.listCases({ limit: 200 }), []);
  const meds = useApi(() => api.listMedicines({ limit: 200 }), []);
  const medLabel = useMemo(() => new Map((meds.data?.items ?? []).map((m) => [m.id, [m.name, m.strength, m.form].filter(Boolean).join(" ")])), [meds.data]);
  const label = (id: string) => medLabel.get(id) ?? id;
  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (cases.data?.items ?? []).filter((c) => !needle || `${c.id} ${label(c.medicine_id)} ${humanize(c.case_type)} ${c.status} ${CASE_STATUS_LABEL[c.status]}`.toLowerCase().includes(needle));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cases.data, q, medLabel]);

  return (
    <>
      <PageHeader
        title="Case reconstruction"
        subtitle="Pick a case to read everything that happened to it, in order, from the saved records."
        actions={
          <label className="search-field rc-search">
            <Icon name="search" size={16} />
            <span className="visually-hidden">Find a case</span>
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Case, medicine or status" />
          </label>
        }
      />
      <div className="rc-page">
        <Callout tone="accent" icon="clock">
          Reconstruction reads only what was stored at the time. It never re-runs a check, an agent or a rule, so it cannot change the outcome or the log.
        </Callout>
        {cases.error ? (
          <div className="card rc-pad">
            <ErrorState error={cases.error} onRetry={cases.reload} />
          </div>
        ) : (
          <section className="card rc-card" aria-label="Cases">
            <div className="tbl" role="table" aria-label="Cases" style={{ ["--tbl-cols" as string]: COLS }}>
              <div className="tbl-head" role="row">
                <span role="columnheader">Case</span>
                <span role="columnheader">Medicine</span>
                <span role="columnheader">Status</span>
                <span role="columnheader">Sequence</span>
                <span role="columnheader">Opened</span>
                <span role="columnheader">
                  <span className="visually-hidden">Reconstruct</span>
                </span>
              </div>
              {!cases.data ? (
                Array.from({ length: 5 }, (_, i) => (
                  <div key={i} className="tbl-row rc-skel">
                    <Skeleton height={14} />
                  </div>
                ))
              ) : rows.length === 0 ? (
                <div className="rc-empty">
                  <EmptyState title="No case matches">{q ? "Try a case number, a medicine or a status." : "No cases yet."}</EmptyState>
                </div>
              ) : (
                rows.map((c) => (
                  <div className="tbl-row hov" role="row" key={c.id}>
                    <span role="cell" className="mono rc-code truncate">{c.id}</span>
                    <span role="cell" className="rc-cell">
                      <span className="truncate rc-name" title={label(c.medicine_id)}>{label(c.medicine_id)}</span>
                      <span className="truncate sub">{humanize(c.case_type)}</span>
                    </span>
                    <span role="cell"><CaseStatusPill status={c.status} size="sm" /></span>
                    <span role="cell">{c.sequence}</span>
                    <span role="cell" className="sub nowrap">{formatDate(c.created_at)}</span>
                    <span role="cell">
                      <ButtonLink to={`/audit/cases/${c.id}`} size="sm" variant="ghost" icon="history" aria-label={`Reconstruct ${c.id}`}>
                        Reconstruct
                      </ButtonLink>
                    </span>
                  </div>
                ))
              )}
            </div>
          </section>
        )}
      </div>
    </>
  );
}
