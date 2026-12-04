// Questions to the company: drafted by an agent or a person. A person edits, sends
// (which sets a reply deadline and stops the clock) and closes them. Anything not
// closed blocks promotion.
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api } from "../../api";
import type { CheckResult, Question } from "../../api/types";
import { useSession } from "../../app/session";
import { Button, Callout, Checkbox, EmptyState, ErrorState, Field, Icon, Modal, Pill, SkeletonBlock, TextArea, TextInput, checkTone, type Tone, useToast, type IconName } from "../../components";
import { useApi } from "../../hooks/useApi";
import { formatDate, formatRelative } from "../../lib/format";
import { ActionDialog, Refusal, useNames } from "./shared";
import { actsAs } from "../../lib/roles";
import "./questions.css";

const STATUS: Record<Question["status"], { tone: Tone; icon: IconName; label: string }> = {
  draft: { tone: "look", icon: "edit", label: "Draft, not sent" },
  sent: { tone: "accent", icon: "send", label: "Sent, waiting for a reply" },
  answered: { tone: "pass", icon: "check", label: "Answered" },
  closed: { tone: "neutral", icon: "check", label: "Closed" },
};

/** A calendar date in the person's own time zone, as a date input holds it (YYYY-MM-DD). */
function dateInDays(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function SendDialog({ question, onClose, onRefused }: { question: Question; onClose: () => void; onRefused: (e: unknown) => void }) {
  const toast = useToast();
  const [due, setDue] = useState(dateInDays(14));
  const [busy, setBusy] = useState(false);
  // The company needs time to answer: the deadline can't be in the past. The server refuses one too.
  const earliest = dateInDays(0);
  const tooEarly = Boolean(due) && due < earliest;
  const submit = async () => {
    setBusy(true);
    try {
      await api.sendQuestion(question.id, { reply_due_at: new Date(`${due}T23:59:00Z`).toISOString() });
      toast.success("Sent to the company. The clock stopped.");
    } catch (e) {
      onRefused(e);
    } finally {
      setBusy(false);
      onClose();
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title="Send to the company"
      busy={busy}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" icon="send" onClick={submit} loading={busy} disabled={!due || tooEarly}>
            Send
          </Button>
        </>
      }
    >
      <div className="stack">
        <p className="small" style={{ margin: 0, whiteSpace: "pre-wrap" }}>{Object.values(question.texts)[0]}</p>
        <Field label="Reply deadline" required hint="Sending stops the review clock until the company replies or a person closes the question."
          error={tooEarly ? "Pick today or a later date." : undefined}>
          {(id, describedBy) => <TextInput id={id} type="date" min={earliest} aria-describedby={describedBy} value={due} onChange={(e) => setDue(e.target.value)} />}
        </Field>
      </div>
    </Modal>
  );
}

const QUESTION_LABEL: Record<string, string> = { en: "English", ar: "Arabic" };

function QuestionCard({ question, index, caseId, checks, canAct, names, onRefused }: { question: Question; index: number; caseId: string; checks: CheckResult[]; canAct: boolean; names: (id: string | null) => string; onRefused: (e: unknown) => void }) {
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [texts, setTexts] = useState(question.texts);
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState<"send" | "close" | null>(null);
  const [error, setError] = useState<unknown>(null);
  const s = STATUS[question.status];
  const entries = Object.entries(question.texts);
  // TODO(api): a question has no topic or rationale, so both come from the linked checks (name, summary) — see docs/implementation/BACKEND_GAPS.md
  const linked = question.check_ids.map((id) => checks.find((x) => x.check_id === id)).filter((c): c is CheckResult => Boolean(c));
  const topic = linked.length ? linked.map((c) => c.name).join(", ") : "General question";
  const why = linked.map((c) => c.summary).find((x) => x && x.trim());
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.updateQuestion(question.id, { texts });
      setEditing(false);
      toast.success("Draft saved");
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <article className={`card qs-card${question.status === "closed" ? " qs-card-closed" : ""}`} aria-label={`Question ${index + 1}: ${topic}`}>
      <div className="qs-head">
        <span className="qs-who">
          <span className="qs-num" aria-hidden="true">
            {index + 1}
          </span>
          <span className="qs-topic truncate" title={topic}>
            {topic}
          </span>
        </span>
        <span className="qs-codes">
          {question.check_ids.slice(0, 2).map((id) => {
            const c = checks.find((x) => x.check_id === id);
            return c ? (
              <Link key={id} to={`/cases/${caseId}/checks/${c.id}`} aria-label={`Open check ${id}`}>
                <Pill tone={checkTone(c.status)} size="sm">
                  {id}
                </Pill>
              </Link>
            ) : (
              <Pill key={id} tone="neutral" size="sm">
                {id}
              </Pill>
            );
          })}
          {question.check_ids.length > 2 ? <span className="xsmall muted">+{question.check_ids.length - 2}</span> : null}
        </span>
      </div>
      {editing ? (
        Object.entries(texts).map(([lang, text]) => (
          <Field key={lang} label={`Text (${QUESTION_LABEL[lang] ?? lang})`}>
            {(id) => <TextArea id={id} value={text} dir={lang === "ar" ? "rtl" : undefined} lang={lang} onChange={(e) => setTexts({ ...texts, [lang]: e.target.value })} />}
          </Field>
        ))
      ) : (
        <div className="stack-sm" style={{ flex: 1 }}>
          {entries.map(([lang, text]) => (
            <div key={lang}>
              {entries.length > 1 ? <div className="qs-lang">{QUESTION_LABEL[lang] ?? lang}</div> : null}
              <p className={`qs-text${lang === "ar" ? " ar" : ""}`} dir={lang === "ar" ? "rtl" : undefined} lang={lang}>
                {text}
              </p>
            </div>
          ))}
        </div>
      )}
      {why ? <p className="qs-why">{why}</p> : null}
      <p className="qs-meta">
        <Pill tone={s.tone} icon={s.icon} size="sm">
          {s.label}
        </Pill>
        <span>Drafted by {question.drafted_by === "agent" ? "an agent" : "a person"}</span>
        {question.clock_stopped ? (
          <Pill tone="neutral" icon="pause" size="sm">
            Clock stopped
          </Pill>
        ) : null}
        {question.status !== "draft" && question.sent_at ? (
          <span>
            Sent by {names(question.sent_by ?? null)} {formatRelative(question.sent_at)}
          </span>
        ) : null}
      </p>
      {error ? <ErrorState error={error} /> : null}
      {canAct && question.status !== "closed" ? (
        <div className="qs-foot">
          <Button size="sm" variant="ghost" onClick={() => setDialog("close")}>
            Close…
          </Button>
          <div className="qs-foot-right">
            {question.reply_due_at ? (
              <span className="qs-date" title={formatRelative(question.reply_due_at)}>
                <Icon name="clock" size={14} />
                Reply by {formatDate(question.reply_due_at)}
              </span>
            ) : null}
            {question.status === "draft" && !editing ? (
              <>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setTexts(question.texts);
                    setEditing(true);
                  }}
                >
                  Edit
                </Button>
                <Button size="sm" variant="primary" icon="send" onClick={() => setDialog("send")}>
                  Send
                </Button>
              </>
            ) : null}
            {editing ? (
              <>
                <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
                  Cancel
                </Button>
                <Button size="sm" variant="primary" onClick={save} loading={busy}>
                  Save draft
                </Button>
              </>
            ) : null}
          </div>
        </div>
      ) : null}
      {dialog === "send" ? <SendDialog question={question} onClose={() => setDialog(null)} onRefused={onRefused} /> : null}
      <ActionDialog
        open={dialog === "close"}
        onClose={() => setDialog(null)}
        title="Close this question"
        confirmLabel="Close question"
        summary={<p className="small" style={{ margin: 0 }}>Closing it stops it blocking promotion, and restarts the clock if nothing else is with the company.</p>}
        text={{ label: "Reason", required: true, hint: "For example: answered in sequence 3, or the company stayed silent past the deadline." }}
        onConfirm={async (reason) => {
          await api.closeQuestion(question.id, { reason });
          toast.success("Question closed");
        }}
        onRefused={onRefused}
      />
    </article>
  );
}

