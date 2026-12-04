# API coverage for design boards 21-35 (read-only audit)

Method: visible text and sample data from each board (renderVals where present), page calls grepped from each page file, response and request shapes from contracts/openapi/server.yaml (operationIds mapped from web/src/api/client.ts). Field names below are contract field names. "Derived" means computed in the browser from loaded rows, which the States board permits (no list totals; `next_cursor` only).

Cross-cutting gaps (apply to several boards):
- MISSING: no human reference code on documents (A-01, B-08, E-519, I-04, W-12, G-03, C-512, shown on AdminDocs, Reviews, Adoptions, Slots, Governed). Proposed: add `reference: string|null` to `Document` and `DocumentCreate` (`POST /api/v1/documents`).
- PARTIAL: document list rows (`GET /api/v1/documents`) carry no legal status, review status, quality status, or updated date; these live on adoptions and versions. Proposed: `GET /api/v1/workspaces/{workspace_id}/library-rows?cursor&limit&legal_status&shelf&review_status&q` returning `{items:[{document_id, document_version_id, reference, title, issuer, doc_type, shelf, version_label, review_status, quality_status, held, legal_status?, authority_level?, adopted?, notes?, decided_by?, decided_at?, superseded_by_label?, updated_at}], next_cursor}`. Covers AdminDocs, Reviews, Adoptions and Slots in one call.
- Person names: list rows carry only person ids (`added_by`, `decided_by`, `approved_by`, `created_by`, `actor_id`, `reviewed_by`). Client join with `GET /api/v1/people` (`display_name`). Treated as OK.

---

## AdminDocs → web/src/pages/admin/LibraryPage.tsx (+ DocumentDetailPage.tsx, not on this board)
Already called by the page: listDocuments, listAdoptions, listSlots, createDocument (LibraryPage). DocumentDetailPage: getDocument, listAdoptions, listSlots, addDocumentVersion.

| Item (data or action) | Source (client.ts fn → field) | Status | Note |
|---|---|---|---|
| Document title | listDocuments → Document.title | OK | |
| Sub-line (e.g. "Medical products, pharmacists and pharmaceutical establishments") | listDocuments → Document.doc_type | OK | Confirm doc_type holds this text |
| Reference code (A-01, E-519, I-04) | none | MISSING | No reference field. Proposed: `reference: string\|null` on Document and DocumentCreate |
| Issuer | listDocuments → Document.issuer | OK | |
| Shelf ("This country" / "Shared") | listDocuments → Document.shelf (country\|shared) | OK | |
| Legal status chip (In force / Draft / Superseded / Review needed) | listAdoptions → Adoption.legal_status, joined on document_version_id = Document.latest_version_id | PARTIAL | Status is not on the Document row; needs a join per workspace |
| "Replaced on 2 Jan 2025" (superseded line) | none | PARTIAL | Only free text via Adoption.notes; no superseded_by or replaced_on field |
| "Updated 7 Nov 2026" | none (Document.created_at only) | PARTIAL | No updated_at. Use latest DocumentVersion.added_at (getDocument → versions[]) or add updated_at to library-rows |
| Tiles: 291 public, 265 in force, 68 publishers, 2 languages | listDocuments (all pages) + listAdoptions; Document.language, issuer | OK | Derived, no totals |
| Filter tabs All / In force / Superseded | Adoption.legal_status, client-side | OK | Derived after join |
| Search "Title or id" | listDocuments has no q parameter | OK | Client-side on loaded rows (data note 3) |
| Action: Register a document | createDocument → body DocumentCreate {title, issuer, jurisdiction, shelf, doc_type, language, update_pattern, ...} → 201 Document | OK | |
| Row open (detail) | getDocument → DocumentDetail.versions[] | OK | Not shown on this board |

---

## Reviews → web/src/pages/owner/DocumentReviewsPage.tsx
Already called by the page: listDocuments, getDocumentVersion, getQualityReport, reviewDocumentVersion.

