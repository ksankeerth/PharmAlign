# Brief for implementing one page module

Given to the agent that implements one page of the redesign. Fill in `<MODULE>`, `<BOARD>`, `<FILES>` and the API report.

## Task

Rewrite `<FILES>` in place so the page matches the design board `docs/implementation/design/<BOARD>` (read it fully: markup, its `<helmet><style>` classes, and the sample data in `renderVals()` at the bottom). Keep the page's existing data loading, mutations, guards and routes working: restyle and restructure, don't drop features the API supports. Where the board shows something the existing page doesn't, add it if the API supports it.

Read first:
- `docs/implementation/PROGRESS.md` (decisions, shared classes, module notes)
- `docs/implementation/design/Build.dc.html` and `States.dc.html` (build rules, states, API data notes) – text only, skim
- The API report for this module (below) – it says which data/actions have an endpoint.

## Rules

1. **Shared pieces only.** The shell already gives the page a centred `max-width: 1120px` column inside the only scroll container. Don't add your own max-width wrapper, page-level overflow, or sticky top bar. Never put `overflow` on a card/list inside Main (build rule 1); only the Ask drawer body and signing panel body scroll.
2. Use the existing components (`web/src/components`: `PageHeader`, `Panel`, `Pill`/`StatusPill`, `Tabs`, `Drawer`, `Modal`, `Button`, `Field`, `EmptyState`, `ErrorState`, `Skeleton*`, `EvidenceQuote`, `GuardList`, `FingerprintNote`, `Timeline`, ...) and the shared CSS classes from `styles/components.css` and `base.css`: `.card`, `.dot`, `.count`, `.sub`, `.ic`, `.stats`/`.stat`/`.stat-value`/`.stat-label`, `.seg`/`.seg-item`/`.seg-count`, `.filter-chip`, `.search-field`, `.tbl`/`.tbl-head`/`.tbl-row` (grid rows; set `--tbl-cols` with `style`), `mark.hl`, `.serif`, `.lbl`, `.clamp2`, `.truncate`, `.nowrap`, `.ar`. Page-specific CSS goes in the area's css file (`pages/<area>/<area>.css`), with class names prefixed by the page (e.g. `.queue-…`). Colours only through tokens (`var(--accent)`, `var(--held-soft)`, …), never hex, so dark mode keeps working.
3. **Grid for rows, never flex-wrap** (fixed tracks so columns line up). Every text cell `min-width: 0`; names one line with ellipsis and the full text in `title`; descriptions clamp to 2 lines; codes/doses never wrap. The page must never scroll sideways at 1280–1920 wide.
4. Type: page title is `PageHeader` (serif 52px via `h1`); big numbers and recommendations use `.serif`; section headings Inter 16/600; codes like `QUAL-07` small, grey, mono — the plain sentence leads.
5. **No Arabic script in source** (`npm run check:copy` fails). Labels the board shows in Arabic become English (e.g. "Arabic leaflet"); Arabic only comes from data, rendered with `dir="rtl" lang="ar"` and class `ar`. Also avoid the words banned by `web/scripts/check-copy.mjs`.
6. States (States board): every list has a calm one-line empty state; loading uses skeletons the size of the real rows; an error replaces one card, not the page; long/missing values get words, not blanks; Arabic and values that can't be compared show "Differs", never an invented ratio. Acts that need a reason open a dialog whose button stays disabled until there is text; a 409 with a stale fingerprint shows "This case changed while you were reading", never a silent retry; refused guards list the failed guards.
7. **Backend gaps.** If the board needs data or an action with no endpoint (see the API report; verify in `web/src/api/client.ts` / `schema.ts`), do NOT build the backend. Make the UI work with a clearly marked placeholder: a `// TODO(api): <what is missing> — see docs/implementation/BACKEND_GAPS.md` comment at the spot, and either hide the element, or show it disabled with a short explanation, or derive it in the browser if the data notes say so. Never show invented numbers as if real. Add one row per gap to `docs/implementation/BACKEND_GAPS.md` (page, feature, endpoint needed METHOD + path, expected request/response, what exists today, MISSING/PARTIAL).
8. Accessibility: real `<button>`/`<a>`/`<input>`+`<label>`; icon-only buttons get `aria-label`; colour never the only signal; focus visible.
9. Motion: colour/border/shadow fades only, 200ms.
10. Keep exports, route params and props the same; other pages import from these files (check with grep before renaming or removing anything). Remove helpers/components only when nothing uses them.
11. Don't touch files outside `<FILES>`, the area css file, `BACKEND_GAPS.md`, and e2e specs that select text you changed (update those selectors). Don't commit; the reviewer commits.

## Done means

- `cd web && npm run build && npm test` pass (build includes strict `tsc`). `npm run check:copy` reports nothing new (one existing failure in `e2e/scenarios/admin.spec.ts:11` is known).
- The page matches the board at 1440×900 and has no horizontal scroll at 1280×800.
- Reply with: files changed, what matches the board, what differs and why, any `TODO(api)` placeholders added, and anything unclear in the design that needs the person's answer.

## Practical notes

- The dev stack usually runs at http://localhost:5180 (see "Visual check" in PROGRESS.md for signing in as a demo person). Put any screenshot script and images in your own new temp folder; never overwrite files you didn't create.
- Don't edit `PROGRESS.md`; the reviewer updates it and commits.