function NewQuestion({ caseId, checks, onDone }: { caseId: string; checks: CheckResult[]; onDone: () => void }) {
  const toast = useToast();
  const [selected, setSelected] = useState<string[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  return (
    <section className="card qs-card qs-card-new" aria-label="New question">
      <form
        className="qs-form"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!text.trim()) return;
          setBusy(true);
          setError(null);
          try {
            await api.createQuestion(caseId, { check_ids: selected, texts: { en: text.trim() } });
            toast.success("Draft saved. A person still has to send it.");
            onDone();
          } catch (err) {
            setError(err);
          } finally {
            setBusy(false);
          }
        }}
      >
        <Field label="Question for the company" required>
          {(id) => <TextArea id={id} value={text} onChange={(e) => setText(e.target.value)} />}
        </Field>
        <fieldset className="qs-checks">
          <legend>About these checks</legend>
          <div className="qs-checkgrid">
            {checks.map((c) => (
              <Checkbox
                key={c.id}
                checked={selected.includes(c.check_id)}
                onChange={(e) => setSelected(e.target.checked ? [...selected, c.check_id] : selected.filter((x) => x !== c.check_id))}
                label={`${c.name} (${c.check_id})`}
              />
            ))}
          </div>
        </fieldset>
        {error ? <ErrorState error={error} /> : null}
        <div className="qs-foot-right">
          <Button variant="ghost" onClick={onDone}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={!text.trim()} loading={busy}>
            Save draft
          </Button>
        </div>
      </form>
    </section>
  );
}

