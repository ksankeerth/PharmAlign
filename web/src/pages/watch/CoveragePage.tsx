// Coverage: where the watch could be silent without anyone noticing. A licence with no
// reliance link can never match a foreign notice, and a source that stopped delivering
// looks the same as a quiet week. Silence is not safety.
import { useMemo } from "react";
import { api, type WatchSource } from "../../api";
import { useSession } from "../../app/session";
import { EmptyState, ErrorState, PageHeader, Pill, SkeletonBlock } from "../../components";
import { useApi } from "../../hooks/useApi";
import { formatDate } from "../../lib/format";
import { humanize } from "../../lib/labels";
import "./coverage.css";
import { actsAs } from "../../lib/roles";

const LIC_COLS = "90px minmax(0, 1fr) 110px 110px";
const KIND: Record<string, string> = { web_page: "Web page", feed: "Feed", manual: "Entered by hand", staged: "Staged by hand" };

function licenceTone(status: string | undefined) {
  const s = (status ?? "").toLowerCase();
  if (/suspend|revok|withdr|cancel|expire/.test(s)) return "held" as const;
  if (/licen|activ|author|valid/.test(s)) return "pass" as const;
  return "neutral" as const;
}

export default function CoveragePage() {
  const { view } = useSession();
  const cov = useApi(() => api.getWatchCoverage(), []);
  const licences = useApi(() => api.listLicences({ limit: 200 }), []);
  const medicines = useApi(() => api.listMedicines({ limit: 200 }), []);
  // The source list is for Case Officers and Platform Admins; other views see ids only.
  const canSeeSources = actsAs(view, "case_officer") || actsAs(view, "platform_admin");
  const sources = useApi(() => api.listWatchSources({ limit: 200 }), [], { enabled: canSeeSources });
  const med = useMemo(() => new Map((medicines.data?.items ?? []).map((m) => [m.id, m])), [medicines.data]);
  const lic = useMemo(() => new Map((licences.data?.items ?? []).map((l) => [l.id, l])), [licences.data]);

  const head = (
    <PageHeader
      eyebrow="Coverage"
      title="Silence is not safety."
      subtitle="No alert about a licence may only mean it has no reliance link, or a source stopped delivering. Both are listed here so they are seen, not assumed."
    />
  );
  if (cov.error)
    return (
      <div className="cv-page">
        {head}
        <ErrorState error={cov.error} onRetry={cov.reload} />
      </div>
    );
  const c = cov.data;
  if (!c)
    return (
      <div className="cv-page">
        {head}
        <SkeletonBlock height={96} />
        <SkeletonBlock height={240} />
      </div>
    );
  const pct = c.licences_total ? Math.round((c.licences_with_reliance_link / c.licences_total) * 100) : 0;
  // TODO(api): "licences the watch cannot match" is shown as licences_without_link; the API does not say whether the two are the same — see docs/implementation/BACKEND_GAPS.md
  const cannotMatch = c.licences_without_link.length;
  // TODO(api): unhealthy_sources is a list of unlabeled strings, assumed to be source ids — see docs/implementation/BACKEND_GAPS.md
  const unhealthy = new Set(c.unhealthy_sources);
  const sourceList = sources.data?.items ?? [];

  return (
    <div className="cv-page">
      {head}
      <section className="card stats" aria-label="Coverage counts">
        <div className="stat">
          <span className="stat-value cv-stat-num">
            {c.licences_with_reliance_link} of {c.licences_total}
          </span>
          <span className="stat-label">Licences with a reliance link</span>
          <div className="cv-bar" role="img" aria-label={`${pct} percent of licences have a reliance link`}>
            <span style={{ width: `${pct}%` }} />
          </div>
        </div>
        <div className="stat">
          <span className={`stat-value cv-stat-num ${cannotMatch ? "cv-look" : ""}`}>{cannotMatch}</span>
          <span className="stat-label">Licences the watch cannot match</span>
        </div>
        <div className="stat">
          <span className="stat-value cv-stat-num">{c.sources_total}</span>
          <span className="stat-label">Sources watched</span>
        </div>
        <div className="stat">
          <span className={`stat-value cv-stat-num ${unhealthy.size ? "cv-bad" : ""}`}>{unhealthy.size}</span>
          <span className="stat-label">{unhealthy.size === 1 ? "Source not delivering" : "Sources not delivering"}</span>
        </div>
      </section>

      <div className="cv-grid">
        <div className="cv-col">
          <div className="cv-sec-head">
            <h2>Licences with no reliance link</h2>
            <span className="sub">{cannotMatch}</span>
          </div>
          <section className="card cv-list" aria-label="Licences with no reliance link">
            <div className="tbl" style={{ ["--tbl-cols" as string]: LIC_COLS }}>
              <div className="tbl-head">
                <span>Licence</span>
                <span>Medicine</span>
                <span>Status</span>
                <span>Valid to</span>
              </div>
              {!cannotMatch ? <EmptyState title="Every licence has a reliance link" icon="check" /> : null}
              {c.licences_without_link.map((id) => {
                const l = lic.get(id);
                const name = l ? (med.get(l.medicine_id)?.name ?? l.medicine_id) : undefined;
                return (
                  <div key={id} className="tbl-row hov">
                    <span className="cv-code nowrap">{id}</span>
                    <span className="cv-cell">
                      {l || !licences.loading ? (
                        <>
                          <span className="cv-name truncate" title={name ?? "Licence details not available"}>
                            {name ?? "Licence details not available"}
                          </span>
                          <span className="sub truncate" title={l?.gov_ref ?? undefined}>
                            {l?.gov_ref ?? "No government reference"}
                          </span>
                        </>
                      ) : (
                        <SkeletonBlock height={36} />
                      )}
                    </span>
                    <span>{l ? <Pill tone={licenceTone(l.gov_status)} size="sm">{humanize(l.gov_status)}</Pill> : <span className="sub">Unknown</span>}</span>
                    <span className="sub nowrap">{l?.valid_to ? formatDate(l.valid_to) : "Not stated"}</span>
                  </div>
                );
              })}
            </div>
          </section>
        </div>

        <div className="cv-col">
          <div className="cv-sec-head">
            <h2>Sources</h2>
            <span className="sub">{canSeeSources && sources.data ? sourceList.length : ""}</span>
          </div>
          <section className="card cv-list" aria-label="Sources">
            {!canSeeSources ? (
              <>
                {c.unhealthy_sources.map((id) => (
                  <div key={id} className="cv-src">
                    <span className="cv-src-dot cv-fail" aria-hidden="true" />
                    <span className="cv-cell">
                      <span className="cv-name clamp2" title={id}>{id}</span>
                      <span className="sub">Not delivering</span>
                    </span>
                    <span className="cv-src-state"><Pill tone="held" size="sm">Not delivering</Pill></span>
                  </div>
                ))}
                {!c.unhealthy_sources.length ? <EmptyState title="Every source is delivering" icon="check" /> : null}
                <p className="sub cv-foot">Source details are visible to Case Officers and Platform Admins.</p>
              </>
            ) : sources.error ? (
              <ErrorState error={sources.error} onRetry={sources.reload} />
            ) : sources.loading && !sources.data ? (
              <>
                <SkeletonBlock height={64} />
                <SkeletonBlock height={64} />
              </>
            ) : !sourceList.length ? (
              <EmptyState title="No sources set up yet" icon="radar" />
            ) : (
              sourceList.map((s) => <SourceRow key={s.id} s={s} flagged={unhealthy.has(s.id)} />)
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

function SourceRow({ s, flagged }: { s: WatchSource; flagged: boolean }) {
  const bad = flagged || s.health === "failing" || s.health === "zero_yield" || s.health === "layout_changed";
  const tone = bad ? "held" : s.health === "healthy" ? "pass" : "neutral";
  // TODO(api): WatchSource has no display name; the regulator stands in — see docs/implementation/BACKEND_GAPS.md
  const name = s.regulator;
  const detail = s.last_error && bad ? s.last_error : (KIND[s.kind] ?? humanize(s.kind));
  return (
    <div className="cv-src">
      <span className={`cv-src-dot ${bad ? "cv-fail" : s.health === "healthy" ? "cv-ok" : ""}`} aria-hidden="true" />
      <span className="cv-cell">
        <span className="cv-name clamp2" title={s.notes ? `${name} · ${s.notes}` : name}>{name}</span>
        <span className="sub truncate" title={detail}>{detail}</span>
      </span>
      <span className="cv-src-state">
        <Pill tone={tone} size="sm">{s.health === "manual" ? "Manual" : humanize(s.health)}</Pill>
      </span>
    </div>
  );
}
