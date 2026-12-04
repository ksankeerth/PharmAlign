// Decisions: every signed decision and where its government record stands. Decisions
// on hold and unknown record outcomes come first, because they need a person.
// Layout follows the Decisions board: two attention cards, a seg filter, one grid table.
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../../api";
import type { Decision, Proposal } from "../../api/types";
import { useSession } from "../../app/session";
import { EmptyState, ErrorState, Icon, PageHeader, Skeleton } from "../../components";
import { useApi } from "../../hooks/useApi";
import { formatRelative } from "../../lib/format";
import { DECISION_TYPE, DecisionStatePill, RecordStatusPill, useNames } from "./shared";
import "./decisions.css";

// TODO(api): "Read the record back before retrying" has no endpoint (POST /api/v1/proposals/{id}/read-back) — see docs/implementation/BACKEND_GAPS.md.

interface Row {
  decision: Decision;
  proposal: Proposal | null;
  product: string;
}

async function loadDecisions(): Promise<Row[]> {
  const [decisions, medicines, cases] = await Promise.all([api.listDecisions({ limit: 200 }), api.listMedicines({ limit: 200 }), api.listCases({ status: "signed,recording,closed", limit: 200 })]);
  const medicineOf = new Map(cases.items.map((c) => [c.id, c.medicine_id]));
  const name = new Map(medicines.items.map((m) => [m.id, m.name]));
  return Promise.all(
    decisions.items.map(async (decision): Promise<Row> => {
      const proposal = decision.proposal_id ? await api.getProposal(decision.proposal_id).catch(() => null) : null;
      const medicine = medicineOf.get(decision.case_id);
      return { decision, proposal, product: medicine ? name.get(medicine) ?? medicine : decision.case_id };
    }),
  );
}

const needsPerson = (r: Row) => r.decision.state === "on_hold" || r.decision.record_status === "unknown" || r.decision.record_status === "rejected";

type Scope = "any" | "needs" | "confirmed";
const COLS = "minmax(0, 1fr) 120px 150px 210px 140px";

function Attention({ tone, title, text, rows }: { tone: "held" | "look"; title: string; text: string; rows: Row[] }) {
  const first = rows[0];
  return (
    <Link to={`/cases/decisions/${first.decision.id}`} className={`card dc-attn-card dc-attn-${tone}`}>
      <span className="ic" aria-hidden="true">
        <Icon name={tone === "held" ? "pause" : "alert-triangle"} size={17} />
      </span>
      <span style={{ minWidth: 0 }}>
        <span className="dc-attn-title">{title}</span>
        <span className="sub clamp2">{text}</span>
      </span>
      <span className="dc-code" title={rows.map((r) => r.decision.case_id).join(", ")}>
        {first.decision.case_id}
        {rows.length > 1 ? ` +${rows.length - 1}` : ""}
      </span>
    </Link>
  );
}