| Item (data or action) | Source (client.ts fn → field) | Status | Note |
|---|---|---|---|
| Tabs Waiting 9 / Accepted / Rejected (counts) | listDocuments (query review_status) → derived count; review_status is on DocumentVersion | PARTIAL | Filter exists, but rows do not carry review_status, so counts need every page and a version read per row |
| Title | listDocuments → Document.title | OK | |
| Sub-line "official text" | listDocuments → Document.doc_type or getDocumentVersion → DocumentVersion.version_label | OK | Confirm which field holds it |
| Issuer | listDocuments → Document.issuer | OK | |
| Reference code (B-08, B-26, B-507, C-512, E-519) | none | MISSING | See cross-cutting note |
| Quality pill (Failed / Passed) | getDocument → DocumentDetail.versions[].quality_status (or getQualityReport → status) | PARTIAL | Not on list rows. Needs one getDocument per row, or quality_status in library-rows |
| "4 of the waiting documents failed the quality check" | derived from the same quality_status | PARTIAL | Same as above |
| Flag text (Garbled text, Chunk size cap, Garbled, duplicate text) | getQualityReport → checks[].key/status/detail and flagged_pages[].reason (image_only, hidden_text, garbled, low_text, other) | OK | "duplicate" is not a flagged_pages reason; use DocumentVersion.duplicate_of or a check key |
| Read the report (word and article counts) | getQualityReport → expected_articles, found_articles, words_lost, flagged_pages[] | OK | |
| "Held" state | getDocumentVersion → DocumentVersion.held | OK | |
| "Added by Jordan Lee on 7 Nov" | getDocumentVersion → DocumentVersion.added_by, added_at (name via listPeople) | OK | Self-accept rule is enforced server-side (409 guard) |
| Action: Accept / Accept with notes / Reject / Needs update | reviewDocumentVersion → body DocumentReviewRequest {decision: approved\|approved_with_notes\|rejected\|needs_update, notes?} → 201 DocumentReview | OK | |

---

## Adoptions → web/src/pages/owner/AdoptionsPage.tsx
Already called by the page: createSnapshot, listAdoptions, listDocuments, setAdoption.

| Item (data or action) | Source (client.ts fn → field) | Status | Note |
|---|---|---|---|
| Row code and version ("A-01 · v1") | listAdoptions → Adoption.document_version_id; then getDocumentVersion → version_label; getDocument → Document.reference | PARTIAL | Adoption has only the version id. Needs lookups, and a code field (MISSING) |
| Document title ("Federal Decree-Law No. 38 of 2024, official text") | getDocumentVersion → document_id, then getDocument → Document.title | PARTIAL | N+1 lookups |
| Sub-line ("Non-official copy from a third-party site") | Adoption.notes | PARTIAL | Free text only; no structured description |
| Legal status (In force / Draft / Superseded / Review needed / Not applicable) | listAdoptions → Adoption.legal_status | OK | Enum matches the board labels |
| Authority ("Level 1") | listAdoptions → Adoption.authority_level | OK | |
| Applies here (Yes / No) | listAdoptions → Adoption.adopted | OK | Optional boolean |
| Decided by "Sam Okafor 23 Sept 2026" | listAdoptions → Adoption.decided_by (name via listPeople), decided_at | OK | |
| Tiles: 279 in force, 12 draft, 259 superseded, 2 review needed, 16 not applicable | listAdoptions (all pages), derived counts | OK | |
| Action: Freeze the library… | createSnapshot → body SnapshotCreate {label, note?} → Snapshot | OK | |
| Action: edit row (applies, status, level, notes) | setAdoption → PUT body AdoptionUpdate {adopted?, legal_status, authority_level, notes?} → Adoption | OK | |

---

## Slots → web/src/pages/owner/SlotsPage.tsx
Already called by the page: listDocuments, listGaps, listSlots, updateSlot.

| Item (data or action) | Source (client.ts fn → field) | Status | Note |
|---|---|---|---|
| Slot label ("Medicines law in force") | listSlots → Slot.label | OK | |
| Importance "Must have" | listSlots → Slot.importance (must\|nice) | OK | |
| Status chip (Filled / Replace / Bad copy / Missing) | listSlots → Slot.status | OK | |
| Document shown on slot ("A-01 Non-official copy…", "W-12 WHO stability zone IVb guidance") | listSlots → Slot.document_id; then listDocuments (query slot_id) or getDocument → Document.title | PARTIAL | Lookup needed. Reference code MISSING |
| Slot note ("Not yet published for the 2024 law") | listSlots → Slot.notes | OK | |
| Counts (10 filled, 1 replace, 1 bad copy, 2 missing) and "2 must-have slots not filled" | listSlots (all pages), derived | OK | |
| Action: Change (status / document) | updateSlot → PATCH body SlotUpdate {status?, document_id?, notes?} → Slot | OK | |
| Action: Link a document | updateSlot → PATCH document_id (+ status filled) | OK | Document picker from listDocuments |
| Copy: "or a person accepts the gap" (no button visible) | Slot.gap_id → reviewGap → PATCH /gaps/{id} | OK | Only if an accept button is added; review_note is required |

