// The app shell: top bar, left navigation for the current view, and the page outlet.
// In demo mode, `?as=<personId>` on any URL switches person once (handy for links and tests).
import { type RefCallback, Suspense, useEffect, useRef, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { api } from "../api";
import { ErrorState, Icon, OpenAccessNotice, SkeletonLines } from "../components";
import { useApi } from "../hooks/useApi";
import { AssistantDock } from "./assistant/AssistantDock";
import { useAssistant } from "./assistant/AssistantContext";
import { NAVIGATION, type NavItem } from "./navigation";
import { useSession } from "./session";
import { TopBar } from "./TopBar";
import { hasSeenTour, LIBRARY_PATH, rememberTour, TOUR_STEPS, type TourAnchors, WorkspaceTour } from "./WorkspaceTour";

/** Live counts beside a nav item: unread notifications, open gap candidates. */
function NavBadge({ kind }: { kind: NonNullable<NavItem["badge"]> }) {
  const { me, workspace } = useSession();
  const ws = workspace?.id;
  const unread = useApi(() => api.listNotifications({ limit: 50 }), [me?.person_id], { enabled: kind === "unread" });
  const gaps = useApi(() => api.listGaps(ws ?? "", { limit: 200 }), [ws], { enabled: kind === "gaps" && Boolean(ws) });
  const n =
    kind === "unread"
      ? (unread.data?.items ?? []).filter((x) => x.state !== "acknowledged").length
      : (gaps.data?.items ?? []).filter((g) => g.status === "candidate").length;
  if (!n) return null;
  return (
    <span className={`nav-badge nav-badge-${kind}`} aria-label={kind === "unread" ? `${n} unread` : `${n} to review`}>
      {n}
    </span>
  );
}

/** Pages with no nav item of their own that belong to one: a cited source opens from the library. */
const BELONGS_TO: [prefix: string, to: string][] = [["/knowledge/", "/admin/library"]];

/** The nav item for a path: the one whose address is the longest prefix of it, so a case page lights "Cases" while
 *  /cases/decisions still lights "Decisions". */
export function activeNavItem(pathname: string, items: string[]): string | null {
  const path = BELONGS_TO.find(([prefix]) => pathname.startsWith(prefix))?.[1] ?? pathname;
  let best: string | null = null;
  for (const to of items) {
    if ((path === to || path.startsWith(`${to}/`)) && (!best || to.length > best.length)) best = to;
  }
  return best;
}

function SideNav({ open, onNavigate, libraryAnchor }: { open: boolean; onNavigate: (to: string) => void; libraryAnchor?: RefCallback<HTMLAnchorElement> }) {
  const { view } = useSession();
  const sections = view ? NAVIGATION[view] : [];
  const { pathname } = useLocation();
  const active = activeNavItem(pathname, sections.flatMap((s) => s.items.map((it) => it.to)));
  const dense = sections.some((s) => s.dense);
  return (
    <nav className={`sidenav ${dense ? "sidenav-dense" : ""} ${open ? "sidenav-open" : ""}`} aria-label="Main">
      {sections.map((s) => (
        <div className="nav-section" key={s.label}>
          <div className="nav-section-label lbl">{s.label}</div>
          <ul>
            {s.items.map((it) => (
              <li key={it.to}>
                <NavLink to={it.to} ref={it.to === LIBRARY_PATH ? libraryAnchor : undefined} title={it.label}
                  aria-current={active === it.to ? "page" : undefined}
                  className={() => `nav-link ${active === it.to ? "nav-link-active" : ""}`} onClick={() => onNavigate(it.to)}>
                  <Icon name={it.icon} size={18} />
                  <span className="nav-link-label truncate">{it.label}</span>
                  {it.badge ? <NavBadge kind={it.badge} /> : null}
                </NavLink>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}

export function Shell() {
  const { me, loading, error, switchPerson } = useSession();
  // A server running demo identity lets a link name the person to view as.
  const canViewAs = Boolean(me?.is_demo);
  const [navOpen, setNavOpen] = useState(false);
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const handledAs = useRef(false);
  const [switching, setSwitching] = useState(Boolean(params.get("as")));
  const personId = !loading && !switching && !error ? me?.person_id : undefined;
  const [tourFor, setTourFor] = useState<string | null>(null);
  const [step, setStep] = useState(0);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const touring = Boolean(personId && tourFor === personId);
  const { target, path: tourPath } = TOUR_STEPS[step];
  const firstStep = touring && target === "library";

  useEffect(() => {
    setStep(0);
    returnFocus.current = null;
    setTourFor(personId && !hasSeenTour(personId) ? personId : null);
  }, [personId]);

  function closeTour() {
    if (personId) rememberTour(personId);
    setTourFor(null);
    const fallback = step > 0 ? anchor : document.getElementById("main");
    (returnFocus.current ?? fallback)?.focus({ preventScroll: true });
  }

  function advanceTour() {
    const next = TOUR_STEPS[step + 1];
    if (!next) {
      returnFocus.current = anchor;
      return closeTour();
    }
    setStep(step + 1);
    setNavOpen(false);
    if (next.path && location.pathname !== next.path) {
      navigate(next.path);
    }
  }

  // A link or browser Back can leave the tour's route between steps.
  const previousPath = useRef(location.pathname);
  useEffect(() => {
    const moved = previousPath.current !== location.pathname;
    previousPath.current = location.pathname;
    if (moved && tourPath && location.pathname !== tourPath && touring && personId) {
      rememberTour(personId);
      setTourFor(null);
    }
  }, [location.pathname, personId, touring, tourPath]);

  const assistant = useAssistant();
  useEffect(() => setNavOpen(false), [location.pathname]);

  // Ctrl or Cmd and K opens the Knowledge Assistant from anywhere, and closes it when it already has focus.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.key.toLowerCase() !== "k") return;
      const inside = document.activeElement?.closest("#assistant-panel");
      if (!inside && document.activeElement?.closest('[aria-modal="true"]')) return;
      e.preventDefault();
      assistant.setOpen(inside ? false : true);
      if (!inside) document.getElementById("as-question")?.focus();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [assistant]);

  useEffect(() => {
    const as = params.get("as");
    if (!as) {
      setSwitching(false);
      return;
    }
    if (loading || handledAs.current) return; // wait for identity and any pending switch
    if (!canViewAs) {
      setSwitching(false);
      return;
    }
    handledAs.current = true;
    switchPerson(as)
      .catch(() => undefined)
      .finally(() => {
        const next = new URLSearchParams(params);
        next.delete("as");
        setParams(next, { replace: true });
        setSwitching(false);
      });
  }, [params, setParams, switchPerson, canViewAs, loading, navigate]);

  return (
    <div className="shell">
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <TopBar onToggleNav={() => firstStep ? closeTour() : setNavOpen((o) => !o)} onTakeTour={personId ? () => {
        returnFocus.current = document.activeElement as HTMLElement;
        setStep(0);
        setTourFor(personId);
      } : undefined} />
      <div className="shell-body">
        <SideNav open={navOpen || firstStep} libraryAnchor={firstStep ? setAnchor : undefined} onNavigate={(to) => {
          setNavOpen(false);
          if (firstStep && to === LIBRARY_PATH) setStep(1);
          else if (touring) closeTour();
        }} />
        {navOpen || firstStep ? <div className="nav-scrim" onClick={() => { setNavOpen(false); if (firstStep) closeTour(); }} aria-hidden="true" /> : null}
        <main id="main" className="main" tabIndex={-1}>
          <div className="main-inner">
          <OpenAccessNotice />
          {error ? (
            <ErrorState error={error} />
          ) : loading || switching ? (
            <SkeletonLines lines={6} />
          ) : (
            <Suspense fallback={<SkeletonLines lines={6} />}>
              <Outlet context={{
                category: touring && target === "category" ? setAnchor : undefined,
                status: touring && target === "status" ? setAnchor : undefined,
                journey: touring && target === "journey" ? setAnchor : undefined,
              } satisfies TourAnchors} />
            </Suspense>
          )}
          </div>
        </main>
        <AssistantDock />
      </div>
      {touring && anchor && (!tourPath || tourPath === location.pathname) ? (
        <WorkspaceTour key={step} step={step} anchor={anchor} onClose={closeTour} onNext={advanceTour} />
      ) : null}
    </div>
  );
}