export default function CaseQuestionsPage() {
  const { caseId = "" } = useParams();
  const { view } = useSession();
  const names = useNames();
  const questions = useApi(() => api.listQuestions(caseId, { limit: 200 }), [caseId]);
  const checks = useApi(() => api.listCaseChecks(caseId), [caseId]);
  const [adding, setAdding] = useState(false);
  const [refusal, setRefusal] = useState<unknown>(null);
  const canAct = actsAs(view, "case_officer");

  const header = (
    <div className="qs-top">
      <div>
        <h2 className="qs-title">Ask questions from the company</h2>
        <p className="qs-lede">The AI wrote them from what it found. Nothing leaves until you send it.</p>
      </div>
      <div className="qs-aside">
        <span className="qs-rule">
          <Icon name="user" size={18} />
          <span>
            Agents draft. <strong>A person always sends.</strong>
          </span>
        </span>
        {canAct && !adding && questions.data ? (
          <Button icon="plus" onClick={() => setAdding(true)}>
            New question
          </Button>
        ) : null}
      </div>
    </div>
  );

  if (questions.error) return <ErrorState error={questions.error} onRetry={questions.reload} />;
  if (!questions.data)
    return (
      <div className="qs-page">
        {header}
        <div className="qs-grid">
          <SkeletonBlock height={280} />
          <SkeletonBlock height={280} />
        </div>
      </div>
    );
  const order: Question["status"][] = ["draft", "sent", "answered", "closed"];
  const items = [...questions.data.items].sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status));
  const open = items.filter((q) => q.status !== "closed");
  const stopped = items.some((q) => q.clock_stopped);
  const checkItems = checks.data?.items ?? [];

  return (
    <div className="qs-page">
      {header}
      {open.length ? (
        <Callout tone="look" icon="lock" title={`${open.length} open question${open.length === 1 ? "" : "s"} block${open.length === 1 ? "s" : ""} promotion`}>
          A question must be closed before the case can be promoted. {stopped ? "The review clock is stopped while the company has a question." : "A draft does not stop the clock until a person sends it."}
        </Callout>
      ) : null}
      {refusal ? <Refusal error={refusal} onDismiss={() => setRefusal(null)} /> : null}
      {items.length === 0 && !adding ? (
        <EmptyState title="No questions" icon="send">
          Nothing has been asked of the company on this case.
        </EmptyState>
      ) : null}
      <div className="qs-grid">
        {adding ? <NewQuestion caseId={caseId} checks={checkItems} onDone={() => setAdding(false)} /> : null}
        {items.map((q, i) => (
          <QuestionCard key={q.id} question={q} index={i} caseId={caseId} checks={checkItems} canAct={canAct} names={names} onRefused={setRefusal} />
        ))}
      </div>
      <p className="qs-note">Each question is linked to the check it came from. Sending one stops the review clock until the company replies.</p>
    </div>
  );
}