---

## Packs → web/src/pages/owner/PacksPage.tsx
Already called by the page: listPackVersions, createPackDraft (local wrapper; the page sends the API call through `createDraft` in PacksPage.tsx:33).

| Item (data or action) | Source (client.ts fn → field) | Status | Note |
|---|---|---|---|
| Heading "v3 Active for new cases" | listPackVersions → PackVersionSummary.version, state=active | OK | |
| Tiles: 1 draft, 0 waiting for approval, 0 approved not active | listPackVersions → state (draft / simulated / approved), derived | OK | "Waiting for approval" = state simulated |
| Version "v4" | listPackVersions → version | OK | |
| State chip (Draft / Active / Retired) | listPackVersions → state | OK | |
| Author "Sam Okafor 5 Nov, 10:24" | created_by, created_at (name via listPeople) | OK | |
| Approved by "Sam Okafor 3 Oct, 15:24" | approved_by, approved_at | OK | Null for draft |
| Content hash "sha256:5b08cb0796…" | listPackVersions → content_hash | OK | |
| Action: New draft | createPackDraft → POST /workspaces/{id}/packs body PackVersionCreate {based_on_version_id?, template?} → 201 PackVersion | OK | |
| Action: View | getPackVersion → PackVersion.document (PackDocument) | OK | |
| Action: Simulate | simulatePack → POST /pack-versions/{id}/simulate body {scenario_ids[], execution?} → 202 Simulation | OK | Needs listScenarios for the picker (not on this page yet) |

---

## Gaps → web/src/pages/owner/GapsPage.tsx
Already called by the page: getGapAnalysis, listGapSignals, listGaps, reviewGap, startGapAnalysis.

| Item (data or action) | Source (client.ts fn → field) | Status | Note |
|---|---|---|---|
| "What the AI noticed" signal text | listGapSignals → GapSignal.detail | OK | |
| Signal count (6, 4, 3, 1, 1) | listGapSignals → GapSignal.count | OK | |
| Signal colour (amber vs dark) | listGapSignals → GapSignal.kind (empty_slot, no_source, local_practice_rule, repeated_waiver, repeated_override) | OK | Colour mapping is client-side |
| "3 waiting" | listGaps (query status=candidate), derived count | OK | |
| Candidate title | listGaps → Gap.title | OK | |
| Candidate description | listGaps → Gap.description | OK | |
| "3 SIGNALS" | listGaps → Gap.signal_ids (length) | OK | |
| Review note text box ("Your reason (required)") | reviewGap → body GapReview {status, review_note: string (required)} | OK | Matches the contract requirement |
| Action: Accept as a gap | reviewGap → PATCH /gaps/{gap_id} {status: "accepted", review_note} → Gap | OK | |
| Action: Reject | reviewGap → PATCH {status: "rejected", review_note} | OK | |

---

## AgentHealth → web/src/pages/admin/AgentHealthPage.tsx
Already called by the page: getAgentHealth, getHealthDetails, getUsage, listAgentRuns.

| Item (data or action) | Source (client.ts fn → field) | Status | Note |
|---|---|---|---|
| "5 of 8 agents on and healthy" | getAgentHealth → items[].status (ok) counted | OK | Derived. "Off" is status off, never red |
| "898 runs, last 30 days" | getUsage (from, to) → agents[].runs, summed | OK | Derived |
| "0 failures, last hour" | getAgentHealth → AgentHealthView.failures_last_hour, summed | OK | Derived |
| "1 lost run" | listAgentRuns (query status=lost) → count of loaded rows | OK | No count endpoint; use limit 200 and count |
| "10.8 M tokens, 30 days" | getUsage → agents[].usage (input_tokens + output_tokens), summed | OK | Derived |
| Agent name ("Dossier Reader", "Checklist Assessor", …) | getAgentHealth → AgentHealthView.agent | OK | Display-name mapping is client-side |
| Status chip (Healthy / Off) | getAgentHealth → AgentHealthView.status (ok / degraded / down / off) | OK | |
| "2 of 2 models up" | getAgentHealth → models_available / models_total | OK | |
| "0 fails, 1 h" | getAgentHealth → failures_last_hour | OK | |
| "1 h 2 min ago last success" | getAgentHealth → last_success_at | OK | Relative time client-side |
| "Off, a person does this" (Challenger, Sameness, Reliance Watch) | getAgentHealth → status off | OK | |

