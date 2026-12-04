// Checks: pipeline results by stage, read like CI checks. Each row: status, method,
// whether it blocks, and a summary. Error looks different from a failed check, skipped
// says why, and superseded generations are hidden but one click away.
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api } from "../../api";
import type { CheckMethod, CheckResult, StageStatus } from "../../api/types";
import { useSession } from "../../app/session";
import { Button, Callout, Checkbox, ErrorState, Icon, type IconName, Pill, SkeletonLines, StatusPill, type Tone, checkTone, useToast } from "../../components";
import { useApi, useMutation } from "../../hooks/useApi";
import { formatDateTime, formatRelative } from "../../lib/format";
import { CHECK_STATUS_LABEL } from "../../lib/labels";
import { METHOD } from "./shared";
import { actsAs } from "../../lib/roles";
import { StartChecksButton, WAITING_FOR_CHECKS } from "./StartChecks";

const CLEAR = new Set(["pass", "confirmed", "waived"]);
const PASSED = new Set(["pass", "confirmed"]);
const MUTED = new Set(["skipped", "pending"]);

const METHOD_LABEL: Record<CheckMethod, string> = { code: "Code", typed: "Typed", agent: "AI", person: "Person" };

function countsText(items: CheckResult[]): string {
  const counts = new Map<string, number>();
  for (const c of items) counts.set(c.status, (counts.get(c.status) ?? 0) + 1);
  return [...counts.entries()].map(([s, n]) => `${n} ${CHECK_STATUS_LABEL[s as CheckResult["status"]].toLowerCase()}`).join(", ");
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

function MethodCell({ method }: { method: CheckMethod }) {
  const m = METHOD[method];
  return (
    <span className="checks-method" title={m.hint}>
      <Icon name={m.icon as IconName} size={14} />
      {METHOD_LABEL[method]}
    </span>
  );
}

function CheckRow({ c, canRerun }: { c: CheckResult; canRerun: boolean }) {
  const toast = useToast();
  const rerun = useMutation(() => api.recheckCheck(c.id, { comment: "Re-run after a failure that was not about the file." }));
  const [failure, setFailure] = useState<unknown>(null);
  const attention = !CLEAR.has(c.status) && !MUTED.has(c.status);
  const notes = [!c.blocking ? "Advisory" : null, c.attempt > 1 ? `Attempt ${c.attempt}` : null].filter(Boolean).join(" · ");
  return (
    <div className={`tbl-row checks-row${MUTED.has(c.status) ? " checks-row-muted" : ""}${c.status === "error" ? " checks-row-error" : ""}`} data-attention={attention || undefined}>
      <span>
        <StatusPill status={c.status} size="sm" />
      </span>
      <code className="checks-code truncate" title={c.check_id}>
        {c.check_id}
      </code>
      <span className="checks-main">
        <Link to={encodeURIComponent(c.id)} className="checks-name truncate" title={c.name}>
          {c.name}
        </Link>
        <span className="sub truncate" title={c.summary ?? undefined}>
          {c.summary}
        </span>
        {c.status === "error" ? (
          <span className="checks-error-note">
            Could not run. This is not a finding about the file.
            {canRerun ? (
              <Button
                size="sm"
                variant="ghost"
                icon="refresh"
                loading={rerun.pending}
                onClick={async () => {
                  setFailure(null);
                  try {
                    await rerun.run();
                    toast.info(`Re-running ${c.check_id}`);
                  } catch (e) {
                    setFailure(e);
                  }
                }}
              >
                Re-run
              </Button>
            ) : null}
          </span>
        ) : null}
        {failure ? <ErrorState error={failure} /> : null}
      </span>
      <span className="sub checks-method-cell" title={notes || undefined}>
        <MethodCell method={c.method} />
      </span>
      <Icon name="chevron-right" size={16} />
    </div>
  );
}

function StageGroup({ id, stage, items, canRerun }: { id: string; stage: StageStatus; items: CheckResult[]; canRerun: boolean }) {
  const needing = items.filter((c) => !CLEAR.has(c.status) && !MUTED.has(c.status));
  const worst = needing.length ? (["held", "error", "look", "accent"] as Tone[]).find((t) => needing.some((c) => checkTone(c.status) === t)) ?? "look" : "pass";
  const allPassed = items.every((c) => PASSED.has(c.status));
  const [open, setOpen] = useState(needing.length > 0);
  const panelId = `stage-${stage.key}`;
  return (
    <section className="card checks-group" id={id} aria-labelledby={`${panelId}-title`}>
      <button type="button" className={`checks-group-head${open ? " is-open" : ""}`} aria-expanded={open} aria-controls={panelId} onClick={() => setOpen((o) => !o)}>
        <span className="checks-group-title">
          <span id={`${panelId}-title`} className="checks-group-name truncate" title={stage.label}>
            {stage.label}
          </span>
          <span className="sub nowrap">{plural(items.length, "check")}</span>
        </span>
        <span className="checks-group-state">
          {needing.length ? (
            <Pill tone={worst}>{needing.length} need you</Pill>
          ) : (
            <span className="checks-allclear">
              <Icon name="check" size={14} />
              {allPassed ? `All ${items.length} passed` : `${items.length} clear or skipped`}
            </span>
          )}
          <Icon name={open ? "chevron-down" : "chevron-right"} size={16} />
        </span>
      </button>
      {open ? (
        <div className="tbl checks-tbl" id={panelId}>
          {items.map((c) => (
            <CheckRow key={c.id} c={c} canRerun={canRerun} />
          ))}
        </div>
      ) : null}
    </section>
  );
}

function Superseded({ caseId }: { caseId: string }) {
  const [show, setShow] = useState(false);
  const old = useApi(() => api.listCaseChecks(caseId, { history: "superseded" }), [caseId]);
  const items = old.data?.items ?? [];
  if (!items.length) return null;
  return (
    <div className="checks-superseded">
      <Checkbox
        checked={show}
        onChange={(e) => setShow(e.target.checked)}
        label={`Show superseded generations (${items.length})`}
        hint="Earlier results are kept and can be read. They no longer count."
      />
      {show ? (
        !old.data ? (
          <SkeletonLines lines={2} />
        ) : items.length ? (
          <section className="card checks-group" aria-label="Superseded results">
            <div className="checks-group-head checks-group-static">
              <span className="checks-group-title">
                <span className="checks-group-name">Superseded results</span>
                <span className="sub nowrap">{plural(items.length, "check")}</span>
              </span>
            </div>
            <div className="tbl checks-tbl">
              {items.map((c) => (
                <div key={c.id} className="tbl-row checks-row checks-row-muted">
                  <span>
                    <StatusPill status={c.status} size="sm" />
                  </span>
                  <code className="checks-code truncate" title={c.check_id}>
                    {c.check_id}
                  </code>
                  <span className="checks-main">
                    <Link to={encodeURIComponent(c.id)} className="checks-name truncate" title={c.name}>
                      {c.name}
                    </Link>
                    <span className="sub truncate" title={c.summary ?? undefined}>
                      {c.summary}
                    </span>
                  </span>
                  <span className="sub checks-method-cell nowrap" title={`Generation ${c.generation}, attempt ${c.attempt}, ${formatDateTime(c.updated_at)}`}>
                    Gen {c.generation}
                  </span>
                  <Icon name="chevron-right" size={16} />
                </div>
              ))}
            </div>
          </section>
        ) : (
          <p className="sub">No check on this case has been re-run yet.</p>
        )
      ) : null}
    </div>
  );
}

export default function CaseChecksPage() {
  const { caseId = "" } = useParams();
  const { view } = useSession();
  const checks = useApi(() => api.listCaseChecks(caseId), [caseId]);
  const detail = useApi(() => api.getCase(caseId), [caseId]);
  const runId = detail.data?.current_pipeline_run_id;
  const run = useApi(() => (runId ? api.getPipelineRun(runId) : Promise.resolve(null)), [runId]);

  if (checks.error) return <ErrorState error={checks.error} onRetry={checks.reload} />;
  if (!checks.data || !detail.data || (runId && !run.data && !run.error)) return <SkeletonLines lines={8} />;

  const items = checks.data.items;
  const byId = new Map(items.map((c) => [c.id, c]));
  const byCode = new Map(items.map((c) => [c.check_id, c]));
  const lookup = (id: string) => byId.get(id) ?? byCode.get(id);
  const stages = run.data?.stages ?? [];
  const placed = new Set(stages.flatMap((s) => s.check_ids.flatMap((id) => (lookup(id) ? [lookup(id)!.id] : []))));
  const unplaced = items.filter((c) => !placed.has(c.id));
  const groups: StageStatus[] = [...stages, ...(unplaced.length ? [{ key: "other", label: "Other checks", check_ids: unplaced.map((c) => c.id) }] : [])];
  const blockingOpen = items.filter((c) => c.blocking && !CLEAR.has(c.status));
  const errors = items.filter((c) => c.status === "error");
  const canAct = actsAs(view, "case_officer") || actsAs(view, "decision_maker");

  const passed = items.filter((c) => PASSED.has(c.status)).length;
  const look = items.filter((c) => c.status === "look" || c.status === "stale").length;
  const held = items.filter((c) => c.status === "held").length;
  const person = items.filter((c) => c.status === "person_confirms").length;
  const other = items.filter((c) => !["pass", "confirmed", "look", "stale", "held", "person_confirms"].includes(c.status));
  const tiles: { value: number; label: string; color: string }[] = [
    { value: passed, label: "Passed", color: "var(--pass)" },
    { value: look, label: "Need a look", color: "var(--look-ink)" },
    { value: held, label: "Held", color: "var(--held)" },
    { value: person, label: "A person confirms", color: "var(--accent)" },
  ];

  return (
    <div className="checks-page">
      {items.length === 0 ? (
        <section className="card checks-empty">
          {detail.data && WAITING_FOR_CHECKS.has(detail.data.status) ? (
            <>
              <p>This case was received and its checks have not started. The AI reads the files and checks them against the law, then a person reviews each finding.</p>
              <StartChecksButton caseId={caseId} status={detail.data.status} onStarted={() => { detail.reload(); checks.reload(); }} />
            </>
          ) : (
            "No checks have run on this case yet."
          )}
        </section>
      ) : (
        <>
          <div className="card stats checks-stats">
            {tiles.map((t) => (
              <div className="stat" key={t.label}>
                <span className="stat-value" style={{ color: t.value ? t.color : "var(--ink-4)" }}>
                  {t.value}
                </span>
                <span className="stat-label">{t.label}</span>
              </div>
            ))}
          </div>
          <p className="sub checks-note">
            {blockingOpen.length ? `${plural(blockingOpen.length, "blocking check")} not clear. ` : "Every blocking check is clear. "}
            {other.length ? `Also ${countsText(other)}. ` : ""}
            Groups where everything passed are folded. Open them to see each rule.
            {run.data ? (
              <>
                {" "}
                <span title={run.data.id}>
                  This is round {run.data.generation} of the checks
                  {run.data.finished_at ? `, finished ${formatRelative(run.data.finished_at)}` : `, ${run.data.status === "running" ? "running" : run.data.status} since ${formatRelative(run.data.started_at)}`}.
                </span>
              </>
            ) : null}
          </p>

          {errors.length ? (
            <Callout tone="error" title={`${errors.length} check${errors.length === 1 ? "" : "s"} could not run`}>
              An Error is an infrastructure failure, not a finding. It blocks until it re-runs, but says nothing about the file.
            </Callout>
          ) : null}

          <div className="checks-groups">
            {groups.map((s) => {
              const members = s.check_ids.flatMap((id) => (lookup(id) ? [lookup(id) as CheckResult] : []));
              return members.length ? <StageGroup key={s.key} id={s.key} stage={s} items={members} canRerun={canAct} /> : null;
            })}
          </div>
        </>
      )}

      <Superseded caseId={caseId} />
    </div>
  );
}
