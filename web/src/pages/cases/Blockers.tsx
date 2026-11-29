// What still blocks promotion or signing, grouped and said as the problem. Each group links to
// the case tab that resolves it; a check line links to the check.
import { Link } from "react-router-dom";
import type { GuardResult } from "../../api/types";
import { Icon } from "../../components";
import { blockersOf } from "../../lib/blockers";

export function Blockers({ guards, caseId, title }: { guards: GuardResult[]; caseId: string; title?: string }) {
  const groups = blockersOf(guards);
  if (!groups.length) {
    return (
      <p className="blk-clear">
        <Icon name="check" size={14} /> Nothing blocks this case.
      </p>
    );
  }
  return (
    <section className="blk" aria-label={title ?? "What still blocks this case"} role="alert">
      {title ? (
        <div className="blk-head">
          <Icon name="lock" size={14} />
          <strong>{title}</strong>
        </div>
      ) : null}
      <ul className="blk-list">
        {groups.map((g) => (
          <li key={g.key} className="blk-item">
            <Icon name="x" size={14} label="Blocks" />
            <div className="blk-body">
              {g.link ? (
                <Link className="blk-title" to={`/cases/${caseId}/${g.link}`}>
                  {g.title}
                </Link>
              ) : (
                <span className="blk-title">{g.title}</span>
              )}
              {g.items.length ? (
                <ul className="blk-sub">
                  {g.items.map((it, i) =>
                    it.checkId ? (
                      <li key={i}>
                        <Link to={`/cases/${caseId}/checks/${it.checkId}`}>{it.text}</Link>
                      </li>
                    ) : (
                      <li key={i}>{it.text}</li>
                    ),
                  )}
                </ul>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