---

## AgentRuns → web/src/pages/admin/AgentRunsPage.tsx
Already called by the page: listAgentRuns (filters agent and status; generation filter is client-side).

| Item (data or action) | Source (client.ts fn → field) | Status | Note |
|---|---|---|---|
| "43 runs shown", "11 failed or stopped", "1 lost", "2 fallback model used", "6 superseded" | listAgentRuns → derived from loaded rows (status, fallback_used, is_current) | OK | Derived |
| "2.8 M tokens" | listAgentRuns → usage (input_tokens + output_tokens), summed | OK | Derived |
| Filter Agent | listAgentRuns (query agent) | OK | |
| Filter Status | listAgentRuns (query status) | OK | |
| Filter Generation (Current and superseded) | listAgentRuns → is_current, client-side | OK | Data note 3 |
| Agent | AgentRunView.agent | OK | |
| Case "CASE-1042" | AgentRunView.case_id | OK | |
| Status (Completed / Failed / Lost) | AgentRunView.status | OK | |
| Check "QUAL-07" | AgentRunView.check_id | OK | |
| Generation "g3", attempt "4" | AgentRunView.generation, attempt | OK | |
| Error ("invalid_output", "none") | AgentRunView.error_code | OK | |
| "restarted" (lost run) | AgentRunView.finish_reason or error_code | OK | Confirm the server populates it for lost runs |
| Duration "11.2 s" | AgentRunView.duration_ms | OK | |
| Tokens "9,412" (or "—") | AgentRunView.usage (input_tokens + output_tokens) | OK | Null when no usage |

---

## Sources → web/src/pages/admin/WatchSourcesPage.tsx
Already called by the page: listWatchSources, createWatchSource, fetchWatchSource.

| Item (data or action) | Source (client.ts fn → field) | Status | Note |
|---|---|---|---|
| Source label "Reference Agency A · notices" | listWatchSources → WatchSource.regulator | PARTIAL | No separate name or topic field; "· notices" must be stored inside regulator. Proposed: `name: string` on WatchSource and WatchSourceCreate |
| Description "Staged feed for the simulation" | WatchSource.notes | OK | |
| Health chip (Healthy / Need attention / Manual) | WatchSource.health (healthy, failing, zero_yield, layout_changed, manual, unchecked) | OK | "Need attention" = failing, zero_yield or layout_changed |
| "Last success 20 days ago" | WatchSource.last_success_at | OK | |
| "Checked every 1 h" | WatchSource.check_every_minutes | OK | |
| "Notices 14" (30 days) | WatchSource.items_last_30_days | OK | |
| Error line ("notice list matched 0 items") | WatchSource.last_error | OK | |
| Tiles: 4 sources, 2 healthy, 1 need attention, 1 manual, 25 notices in 30 days | listWatchSources (derived counts and sum) | OK | |
| Kind (Web page / Feed / Staged / Manual) | WatchSource.kind | OK | |
| Action: Fetch now | fetchWatchSource → POST /watch/sources/{id}/fetch → FetchResult {health, new_notices, new_revisions, fetched_at} | OK | |
| Action: Add a source | createWatchSource → POST /watch/sources body WatchSourceCreate {regulator, url?, kind, check_every_minutes, severity_floor?, notes?} → 201 | OK | Form "name" maps to regulator unless the PARTIAL above is fixed |

---

## Sims → web/src/pages/admin/SimulationsPage.tsx
Already called by the page: deliverSimulationEvent, listPackVersions, listScenarios, listSnapshots, listSimulations, startSimulation.

| Item (data or action) | Source (client.ts fn → field) | Status | Note |
|---|---|---|---|
| Scenario list: label, description | listScenarios → Scenario.label, description | OK | |
| Scenario kind chip (Normal / Gate / Error) | listScenarios → Scenario.kind (normal, error, gate) | OK | |
| Expected outcome ("SAME-01 look, QUAL-07 held, recommendation hold and ask") | listScenarios → Scenario.expected_outcome | OK | |
| Pack version selector "v3 (active)" | listPackVersions → version, state | OK | |
| Library selector "Official texts" | listSnapshots → Snapshot.label (id, item_count) | OK | |
| Execution (Replay / Live model) | startSimulation body → SimulationCreate.execution | OK | |
| Safety gate On / Off | startSimulation body → SimulationCreate.gate | OK | |
| Action: Run scenario | startSimulation → POST /simulations body {scenario_id, pack_version_id, kb_snapshot_id, execution?, gate?} → 202 Simulation | OK | Idempotency-Key header supported |
| Run status (after run) | getSimulation → status, outcome, expected_met | OK | Not on this board's copy |

