// My notifications: severity, delivery state, acknowledgement, and for urgent alerts the
// time left to acknowledge before they escalate. The bell in the top bar reloads after
// each acknowledgement because both read the same list.
// Layout follows the Inbox board: urgent alerts as cards, everything else as one grid list.
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api, type Notification } from "../../api";
import { Button, EmptyState, ErrorState, Icon, PageHeader, Pill, Skeleton, useToast } from "../../components";
import { useApi, useMutation } from "../../hooks/useApi";
import { formatDateTime, formatRelative } from "../../lib/format";
import { humanize } from "../../lib/labels";
import "./notifications.css";

type Scope = "open" | "urgent" | "acknowledged" | "all";

const STATE_LABEL: Record<Notification["state"], string> = {
  pending: "Pending",
  sent: "Sent",
  failed: "Delivery failed",
  acknowledged: "Acknowledged",
  escalated: "Escalated",
};

const COLS = "10px minmax(0, 1fr) auto";
const FEATURED_MAX = 3;

function useNow(intervalMs: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

function clock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}` : `${m}:${String(sec).padStart(2, "0")}`;
}

/** Time left to acknowledge. Counts down each second, then says how late it is. */
export function AckCountdown({ due, escalated }: { due: string; escalated: boolean }) {
  const now = useNow(1000);
  const left = Date.parse(due) - now;
  if (left <= 0 || escalated)
    return (
      <span className="nf-countdown nf-late" title={`Acknowledgement was due ${formatDateTime(due)}`}>
        {escalated ? "Not acknowledged in time. Escalated." : `Overdue by ${clock(-left)}`}
      </span>
    );
  return (
    <span>
      Acknowledge within{" "}
      <span className="nf-countdown" title={`Due ${formatDateTime(due)}`}>
        {clock(left)}
      </span>
      <span className="visually-hidden"> (due {formatDateTime(due)})</span>
    </span>
  );
}

const isOpen = (n: Notification) => n.state !== "acknowledged";
const isUrgentOpen = (n: Notification) => isOpen(n) && n.severity === "urgent";

export default function NotificationsPage() {
  const toast = useToast();
  const [scope, setScope] = useState<Scope>("open");
  const { data, error, loading, reload } = useApi(() => api.listNotifications({ limit: 200 }), []);
  const ack = useMutation((id: string) => api.ackNotification(id));
  const [busyId, setBusyId] = useState<string | null>(null);

  const all = data?.items ?? [];
  const counts = useMemo(() => ({ open: all.filter(isOpen).length, urgent: all.filter(isUrgentOpen).length, acknowledged: all.filter((n) => !isOpen(n)).length, all: all.length }), [all]);

  const rank = (n: Notification) => (n.state === "acknowledged" ? 3 : n.severity === "urgent" ? 0 : n.severity === "review" ? 1 : 2);
  const sorted = useMemo(
    () => [...all].sort((a, b) => rank(a) - rank(b) || (b.escalation_level ?? 0) - (a.escalation_level ?? 0) || b.created_at.localeCompare(a.created_at)),
    [all],
  );
  // Urgent, unacknowledged alerts lead as cards (at most a few); they leave the list below.
  const featured = useMemo(() => sorted.filter(isUrgentOpen).slice(0, FEATURED_MAX), [sorted]);
  const featuredIds = new Set(featured.map((n) => n.id));
  const rows = sorted.filter((n) => !featuredIds.has(n.id)).filter((n) => scope === "all" || (scope === "open" && isOpen(n)) || (scope === "urgent" && n.severity === "urgent" && isOpen(n)) || (scope === "acknowledged" && !isOpen(n)));

  const doAck = async (n: Notification) => {
    setBusyId(n.id);
    try {
      await ack.run(n.id);
      toast.success("Acknowledged");
      reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not acknowledge");
    } finally {
      setBusyId(null);
    }
  };

  const segs: { id: Scope; label: string }[] = [
    { id: "open", label: "Not acknowledged" },
    { id: "urgent", label: "Urgent" },
    { id: "acknowledged", label: "Acknowledged" },
    { id: "all", label: "Everything" },
  ];

  return (
    <div className="nf-page">
      <div className="nf-top">
        <PageHeader title="Notifications" subtitle="Acknowledging says you've seen it. It decides nothing; the work happens on the linked page." />
        <div className="seg" role="group" aria-label="Show">
          {segs.map((s) => (
            <button key={s.id} type="button" className="seg-item" aria-pressed={scope === s.id} onClick={() => setScope(s.id)}>
              {s.label} <span className="seg-count">{data ? counts[s.id] : "…"}</span>
            </button>
          ))}
        </div>
      </div>

      {error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data ? (
        loading ? (
          <div className="card nf-card">
            {Array.from({ length: 4 }, (_, i) => (
              <div key={i} className="tbl-row" style={{ height: 89 }}>
                <Skeleton height={14} />
              </div>
            ))}
          </div>
        ) : null
      ) : (
        <>
          {featured.map((n) => (
            <Featured key={n.id} n={n} busy={busyId === n.id} onAck={() => doAck(n)} />
          ))}
          <section className="card nf-card" aria-label="Notifications">
            {rows.length ? (
              <ul className="nf-list tbl" style={{ ["--tbl-cols" as string]: COLS }}>
                {rows.map((n) => (
                  <Item key={n.id} n={n} busy={busyId === n.id} onAck={() => doAck(n)} />
                ))}
              </ul>
            ) : (
              <div className="nf-empty">
                <EmptyState title={all.length === 0 ? "Nothing yet" : featured.length && scope !== "acknowledged" ? "Nothing else waiting" : "Nothing in this view"}>
                  {all.length === 0 ? "Alerts and reminders for you appear here." : featured.length && scope !== "acknowledged" ? "The urgent alert above is the only one." : "Choose Everything to see the rest."}
                </EmptyState>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}

function Actions({ n, busy, onAck, primary }: { n: Notification; busy: boolean; onAck: () => void; primary?: boolean }) {
  const done = !isOpen(n);
  return (
    <span className="nf-actions">
      {n.link ? (
        <Link to={n.link} className="btn btn-secondary btn-sm" aria-label={`Open: ${n.title}`}>
          Open
        </Link>
      ) : null}
      {!done ? (
        <Button size="sm" variant={primary ? "primary" : "ghost"} icon="check" loading={busy} onClick={onAck} aria-label={`Acknowledge: ${n.title}`}>
          Acknowledge
        </Button>
      ) : null}
    </span>
  );
}

function Featured({ n, busy, onAck }: { n: Notification; busy: boolean; onAck: () => void }) {
  const level = n.escalation_level ?? 0;
  return (
    <section className="card nf-feature" aria-label={`Urgent: ${n.title}`}>
      <span className="ic nf-feature-ic" aria-hidden="true">
        <Icon name="alert-triangle" size={20} />
      </span>
      <span className="nf-feature-main">
        <span className="nf-chips">
          <Pill tone="held" size="sm">Urgent</Pill>
          {level > 0 ? <Pill tone="held" size="sm">{`Escalated, level ${level}`}</Pill> : n.state === "failed" ? <Pill tone="error" size="sm">Delivery failed</Pill> : null}
        </span>
        <span className="nf-feature-title" title={n.title}>
          {n.title}
        </span>
        {n.body ? <span className="sub clamp2">{n.body}</span> : null}
        <Meta n={n} />
      </span>
      <Actions n={n} busy={busy} onAck={onAck} primary />
    </section>
  );
}

function Meta({ n }: { n: Notification }) {
  const done = !isOpen(n);
  return (
    <span className="sub nf-meta">
      <span title={formatDateTime(n.created_at)}>{formatRelative(n.created_at)}</span>
      <span aria-hidden="true"> · </span>
      <span>{humanize(n.event)}</span>
      {n.ack_due_at && !done ? (
        <>
          <span aria-hidden="true"> · </span>
          <AckCountdown due={n.ack_due_at} escalated={n.state === "escalated"} />
        </>
      ) : null}
      {done && n.acknowledged_at ? (
        <>
          <span aria-hidden="true"> · </span>
          <span>Acknowledged {formatRelative(n.acknowledged_at)}</span>
        </>
      ) : null}
      {n.state === "failed" ? (
        <>
          <span aria-hidden="true"> · </span>
          <span className="nf-late" title="This message could not be delivered outside the app. It is listed here so it is not lost.">
            {STATE_LABEL.failed}
          </span>
        </>
      ) : null}
    </span>
  );
}

function Item({ n, busy, onAck }: { n: Notification; busy: boolean; onAck: () => void }) {
  const done = !isOpen(n);
  const level = n.escalation_level ?? 0;
  const tone = done ? "done" : n.severity === "urgent" ? "urgent" : n.severity === "review" ? "review" : "info";
  return (
    <li className={`tbl-row hov nf-row ${done ? "nf-done" : ""}`}>
      <span className="nf-dotcell">
        <span className={`dot nf-dot nf-dot-${tone}`} title={done ? "Acknowledged" : humanize(n.severity)} />
        <span className="visually-hidden">{done ? "Acknowledged" : humanize(n.severity)}</span>
      </span>
      <span className="nf-main">
        <span className="truncate nf-name" title={n.title}>
          {n.title}
          {level > 0 ? <span className="nf-level"> · Escalated, level {level}</span> : null}
        </span>
        {n.body ? <span className="sub clamp2">{n.body}</span> : null}
        <Meta n={n} />
      </span>
      <Actions n={n} busy={busy} onAck={onAck} />
    </li>
  );
}
