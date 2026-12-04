// A role-based tour of the workspace. Case officers and admins each get their own chapters.
// The first and last steps are centred dialogs. The steps between them move to a page, spotlight
// one section of it and explain what it is for and why it matters.
import { autoUpdate, flip, offset, shift, useFloating, type Middleware } from "@floating-ui/react-dom";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation, useNavigate } from "react-router-dom";
import { api } from "../api";
import { Icon, type IconName } from "../components";
import { useFocusTrap } from "../components/useFocusTrap";
import type { RoleGroup } from "../lib/roles";
import "./tour.css";

const dismissedInTab = new Set<string>();

export function hasSeenTour(personId: string) {
  if (dismissedInTab.has(personId)) return true;
  try {
    return localStorage.getItem(`pharmalign.tour.${personId}`) === "seen";
  } catch {
    return false;
  }
}

export function rememberTour(personId: string) {
  dismissedInTab.add(personId);
  try {
    localStorage.setItem(`pharmalign.tour.${personId}`, "seen");
  } catch {
    // The in-memory flag still remembers the choice while this tab is open.
  }
}

interface ModalStep {
  kind: "modal";
  chapter: string;
  icon: IconName;
  title: string;
  body: string;
  action: string;
  /** Where the action goes. Without it, a first step starts the tour and a last step closes it. */
  goTo?: string;
}

interface TipStep {
  kind: "tip";
  chapter: string;
  path: string;
  target: string;
  title: string;
  can: string;
  why: string;
}

export type TourStep = ModalStep | TipStep;

const TIMELINE_STEP = "timeline";

export const OFFICER_STEPS: TourStep[] = [
  { kind: "modal", chapter: "Welcome", icon: "sparkle", title: "Welcome to your workspace", body: "You review medicine applications for this country. This short tour shows the four things you will use every day.", action: "Start the tour" },
  { kind: "tip", chapter: "Your cases", path: "/cases", target: "case-queue", title: "Review your cases", can: "Open a case to see its checks, evidence and the recommendation. Ask the company questions, then promote it.", why: "Every finding links to the dossier page and the law behind it, so you decide with proof." },
  { kind: "tip", chapter: "Case history", path: TIMELINE_STEP, target: "case-timeline", title: "See what happened, and who did it", can: "Each case has a timeline of every step: checks, comments, questions and decisions.", why: "Every action by a person or an agent is recorded, so your work can be traced later." },
  { kind: "tip", chapter: "Knowledge base", path: "/admin/kb-search", target: "kb-search", title: "Ask the knowledge base", can: "Ask a question in plain words with Ask (Ctrl K), or search the knowledge base.", why: "Answers quote approved sources. If there is no source, it says so instead of guessing." },
  { kind: "tip", chapter: "Policy documents", path: "/admin/library", target: "library", title: "Read the policy documents", can: "Browse the laws and guidelines this country uses. Filter by In force.", why: "Only documents in force apply to a decision. Older versions stay for reference." },
  { kind: "modal", chapter: "Ready to start", icon: "check", title: "You are ready", body: "Start with your case queue. You can replay this tour any time from Settings.", action: "Go to my cases", goTo: "/cases" },
];

export const ADMIN_STEPS: TourStep[] = [
  { kind: "modal", chapter: "Welcome", icon: "sparkle", title: "Welcome, admin", body: "You set up and run this country’s workspace. Here is what you look after.", action: "Start the tour" },
  { kind: "tip", chapter: "Library", path: "/owner/documents", target: "document-reviews", title: "Keep the library right", can: "Add laws and guidelines, review new versions, and choose which apply in this country.", why: "Agents and officers only use sources you approved, so a wrong document never reaches a case." },
  { kind: "tip", chapter: "Review rules", path: "/owner/packs", target: "packs", title: "Set the review rules", can: "Edit the policy pack: the steps and checks every application goes through.", why: "A second person approves each change, so rules never change by one person alone." },
  { kind: "tip", chapter: "Gaps", path: "/owner/gaps", target: "gaps", title: "Close the gaps", can: "See missing documents, empty slots and waivers that keep coming back.", why: "A gap fixed here is a weak spot that never reaches a decision." },
  { kind: "tip", chapter: "Agents and sources", path: "/admin/watch-sources", target: "watch-sources", title: "Watch agents and sources", can: "Check agent health and foreign regulator feeds. Test changes in a simulation first.", why: "A feed that goes quiet looks like good news. Here you can see it." },
  { kind: "tip", chapter: "People and roles", path: "/admin/people", target: "people", title: "Manage people and roles", can: "Add people, grant roles, set delegations and record conflicts of interest.", why: "A declared conflict blocks assignment, so the right person reviews each case." },
  { kind: "tip", chapter: "Audit", path: "/audit", target: "audit-log", title: "Prove what happened", can: "Search the audit log, rebuild any case from saved records, and verify the log.", why: "The log is sealed row by row. A check shows if anything was ever changed." },
  { kind: "modal", chapter: "Ready to start", icon: "check", title: "You are all set", body: "Start in the document library. You can replay this tour any time from Settings.", action: "Open the library", goTo: "/admin/library" },
];