---

## Governed → web/src/pages/admin/ComparisonPage.tsx
Already called by the page: compareSimulations, getSimulation.

| Item (data or action) | Source (client.ts fn → field) | Status | Note |
|---|---|---|---|
| Scenario "Repealed law cited" (heading) | listScenarios → Scenario.label, linked by SimulationComparison.scenario_id | OK | |
| Row labels ("Law the agent cited", "Gate decisions", "Licence holder check") | compareSimulations → rows[].aspect | OK | |
| Governed value ("Decree-Law 38/2024", "1 refused · 1 accepted", "A person confirms") | compareSimulations → rows[].governed | OK | |
| Governed sub-line ("A-01 · in force", "The repealed source was stopped", "Sent to the officer") | none | MISSING | ComparisonRow has one string per side. Proposed: rows[] {aspect, governed:{value, detail?}, ungoverned:{value, detail?}} (or add governed_detail and ungoverned_detail: string\|null) |
| Ungoverned value and sub-line ("Federal Law 8/2019", "A-11 · superseded", "No gate", "Pass") | compareSimulations → rows[].ungoverned (value only) | PARTIAL | Sub-lines missing, same fix as above |
| Verdict "Can it reach a signature on a repealed law? No. / Yes." | none | MISSING | Not in the response; derived by the browser from the rows. Proposed: add `verdict: {question, governed: boolean, ungoverned: boolean}` to SimulationComparison |
| Governed / Ungoverned column labels and gate state | getSimulation (governed_simulation_id) → Simulation.gate | OK | |
| Action: Run again | startSimulation x2 (gate on / off), getSimulation to poll, then compareSimulations (query governed, ungoverned) | OK | Three calls |

---

## People → web/src/pages/admin/PeoplePage.tsx
Already called by the page: listPeople, listDelegations, listConflicts, createRoleGrant, deleteRoleGrant, createDelegation, declareConflict. (createPerson is called from AddPersonDialog.tsx.)

| Item (data or action) | Source (client.ts fn → field) | Status | Note |
|---|---|---|---|
| Tile "8 people" | listPeople (all pages), count | OK | Derived |
| Tile "15 role grants" | listPeople → items[].grants[], count | OK | Derived |
| Tile "0 active delegations" | listDelegations → valid_from / valid_to, derived | OK | No state field; compute from dates |
| Tile "1 declared conflict" | listConflicts, count | OK | |
| Initials and name ("Alex Morgan") | listPeople → Person.display_name | OK | Initials derived |
| Role ("Case Manager", "Decision Maker") | listPeople → grants[].role (enum) | OK | Label mapped client-side |
| Discipline ("Quality" in "Assessor · Quality") | grants[].discipline | OK | |
| Scope ("United Arab Emirates") | grants[].scope | OK | |
| From "12 Mar 2026" | grants[].valid_from | OK | |
| State "Active" | grants[].valid_to (null or future) | OK | Derived |
| Action: Remove | deleteRoleGrant → DELETE /role-grants/{grant_id} | OK | Ask for confirmation first; the page's delete needs it |
| Action: Grant a role | createRoleGrant → POST /role-grants body RoleGrantCreate {person_id, role, discipline?, scope?, valid_from, valid_to?} → 201 | OK | |
| Action: Delegate | createDelegation → POST /delegations body DelegationCreate {from_person_id, to_person_id, role, valid_from, valid_to, reason} → 201 | OK | |
| Action: Record a conflict | declareConflict → POST /conflicts body ConflictCreate {person_id, party_id?, case_id?, reason} → 201 | OK | |
| Action: Add a person | createPerson → POST /people body PersonCreate {display_name, email?, view?, title?} → 201 | OK | Called from AddPersonDialog.tsx |

---

## Demo → web/src/pages/admin/DemoPage.tsx
Already called by the page: getDemo, resetDemo. (listDemoPeople and viewAs are called from web/src/pages/audit/actors.tsx, not from DemoPage.)

