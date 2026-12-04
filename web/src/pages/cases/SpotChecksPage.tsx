// Spot checks: a random sample of passed checks for a person to agree or disagree with,
// to catch both bad agents and rubber-stamping. A disagreement needs a note.
import { useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../../api";
import type { CheckDetail, SpotCheck } from "../../api/types";
import { useSession } from "../../app/session";
import { Button, EmptyState, ErrorState, PageHeader, Pill, SkeletonBlock, StatusPill, SyntheticTag, useToast } from "../../components";
import { useApi } from "../../hooks/useApi";
import { ActionDialog, describeSource, Refusal, useCaseDocs, useNames } from "./shared";
import { actsAs } from "../../lib/roles";
import "./spot.css";

interface Item {
  spot: SpotCheck;
  check: CheckDetail | null;
}

// A spot check carries only check_result_id, so each check is fetched for its question and evidence.
async function load(): Promise<Item[]> {
  const list = await api.listSpotChecks({ limit: 200 });
  return Promise.all(list.items.map(async (spot) => ({ spot, check: await api.getCheck(spot.check_result_id).catch(() => null) })));
}

/** "Passed by code", or the check's own status when it is anything else. */
function ResultChip({ check }: { check: CheckDetail }) {
  if (check.status === "pass" || check.status === "confirmed") {
    const by = check.method === "code" ? "code" : check.method === "person" ? "a person" : check.method === "typed" ? "typed values" : "an agent";
    return (
      <Pill tone="pass" size="sm">
        {check.status === "confirmed" ? "Confirmed" : "Passed"} by {by}
      </Pill>
    );
  }
  if (check.status === "look" || check.status === "person_confirms") {
    return (
      <Pill tone="look" size="sm">
        Reopened for a person
      </Pill>
    );
  }
  return <StatusPill status={check.status} size="sm" />;
}

function VerdictChip({ status }: { status: SpotCheck["status"] }) {
  if (status === "open")
    return (
      <Pill tone="accent" size="sm">
        Waiting for you
      </Pill>
    );
  if (status === "agree")
    return (
      <Pill tone="pass" size="sm">
        Agreed
      </Pill>
    );
  return (
    <Pill tone="look" size="sm">
      Disagreed
    </Pill>
  );
}

function SpotCard({ item, mine, names }: { item: Item; mine: boolean; names: (id: string | null) => string }) {
  const { spot, check } = item;
  const toast = useToast();
  const docs = useCaseDocs(spot.case_id);
  const [dialog, setDialog] = useState<"agree" | "disagree" | null>(null);
  const [refusal, setRefusal] = useState<unknown>(null);
  const quote = check?.evidence[0];
  return (
    <article className="card sp-card" aria-label={`Spot check ${spot.id}`}>
      <div className="sp-top">
        <span className="sp-top-left">
          <VerdictChip status={spot.status} />
          <Link to={`/cases/${spot.case_id}`} className="sp-code" title={spot.case_id}>
            {spot.case_id}
          </Link>
          {check ? <span className="sp-code">{check.check_id}</span> : null}
        </span>
        {check ? <ResultChip check={check} /> : null}
      </div>
      {check ? (
        <>
          <p className="serif sp-question">{check.question}</p>
          <dl className="sp-kv">
            <dt className="sub">The result</dt>
            <dd>{check.summary || "No summary recorded."}</dd>
            <dt className="sub">Evidence</dt>
            <dd>
              {quote ? (
                <>
                  <mark className="hl">{quote.quote}</mark>
                  <span className="sp-source truncate" title={describeSource(quote.anchor, docs.data?.items)}>
                    {describeSource(quote.anchor, docs.data?.items)}
                  </span>
                  {check.evidence.length > 1 ? <span className="sub">+ {check.evidence.length - 1} more on the check</span> : null}
                </>
              ) : (
                // TODO(api): the number of files behind a result ("11 of 11 files scanned clean") is not a field — see docs/implementation/BACKEND_GAPS.md
                <span className="sub">No quote recorded for this result.</span>
              )}
            </dd>
          </dl>
        </>
      ) : (
        <p className="sub" style={{ margin: 0 }}>
          The check behind this spot check could not be loaded.
        </p>
      )}
      {refusal ? <Refusal error={refusal} onDismiss={() => setRefusal(null)} /> : null}
      <div className="sp-foot">
        {mine ? (
          <>
            <Button size="sm" variant="primary" icon="check" onClick={() => setDialog("agree")}>
              Agree
            </Button>
            <Button size="sm" onClick={() => setDialog("disagree")}>
              Disagree
            </Button>
          </>
        ) : null}
        {check ? (
          <Link to={`/cases/${spot.case_id}/checks/${check.id}`} className="sub sp-foot-note truncate" title={`${check.check_id} ${check.name}`}>
            {mine ? check.name : `${check.name} · assigned to ${names(spot.assigned_to)}`}
          </Link>
        ) : !mine ? (
          <span className="sub sp-foot-note">Assigned to {names(spot.assigned_to)}</span>
        ) : null}
      </div>
      <ActionDialog
        open={dialog === "agree"}
        onClose={() => setDialog(null)}
        title="Agree with this result"
        confirmLabel="Agree"
        text={{ label: "Note (optional)" }}
        acknowledge="I read the evidence for myself."
        onConfirm={async (note) => {
          await api.completeSpotCheck(spot.id, { status: "agree", note: note || null });
          toast.success("Recorded: you agree");
        }}
        onRefused={setRefusal}
      />
      <ActionDialog
        open={dialog === "disagree"}
        onClose={() => setDialog(null)}
        title="Disagree with this result"
        confirmLabel="Disagree"
        summary={<p className="small" style={{ margin: 0 }}>The Process Owner is told, so the check or the agent can be corrected. This does not change the case.</p>}
        text={{ label: "What is wrong", required: true, rows: 4 }}
        onConfirm={async (note) => {
          await api.completeSpotCheck(spot.id, { status: "disagree", note });
          toast.success("Recorded. The Process Owner was told.");
        }}
        onRefused={setRefusal}
      />
    </article>
  );
}

const DONE_COLS = "120px 110px minmax(0, 1fr) minmax(0, 1fr)";

function DoneRow({ item, names }: { item: Item; names: (id: string | null) => string }) {
  const { spot, check } = item;
  return (
    <div className="tbl-row hov">
      <span>
        <VerdictChip status={spot.status} />
      </span>
      <Link to={`/cases/${spot.case_id}`} className="sp-code truncate" title={spot.case_id}>
        {spot.case_id}
      </Link>
      <span className="sp-name">
        {check ? (
          <>
            <Link to={`/cases/${spot.case_id}/checks/${check.id}`} className="sp-name-main sp-link truncate" title={check.name}>
              {check.name}
            </Link>
            <span className="sub truncate" title={`${check.check_id} ${check.summary ?? ""}`}>
              {check.check_id} · {check.summary || "No summary recorded"}
            </span>
          </>
        ) : (
          <span className="sub">Check not available</span>
        )}
      </span>
      {/* TODO(api): completed_at and completed_by are not on SpotCheck, so the "When" column shows the person and note instead — see docs/implementation/BACKEND_GAPS.md */}
      <span className="sp-name">
        <span className="sub truncate">{names(spot.assigned_to)}</span>
        <span className="truncate" title={spot.note ?? undefined}>
          {spot.note || <span className="sub">No note</span>}
        </span>
      </span>
    </div>
  );
}

export default function SpotChecksPage() {
  const { me, view } = useSession();
  const names = useNames();
  const { data, error, reload } = useApi(load, [me?.person_id]);
  const items = data ?? [];
  const open = items.filter((i) => i.spot.status === "open");
  const done = items.filter((i) => i.spot.status !== "open");
  const isMine = (i: Item) => i.spot.assigned_to === me?.person_id;

  return (
    <div className="sp-page">
      <PageHeader
        title="Spot checks"
        status={<SyntheticTag />}
        subtitle={
          actsAs(view, "auditor")
            ? "Every spot check in this workspace, read-only."
            : "A random sample of checks the code passed. Read the evidence and say whether you agree. It keeps the automation honest."
        }
      />
      {error ? <ErrorState error={error} onRetry={reload} /> : null}
      {!data && !error ? (
        <div className="sp-grid">
          <SkeletonBlock height={260} />
          <SkeletonBlock height={260} />
        </div>
      ) : null}
      {data && !items.length ? (
        <EmptyState title="No spot checks assigned to you">New ones are sampled from passed checks.</EmptyState>
      ) : null}
      {data && items.length && !open.length ? <EmptyState title="Nothing is waiting for you">New spot checks are sampled from passed checks.</EmptyState> : null}
      {open.length ? (
        <div className="sp-grid">
          {open.map((i) => (
            <SpotCard key={i.spot.id} item={i} mine={isMine(i)} names={names} />
          ))}
        </div>
      ) : null}
      {done.length ? (
        <>
          <div className="sp-head">
            <h2>Done</h2>
            {/* TODO(api): "N this week" needs a completion time on SpotCheck — see docs/implementation/BACKEND_GAPS.md */}
            <span className="sub">{done.length} completed</span>
          </div>
          <section className="card sp-done" aria-label="Completed spot checks">
            <div className="tbl" style={{ ["--tbl-cols" as string]: DONE_COLS }}>
              <div className="tbl-head">
                <span>Verdict</span>
                <span>Case</span>
                <span>Check</span>
                <span>Reviewer and note</span>
              </div>
              {done.map((i) => (
                <DoneRow key={i.spot.id} item={i} names={names} />
              ))}
            </div>
          </section>
        </>
      ) : null}
    </div>
  );
}
