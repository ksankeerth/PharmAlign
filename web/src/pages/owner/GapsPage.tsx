// Gaps: signals counted by code (empty slots, missing sources, local practice, repeated
// waivers), the candidates the Gap Analyst grouped from them, and a person's review.
// Nothing is a confirmed gap until a Process Owner accepts it.
import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, ApiError } from "../../api";
import type { Gap, GapSignal } from "../../api/types";
import { useSession } from "../../app/session";
import { Button, Callout, Drawer, EmptyState, ErrorState, EvidenceQuote, Field, KeyValue, Modal, PageHeader, Panel, Pill, Skeleton, TextArea, type Tone, useToast } from "../../components";
import { useApi } from "../../hooks/useApi";
import { humanize } from "../../lib/labels";
import "./gaps.css";
import { loadAll, usePersonName } from "./ownerShared";

const SIGNAL_LABEL: Record<GapSignal["kind"], string> = {
  empty_slot: "Empty required slot",
  no_source: "No source found",
  local_practice_rule: "Rule from local practice",
  repeated_waiver: "Repeated waivers",
  repeated_override: "Repeated overrides",
};
const STATUS: Record<Gap["status"], { label: string; tone: Tone }> = {
  candidate: { label: "Candidate", tone: "accent" },
  accepted: { label: "Accepted", tone: "pass" },
  rejected: { label: "Rejected", tone: "neutral" },
  needs_evidence: { label: "Needs evidence", tone: "look" },
};
const DECISIONS: { value: "accepted" | "rejected" | "needs_evidence"; label: string; hint: string }[] = [
  { value: "accepted", label: "Accept", hint: "This is a real gap to close." },
  { value: "needs_evidence", label: "Needs evidence", hint: "Possible, but more proof is needed." },
  { value: "rejected", label: "Reject", hint: "Not a gap, or already handled." },
];

