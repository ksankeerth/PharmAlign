// Demo: what demo data is loaded and a reset to it, the files for setting up a new country by hand, and the demo people to view as.
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, isApiError } from "../../api";
import type { DemoPerson, DemoStatus, WorkspaceSummary } from "../../api/types";
import { Button, Callout, Checkbox, ConfirmModal, EmptyState, ErrorState, PageHeader, Skeleton, useToast } from "../../components";
import { homeFor } from "../../app/navigation";
import { useSession } from "../../app/session";
import { canResetDemo } from "../../lib/deployment";
import { formatRelative } from "../../lib/format";
import { VIEW_LABEL } from "../../lib/labels";
import "./admin.css";
import "./demo.css";

const POLL_MS = 2000;
const MODE_LABEL: Record<WorkspaceSummary["mode"], string> = { draft: "Setup", simulation: "Simulation", shadow: "Shadow", live: "Live" };

export default function DemoPage() {
  const { me } = useSession();
  const toast = useToast();
  const [status, setStatus] = useState<DemoStatus | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [open, setOpen] = useState(false);
  const [withLibrary, setWithLibrary] = useState(true);
  // True from the moment a reset is started, or found running, until it ends.
  const [waiting, setWaiting] = useState(false);
  const personId = me?.person_id;
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  // A reset clears the session cookie, so while one runs the status is read as the person who started it.
  const load = useCallback(async () => {
    try {
      const s = await api.getDemo(personId);
      if (!alive.current) return null;
      setStatus(s);
      setError(null);
      return s;
    } catch (e) {
      if (alive.current) setError(e);
      return null;
    }
  }, [personId]);

  useEffect(() => {
    if (personId) void load();
  }, [personId, load]);

  useEffect(() => {
    if (status?.resetting) setWaiting(true);
  }, [status?.resetting]);

  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(async () => {
      const s = await load();
      // The tables are being replaced, so a failed read is not the end of the reset. Keep asking.
      if (s && !s.resetting) {
        clearInterval(timer);
        setWaiting(false);
        toast.success("The demo is reset");
        // The session cookies changed, so load the app again as the default person.
        window.location.assign("/");
      }
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [waiting, load, toast]);

  const startReset = async () => {
    try {
      await api.resetDemo({ confirm: "RESET", with_library: withLibrary });
    } catch (e) {
      if (!(isApiError(e) && e.code === "reset_running")) throw e;
      toast.info("A reset is already running");
    }
    setWaiting(true);
  };

  if (error && !status && !waiting) return <ErrorState error={error} onRetry={() => void load()} />;
  return (
    <>
      <PageHeader
        title="Demo"
        subtitle="The demo data, and the people you can view the app as. Everything here is synthetic."
        actions={
          // Only where the document files are: a reset on the cloud deployment would empty the library and could not load it again.
          canResetDemo() ? (
            <Button icon="refresh" onClick={() => { setWithLibrary(true); setOpen(true); }} disabled={waiting}>
              Reset the demo…
            </Button>
          ) : undefined
        }
      />
      <div className="dm-page">
        {waiting ? (
          <Callout tone="look" title="Resetting the demo">
            The data is being replaced. This page checks every 2 seconds and signs you in again when it is done. Do not close it.
          </Callout>
        ) : null}
        <DataCard status={status} />
        <PeopleSection />
      </div>
      <ConfirmModal
        open={open}
        onClose={() => setOpen(false)}
        title="Reset the demo"
        variant="danger"
        confirmLabel="Reset the demo"
        typeToConfirm="RESET"
        summary={
          <div className="stack-sm">
            <p>
              Every workspace is replaced by the demo, including any you created. Their people, cases, packs and settings are lost. You will be signed in as the default person afterwards.
            </p>
            <Checkbox
              checked={withLibrary}
              onChange={(e) => setWithLibrary(e.target.checked)}
              label="Load the real law text"
              hint="Takes several minutes. Without it the reset is quick, and the document library is left without its text."
            />
          </div>
        }
        onConfirm={startReset}
      />
    </>
  );
}

function DataCard({ status }: { status: DemoStatus | null }) {
  const ws = status?.workspaces.find((w) => w.country_code === "AE");
  const items: { label: string; value: string }[] = status
    ? [
        { label: "Workspace", value: ws?.name ?? "None" },
        { label: "Mode", value: ws ? MODE_LABEL[ws.mode] : "None" },
        { label: "Loaded", value: status.loaded_at ? formatRelative(status.loaded_at) : "Not recorded" },
        { label: "People · cases", value: `${status.people} · ${status.cases}` },
        { label: "Real law text", value: status.with_library ? "Loaded" : "Not loaded" },
      ]
    : [];
  return (
    <section className="card dm-data" id="demo-data" aria-label="Demo data">
      {status
        ? items.map((i) => (
            <div key={i.label} className="dm-fact">
              <span className="sub">{i.label}</span>
              <span className="dm-value truncate" title={i.value}>{i.value}</span>
            </div>
          ))
        : Array.from({ length: 5 }, (_, i) => (
            <div key={i} className="dm-fact">
              <Skeleton width={70} height={12} />
              <Skeleton width={110} height={16} />
            </div>
          ))}
    </section>
  );
}

const initials = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("") || "?";

function PeopleSection() {
  const { people, switchPerson } = useSession();
  const navigate = useNavigate();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);

  const viewAs = async (p: DemoPerson) => {
    setBusy(p.person_id);
    try {
      const next = await switchPerson(p.person_id);
      navigate(homeFor(next.view));
    } catch {
      toast.error(`Could not switch to ${p.display_name}`);
    } finally {
      setBusy(null);
    }
  };

  return (
    <section id="demo-people" aria-labelledby="demo-people-h" className="dm-people">
      <div className="dm-people-head">
        <h2 id="demo-people-h">View the app as</h2>
        <span className="sub">Each person sees the app as their role does</span>
      </div>
      {people.length === 0 ? (
        <div className="card dm-empty"><EmptyState title="No demo people" icon="users" /></div>
      ) : (
        <ul className="dm-grid">
          {people.map((p) => (
            // TODO(api): DemoPerson has no description, so the sub-line is only the role label — see docs/implementation/BACKEND_GAPS.md
            <li key={p.person_id} className="card dm-person">
              <span className="ic dm-av" aria-hidden="true">{initials(p.display_name)}</span>
              <span className="dm-who">
                <span className="truncate dm-name" title={p.display_name}>{p.display_name}</span>
                <span className="truncate sub">{VIEW_LABEL[p.view]}</span>
              </span>
              <Button size="sm" aria-label={`View as ${p.display_name}`} onClick={() => void viewAs(p)} loading={busy === p.person_id}>
                View as
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
