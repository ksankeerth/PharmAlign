# API coverage for the design boards (Main, Case, Checks, Check, Evidence, Threads, Questions)

Sources: `web/src/api/client.ts`, `types.ts`, `schema.ts` (response fields), `contracts/openapi/server.yaml` (descriptions), page files in `web/src/pages/cases/`, boards in `docs/implementation/design/`. "Field" means a property of the named response model. "Page" means a list wrapper with `items` and `next_cursor` only (no totals). Counts, search, filters and grouping are computed in the browser, per States.dc.html notes 2 to 4.

Status key: OK = endpoint and field exist. PARTIAL = endpoint exists but a shown value is missing or only derivable. MISSING = no endpoint or field.

Summary of gaps (PARTIAL/MISSING) is at the end.

---

## Main → web/src/pages/cases/CaseQueuePage.tsx
Already called by the page: `listCases`, `listMedicines`, `listParties`, `getPromotionCheck` (in_review rows, case officer view only), `getCase` + `getDecision` (recording/signed/closed rows). The "You" label uses the session `me` (`Me.person_id`).

| Item (data or action) | Source (client.ts fn → field) | Status | Note |
|---|---|---|---|
| Stage bar counts: Received, AI checks, Officer review, Ready to decide, To be signed, Licensed | `listCases` → `CaseSummary.status` (intake, in_pipeline, in_review, promoted, signed, recording, closed); `getPromotionCheck` → `can_promote` for "Ready to decide" | PARTIAL | Status enum has no "ready to decide" or "to be signed"; needs a per-case promotion check or decision read. Counts come from loading all pages (no totals). |
| Tabs: Needs me 6, Mine 12, To be signed 3, All 20 | `listCases` → `CaseSummary.assigned_to`, `status`; `Me.person_id` from session | OK | Computed in browser. Note: CaseQueuePage loads only `limit: 200` and does not follow `next_cursor`; wrong beyond 200 cases. |
| Greeting "6 cases need you today" | same as "Needs me" count | OK | Computed. |
| Row: case id (CASE-1042) | `listCases` → `CaseSummary.id` | OK | |
| Row: product name (Amoxiclav 625 mg tablets) | `listCases` → `CaseSummary.medicine_id` → `listMedicines` → `Medicine.name`, `strength`, `form` | OK | Join in browser. `getMedicine` for one. |
| Row: company (Example Pharma) | `listCases` → `CaseSummary.applicant_party_id` → `listParties` → `Party.name` | OK | Join in browser. |
| Row: status label and colour (In review, Held, AI checks running, To be signed, Ready to promote) | `CaseSummary.status` + promotion/decision state | PARTIAL | "AI checks running" needs `listCaseChecks` per case (CheckResult.status = running). Colour mapping is client-side. |
| Row: deadline "11 days overdue" | `CaseSummary.next_deadline` (+ `clock_running`) | OK | Relative text computed. |
| Row: blockers "3 blockers" / "Nothing open" | `CaseSummary.blocking_checks_open` | OK | |
| Row: owner "You" / "Chris Tan" and initials | `CaseSummary.assigned_to` → session people (`listPeople`/`getPerson` → `Person.display_name`) | OK | Name lookup via `useNames` in shared.tsx. |
| Start-here card: "The AI recommends a hold" | `listRecommendations(case_id)` → `RecommendationVersion.choice` (is_current) | PARTIAL | `CaseSummary` has no recommendation. Needs one call per case, or a new field. |
| Start-here card: "Three things need the company's answer" | `listCaseChecks` → `CheckResult.status` (held, look, person_confirms); `getCheck` → `CheckDetail.question_for_company` | PARTIAL | No per-case count of open company questions on `CaseSummary`. |
| Start-here card: blocker chips Stability / Leaflet dose / Licence holder | `listCaseChecks` → `CheckResult.name`, `status` | OK | |
| Start-here card: "The AI caught this" leaflet comparison (500 mg vs 1000 ملغ, quotes, page 3) | `getCheck` (LBL-02) → `CheckDetail.extracted` (`FactValue.value`, `number`, `unit`), `evidence` (`Evidence.quote`, `anchor`) | PARTIAL | Document name and page are not fields; only inside `anchor`. Language is not a field. See Case board. |
| Search box and filter tabs | client-side on loaded rows | OK | Per States note 3. |
| Row "Open" / "Open case" / "See the 4 drafted questions" | navigation | n/a | Not state-changing. |

