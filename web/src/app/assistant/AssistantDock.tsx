// The Knowledge Assistant, a drawer over the page. Anyone can ask the knowledge base from any page. On a case page it can also
// answer about that case, with a switch between the two. It explains and never decides: nothing here changes a status.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import { api } from "../../api";
import type { AssistantEvent } from "../../api/types";
import { Button, Callout, ErrorState, Icon, LEGAL_LABEL, Pill, Select, TextArea } from "../../components";
import { useFocusTrap } from "../../components/useFocusTrap";
import { useApi } from "../../hooks/useApi";
import { checkStarters } from "../../lib/assistantStarters";
import { sourceLabel } from "../../lib/assistantSource";
import { seconds, stepTimes } from "../../lib/assistantTimings";
import { CHECK_STATUS_LABEL } from "../../lib/labels";
import { useSession } from "../session";
import { type ChatKey, type Turn, useAssistant } from "./AssistantContext";
import { CitationCard } from "./CitationCard";
import { DraftComment } from "./DraftComment";
import "./assistant.css";

/** Questions the seeded knowledge base answers, and one it can't. */
export const STARTERS = [
  "What long-term stability conditions apply in a hot climate?",
  "Who may operate a pharmaceutical establishment?",
  "Is Federal Law No. 8 of 2019 still in force?",
  "How is a product's sameness with a reference approval judged?",
  "Are vaping liquids with nicotine allowed?",
];

/** The same, for a workspace whose library is another country's. Each was asked of that library before it was listed. */
const STARTERS_BY_WORKSPACE: Record<string, string[]> = {
  "ws-gb": [
    "How long is a UK marketing authorisation valid before it must be renewed?",
    "What storage conditions apply to long-term stability studies for a new medicine?",
    "Can a company use an FDA or EMA approval to get a UK licence faster?",
    "Does the qualified person for pharmacovigilance have to live in the UK?",
    "Are vaping liquids with nicotine allowed?",
  ],
};

const NOT_AVAILABLE: Record<string, string> = {
  not_checked: "Not available: this was not checked",
  not_saved: "Not available: no reasoning was saved",
  out_of_scope: "Not something I can do",
};

const CASE_VIEWS = ["case_officer", "decision_maker", "auditor"];
type Message = Extract<AssistantEvent, { type: "message" }>;
type NoSource = Extract<AssistantEvent, { type: "no_source" }>;
type Status = Extract<AssistantEvent, { type: "status" }>;
type Stage = Status["stage"];

/** What the agent is doing, as it says so while it works. */
const STAGE_LABEL: Record<Stage, string> = {
  understanding: "Reading your question\u2026",
  searching: "Searching the knowledge base\u2026",
  writing: "Writing the answer\u2026",
  checking: "Checking the sources\u2026",
};
/** The same steps, short, for the timing line under an answer. */
const STAGE_SHORT: Record<Stage, string> = { understanding: "reading", searching: "search", writing: "writing", checking: "checks" };

/** The answer at body size, as one block. It used to lead with its first sentence in the 34 px serif, which made a short
 * answer look like a heading and could cut a sentence at an abbreviation ("Art. 5"). */
function FinalText({ text }: { text: string }) {
  return <p className="as-text" dir="auto">{text}</p>;
}

function Suggestions({ items, onAsk, disabled }: { items: string[]; onAsk: (q: string) => void; disabled: boolean }) {
  if (!items.length) return null;
  return (
    <div className="as-suggest" role="group" aria-label="You could also ask">
      <span className="lbl" aria-hidden="true">
        You could also ask
      </span>
      {items.map((s) => (
        <button key={s} type="button" className="as-chip" dir="auto" onClick={() => onAsk(s)} disabled={disabled}>
          {s}
        </button>
      ))}
    </div>
  );
}

const GAP_VIEWS = ["process_owner", "platform_admin"];

