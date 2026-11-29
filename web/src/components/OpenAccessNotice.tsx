// At the top of every screen: one quiet line. The prototype is open to anyone with its link.
import { Icon } from "./Icon";

export function OpenAccessNotice() {
  return (
    <p role="note" aria-label="About this prototype" className="open-access-notice">
      <Icon name="alert-triangle" size={14} />
      <span>
        <strong>Prototype with synthetic data only.</strong> Anyone with this link can view and change it, so do not enter anything real. The data can be reset at any time.
      </span>
    </p>
  );
}