export default function DecisionsPage() {
  const { me } = useSession();
  const names = useNames();
  const { data, error, loading, reload } = useApi(loadDecisions, [me?.person_id]);
  const [scope, setScope] = useState<Scope>("any");

  const counts = useMemo(() => {
    const all = data ?? [];
    return { any: all.length, needs: all.filter(needsPerson).length, confirmed: all.filter((r) => r.decision.record_status === "acknowledged").length };
  }, [data]);

  const rows = useMemo(() => {
    const filtered = (data ?? []).filter((r) => (scope === "needs" ? needsPerson(r) : scope === "confirmed" ? r.decision.record_status === "acknowledged" : true));
    return [...filtered].sort((a, b) => Number(needsPerson(b)) - Number(needsPerson(a)) || (b.decision.signers[0]?.signed_at ?? "").localeCompare(a.decision.signers[0]?.signed_at ?? ""));
  }, [data, scope]);

  const onHold = data?.filter((r) => r.decision.state === "on_hold") ?? [];
  const unknown = data?.filter((r) => r.decision.record_status === "unknown") ?? [];
  const segs: { id: Scope; label: string }[] = [
    { id: "any", label: "Any record" },
    { id: "needs", label: "Needs action" },
    { id: "confirmed", label: "Confirmed" },
  ];

  return (
    <div className="dc-page">
      <PageHeader title="Decisions" subtitle="Signed decisions and their government record. The company is told only after the record is confirmed." />
      {error ? <ErrorState error={error} onRetry={reload} /> : null}
      {onHold.length || unknown.length ? (
        <div className="dc-attn">
          {onHold.length ? <Attention tone="held" title={`${onHold.length} decision${onHold.length === 1 ? "" : "s"} on hold`} text="A foreign notice arrived after signing. A Decision Maker must reconfirm or revoke it." rows={onHold} /> : null}
          {unknown.length ? <Attention tone="look" title={`${unknown.length} record outcome${unknown.length === 1 ? "" : "s"} unknown`} text="The government system didn't confirm the update. Read the record back before retrying." rows={unknown} /> : null}
        </div>
      ) : null}

      {!error ? (
        <section aria-labelledby="dc-all" className="dc-page" style={{ gap: 16 }}>
          <div className="dc-head">
            <h2 id="dc-all">All decisions</h2>
            <div className="seg" role="group" aria-label="Filter by record">
              {segs.map((s) => (
                <button key={s.id} type="button" className="seg-item" aria-pressed={scope === s.id} onClick={() => setScope(s.id)}>
                  {s.label} <span className="seg-count">{data ? counts[s.id] : "…"}</span>
                </button>
              ))}
            </div>
          </div>
          <div className="card dc-table">
            <div className="tbl" style={{ ["--tbl-cols" as string]: COLS }}>
              <div className="tbl-head" aria-hidden="true">
                <span>Decision</span>
                <span>State</span>
                <span>Government record</span>
                <span>Reference</span>
                <span>Signed by</span>
              </div>
              {!data || loading ? (
                Array.from({ length: 4 }, (_, i) => (
                  <div key={i} className="tbl-row" style={{ height: 71 }}>
                    <Skeleton height={14} />
                  </div>
                ))
              ) : rows.length === 0 ? (
                <div className="dc-empty">
                  <EmptyState title={data.length === 0 ? "No decisions yet" : "No decisions match"}>{data.length === 0 ? "Nothing has been signed in this workspace yet." : "Choose Any record to see every decision."}</EmptyState>
                </div>
              ) : (
                rows.map((r) => {
                  const d = r.decision;
                  const p = r.proposal;
                  const title = `${DECISION_TYPE[d.type]} · ${r.product}`;
                  const signer = d.signers.map((s) => names(s.person_id)).join(", ") || "Nobody yet";
                  return (
                    <Link key={d.id} to={`/cases/decisions/${d.id}`} className="tbl-row">
                      <span className="dc-main">
                        <span className="truncate name" title={title}>
                          {title}
                        </span>
                        <span className="truncate sub">{d.case_id}</span>
                      </span>
                      <span>
                        <DecisionStatePill state={d.state} size="sm" />
                      </span>
                      <span>
                        <RecordStatusPill status={d.record_status} size="sm" />
                      </span>
                      <span className="truncate" title={p?.last_error ?? undefined}>
                        {p?.gov_ref ? (
                          <span className="dc-ref-code">{p.gov_ref}</span>
                        ) : p ? (
                          <span className="sub">
                            {p.attempts > 0 ? `${p.attempts} attempt${p.attempts === 1 ? "" : "s"}` : "No reference yet"}
                            {d.record_status === "unknown" ? " · read back first" : p.attempts > 0 ? " · no reference yet" : ""}
                          </span>
                        ) : (
                          <span className="sub">{d.record_status === "not_needed" ? "No record needed" : "No reference yet"}</span>
                        )}
                      </span>
                      <span className="dc-main">
                        <span className="truncate name" title={signer}>
                          {signer}
                        </span>
                        <span className="truncate sub">{formatRelative(d.signers[0]?.signed_at) || "Not signed yet"}</span>
                      </span>
                    </Link>
                  );
                })
              )}
            </div>
          </div>
        </section>
      ) : null}
    </div>
  );
}
