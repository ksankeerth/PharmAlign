// Review threads, like a pull request: comments on a check, page, clause or the case.
// Reply, resolve, or ask the agent to re-check with the comment as context.
// Open threads block promotion, and the page says so.
// TODO(api): the closing note given on resolve is not returned by the API (Thread has no
// resolution_note), so resolved threads show who and when only — see docs/implementation/BACKEND_GAPS.md.
// There is no endpoint to reopen a resolved thread, so no Reopen action is offered.
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api } from "../../api";
import type { CheckResult, Comment, Thread, ThreadTarget } from "../../api/types";
import { useSession } from "../../app/session";
import { Button, EmptyState, ErrorState, Field, Icon, Pill, Select, SkeletonLines, TextArea, TextInput, useToast } from "../../components";
import { useApi } from "../../hooks/useApi";
import { formatDateTime, formatRelative } from "../../lib/format";
import { ActionDialog, describeSource, evidenceHref, parseAnchor, useCaseDocs, useNames } from "./shared";
import { actsAs } from "../../lib/roles";
import "./threads.css";

function initials(name: string): string {
  const parts = name.split(/[\s._-]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "?") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}

function CommentRow({ comment, names }: { comment: Comment; names: (id: string) => string }) {
  const agent = comment.author_type === "agent";
  const name = names(comment.author_id);
  return (
    <li className="th-comment">
      <span className={`ic th-avatar${agent ? " th-avatar-agent" : ""}`} aria-hidden="true">
        {agent ? <Icon name="cpu" size={14} /> : initials(name)}
      </span>
      <div className="th-comment-main">
        <p className="th-comment-meta">
          <strong>{name}</strong>
          {agent ? (
            <Pill tone="accent" size="sm">
              AI
            </Pill>
          ) : null}
          <time className="sub" dateTime={comment.at} title={formatDateTime(comment.at)}>
            · {formatRelative(comment.at)}
          </time>
        </p>
        <p className="th-comment-text">{comment.text}</p>
      </div>
    </li>
  );
}

/** What the thread is about: a title and a small grey code, linked where there is a page for it. */
function useTarget(thread: Thread, checks: CheckResult[]) {
  const docs = useCaseDocs(thread.case_id);
  const { type, ref } = thread.target;
  const caseId = thread.case_id;
  if (type === "check") {
    const c = checks.find((x) => x.id === ref);
    return { title: c ? c.name : "A check", code: c?.check_id ?? ref, to: `/cases/${caseId}/checks/${encodeURIComponent(ref)}` };
  }
  if (type === "page") {
    const a = parseAnchor(ref);
    const dossier = a.kind === "dossier" && a.page != null;
    return { title: dossier ? describeSource(ref, docs.data?.items) : "A dossier page", code: dossier ? undefined : ref, to: dossier ? evidenceHref(caseId, a.doc, a.page ?? 1) : undefined };
  }
  if (type === "clause") return { title: `Clause ${ref}`, code: undefined, to: undefined };
  return { title: "The case", code: undefined, to: undefined };
}

function ThreadTitle({ thread, checks }: { thread: Thread; checks: CheckResult[] }) {
  const t = useTarget(thread, checks);
  return (
    <span className="th-title">
      {t.to ? (
        <Link to={t.to} className="th-name truncate" title={t.title}>
          {t.title}
        </Link>
      ) : (
        <span className="th-name truncate" title={t.title}>
          {t.title}
        </span>
      )}
      {t.code ? (
        <code className="th-code truncate" title={t.code}>
          {t.code}
        </code>
      ) : null}
    </span>
  );
}

const countText = (n: number) => `${n} comment${n === 1 ? "" : "s"}`;