export default function GapsPage() {
  const { workspace } = useSession();
  const ws = workspace?.id ?? "";
  const toast = useToast();
  const name = usePersonName();
  const [params, setParams] = useSearchParams();
  const signals = useApi(() => loadAll((cursor) => api.listGapSignals(ws, { cursor, limit: 200 })), [ws], { enabled: Boolean(ws) });
  const gaps = useApi(() => loadAll((cursor) => api.listGaps(ws, { cursor, limit: 200 })), [ws], { enabled: Boolean(ws) });
  const [analysisId, setAnalysisId] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [startErr, setStartErr] = useState<string | null>(null);
  const analysis = useApi(() => api.getGapAnalysis(analysisId ?? ""), [analysisId], { enabled: Boolean(analysisId) });
  const openId = params.get("gap");
  const open = gaps.data?.find((g) => g.id === openId) ?? null;
  const running = analysis.data?.status === "running" || analysis.data?.status === "queued";

  useEffect(() => {
    if (analysis.data?.status === "completed") toast.success(`Analysis finished: ${analysis.data.candidates_created} new candidate${analysis.data.candidates_created === 1 ? "" : "s"}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [analysis.data?.status]);

  const coveredBy = useMemo(() => {
    const m = new Map<string, Gap>();
    for (const g of gaps.data ?? []) for (const s of g.signal_ids) m.set(s, g);
    return m;
  }, [gaps.data]);
  const candidates = (gaps.data ?? []).filter((g) => g.status === "candidate");
  const reviewed = (gaps.data ?? []).filter((g) => g.status !== "candidate");
  const [deciding, setDeciding] = useState<{ gap: Gap; status: "accepted" | "rejected" } | null>(null);
  const setOpen = (id: string | null) => {
    const next = new URLSearchParams(params);
    if (id) next.set("gap", id);
    else next.delete("gap");
    setParams(next, { replace: true });
  };
  const start = async () => {
    setStarting(true);
    setStartErr(null);
    try {
      const a = await api.startGapAnalysis(ws, { signal_ids: [] });
      setAnalysisId(a.id);
    } catch (e) {
      setStartErr(e instanceof ApiError ? e.message : "The analysis did not start.");
    } finally {
      setStarting(false);
    }
  };

  return (
    <div className="gp-page">
      <PageHeader
        eyebrow="Where the rules may be missing something"
        title="Nothing is a gap until you accept it."
        subtitle="The AI watches daily work for patterns. You decide which ones are real."
        actions={<Button variant="primary" icon="sparkle" loading={starting || running} onClick={start} disabled={!ws}>Run analysis</Button>}
      />
      {startErr ? <Callout tone="held" title="Not started">{startErr}</Callout> : null}
      {analysisId && analysis.data ? (
        <Callout tone={running ? "accent" : analysis.data.status === "failed" ? "held" : "pass"} title={running ? "Analysis running" : analysis.data.status === "failed" ? "Analysis failed" : "Analysis finished"}>
          {running ? "Grouping signals that no candidate covers yet." : `${analysis.data.candidates_created} new candidate${analysis.data.candidates_created === 1 ? "" : "s"} created from signals no earlier candidate covered.`}
        </Callout>
      ) : null}

      <section className="gp-sec" aria-labelledby="gp-sig" data-tour="gaps">
        <div className="gp-sec-head">
          <h2 id="gp-sig">What the AI noticed</h2>
          <span className="sub">Counted by code</span>
        </div>
        {signals.error ? (
          <div className="card gp-pad">
            <ErrorState error={signals.error} onRetry={signals.reload} />
          </div>
        ) : signals.loading || !signals.data ? (
          <div className="card gp-signals" aria-busy="true">
            {Array.from({ length: 5 }, (_, i) => (
              <div key={i} className="gp-signal" style={{ minHeight: 120 }}>
                <Skeleton height={40} />
                <Skeleton height={14} />
              </div>
            ))}
          </div>
        ) : signals.data.length === 0 ? (
          <div className="card gp-pad">
            <EmptyState title="Nothing noticed yet">No patterns have been counted.</EmptyState>
          </div>
        ) : (
          <div className="card gp-signals">
            {signals.data.map((s) => (
              <div key={s.id} className={`gp-signal ${s.count >= 3 ? "hot" : ""}`}>
                <span className="gp-signal-n">
                  <span className="serif">{s.count}</span> <span className="sub">{s.count === 1 ? "time" : "times"}</span>
                </span>
                <span className="gp-signal-text clamp2" title={s.detail}>{s.detail}</span>
                <span className="gp-signal-kind truncate">{coveredBy.get(s.id) ? "Grouped into a candidate" : SIGNAL_LABEL[s.kind]}</span>
              </div>
            ))}
            {signals.data.length % 5 !== 0
              ? Array.from({ length: 5 - (signals.data.length % 5) }, (_, i) => <div key={`pad-${i}`} className="gp-signal-pad" aria-hidden="true" />)
              : null}
          </div>
        )}
      </section>

      <section className="gp-sec" aria-labelledby="gp-cand">
        <div className="gp-sec-head">
          <h2 id="gp-cand">Possible gaps for you to judge</h2>
          <span className="sub">{gaps.data ? `${candidates.length} waiting` : ""}</span>
        </div>
        {gaps.error ? (
          <div className="card gp-pad">
            <ErrorState error={gaps.error} onRetry={gaps.reload} />
          </div>
        ) : gaps.loading || !gaps.data ? (
          <div className="gp-list" aria-busy="true">
            {Array.from({ length: 2 }, (_, i) => (
              <div key={i} className="card gp-cand" style={{ minHeight: 96 }}>
                <Skeleton height={52} />
                <Skeleton height={16} />
              </div>
            ))}
          </div>
        ) : candidates.length === 0 ? (
          <div className="card gp-pad">
            <EmptyState title="Nothing waiting">Run an analysis to group the signals above into candidates.</EmptyState>
          </div>
        ) : (
          <div className="gp-list">
            {candidates.map((g) => (
              <article key={g.id} className="card gp-cand">
                <span className="gp-badge" aria-label={`${g.signal_ids.length} ${g.signal_ids.length === 1 ? "signal" : "signals"}`}>
                  <span className="serif">{g.signal_ids.length}</span>
                  <span aria-hidden="true">{g.signal_ids.length === 1 ? "SIGNAL" : "SIGNALS"}</span>
                </span>
                <span className="gp-cand-main">
                  <span className="gp-cand-title" title={g.title}>{g.title}</span>
                  <span className="clamp2 sub">{g.description}</span>
                </span>
                <span className="gp-cand-acts">
                  <Button variant="ghost" onClick={() => setOpen(g.id)} aria-label={`Details: ${g.title}`}>Details</Button>
                  <Button variant="ghost" onClick={() => setDeciding({ gap: g, status: "rejected" })} aria-label={`Reject: ${g.title}`}>Reject</Button>
                  <Button variant="primary" onClick={() => setDeciding({ gap: g, status: "accepted" })} aria-label={`Accept as a gap: ${g.title}`}>Accept as a gap</Button>
                </span>
              </article>
            ))}
          </div>
        )}
      </section>

      {gaps.data && reviewed.length ? (
        <section className="gp-sec" aria-labelledby="gp-rev">
          <div className="gp-sec-head">
            <h2 id="gp-rev">Already reviewed</h2>
            <span className="sub">{reviewed.length}</span>
          </div>
          <div className="card gp-done">
            <div className="tbl" style={{ ["--tbl-cols" as string]: "minmax(0, 1fr) 150px 90px 160px" }}>
              <div className="tbl-head" aria-hidden="true">
                <span>Gap</span>
                <span>Status</span>
                <span>Signals</span>
                <span>Reviewed by</span>
              </div>
              {reviewed.map((g) => (
                <button key={g.id} type="button" className="tbl-row" onClick={() => setOpen(g.id)} aria-label={`Open ${g.title}`}>
                  <span className="gp-reviewed-main">
                    <span className="truncate name" title={g.title}>{g.title}</span>
                    <span className="truncate sub">{g.kind === "policy" ? "Policy" : "Standards"}{g.review_note ? ` · ${g.review_note}` : ""}</span>
                  </span>
                  <span><Pill tone={STATUS[g.status].tone} size="sm">{STATUS[g.status].label}</Pill></span>
                  <span>{g.signal_ids.length}</span>
                  <span className="truncate">{g.reviewed_by ? name(g.reviewed_by) : "Not yet"}</span>
                </button>
              ))}
            </div>
          </div>
        </section>
      ) : null}

      <Drawer open={Boolean(open)} onClose={() => setOpen(null)} title={open?.title ?? ""} subtitle={open ? `${open.kind === "policy" ? "Policy" : "Standards"} candidate` : undefined} width={600}>
        {open ? <GapReview key={open.id + open.status} gap={open} signals={signals.data ?? []} onDone={() => { gaps.reload(); }} /> : null}
      </Drawer>
      <ReviewDialog key={deciding?.gap.id ?? "none"} target={deciding} onClose={() => setDeciding(null)} onDone={() => gaps.reload()} />
    </div>
  );
}

/** Accept or Reject a candidate: the reason is required, so the button stays off until there is text. */
function ReviewDialog({ target, onClose, onDone }: { target: { gap: Gap; status: "accepted" | "rejected" } | null; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const accept = target?.status === "accepted";
  const submit = async () => {
    if (!target) return;
    setBusy(true);
    setErr(null);
    try {
      await api.reviewGap(target.gap.id, { status: target.status, review_note: note.trim() });
      toast.success(accept ? "Accepted as a gap" : "Rejected");
      setNote("");
      onDone();
      onClose();
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "Not saved.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open={Boolean(target)}
      onClose={onClose}
      busy={busy}
      title={accept ? "Accept as a gap" : "Reject this candidate"}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button variant={accept ? "primary" : "danger"} loading={busy} disabled={!note.trim()} onClick={submit}>
            {accept ? "Accept as a gap" : "Reject"}
          </Button>
        </>
      }
    >
      {target ? (
        <>
          <p className="gp-dialog-sub">{target.gap.title}</p>
          <Field label="Your reason" required hint="Saved with your name. The next reviewer reads it.">
            {(id, d) => <TextArea id={id} aria-describedby={d} rows={3} value={note} onChange={(e) => setNote(e.target.value)} data-autofocus />}
          </Field>
          {err ? <Callout tone="held" title="Not saved">{err}</Callout> : null}
        </>
      ) : null}
    </Modal>
  );
}

function GapReview({ gap, signals, onDone }: { gap: Gap; signals: GapSignal[]; onDone: () => void }) {
  const name = usePersonName();
  const toast = useToast();
  const [status, setStatus] = useState<"accepted" | "rejected" | "needs_evidence">(gap.status === "accepted" || gap.status === "rejected" || gap.status === "needs_evidence" ? gap.status : "accepted");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const mine = signals.filter((s) => gap.signal_ids.includes(s.id));
  const submit = async () => {
    setBusy(true);
    setErr(null);
    try {
      await api.reviewGap(gap.id, { status, review_note: note.trim() });
      toast.success(`Marked ${STATUS[status].label.toLowerCase()}`);
      setNote("");
      onDone();
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "Not saved.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="gp-drawer">
      <Pill tone={STATUS[gap.status].tone}>{STATUS[gap.status].label}</Pill>
      <p>{gap.description}</p>
      <KeyValue
        columns={2}
        items={[
          { label: "Where in the pipeline", value: gap.pipeline_node ? humanize(gap.pipeline_node) : null },
          { label: "Readiness dimension", value: gap.readiness_dimension },
          { label: "Suggested next step", value: gap.suggested_next_step },
          ...(gap.pack_version_id ? [{ label: "Pack draft it opened", value: <Link to={`/owner/packs/${gap.pack_version_id}`}>Open the draft</Link> }] : []),
          { label: "Reviewed by", value: gap.reviewed_by ? name(gap.reviewed_by) : "Not yet" },
        ]}
      />
      {gap.review_note ? <div className="gp-note"><div className="sub">Review note</div>{gap.review_note}</div> : null}
      {mine.length ? (
        <div>
          <div className="gp-label">Signals behind it</div>
          <ul className="gp-signal-list">
            {mine.map((s) => <li key={s.id}>{SIGNAL_LABEL[s.kind]}: {s.detail} ({s.count})</li>)}
          </ul>
        </div>
      ) : null}
      {gap.global_examples.length ? (
        <div className="gp-drawer">
          <div className="gp-label">What other sources say (for context, not a requirement)</div>
          {gap.global_examples.map((e) => <EvidenceQuote key={e.anchor} evidence={e} tone="reference" />)}
        </div>
      ) : null}
      <Panel title="Your review">
        <div className="gp-drawer">
          <div className="gp-radios" role="radiogroup" aria-label="Decision">
            {DECISIONS.map((d) => (
              <label className="gp-radio" key={d.value}>
                <input type="radio" name="gapdecision" checked={status === d.value} onChange={() => setStatus(d.value)} />
                <span>{d.label}<small>{d.hint}</small></span>
              </label>
            ))}
          </div>
          <Field label="Note" required hint="Saved with your name. The next reviewer reads it.">{(id, d) => <TextArea id={id} aria-describedby={d} rows={3} value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
          {err ? <Callout tone="held" title="Not saved">{err}</Callout> : null}
          <div className="gp-actions">
            <Button variant="primary" loading={busy} disabled={!note.trim()} onClick={submit}>Save review</Button>
          </div>
        </div>
      </Panel>
    </div>
  );
}