Actions on this board: none that change state (all navigation).

---

## Case → web/src/pages/cases/CaseLayout.tsx + CaseOverviewPage.tsx
Already called: CaseLayout: `getCase`, `getMedicine`, `listParties`, `listThreads` (status open), `listQuestions`. CaseOverviewPage: `getCase`, `getPromotionCheck`, `getSigningPackage`, `listCaseChecks`, `listCaseFacts`, `listCaseRelianceBasis`, `listMatches`, `listWatchSources`, `listThreads`, `listQuestions`, `listRecommendations`. Shared hooks in shared.tsx: `listCaseDocuments`, `getSnapshot`.

| Item (data or action) | Source (client.ts fn → field) | Status | Note |
|---|---|---|---|
| Case id, status pill (In review) | `getCase` → `CaseDetail.id`, `status` | OK | |
| Product title (Amoxiclav 625 mg film-coated tablets) | `getCase` → `medicine_id` → `getMedicine` → `Medicine.name`, `form` | OK | |
| Company (Example Pharma) | `getCase` → `applicant_party_id` → `listParties` → `Party.name` | OK | |
| Case type and route (New registration · Abridged route) | `getCase` → `CaseDetail.case_type`, `route` | OK | |
| "Day 13" | `getCase` → `CaseDetail.days_used` | OK | |
| "11 days overdue" | `getCase` → `CaseDetail.next_deadline`, `clock_running` | OK | Computed relative. |
| Tab badges: Checks 3 | `getCase` → `CaseDetail.blocking_checks_open` | OK | Already used in CaseLayout. |
| Tab badges: Review threads 1, Questions 4 | `listThreads` (open) count; `listQuestions` count | OK | Counts on loaded pages (no totals). |
| Tab badge: Evidence (no number shown on board) | n/a | n/a | |
| AI recommendation "version 2 · 9 Nov" | `listRecommendations` → `RecommendationVersion.version`, `created_at`, `is_current` (or `getCase` → `CaseDetail.current_recommendation_version`) | OK | |
| Recommendation choice "Hold" and summary sentence | `listRecommendations` → `RecommendationVersion.choice`, `summary`, `reason` | OK | |
| "What changed since version 1" | `listRecommendations` (two versions) → `choice`, `reason`, `items_to_confirm` | OK | Diff computed in browser (States note 6). |
| Issues list: text, code, state (Held / Confirmed / Needs a look) | `listCaseChecks` → `CheckResult.summary`, `check_id`, `status` (held / confirmed / look) | OK | Map `look` to "Needs a look". |
| Side by side: Leaflet dose EN 500 mg vs AR 1000 ملغ, "2×", quotes, file and page | `listCaseFacts` → `FactValue.key`, `value`, `number`, `unit`, `evidence[].quote`, `anchor` | PARTIAL | No per-language or per-document field on `FactValue`. Document name, page and language are only inside `anchor`. |
| Side by side: Stability 25 °C / 60% RH tested (Module 3.2.P.8 p3) vs 30 °C / 65% RH required (QUAL-07) | `listCaseFacts` → tested value (`FactValue`); required value: `listCaseChecks`/`getCheck` → `CheckDetail.rule_outcome.inputs` | PARTIAL | `RuleOutcome.inputs` is an untyped map, so the required condition is not a typed field. |
| "4 of 12 rules pass. The rest must be cleared by a person." | `getPromotionCheck` → `PromotionCheck.guards[]` (`GuardResult.passed`) | OK | Counted in browser. |
| Promotion guards list | `getPromotionCheck` → `guards[]` (`guard`, `passed`, `detail`, `check_id`), `fingerprint` | OK | |
| "Relies on Reference Agency A, RAA-MA-55120, Approved 3 Oct 2025, Verified" | `listCaseRelianceBasis` → `RelianceBasis.regulator`, `approval_ref`, `approved_on`, `verified` | OK | |
| Rule pack "pv-ae-3" | `getCase` → `pack_version_id` → `getPackVersion` → `PackVersion.version` (3), `document.country_code` (AE) | OK | Label is derived; there is no name field. |
| Library snapshot "snap-50cd06", "Opened 20 Oct 2026" | `getCase` → `kb_snapshot_id` → `getSnapshot` → `Snapshot.label`, `created_at`, `item_count` | OK | |
| Action: Ask about this case | `startAssistantSession({case_id})` then `sendAssistantTurn` → `AssistantSession.id` | OK | Not called by the listed pages. |
| Action: Promote | `getPromotionCheck` → `fingerprint`, `can_promote`; `promoteCase(case_id, {fingerprint, reason?})` | OK | `promoteCase` is not called by the listed pages (PromotionPage.tsx is the likely caller). |
| Full record link, Overview/Checks/Evidence/Threads/Questions/Timeline tabs | navigation | n/a | |