function OpenThread({ thread, checks, canAct, names }: { thread: Thread; checks: CheckResult[]; canAct: boolean; names: (id: string) => string }) {
  const toast = useToast();
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState<"reply" | "recheck" | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [resolving, setResolving] = useState(false);
  const check = thread.target.type === "check" ? checks.find((c) => c.id === thread.target.ref) : undefined;
  const canRecheck = check && (check.method === "agent" || check.method === "typed" || check.status === "error") && check.status !== "running";

  const send = async () => {
    setBusy("reply");
    setError(null);
    try {
      await api.addComment(thread.id, { text: reply.trim() });
      setReply("");
    } catch (e) {
      setError(e);
    } finally {
      setBusy(null);
    }
  };
  const recheck = async () => {
    if (!check) return;
    setBusy("recheck");
    setError(null);
    try {
      if (reply.trim()) {
        await api.addComment(thread.id, { text: reply.trim() });
        setReply("");
      }
      await api.recheckCheck(check.id, { thread_id: thread.id });
      toast.info(`Re-checking ${check.check_id}. The agent replies here when it finishes.`);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(null);
    }
  };

  return (
    <article className="card th-card" aria-label={`Open thread: ${thread.target.type}`}>
      <div className="th-head">
        <span className="th-head-main">
          <Pill tone="look" size="sm">
            Open
          </Pill>
          <ThreadTitle thread={thread} checks={checks} />
        </span>
        <span className="sub nowrap">
          {countText(thread.comments.length)}
          {thread.blocks_promotion ? " · Blocks promotion" : ""}
        </span>
      </div>
      <ol className="th-comments">
        {thread.comments.map((c) => (
          <CommentRow key={c.id} comment={c} names={names} />
        ))}
      </ol>
      {canAct ? (
        <div className="th-reply">
          <Field label="Reply">{(id) => <TextArea id={id} rows={2} placeholder="Write a reply" value={reply} onChange={(e) => setReply(e.target.value)} />}</Field>
          {error ? <ErrorState error={error} /> : null}
          <div className="th-actions">
            {canRecheck ? (
              <Button size="sm" variant="ghost" icon="refresh" loading={busy === "recheck"} onClick={recheck} title="The agent runs again with this thread as context.">
                Ask the AI to re-check
              </Button>
            ) : (
              <span />
            )}
            <span className="th-actions-end">
              <Button size="sm" variant="ghost" icon="check" onClick={() => setResolving(true)}>
                Resolve
              </Button>
              <Button size="sm" variant="primary" icon="send" disabled={!reply.trim()} loading={busy === "reply"} onClick={send}>
                Reply
              </Button>
            </span>
          </div>
        </div>
      ) : null}
      <ActionDialog
        open={resolving}
        onClose={() => setResolving(false)}
        title="Resolve this thread"
        confirmLabel="Resolve"
        text={{ label: "Closing note (optional)" }}
        onConfirm={async (note) => {
          await api.resolveThread(thread.id, { note: note || null });
          toast.success("Thread resolved");
        }}
      />
    </article>
  );
}

function ResolvedThread({ thread, checks, names }: { thread: Thread; checks: CheckResult[]; names: (id: string) => string }) {
  // TODO(api): show the closing note here once Thread returns it — see docs/implementation/BACKEND_GAPS.md.
  const who = thread.resolved_by ? `Resolved by ${names(thread.resolved_by)}${thread.resolved_at ? ` ${formatRelative(thread.resolved_at)}` : ""}` : "Resolved";
  return (
    <details className="card th-resolved">
      <summary className="th-resolved-row">
        <Pill tone="pass" size="sm">
          Resolved
        </Pill>
        <ThreadTitle thread={thread} checks={checks} />
        <span className="sub truncate" title={who}>
          {who}
        </span>
        <Icon name="chevron-right" size={16} className="th-chevron" />
      </summary>
      <ol className="th-comments th-comments-resolved">
        {thread.comments.map((c) => (
          <CommentRow key={c.id} comment={c} names={names} />
        ))}
      </ol>
    </details>
  );
}