export const stepsFor = (role: RoleGroup) => (role === "platform_admin" ? ADMIN_STEPS : OFFICER_STEPS);

// Use the same fixed-viewport measurements as the card, including after scrolling or resizing.
const spotlight: Middleware = {
  name: "spotlight",
  fn({ rects }) {
    const { x, y, width, height } = rects.reference;
    const padding = 6;
    const left = `${x - padding}px`;
    const right = `${x + width + padding}px`;
    const top = `${y - padding}px`;
    const bottom = `${y + height + padding}px`;
    const viewport = "0 0, 100% 0, 100% 100%, 0 100%, 0 0";
    const cutout = `${left} ${top}, ${right} ${top}, ${right} ${bottom}, ${left} ${bottom}, ${left} ${top}`;
    return { data: { clipPath: `polygon(evenodd, ${viewport}, ${cutout})` } };
  },
};

const FALLBACK_AFTER_MS = 3000;
const findTarget = (id: string) => document.querySelector<HTMLElement>(`[data-tour="${id}"]`);

/** The target of a tip step: waits for the page to draw it, and falls back to the main area. */
function useTarget(id: string | null, enabled: boolean) {
  const [target, setTarget] = useState<HTMLElement | null>(null);
  useEffect(() => {
    if (!id || !enabled) {
      setTarget(null);
      return;
    }
    const started = Date.now();
    const look = () => {
      const found = findTarget(id) ?? (Date.now() - started > FALLBACK_AFTER_MS ? document.getElementById("main") : null);
      setTarget((current) => (current === found || (current?.isConnected && !found) ? current : found));
    };
    look();
    const timer = window.setInterval(look, 120);
    return () => window.clearInterval(timer);
  }, [id, enabled]);
  return target;
}

function ModalCard({ step, index, total, onAction, onLater, onClose }: {
  step: ModalStep;
  index: number;
  total: number;
  onAction: () => void;
  onLater: () => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useFocusTrap(ref, true, onClose);
  const last = index === total - 1;
  return (
    <div className="tour-modal-wrap">
      <div aria-hidden="true" className="tour-backdrop" />
      <div ref={ref} className="tour-modal" role="dialog" aria-modal="true" aria-labelledby="tour-title" aria-describedby="tour-description" tabIndex={-1}>
        <span className="tour-tile" aria-hidden="true"><Icon name={step.icon} size={24} /></span>
        <h2 id="tour-title">{step.title}</h2>
        <p id="tour-description">{step.body}</p>
        <div className="tour-modal-actions">
          <button type="button" className="tour-primary" data-autofocus onClick={onAction}>{step.action}</button>
          <button type="button" className="tour-secondary" onClick={onLater}>{last ? "Take the tour again" : "Maybe later"}</button>
        </div>
        <p className="tour-count">{index + 1} / {total}</p>
      </div>
    </div>
  );
}

function TipCard({ step, index, total, target, onBack, onNext, onClose }: {
  step: TipStep;
  index: number;
  total: number;
  target: HTMLElement;
  onBack: () => void;
  onNext: () => void;
  onClose: () => void;
}) {
  const { refs, floatingStyles, middlewareData, isPositioned } = useFloating({
    elements: { reference: target },
    placement: "right-start",
    strategy: "fixed",
    whileElementsMounted: autoUpdate,
    middleware: [
      offset(16),
      flip({ padding: 12, fallbackPlacements: ["left-start", "bottom-start", "top-start"] }),
      shift({ padding: 12, crossAxis: true }),
      spotlight,
    ],
  });
  useLayoutEffect(() => {
    target.classList.add("tour-target");
    target.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
    return () => target.classList.remove("tour-target");
  }, [target]);
  // An effect, not a layout effect: it runs after a closing dialog has handed focus back.
  useEffect(() => refs.floating.current?.focus({ preventScroll: true }), [target, refs.floating]);

  useEffect(() => {
    const dismiss = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !document.querySelector('[aria-modal="true"]')) onClose();
    };
    document.addEventListener("keydown", dismiss);
    return () => document.removeEventListener("keydown", dismiss);
  }, [onClose]);

  return (
    <>
      {isPositioned && <div aria-hidden="true" className="tour-backdrop" style={{ clipPath: middlewareData.spotlight?.clipPath }} />}
      <aside
        ref={refs.setFloating}
        style={{ ...floatingStyles, opacity: isPositioned ? 1 : 0 }}
        className="tour-tip"
        role="dialog"
        aria-labelledby="tour-title"
        aria-describedby="tour-description"
        tabIndex={-1}
      >
        <h2 id="tour-title">{step.title}</h2>
        <p id="tour-description" className="tour-can">{step.can}</p>
        <p className="tour-why"><strong>Why it matters:</strong> {step.why}</p>
        <div className="tour-foot">
          <button type="button" className="tour-skip" onClick={onClose}>Skip tour</button>
          <div className="tour-nav">
            <button type="button" className="tour-round tour-round-back" aria-label="Previous step" onClick={onBack}><Icon name="arrow-left" size={16} /></button>
            <span className="tour-count">{index + 1} / {total}</span>
            <button type="button" className="tour-round tour-round-next" aria-label="Next step" onClick={onNext}><Icon name="arrow-right" size={16} /></button>
          </div>
        </div>
      </aside>
    </>
  );
}

