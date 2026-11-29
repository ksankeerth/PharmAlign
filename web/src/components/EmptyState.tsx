// EmptyState: when a list or panel has nothing to show. Say why, and offer the next
// step as an action when there is one. Calm and short, no illustration: `icon` is
// accepted for existing callers but not drawn.
import type { ReactNode } from "react";
import type { IconName } from "./Icon";

export function EmptyState({ title, children, action }: { title: string; children?: ReactNode; icon?: IconName; action?: ReactNode }) {
  return (
    <div className="empty">
      <div className="empty-title">{title}</div>
      {children ? <div className="empty-text">{children}</div> : null}
      {action ? <div className="empty-action">{action}</div> : null}
    </div>
  );
}