function NewThread({ caseId, checks, onDone }: { caseId: string; checks: CheckResult[]; onDone: () => void }) {
  const toast = useToast();
  const [type, setType] = useState<ThreadTarget["type"]>("case");
  const [checkRef, setCheckRef] = useState(checks[0]?.id ?? "");
  const [ref, setRef] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const target = type === "case" ? caseId : type === "check" ? checkRef : ref.trim();
  const ready = text.trim() && target && !busy;
  return (
    <section className="card th-new" aria-labelledby="th-new-title">
      <h2 id="th-new-title" className="th-new-title">
        New thread
      </h2>
      <form
        className="stack-sm"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!ready) return;
          setBusy(true);
          setError(null);
          try {
            await api.createThread(caseId, { target: { type, ref: target }, text: text.trim() });
            toast.success("Thread opened. It blocks promotion until resolved.");
            onDone();
          } catch (err) {
            setError(err);
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="th-new-grid">
          <Field label="On">
            {(id) => (
              <Select
                id={id}
                value={type}
                onChange={(e) => setType(e.target.value as ThreadTarget["type"])}
                options={[
                  { value: "case", label: "The case" },
                  { value: "check", label: "A check" },
                  { value: "page", label: "A dossier page" },
                  { value: "clause", label: "A clause" },
                ]}
              />
            )}
          </Field>
          {type === "check" ? (
            <Field label="Check">{(id) => <Select id={id} value={checkRef} onChange={(e) => setCheckRef(e.target.value)} options={checks.map((c) => ({ value: c.id, label: `${c.check_id} ${c.name}` }))} />}</Field>
          ) : type === "page" ? (
            <Field label="Page anchor" hint="Such as d-1042-17:v1:p41">
              {(id, describedBy) => <TextInput id={id} aria-describedby={describedBy} value={ref} onChange={(e) => setRef(e.target.value)} />}
            </Field>
          ) : type === "clause" ? (
            <Field label="Clause" hint="Such as E-S25, 3.2.6.1">
              {(id, describedBy) => <TextInput id={id} aria-describedby={describedBy} value={ref} onChange={(e) => setRef(e.target.value)} />}
            </Field>
          ) : null}
        </div>
        <Field label="Comment" required>
          {(id) => <TextArea id={id} rows={3} value={text} onChange={(e) => setText(e.target.value)} />}
        </Field>
        {error ? <ErrorState error={error} /> : null}
        <div className="row">
          <Button type="submit" variant="primary" icon="message" disabled={!ready} loading={busy}>
            Open thread
          </Button>
          <Button variant="ghost" onClick={onDone}>
            Cancel
          </Button>
        </div>
      </form>
    </section>
  );
}

export default function CaseThreadsPage() {
  const { caseId = "" } = useParams();
  const { view } = useSession();
  const names = useNames();
  const threads = useApi(() => api.listThreads(caseId, { limit: 200 }), [caseId]);
  const checks = useApi(() => api.listCaseChecks(caseId), [caseId]);
  const [adding, setAdding] = useState(false);
  const canAct = actsAs(view, "case_officer") || actsAs(view, "decision_maker");

  if (threads.error) return <ErrorState error={threads.error} onRetry={threads.reload} />;
  if (!threads.data) return <SkeletonLines lines={6} />;
  const items = threads.data.items;
  const open = items.filter((t) => t.status === "open");
  const resolved = items.filter((t) => t.status === "resolved");
  const checkItems = checks.data?.items ?? [];

  return (
    <div className="th-page">
      <div className={`callout ${open.length ? "callout-look" : "callout-pass"} th-banner`}>
        <Icon name={open.length ? "lock" : "check"} />
        <span className="th-banner-text">
          {open.length ? (
            <>
              <b>
                {open.length} open thread{open.length === 1 ? "" : "s"} block{open.length === 1 ? "s" : ""} promotion.
              </b>{" "}
              A person resolves each thread before the case moves on.
            </>
          ) : (
            <>
              <b>No open threads.</b> Review comments are not blocking promotion.
            </>
          )}
        </span>
        {canAct && !adding ? (
          <Button size="sm" variant="ghost" icon="plus" onClick={() => setAdding(true)}>
            New thread
          </Button>
        ) : null}
      </div>
      {adding ? <NewThread caseId={caseId} checks={checkItems} onDone={() => setAdding(false)} /> : null}
      {items.length === 0 && !adding ? (
        <EmptyState title="No comments yet" icon="message">
          Comment on a check, a dossier page, a clause or the case.
        </EmptyState>
      ) : null}
      {open.map((t) => (
        <OpenThread key={t.id} thread={t} checks={checkItems} canAct={canAct} names={names} />
      ))}
      {resolved.map((t) => (
        <ResolvedThread key={t.id} thread={t} checks={checkItems} names={names} />
      ))}
    </div>
  );
}