function Chapters({ steps, step, onJump }: { steps: TourStep[]; step: number; onJump: (index: number) => void }) {
  const [open, setOpen] = useState(false);
  const remaining = steps.length - 1 - step;
  return (
    <div className="tour-chapters">
      {open ? (
        <div className="tour-panel" role="group" aria-label="Tour chapters">
          <div className="tour-panel-head">
            <strong>Your tour</strong>
            <span className="tour-count">{step + 1} / {steps.length}</span>
          </div>
          <div className="tour-progress" role="progressbar" aria-label="Tour progress" aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={step + 1}>
            <span style={{ width: `${((step + 1) / steps.length) * 100}%` }} />
          </div>
          <ol>
            {steps.map((s, i) => (
              <li key={s.chapter}>
                <button type="button" className={`tour-chapter ${i < step ? "tour-done" : i === step ? "tour-current" : ""}`} aria-current={i === step ? "step" : undefined}
                  onClick={() => { setOpen(false); onJump(i); }}>
                  <span className="tour-dot" aria-hidden="true" />
                  <span>{s.chapter}</span>
                </button>
              </li>
            ))}
          </ol>
        </div>
      ) : null}
      <button type="button" className="tour-pill" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <Icon name="book" size={16} />
        <span>{steps[step].chapter}</span>
        <span className="tour-badge" aria-label={`${remaining} steps left`}>{remaining}</span>
      </button>
    </div>
  );
}

export function WorkspaceTour({ personId, role, onClose }: {
  personId: string;
  role: RoleGroup;
  /** Called when the tour ends, with where to go next if the person chose a closing action. */
  onClose: (goTo?: string) => void;
}) {
  const steps = useMemo(() => stepsFor(role), [role]);
  const location = useLocation();
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const expectedPath = useRef<string | null>(null);
  const pathname = useRef(location.pathname);
  pathname.current = location.pathname;
  const [onPage, setOnPage] = useState(true);
  // The first case in the queue, for the case history step.
  const firstCase = useRef<Promise<string | null> | null>(null);
  const current = steps[step];

  const finish = useCallback((goTo?: string) => {
    rememberTour(personId);
    expectedPath.current = null;
    onClose(goTo);
  }, [onClose, personId]);

  const resolvePath = useCallback(async (s: TipStep) => {
    if (s.path !== TIMELINE_STEP) return { path: s.path, target: s.target };
    firstCase.current ??= api.listCases({ limit: 1 }).then((r) => r.items[0]?.id ?? null, () => null);
    const id = await firstCase.current;
    return id ? { path: `/cases/${id}/timeline`, target: s.target } : { path: "/cases", target: "case-queue" };
  }, []);

  const [resolved, setResolved] = useState<{ path: string; target: string } | null>(null);
  const go = useCallback(async (index: number) => {
    const next = steps[index];
    if (!next) return;
    setStep(index);
    if (next.kind === "modal") {
      expectedPath.current = null;
      setResolved(null);
      return;
    }
    setOnPage(false);
    const where = await resolvePath(next);
    expectedPath.current = where.path;
    setResolved(where);
    if (pathname.current !== where.path) navigate(where.path);
    setOnPage(true);
  }, [navigate, resolvePath, steps]);

  // A link or browser Back that leaves the tour's page ends the tour.
  useEffect(() => {
    if (expectedPath.current && location.pathname !== expectedPath.current) finish();
  }, [location.pathname, finish]);

  const tip = current.kind === "tip" ? current : null;
  const target = useTarget(tip ? resolved?.target ?? null : null, Boolean(tip && resolved && onPage && location.pathname === resolved.path));

  const modalAction = () => {
    if (current.kind !== "modal") return;
    if (current.goTo) finish(current.goTo);
    else void go(step + 1);
  };
  const lastIndex = steps.length - 1;

  return createPortal(
    <>
      {current.kind === "modal" ? (
        <ModalCard key={step} step={current} index={step} total={steps.length} onAction={modalAction}
          onLater={() => (step === lastIndex ? void go(0) : finish())} onClose={() => finish()} />
      ) : null}
      {tip && target ? (
        <TipCard key={`${step}-${resolved?.path}`} step={tip} index={step} total={steps.length} target={target}
          onBack={() => void go(step - 1)} onNext={() => void go(step + 1)} onClose={() => finish()} />
      ) : null}
      {tip ? <Chapters steps={steps} step={step} onJump={(i) => void go(i)} /> : null}
    </>,
    document.body,
  );
}