Actions on this board: Ask about this case; Promote (both exist).

---

## Checks → web/src/pages/cases/CaseChecksPage.tsx
Already called: `listCaseChecks`, `getCase`, `getPipelineRun`, `recheckCheck` (row action, not on this board).

| Item (data or action) | Source (client.ts fn → field) | Status | Note |
|---|---|---|---|
| Header: case, product, company, status, Day 13, 11 days overdue | `getCase` → `CaseDetail` (as Case board) | OK | |
| Tab badges: Checks 3, Threads 1, Questions 4 | `getCase` → `blocking_checks_open`; `listThreads`; `listQuestions` | OK | |
| Summary tiles: Passed by code 6, Need a look 3, Held 1, A person confirms 1 | `listCaseChecks` → `CheckResult.status`, `method` (code, typed, agent, person) | OK | Counted over all pages (no totals). |
| Stage group headings: Safe to read, Complete, Route, Same product, Typed, Against the law, Other checks | `getPipelineRun` (`CaseDetail.current_pipeline_run_id`) → `PipelineRun.stages[]` → `StageStatus.label`, `key`, `check_ids` | OK | Confirm that `StageStatus.check_ids` holds `CheckResult.check_id` and not the result `id`; the contract does not say. Unplaced checks go to "Other checks". |
| Group counts: "1 check", "All 1 passed", "1 need you" | client-side over `CheckResult.status` | OK | |
| Check row: code (SAME-01, QUAL-07, LBL-02, LEGAL-01, PV-01) | `CheckResult.check_id` | OK | |
| Check row: name (Same product as reference) | `CheckResult.name` | OK | |
| Check row: summary (Shelf life differs: 36 months here, 24 in the reference) | `CheckResult.summary` | OK | |
| Check row: status chip (Needs a look, Held, Person confirms, Passed) | `CheckResult.status` | OK | |
| Check row: method chip (AI, Typed, Passed by code, Person) | `CheckResult.method` (agent, typed, code, person), `agent` | OK | |
| Check row: blocking marker | `CheckResult.blocking` | OK | |
| Folding of all-passed groups; "Open" per check | client UI; navigation | n/a | |
| Action: Promote | `getPromotionCheck`, `promoteCase` | OK | Same as Case board. |
| Action: Ask about this case | `startAssistantSession` | OK | |

Actions on this board: Promote, Ask (both exist). Per-check actions are navigation only.

---

## Check → web/src/pages/cases/CheckDetailPage.tsx
Already called: `getCheck`, `getCheckTrace`, `getCase`, `listThreads`, `getPackVersion`, `recordEvidenceOpened`, `confirmCheck`, `waiveCheck`, `recheckCheck`, `createThread`. Also `getDossierPage` via EvidenceViewer.tsx (imported by this page).