/** "No source in force answers this" is an answer, not an error: it lists what was searched and what to do next. */
function NoSourceCard({ event, question, canSeeGaps, onRephrase }: { event: NoSource; question: string; canSeeGaps: boolean; onRephrase: (q: string) => void }) {
  const searched = event.searches_tried.map((t) => t.search).filter(Boolean);
  return (
    <section className="as-nosource" aria-label="No source found">
      <p className="as-nosource-head">No source in force answers this.</p>
      {event.detail ? <p className="as-nosource-detail" dir="auto">{event.detail}</p> : null}
      {searched.length ? <p className="sub as-nosource-searched">Searched: {searched.map((q) => `\u201C${q}\u201D`).join(", ")}.</p> : null}
      <details className="as-tried">
        <summary>Searches tried</summary>
        <ol>
          {event.searches_tried.map((t, i) => (
            <li key={i}>
              <span className="as-tried-what">{t.search}</span>
              <span className="as-tried-result">
                {t.candidates != null ? `${t.candidates} ${t.candidates === 1 ? "passage" : "passages"} looked at. ` : ""}
                {t.result}
              </span>
            </li>
          ))}
        </ol>
      </details>
      <div className="as-nosource-actions">
        <Button size="sm" variant="ghost" icon="edit" onClick={() => onRephrase(question)}>
          Rephrase
        </Button>
        {canSeeGaps ? (
          // TODO(api): reporting a possible gap from an Ask answer has no endpoint, so this opens the gaps page — see docs/implementation/BACKEND_GAPS.md
          <Link to="/owner/gaps" className="btn btn-ghost btn-sm">
            Report a possible gap
          </Link>
        ) : (
          <Button size="sm" variant="ghost" disabled title="Only a process owner can report a gap. Tell yours.">
            Report a possible gap
          </Button>
        )}
      </div>
    </section>
  );
}

/** Seconds since the question was sent, and the step the agent says it is on. A case question can take up to 75 s, so the wait shows a clock. */
function WaitClock({ since, inCase, stage }: { since: number; inCase: boolean; stage?: Stage }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);
  const s = Math.max(0, Math.round((now - since) / 1000));
  return (
    <div className="as-wait" role="status">
      <span className="as-wait-row">
        <span className="as-wait-ic" aria-hidden="true">
          <Icon name="loader" size={14} spin />
        </span>
        {stage === "searching" && inCase ? "Reading the case\u2026" : stage ? STAGE_LABEL[stage] : inCase ? "Reading the case\u2026" : "Searching the knowledge base\u2026"}{" "}
        <span className="as-wait-s">{s} s</span>
      </span>
      {inCase ? (
        <>
          <span className="as-wait-bar" aria-hidden="true">
            <span style={{ width: `${Math.min(100, (s / 75) * 100)}%` }} />
          </span>
          <span className="sub as-wait-note">Questions about a case can take up to a minute.</span>
        </>
      ) : null}
    </div>
  );
}

/** A small line under a finished answer: how long it took, and each step's share when the agent said which step it was on. */
function TurnTimings({ turn }: { turn: Turn }) {
  if (!turn.startedAt || !turn.finishedAt) return null;
  const total = Math.max(0, (turn.finishedAt - turn.startedAt) / 1000);
  const statuses = turn.events.filter((e): e is Status => e.type === "status");
  const steps = stepTimes(statuses, total);
  return (
    <p className="as-timing" aria-label={`Answered in ${seconds(total)}`}>
      Answered in {seconds(total)}
      {steps.map((s) => (
        <span key={s.stage}>
          {" \u00B7 "}
          {STAGE_SHORT[s.stage]} {seconds(s.seconds)}
        </span>
      ))}
    </p>
  );
}