| Item (data or action) | Source (client.ts fn → field) | Status | Note |
|---|---|---|---|
| Workspace "United Arab Emirates" | getDemo → DemoStatus.workspaces[].name (or authority_name) | OK | |
| Mode "Simulation" | getDemo → DemoStatus.workspaces[].mode | OK | |
| "Loaded 20 days ago" | getDemo → DemoStatus.loaded_at | OK | Relative time client-side |
| "People · cases 8 · 20" | getDemo → DemoStatus.people, cases | OK | Counts, no list needed |
| "Real law text: Loaded" | getDemo → DemoStatus.with_library | OK | |
| Resetting state | getDemo → DemoStatus.resetting | OK | |
| Demo person rows: name, role label ("Case Officer", "Decision Maker") | listDemoPeople → DemoPerson.display_name, view (enum) | OK | Demo roster comes from listDemoPeople, not DemoStatus (which has only a count) |
| Demo person sub-line ("Works the case queue", "Has a decision on hold") | none | PARTIAL | No description or state field on DemoPerson. Board copy is static or must be derived from view. Proposed: add `description: string\|null` to DemoPerson |
| Action: View as | viewAs → POST /session/view-as body ViewAsRequest {person_id} → Me | OK | Called from actors.tsx |
| Action: Reset the demo | resetDemo → POST /demo/reset body DemoResetRequest {confirm: string, with_library?: boolean} → 202 DemoStatus | OK | Destructive: confirm with the user first |

---

## Audit → web/src/pages/audit/AuditLogPage.tsx
Already called by the page: listAuditEvents, listCases. (verifyAuditLog is called from web/src/pages/audit/VerifyPage.tsx, not from AuditLogPage.)

| Item (data or action) | Source (client.ts fn → field) | Status | Note |
|---|---|---|---|
| Banner "Chain verified" | verifyAuditLog → GET /audit/verify → AuditVerification {ok, rows_checked, first_bad_row} | OK | Not called from AuditLogPage yet |
| Action: Verify again | verifyAuditLog | OK | |
| When "27 Nov, 10:58" | listAuditEvents → AuditEvent.at | OK | |
| Actor "Alex Morgan" | AuditEvent.actor_id (name via listPeople), actor_type | OK | Agent actors ("Coordinator Agent") come from actor_type agent |
| Role under actor ("Case Manager") | AuditEvent.role_used | OK | |
| Action text ("Viewed as session", "Signed: grant dec-1044") | AuditEvent.action (code string) | OK | Human sentence built client-side |
| Object ("grant dec-1044", "pv-ae-3") | AuditEvent.object_type, object_id | OK | |
| Case "CASE-1044" | AuditEvent.case_id | OK | |
| Details (before, after, reason, row hash) | AuditEvent.before, after, reason, row_hash | OK | |
| Filter Case | listCases → CaseSummary.id, then listAuditEvents (query case_id) | OK | |
| Filter Actor | listPeople, then listAuditEvents (query actor_id) | OK | |
| Filter Action ("Any") | listAuditEvents (query action); no endpoint lists the action values | PARTIAL | Vocabulary can only come from loaded rows. Proposed: `GET /api/v1/audit-events/actions` → `string[]` |
| Filter When (date range) | listAuditEvents (query from, to) | OK | |
| Search "Exact object id" | listAuditEvents (query object_id) | OK | |
| Load more | listAuditEvents (query cursor) → next_cursor | OK | No totals shown, as required |

---

## Reconstruct → web/src/pages/audit/ReconstructionIndexPage.tsx (+ ReconstructionPage.tsx)
Already called by the page: index: listCases, listMedicines. Detail: reconstructCase.

| Item (data or action) | Source (client.ts fn → field) | Status | Note |
|---|---|---|---|
| Case "CASE-1036" | listCases → CaseSummary.id | OK | |
| Medicine "Losartan 50 mg tablets" | listCases → CaseSummary.medicine_id, joined to listMedicines → Medicine.name, strength, form | OK | Join in the browser (data note 1) |
| Case type "New registration" | listCases → CaseSummary.case_type | OK | Label mapped client-side |
| Status chip ("Recording", "In review", "Closed", "To be signed") | listCases → CaseSummary.status (enum: intake, in_pipeline, held, with_company, in_review, promoted, signed, recording, closed) | OK | "To be signed" has no enum value; map from promoted (or signed), client-side |
| Sequence "1", "2" | CaseSummary.sequence | OK | |
| Opened "7 Oct" | CaseSummary.created_at | OK | |
| Search "Case, medicine or status" | listCases has no q parameter; client-side on loaded rows | OK | Data note 3 |
| Action: Reconstruct | reconstructCase → GET /cases/{case_id}/reconstruct → CaseReconstruction {case, pipeline_runs, checks, traces, recommendations, threads, questions, decision, proposal, audit_events} | OK | Detail view is not on this board |