| Item (data or action) | Source (client.ts fn → field) | Status | Note |
|---|---|---|---|
| Check code LEGAL-01 and title "Check LEGAL-01" | `getCheck` → `CheckDetail.check_id`, `name` | OK | |
| Question "Is the licence holder named on the licence?" | `getCheck` → `CheckDetail.question` | OK | |
| Status "Needs a look" (amber) | `CheckDetail.status` (look) | OK | |
| AI finding text (licence valid until 2028, doesn't name holder or category) | `CheckDetail.summary` | OK | |
| Legal source: "Federal Decree-Law No. 38 of 2024 · Article 6" | `CheckDetail.source` (`SourceRef.doc_id`, `clause`) → `getSnapshot` → `SnapshotItem.title` (matched by document id, see `useSourceTitles`) | OK | Clause text is in `SourceRef.clause`. |
| Legal source quote "The establishment licence shall state the name of the licensee..." | `getSnapshot` → `SnapshotItem.document_version_id` → `listChunks(version_id)` → `ChunkView.text`, `article` | OK | Filter chunks by `article` equal to `clause` in the browser; paged. |
| "In force · binding" | `getSnapshot` → `SnapshotItem.legal_status` (in_force); `CheckDetail.legal_force` (binding) | OK | |
| Action: Confirm the finding | `confirmCheck(check_result_id, {fingerprint, note?})`; `fingerprint` from `CheckDetail.fingerprint` | OK | 409 returns `GuardProblem` listing failed guards. |
| Action: Waive, with a reason | `waiveCheck(check_result_id, {fingerprint, reason})` | OK | |
| Action: Ask AI to re-check | `recheckCheck(check_result_id, {thread_id?, comment?})` | OK | |
| "A question to the company is drafted for this." | `CheckDetail.question_for_company` | OK | Question creation: `createQuestion` (not on this board). |
| Review file: establishment-licence.pdf, Module 1.2, Page 1 of 2 | `CheckDetail.evidence[].anchor` → document id (not a field); `listCaseDocuments` → `DossierDocument.filename`, `module`, `pages` | PARTIAL | `Evidence` has only `anchor` and `quote`. Document id and page must be parsed from the anchor (contract says anchors are opaque, "never written by hand"). |
| Page text "Page 1 · as stored" (licence body text) | `getDossierPage(document_id, page)` → `DossierPage.text`, `hidden_text`, `suspect` | OK | Needs the document id from the row above. |
| Quote the AI used (licence text) | `CheckDetail.evidence[].quote` | OK | |
| File fingerprint "sha256 · 9f3a…c21e" | `DossierDocument` has no hash field. Library `getDocumentVersion` → `DocumentVersion.file_hash` only for library versions, no link from a case document | MISSING | Add `file_hash` to `DossierDocument` (returned by `GET /api/v1/cases/{case_id}/documents`). |
| Check fingerprint "sha256:9c1e" (in confirm/waive) | `CheckDetail.fingerprint` | OK | |
| Evidence opened (recorded when the evidence is opened) | `recordEvidenceOpened(check_result_id)` → `CheckDetail.evidence_opened_at` | OK | Implicit action, fired on open. |
| Open threads count (if shown) | `CheckDetail.open_threads` | OK | |
| Trace (not on board, already wired) | `getCheckTrace` | OK | |

Actions on this board: Confirm, Waive, Ask AI to re-check, evidence-opened record. All exist.

---

## Evidence → web/src/pages/cases/CaseEvidencePage.tsx
Already called: `getCase`, `listCaseChecks`, `getCheck`. Via imports: `getDossierPage` (EvidenceViewer.tsx), `listCaseDocuments` (shared.tsx hook `useCaseDocs`).

| Item (data or action) | Source (client.ts fn → field) | Status | Note |
|---|---|---|---|
| Header (case, product, company, Day 13, overdue) | `getCase` → `CaseDetail` | OK | |
| "12 files cited" (count) | `listCaseDocuments` → items count | OK | Counts all case documents across pages. "cited" as a subset is PARTIAL (see next rows). |
| File list: filename | `listCaseDocuments` → `DossierDocument.filename` | OK | |
| File list: module (Module 1.0 ... 3.2.P.8), pages | `DossierDocument.module`, `pages` | OK | |
| File list: language tag (Arabic) | `DossierDocument.language` (ar) | OK | |
| Per-file citation counts ("1", "2") | `listCaseChecks` + `getCheck` → `CheckDetail.evidence[].anchor` joined to document | PARTIAL | `Evidence` has no `document_id` or `page`. Join depends on parsing the anchor. Fan-out: one `getCheck` per check. |
| "cited" file filter | as above | PARTIAL | Same cause. |
| Page viewer: leaflet-en.pdf, Page 3 of 4, "as stored" text | `getDossierPage(document_id, page)` → `DossierPage.text`, `hidden_text`, `suspect`, `anchor`; `DossierDocument.pages` | OK | Prev/next page is client navigation. |
| Highlight of quote on page | `Evidence.quote` vs `DossierPage.text` | OK | Matching in browser. |
| "Cited on this page: LBL-02, Leaflet dose in every language" | Evidence anchors (see above) vs `DossierPage.anchor` | PARTIAL | Needs the anchor to page join, which is not a contract field. |
| Quote text "Adults and children weighing 40 kg or more..." | `CheckDetail.evidence[].quote` | OK | |
| Status "Person confirms" for LBL-02 | `CheckResult.status` (person_confirms) | OK | |
| Action: opening evidence is recorded | `recordEvidenceOpened(check_result_id)` | OK | Fired on open. |

Actions on this board: evidence-opened record (exists). Page navigation is client-side.

Proposed fix (one change covers the rows marked PARTIAL here and on Check, Case and Main): add `document_id`, `page` (and `language` where known) to the `Evidence` schema, so each citation names its file and page. Shape: `Evidence { anchor, quote, document_id?: string, page?: number }`.

---

## Threads → web/src/pages/cases/CaseThreadsPage.tsx
Already called: `listThreads`, `listCaseChecks`, `addComment`, `createThread`, `resolveThread`, `recheckCheck`.

| Item (data or action) | Source (client.ts fn → field) | Status | Note |
|---|---|---|---|
| "1 open thread blocks promotion." | `listThreads(status=open)` → `Thread.blocks_promotion` | OK | |
| Thread title "Long-term stability conditions" | `Thread.target` (`ThreadTarget.type` check, `ref`) → `listCaseChecks` → `CheckResult.name` | OK | Confirm whether `ThreadTarget.ref` is the check id or the result id. Contract does not say. |
| Check code QUAL-07 | `ThreadTarget.ref` → `CheckResult.check_id` | OK | Same caveat. |
| Comments: author name, text, time ("20 days ago") | `Thread.comments[]` → `Comment.author_type`, `author_id` (name via session people / AGENT_NAMES), `text`, `at` | OK | |
| Comment count "2 comments" | `Thread.comments.length` | OK | |
| Resolved thread SAME-01 "Same product as reference" | `listThreads(status=resolved)` → `Thread.target`, `status`, `resolved_by`, `resolved_at` | OK | |
| Resolution note: "Plant 2 on both. Only shelf life differs." | `resolveThread(thread_id, {note})` accepts `note`, but `Thread` has no field that returns it | PARTIAL | Note is accepted on write and not returned on read. Add `resolution_note: string | null` to `Thread`. |
| Action: New thread | `createThread(case_id, {target:{type,ref}, text})` | OK | |
| Action: Reply | `addComment(thread_id, {text})` | OK | |
| Action: Resolve | `resolveThread(thread_id, {note?})` | OK | |
| Action: Ask the AI to re-check | `recheckCheck(check_result_id, {thread_id, comment})` | OK | |
| Open/Resolved filter | `listThreads(status)` | OK | |

Actions on this board: all four exist.

---

## Questions → web/src/pages/cases/CaseQuestionsPage.tsx
Already called: `listQuestions`, `listCaseChecks`, `createQuestion`, `updateQuestion`, `sendQuestion`, `closeQuestion`.

| Item (data or action) | Source (client.ts fn → field) | Status | Note |
|---|---|---|---|
| "Four questions for Example Pharma" (count) | `listQuestions` → items count; applicant from `getCase` → `applicant_party_id` → `listParties` → `Party.name` | OK | |
| Question number 1 to 4 | client index | OK | |
| Topic "Leaflet dose", "Licence holder", "Safety contact", "Stability" | `Question.check_ids[]` → `listCaseChecks` → `CheckResult.name` | PARTIAL | `Question` has no `topic` field. Derived from linked checks. |
| Code LBL-02, LEGAL-01, PV-01, QUAL-07 | `Question.check_ids[]` → `CheckResult.check_id` | OK | |
| Question text (English) | `Question.texts` keyed by language (`en`, `ar`) → `texts.en` | OK | Arabic text in `texts.ar`, not shown on the board. |
| "Why" line ("From the leaflet comparison, page 3...", "Required by Federal Decree-Law No. 38 of 2024, Art. 6") | No field on `Question`. Linked checks: `getCheck` → `CheckDetail.summary`, `source` | PARTIAL | Needs one `getCheck` per linked check. Add `rationale` to `Question`, or derive from `CheckDetail`. |
| Status (all four are drafts) | `Question.status` (draft) | OK | |
| "Drafted by agent" | `Question.drafted_by` | OK | |
| "Reply by 11 Dec" | `Question.reply_due_at` is null for drafts; set by `sendQuestion(question_id, {reply_due_at})` | OK | Board's date is an input in the Send step. |
| "Sending one stops the review clock" | `Question.clock_stopped` | OK | |
| Action: Edit | `updateQuestion(question_id, {texts})` (draft only; 409 otherwise) | OK | |
| Action: Send | `sendQuestion(question_id, {reply_due_at})` | OK | 409 if already sent. |
| Action: Close… | `closeQuestion(question_id, {reason})` | OK | |

Actions on this board: Edit, Send, Close (all exist).

---

## Gap summary

Nothing is MISSING as a whole endpoint. Every board is served by existing endpoints. The gaps are missing fields or joins:

| # | Board | Gap | Status | Proposed change (shape) |
|---|---|---|---|---|
| 1 | Check, Evidence, Case, Main | Evidence has no document id or page, so citations cannot name a file or page without parsing the opaque anchor | PARTIAL | `Evidence { anchor, quote, document_id?, page?, language? }` (affects CheckDetail.evidence, FactValue.evidence). |
| 2 | Check | Case dossier file has no fingerprint | MISSING | `DossierDocument { ..., file_hash }` on `GET /api/v1/cases/{case_id}/documents`. |
| 3 | Threads | Resolution note is accepted on resolve but never returned | PARTIAL | `Thread { ..., resolution_note: string | null }` on `GET /api/v1/cases/{case_id}/threads`. |
| 4 | Questions | No topic or rationale on a question | PARTIAL | `Question { ..., topic, rationale }` or `GET /api/v1/cases/{case_id}/questions?expand=checks`. |
| 5 | Main | Row has no recommendation choice, no open-question count, no stage | PARTIAL | `CaseSummary { ..., recommended_choice?, open_questions, stage }` on `GET /api/v1/cases`. Alternative: one `listRecommendations` per row. |
| 6 | Main, Case | "AI checks running" and "Ready to decide" stages are not statuses | PARTIAL | Same `stage` field as #5, or `GET /api/v1/cases/stage-counts`. |
| 7 | Case | Stability requirement is an untyped map in `RuleOutcome.inputs` | PARTIAL | `RuleOutcome { ..., requirement?: {text, value, unit} }`. |
| 8 | Checks | `StageStatus.check_ids` may be result ids, not check ids | PARTIAL (to confirm) | Confirm in the server, or document it in the contract. |
| 9 | Threads | `ThreadTarget.ref` may be a result id, not a check id | PARTIAL (to confirm) | Same. |

Nothing on these boards needs a new action endpoint. Every button (Promote, Ask, Confirm, Waive, Re-check, Reply, Resolve, New thread, Edit, Send, Close, Evidence opened) has an existing endpoint.

Pages-level observation (not a board gap): CaseQueuePage's loader does not follow `next_cursor`, and it makes one extra request per row for promotion checks and decisions (N+1).