/** Old and new law side by side when an answer cites both. Dates are not in the API yet. */
function LawTimeline({ citations }: { citations: Message["citations"] }) {
  const old = citations.find((c) => c.source === "knowledge" && c.legal_status === "superseded");
  const now = citations.find((c) => c.source === "knowledge" && c.legal_status === "in_force");
  if (!old || !now) return null;
  // TODO(api): in-force dates (in_force_from, in_force_until) on AssistantCitation, so each line can read "2019 \u2013 1 Jan 2025" and "Since 2 Jan 2025" — see docs/implementation/BACKEND_GAPS.md
  return (
    <ol className="as-law card" aria-label="Which law replaced which">
      {[old, now].map((c, i) => (
        <li key={c.anchor} className={i === 0 ? "as-law-old" : "as-law-new"}>
          <span className="as-law-dot" aria-hidden="true" />
          <span className="as-law-title truncate" title={c.title}>
            {c.title}
          </span>
          <Pill tone={i === 0 ? "neutral" : "pass"} size="sm">
            {LEGAL_LABEL[c.legal_status ?? "in_force"]}
          </Pill>
        </li>
      ))}
    </ol>
  );
}

function Answer({ turn, caseId, canOpenNotice, canSeeGaps, onAsk, onRephrase, busy, inCase, latest }: { turn: Turn; caseId: string | null; canOpenNotice: boolean; canSeeGaps: boolean; onAsk: (q: string) => void; onRephrase: (q: string) => void; busy: boolean; inCase: boolean; latest: boolean }) {
  const final = turn.events.find((e): e is Message => e.type === "message");
  const none = turn.events.find((e): e is NoSource => e.type === "no_source");
  const streamed = turn.events.flatMap((e) => (e.type === "text_delta" ? [e.text] : [])).join("");
  const others = turn.events.filter((e) => e.type === "not_available" || e.type === "draft_comment");
  const failed = turn.events.find((e): e is Extract<AssistantEvent, { type: "error" }> => e.type === "error");
  const from = final ? sourceLabel(final.citations) : null;
  const suggestions = final?.suggestions ?? none?.suggestions ?? [];
  const waiting = !turn.done && !final && !none && !streamed && !others.length;
  const stage = [...turn.events].reverse().find((e): e is Status => e.type === "status")?.stage;
  return (
    <div className="as-answer" aria-busy={!turn.done}>
      {final && inCase ? (
        final.basis === "saved" ? (
          <Pill tone="pass" icon="history" size="sm">
            Saved when the check ran
          </Pill>
        ) : from ? (
          <Pill tone="neutral" icon={from.icon} size="sm">
            {from.label}
          </Pill>
        ) : (
          <Pill tone="look" icon="sparkle" size="sm">
            New reading
          </Pill>
        )
      ) : null}
      {final ? <FinalText text={final.text} /> : streamed && !none ? <p className="as-text" dir="auto">{streamed}<span className="as-caret" aria-hidden="true" /></p> : null}
      {waiting ? <WaitClock since={turn.startedAt ?? Date.now()} inCase={inCase} stage={stage} /> : null}
      {final ? <LawTimeline citations={final.citations} /> : null}
      {final?.citations.length ? (
        <div className="as-sources">
          <span className="lbl">Sources</span>
          <div className="as-cites" role="list" aria-label="Sources">
            {final.citations.map((c) => (
              <div role="listitem" key={c.anchor + c.quote}>
                <CitationCard citation={c} caseId={caseId} canOpenNotice={canOpenNotice} />
              </div>
            ))}
          </div>
        </div>
      ) : null}
      {final && final.unverified > 0 ? (
        <p className="small muted as-unverified">
          <Icon name="alert-triangle" size={12} /> {final.unverified} citation{final.unverified === 1 ? " was" : "s were"} left out because the quote could not be checked against its source.
        </p>
      ) : null}
      {none ? <NoSourceCard event={none} question={turn.message} canSeeGaps={canSeeGaps} onRephrase={onRephrase} /> : null}
      {others.map((e, i) =>
        e.type === "not_available" ? (
          <Callout key={i} tone="neutral" icon="info" title={NOT_AVAILABLE[e.reason] ?? "Not available"}>
            <span dir="auto">{e.detail}</span>
          </Callout>
        ) : e.type === "draft_comment" && caseId ? (
          <DraftComment key={i} caseId={caseId} checkResultId={e.check_id} text={e.text} />
        ) : null,
      )}
      {failed ? (
        <Callout tone="error" title="The assistant could not answer">
          {failed.message}
        </Callout>
      ) : null}
      {turn.error ? <ErrorState error={turn.error} /> : null}
      {turn.done && (failed || turn.error) ? (
        <Button size="sm" variant="secondary" icon="refresh" onClick={() => onAsk(turn.message)} disabled={busy}>
          Try again
        </Button>
      ) : null}
      {turn.done && (final || none) ? <TurnTimings turn={turn} /> : null}
      {turn.done && latest ? <Suggestions items={suggestions} onAsk={onAsk} disabled={busy} /> : null}
    </div>
  );
}

export function AssistantDock() {
  const { open, setOpen, mode, setMode, scope, chats, updateChat } = useAssistant();
  const { view, workspace } = useSession();
  const panel = useRef<HTMLDivElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const nextId = useRef(1);
  const chatsRef = useRef(chats);
  chatsRef.current = chats;
  const [message, setMessage] = useState("");
  const [focus, setFocus] = useState("");

  const inCase = mode === "case" && scope !== null;
  const key: ChatKey = inCase && scope ? `case:${scope.caseId}` : "knowledge";
  const caseId = inCase && scope ? scope.caseId : null;
  const chat = chats[key];
  const turns = chat?.turns ?? [];
  const busy = turns.some((t) => !t.done);

  const checks = useApi(() => (caseId ? api.listCaseChecks(caseId) : Promise.resolve(null)), [caseId], { enabled: open && Boolean(caseId) });
  const items = checks.data?.items ?? [];
  const subject = items.find((c) => c.id === focus) ?? items.find((c) => ["held", "look", "person_confirms", "error"].includes(c.status));

  useEffect(() => setFocus(scope?.focusCheckId ?? ""), [scope?.focusCheckId, scope?.caseId]);

  // A drawer: focus stays inside while it is open, Escape closes it, and focus goes back to what opened it.
  useFocusTrap(panel, open, () => setOpen(false));
  // While it is open, the page behind it does not scroll.
  useEffect(() => {
    if (!open) return;
    const main = document.getElementById("main");
    const before = main?.style.overflow ?? "";
    if (main) main.style.overflow = "hidden";
    return () => {
      if (main) main.style.overflow = before;
    };
  }, [open]);
  useEffect(() => {
    if (open) composer.current?.focus();
  }, [open, key]);
  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: "end" });
  }, [turns, open]);

  if (!open) return null;

  // The check a question is about. A starter that names the check sends it (the check's code, which the tools take), as does the "About" choice.
  const send = async (text: string, about?: string) => {
    const trimmed = text.trim();
    if (!trimmed || busy) return;
    const id = nextId.current++;
    const here = key;
    const update = (fn: (t: Turn) => Turn) => updateChat(here, (c) => ({ ...c, turns: c.turns.map((t) => (t.id === id ? fn(t) : t)) }));
    updateChat(here, (c) => ({ ...c, turns: [...c.turns, { id, message: trimmed, events: [], done: false, startedAt: Date.now() }] }));
    setMessage("");
    try {
      let session = chatsRef.current[here]?.session ?? null;
      if (!session) {
        session = (await api.startAssistantSession({ case_id: caseId, language: "en" })).id;
        updateChat(here, (c) => ({ ...c, session }));
      }
      const chosen = items.find((c) => c.id === focus)?.check_id;
      const checkCode = about ?? chosen;
      const asked = here !== "knowledge" && checkCode ? { check_id: checkCode, finding_id: null } : null;
      for await (const ev of api.sendAssistantTurn(session, { message: trimmed, focus: asked })) {
        update((t) => ({ ...t, events: [...t.events, ev] }));
      }
      update((t) => ({ ...t, done: true, finishedAt: Date.now() }));
    } catch (e) {
      update((t) => ({ ...t, done: true, error: e }));
    }
  };

  const rephrase = (q: string) => {
    setMessage(q);
    composer.current?.focus();
  };

  const caseStarters = subject ? checkStarters(subject.check_id, subject.status) : [];
  const general = STARTERS_BY_WORKSPACE[workspace?.id ?? ""] ?? STARTERS;
  const starters = inCase ? ["What blocks promotion?", ...caseStarters, general[0]] : general;

  return createPortal(
    <div className="overlay overlay-drawer" onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}>
      <div ref={panel} id="assistant-panel" role="dialog" aria-modal="true" aria-labelledby="as-title" className="assistant" tabIndex={-1}>
        <header className="as-head">
          <span className="as-mark" aria-hidden="true">
            <Icon name="sparkle" size={16} />
          </span>
          <h2 id="as-title">Ask</h2>
          <span className="as-head-gap" />
          {scope ? (
            <div className="seg" role="group" aria-label="What to ask about">
              <button type="button" className="seg-item" aria-pressed={mode === "knowledge"} onClick={() => setMode("knowledge")}>
                Knowledge base
              </button>
              <button type="button" className="seg-item" aria-pressed={mode === "case"} onClick={() => setMode("case")}>
                This case <span className="mono xsmall seg-count">{scope.caseId}</span>
              </button>
            </div>
          ) : null}
          <Button variant="ghost" size="sm" icon="x" aria-label="Close" onClick={() => setOpen(false)} />
        </header>

        <div className="as-scroll" role="log" aria-live="polite" aria-relevant="additions text" aria-label="Conversation">
          <p className="as-rule">
            <Icon name="shield" size={13} />
            <span>It explains and never decides. It can't change a status, waive a check or send anything.</span>
          </p>
          {turns.length === 0 ? (
            <div className="as-empty">
              <h3 className="serif">{inCase ? `Ask about ${scope?.caseId}` : "Ask the knowledge base"}</h3>
              <p className="muted">
                {inCase
                  ? "It reads this case's saved records and the knowledge base, and says which is which."
                  : "Answers cite the passage they come from, with its legal status. If nothing in the knowledge base answers, it says so."}
              </p>
              <span className="lbl">Try asking</span>
              <div className="as-starters" role="group" aria-label="Suggested questions">
                {starters.map((s) => (
                  <button key={s} type="button" className="as-starter" onClick={() => void send(s, caseStarters.includes(s) ? subject?.check_id : undefined)}>
                    <span>{s}</span>
                    <Icon name="send" size={13} />
                  </button>
                ))}
              </div>
            </div>
          ) : (
            turns.map((t, i) => (
              <div className="as-turn" key={t.id}>
                <div className="as-ask" dir="auto">{t.message}</div>
                <Answer turn={t} caseId={caseId} canOpenNotice={CASE_VIEWS.includes(view ?? "")} canSeeGaps={GAP_VIEWS.includes(view ?? "")} onAsk={(q) => void send(q)} onRephrase={rephrase} busy={busy} inCase={inCase} latest={i === turns.length - 1} />
              </div>
            ))
          )}
          <div ref={endRef} />
        </div>

        <form
          className="as-compose"
          onSubmit={(e) => {
            e.preventDefault();
            void send(message);
          }}
        >
          {inCase ? (
            <div className="as-focus">
              <label htmlFor="as-focus-select" className="xsmall muted">
                About
              </label>
              <Select
                id="as-focus-select"
                value={focus}
                onChange={(e) => setFocus(e.target.value)}
                options={[{ value: "", label: "The whole case" }, ...items.map((c) => ({ value: c.id, label: `${c.check_id} ${c.name} (${CHECK_STATUS_LABEL[c.status]})` }))]}
              />
            </div>
          ) : null}
          <label htmlFor="as-question" className="visually-hidden">
            Your question
          </label>
          <div className="as-box">
            <TextArea
              id="as-question"
              ref={composer}
              dir="auto"
              data-autofocus
              rows={1}
              placeholder={inCase ? `Ask about ${scope?.caseId}, or about the law` : "Ask about the law or this case"}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void send(message);
                }
              }}
            />
            <Button type="submit" variant="primary" icon="send" aria-label="Send" loading={busy} disabled={!message.trim()} />
          </div>
          <p className="xsmall muted as-foot">Answers come only from the knowledge base, with sources. Enter sends; Shift and Enter adds a line.</p>
        </form>
      </div>
    </div>,
    document.body,
  );
}
