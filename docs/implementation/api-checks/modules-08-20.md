# API coverage for boards 08-20 (Timeline to Inbox)

Sources: design boards in docs/implementation/design/*.dc.html (renderVals + visible text), web/src/api/client.ts, response/body schemas from contracts/openapi/server.yaml (same as schema.ts). "join" = browser-side lookup across two endpoints. Browser-side filters, counts and "Oldest first" are noted as such, not as gaps (States.dc.html data notes 1-5).

Status key: OK = endpoint and field exist (joins noted); PARTIAL = endpoint exists but a shown field is missing or ambiguous; MISSING = no endpoint or no field.

Global notes
- No totals anywhere. Stat tiles on Notices, Inbox, Library, Matches, Spot, Decisions are counts over loaded pages (limit 200, follow next_cursor).
- Lookups needed everywhere: medicine (getMedicine / listMedicines), applicant or holder party (listParties; there is no GET /parties/{id}), person names (getPerson / listPeople; most records carry only person_id).
- Case reference "CASE-1042" is the case id itself; check reference "QUAL-07" is CheckResult.check_id.

Proposed new endpoints (only for MISSING items)
- POST /api/v1/proposals/{proposal_id}/read-back -> 200 Proposal. Body {}. Re-reads the government record and updates state, gov_ref, attempts. (Decisions copy: "Read the record back before retrying".)
- GET /api/v1/documents?sort=last_cited&limit=10 -> Page<Document + last_cited_at, cited_count>. Or GET /api/v1/kb-usage?limit=10 -> [{document_id, cited_at, count}]. (Library: "Recently used by agents".)
- GET /api/v1/sites/{site_id} -> {id, name, party_id, country}, or add target_label to WatchMatch. (Matches: "Manufacturing site: Example Pharma, Plant 7".)
- Add completed_at and completed_by to SpotCheck (returned by GET /api/v1/spot-checks and POST .../complete). (Spot: "2 this week", "3 days ago".)

---

## Timeline → web/src/pages/cases/CaseTimelinePage.tsx
Already called by the page: getCaseTimeline

| Item (data or action) | Source (client.ts fn → field) | Status | Note |
|---|---|---|---|
| Medicine name, form, strength ("Amoxiclav 625 mg film-coated tablets") | getCase → medicine_id; getMedicine → name, form, strength | OK | join |
| Case status pill "In review" | getCase → status | OK | |
| Case id "CASE-1042" | getCase → id | OK | |
| Applicant "Example Pharma" | getCase → applicant_party_id; listParties → name | OK | join; no GET /parties/{id} |
| "Day 13" | getCase → days_used | OK | |
| "11 days overdue" | getCase → next_deadline, clock_running | OK | overdue computed in browser |
| Tab counts Checks 3 / Review threads 1 / Questions 4 | listCaseChecks / listThreads(status=open) / listQuestions | OK | loaded-page counts; getCase.blocking_checks_open also exists |
| Timeline events: date, summary, kind | getCaseTimeline → items[].at, summary, kind | OK | |
| Actor name ("Alex Morgan", "Chris Tan") | getCaseTimeline → actor_type, actor_id; getPerson / listPeople → display_name | OK | join for person actors; AI and System labels from actor_type |
| Link target from event | getCaseTimeline → object_ref | OK | |
| Filter chips (Everything, Runs and checks, Comments, Questions, Recommendations, Decisions, Foreign notices) | getCaseTimeline → kind | OK | browser-side on kind; load all pages first |
| "Oldest first" toggle | none | OK | browser-side (States note 3) |
| "Ask about this case" | startAssistantSession({case_id}) → id; sendAssistantTurn | OK | |
| "Promote" / "Overview" / tab links | navigation only | OK | |

## Promote → web/src/pages/cases/PromotionPage.tsx
Already called by the page: getCase, getMedicine, getPromotionCheck, listRecommendations, promoteCase

| Item (data or action) | Source (client.ts fn → field) | Status | Note |
|---|---|---|---|
| "4 of 12 rules pass" and each rule row (pass/fail, name) | getPromotionCheck → guards[] (guard, passed, detail, check_id) | OK | count computed in browser |
| "Still blocking · 8" | getPromotionCheck → guards[].passed | OK | computed |
| Rule detail "LEGAL-01 needs a look", "QUAL-07 is held" | getPromotionCheck → guards[].detail, check_id | OK | |
| "4 drafts not yet sent or closed" | getPromotionCheck → guards[].detail (guard "company questions") | PARTIAL | count is only inside the detail text, no number field. Add `count` to GuardResult. |
| "Passing: Case is in review · Recommendation is current · ..." | getPromotionCheck → guards[] where passed | OK | |
| "Blocking checks 3 open" | getCase → blocking_checks_open | OK | |
| "Assigned to Alex Morgan" | getCase → assigned_to; getPerson → display_name | OK | join |
| "Promoting as Alex Morgan" | getMe → person_id, name | OK | |
| Fingerprint "sha256:411baa96568ef697" | getPromotionCheck → fingerprint | OK | |
| Reason (optional) | promoteCase body → reason | OK | |
| Action "Promote" | promoteCase(case_id, {fingerprint, reason}) → 201 Promotion | OK | refusal: GuardProblem.failed[], current_fingerprint (shows "8 rules still fail") |

## Signing → web/src/pages/cases/SigningPackagePage.tsx
Already called by the page: getCase, getCaseTimeline, getSigningPackage, signDecision, listParties, getMedicine

| Item (data or action) | Source (client.ts fn → field) | Status | Note |
|---|---|---|---|
| Case "CASE-1044" | getSigningPackage → case_id | OK | |
| Legal effect "demonstration only" | getSigningPackage → legal_effect | OK | |
| Proposed action "Grant a marketing authorisation for 5 years" | getSigningPackage → proposed_action | OK | |
| Medicine "Metformin 500 mg prolonged-release tablets" and applicant "Bluegate Pharma" | getCase → medicine_id, applicant_party_id; getMedicine; listParties | OK | join |
| "Recommended by the AI (version 2)" | getSigningPackage → recommendation.version | OK | |
| Recommendation choice "Grant" and summary "All checks passed; the label waiver covers punctuation only" | getSigningPackage → recommendation.choice, summary, reason | OK | |
| "and reviewed by Chris Tan, Case Officer" | none on SigningPackage or RecommendationVersion; closest is getCase → assigned_to (not the same thing) | PARTIAL | Add `reviewed_by {person_id, role, at}` to RecommendationVersion. |
| "What was checked: 7 passed · 1 waived" | getSigningPackage → checks[].status (pass / waived) | OK | counts in browser |
| Check rows: name, note | getSigningPackage → checks[].name, summary | OK | |
| Waived row note "Waived: punctuation only" | getSigningPackage → waivers[].reason | PARTIAL | WaiverView has no check_result_id, so the waiver cannot be tied to the "Leaflet text" row. Add check_result_id. |
| "Same as reference: Confirmed by a person" | getSigningPackage → checks[].status = confirmed; getCheck → confirmation.by | OK | extra call for the name |
| Foreign warning "Reference Agency B's feed is unhealthy… couldn't be confirmed today" | getSigningPackage → foreign_status.sources_healthy, warning, last_checked_at | PARTIAL | warning is free text; no regulator name or structured unhealthy source list. Add unhealthy_sources [{regulator, source_id}]. |
| Decision choice Grant / Refuse / Close | DecisionType enum (signDecision body.type) | OK | static enum |
| "Grant is what the AI recommended" (accept/override) | signDecision body → accepts_recommendation; recommendation.choice | OK | |
| Reason, conditions | signDecision body → reason, conditions[] | OK | |
| "Why sign while Agency B can't be read?" | signDecision body → foreign_status_reason | OK | |
| "With that reason, every safety rule passes." | getSigningPackage → guards[] (passed) | OK | |
| Action "Sign: Grant" | signDecision(case_id, {type, fingerprint, recommendation_version, accepts_recommendation, reason, conditions, foreign_status_reason}) → 201 Decision | OK | refusal: GuardProblem.failed[] |

## Ask → web/src/app/assistant/AssistantDock.tsx (and AssistantContext.tsx)
Already called by the page: startAssistantSession, sendAssistantTurn, listCaseChecks (AssistantContext calls none, types only)

| Item (data or action) | Source (client.ts fn → field) | Status | Note |
|---|---|---|---|
| Question text (send) | sendAssistantTurn body → message, focus | OK | |
| Scope toggle "Knowledge base" / "This case" | startAssistantSession body → case_id (null for knowledge base) | OK | |
| Answer text | sendAssistantTurn SSE → ServerMessage.text (or TextDelta.text stream) | OK | |
| Basis line ("answers come only from the knowledge base") | ServerMessage → basis (saved / new_reading / knowledge) | OK | |
| Sources list A-01 "Decree-Law 38/2024", A-11 "Federal Law 8/2019" | ServerMessage → citations[] (anchor, title, quote, document_id) | OK | |
| Status pills "In force" / "Superseded" | ServerMessage → citations[].legal_status | OK | |
| Validity dates "2019 – 1 Jan 2025" and "Since 2 Jan 2025" | none: AssistantCitation, KbHit and Adoption have no in-force dates | MISSING | Add in_force_from, in_force_until (date) to Adoption and copy to AssistantCitation. |
| "Replaced by Decree-Law 38/2024" | none structured; Adoption.notes is free text | PARTIAL | Add superseded_by_document_id to Adoption. |
| "You could also ask" chips | ServerMessage → suggestions[] | OK | |
| Context for a case (focus) | listCaseChecks → items (check_id, name) | OK | |
| Action: send question | sendAssistantTurn(session_id, {message, focus}) → SSE: TextDelta, ServerMessage, DraftComment, NoSource, NotAvailable, UsageEvent, ErrorEvent | OK | |
| Action: click a suggestion | same as send | OK | |
| Action: open a cited source | getDocument(document_id) → title, issuer; getDocumentVersion for version | OK | |

## Decisions → web/src/pages/cases/DecisionsPage.tsx (+ DecisionDetailPage.tsx)
Already called by DecisionsPage: listDecisions, listMedicines, listCases, getProposal
Already called by DecisionDetailPage: getDecision, getProposal, getCase, getMedicine, reconfirmDecision, revokeDecision, recordManualAck

| Item (data or action) | Source (client.ts fn → field) | Status | Note |
|---|---|---|---|
| "1 decision on hold" banner, "1 record outcome unknown" | listDecisions → state, record_status (loaded count) | OK | |
| Filters All / Any record / Needs action / Confirmed | listDecisions(state, record_status); "Needs action" composite in browser | OK | |
| Decision type "Grant" | listDecisions → type | OK | |
| Medicine "Losartan 50 mg tablets" | listDecisions → case_id; getCase → medicine_id; getMedicine → name | OK | join |
| Case "CASE-1036" | listDecisions → case_id | OK | |
| State "On hold" / "Signed" | listDecisions → state | OK | |
| Government record "Queued", "Outcome unknown", "Confirmed" | listDecisions → record_status; getProposal(proposal_id) → state | OK | N+1 calls; listProposals (GET /api/v1/proposals) exists and is unused |
| Gov reference "GOV-MA-2026-08817" | getProposal → gov_ref | OK | |
| Attempts "3 attempts" | getProposal → attempts | OK | |
| "Signed by Dana Haddad", "20 days ago" | listDecisions → signers[].person_id, signed_at; listPeople → display_name | OK | join |
| "Read the record back before retrying" (read back / retry action) | none. Proposal has GET and manual-ack only | MISSING | Propose POST /api/v1/proposals/{id}/read-back -> 200 Proposal. Body {}. |
| Reconfirm / Revoke (on hold) | reconfirmDecision / revokeDecision body {fingerprint, reason} | OK | detail page |
| Record outcome (manual ack) | recordManualAck body {outcome, gov_ref, note} | OK | detail page |

## Spot → web/src/pages/cases/SpotChecksPage.tsx
Already called by the page: listSpotChecks, getCheck, completeSpotCheck. Via shared helpers: listCaseDocuments (useCaseDocs), getSnapshot.

| Item (data or action) | Source (client.ts fn → field) | Status | Note |
|---|---|---|---|
| "Waiting for you" count, "Done 2 this week" | listSpotChecks(status) → items | PARTIAL | count OK; "this week" needs a completion time, see last row |
| Case "CASE-1044" | listSpotChecks → case_id | OK | |
| Check id "SAFE-01" | listSpotChecks → check_result_id; getCheck → check_id | OK | extra call (States note 5) |
| "Passed by code" | getCheck → method, status | OK | |
| Question "Is every dossier file safe to read…?" | getCheck → question | OK | |
| Result "No hidden or off-page text found in 11 files." | getCheck → summary | OK | |
| "11 of 11 files scanned clean" | getCheck → evidence[] (no count field) | PARTIAL | count is not a field. Derive from listCaseDocuments (count, suspect_pages) or add evidence_count. |
| Evidence quote and "Receipt FR-22841, paid 14 Oct 2026" | getCheck → evidence[].anchor, quote | OK | |
| "fee-receipt.pdf · p1" | getCheck → evidence[].anchor; listCaseDocuments → filename | OK | join (describeSource) |
| "scan log" link | getCheckTrace → tool_calls, gate_decisions, model_calls | OK | |
| Action: Agree / Disagree (note; note required for disagree) | completeSpotCheck(id, {status, note}) | OK | |
| "Assigned to" (mine) | listSpotChecks → assigned_to | OK | |
| Verdict table: case, check, Agreed/Disagreed status | listSpotChecks → status, case_id; getCheck → check name | OK | |
| "When" column "3 days ago" | none; SpotCheck has no completion timestamp | MISSING | Add completed_at and completed_by to SpotCheck. |
| "Reopened for a person" (DOOR-02) | getCheck → status (look / person_confirms) | OK | |

## Library → web/src/pages/admin/LibraryPage.tsx (+ LibraryOverview.tsx), case-officer view
Already called by LibraryPage: listSlots, listAdoptions, listDocuments, createDocument. LibraryOverview.tsx calls none (receives loaded documents).

| Item (data or action) | Source (client.ts fn → field) | Status | Note |
|---|---|---|---|
| "288 public documents" | listDocuments (all pages) → items | OK | loaded count |
| "262 in force" | listAdoptions → legal_status | PARTIAL | Adoption is keyed by document_version_id, not document_id. Join via Document.latest_version_id; wrong for multi-version docs. Add document_id to Adoption. |
| "65 publishers and regulators" | listDocuments → issuer (distinct) | OK | browser-side |
| "2 languages: English and Arabic" | listDocuments → language (distinct) | OK | browser-side |
| "Where they come from" buckets (International 114, UAE 95, Other regulators 54, Gulf 25) | listDocuments → jurisdiction, shelf | PARTIAL | jurisdiction is free text and shelf has only shared/country. Add a `region` enum to Document, or filter in listDocuments. |
| "What kind they are" buckets (Guidelines 135, Reports 61, Procedures 58, Laws 34) | listDocuments → doc_type | PARTIAL | free text. Add a `category` enum to Document. |
| "Recently used by agents" list | none | MISSING | Propose GET /api/v1/documents?sort=last_cited&limit=10 -> Page<Document + last_cited_at, cited_count>. |
| Row title "Federal Decree-Law No. 38 of 2024" (and Arabic title) | listDocuments → title, title_local | OK | |
| Row subtitle "Medical products, the pharmacy profession…" | none on Document | PARTIAL | No description field. Add description. |
| Row id "A-01", "W-12" | listDocuments → id is opaque; KbHit.anchor carries the short code | PARTIAL | Add short_code to Document. |
| "From: UAE, federal" | listDocuments → issuer, jurisdiction | OK | |
| Legal status pill "In force" / "Superseded" | listAdoptions → legal_status | OK | join by version (see "262 in force") |
| "Replaced by Decree-Law 38/2024 on 2 Jan 2025" | listAdoptions → notes | OK | free-text note |
| Row click to document | getDocument(document_id) | OK | |
| Register document (create) | createDocument; listSlots | OK | not on board |

## Search → web/src/pages/admin/KbSearchPage.tsx
Already called by the page: listSnapshots, searchKb, startRetrievalTest, getRetrievalTest

| Item (data or action) | Source (client.ts fn → field) | Status | Note |
|---|---|---|---|
| Query text | searchKb body → query | OK | |
| Purpose "Requirement" (in-force only) | searchKb body → purpose (requirement / context) | OK | |
| "Top 5" | searchKb body → top_k | OK | |
| "3 passages" and "no source" state | searchKb → hits (length), no_source_found, searches_tried[] | OK | |
| "current library" (snapshot) | listSnapshots → label, created_at; getSnapshot | OK | |
| Score "0.91 match" | searchKb → hits[].score | OK | |
| Title, issuer | hits[].title, issuer | OK | |
| Anchor and page "W-12 · p4" | hits[].anchor, page | OK | |
| Status "In force" / "Superseded" | hits[].legal_status | OK | |
| Passage quote | hits[].text | OK | |
| Action: Search | searchKb (POST /api/v1/kb-search) | OK | |
| "Try" example chips | static | OK | |

## Notices → web/src/pages/watch/NoticesPage.tsx
Already called by the page: listNotices

| Item (data or action) | Source (client.ts fn → field) | Status | Note |
|---|---|---|---|
| Tabs All / Urgent / Unmatched and counts (5 / 1 / 1) | listNotices(severity, unmatched) → items; counts over all pages | OK | no totals |
| "Revised or retracted" count | listNotices → latest_revision, retracted | OK | browser-side |
| Title "Suspension of marketing authorisation: losartan 50 mg" | listNotices → title | OK | |
| Regulator "Reference Agency A" | listNotices → regulator | OK | |
| Reference "n-501" | listNotices → reference | OK | |
| "1 match" | listNotices → match_count | OK | |
| Published date | listNotices → published_on | OK | |
| Severity "Urgent" | listNotices → severity | OK | |
| "Unmatched, kept" | listNotices → unmatched | OK | |
| "· revised" tag | listNotices → latest_revision | OK | |
| Row status "Review" / "Dismissed" | none on NoticeSummary; derivable from listMatches(status) joined on notice_id | PARTIAL | Add review_status to NoticeSummary. |
| Row action "Review" (open notice) | getNotice → assessment (summary, suggested_severity), revisions, matches | OK | |

## Matches → web/src/pages/watch/MatchesPage.tsx (+ pages/watch/shared.tsx for actions)
Already called by the page: listMatches, listNotices. The page's actions (in watch/shared.tsx) call dismissMatch and openRereview.

| Item (data or action) | Source (client.ts fn → field) | Status | Note |
|---|---|---|---|
| Tabs Open 4 / Re-review opened / Dismissed | listMatches(status) → items | OK | counts over all pages |
| Notice title and regulator | listMatches → notice_id; listNotices → title, regulator | OK | join |
| Target "CASE-1048" / "Licence lic-0030" | listMatches → target_type, target_id | OK | |
| "approval relied on" | none on WatchMatch | PARTIAL | Needs listCaseRelianceBasis (case) or listLicenceRelianceBasis to relate the target to a reliance link. |
| "Manufacturing site: Example Pharma, Plant 7" | none; no site entity or endpoint | MISSING | Propose GET /api/v1/sites/{site_id} -> {id, name, party_id, country}, or target_label on WatchMatch. |
| Basis "Exact reference match" | listMatches → match_basis[] | OK | |
| Confidence High / Medium / Low | listMatches → match_confidence | OK | |
| Status pill | listMatches → status | OK | |
| Notice impact line "Reference approval suspended; WATCH-01 is held." | getNotice → assessment.summary | OK | |
| "2 low-confidence matches need a person" | listMatches → match_confidence | OK | browser-side |
| Action: Dismiss… (reason required) | dismissMatch(match_id, {reason}) → WatchMatch | OK | |
| Action: Open re-review… (reason required) | openRereview(match_id, {reason}) → 201 CaseDetail | OK | |

## Incidents → web/src/pages/watch/IncidentsPage.tsx
Already called by the page: listIncidents, listMatches, listNotices (actions via watch/shared.tsx: dismissMatch, openRereview)

| Item (data or action) | Source (client.ts fn → field) | Status | Note |
|---|---|---|---|
| Filter "Review" / "Open" | listIncidents → status | OK | |
| Incident id "inc-1" | listIncidents → id | OK | |
| "Example Pharma, Plant 7 failed an inspection." | listIncidents → site; listNotices → title | OK | join |
| "GMP non-compliance notice · Reference Agency A · 2 Nov 2026" | listIncidents → notice_id; listNotices → title, regulator, published_on | OK | join |
| "3 licences matched" / counts "3" | listIncidents → match_count | OK | |
| "waiting for a person" | listMatches → status (filtered by notice_id in browser) | OK | no incident→match link or filter; load all matches |
| Licence rows lic-0030, lic-0031, lic-0012 | listMatches → target_id (target_type = licence) | OK | join |
| Licence medicine "Sitagliptin 100 mg tablets" | getLicence → medicine_id; getMedicine → name (or listLicences) | OK | join |
| Confidence Medium / Low | listMatches → match_confidence | OK | |
| Action: Dismiss… / Open re-review… | dismissMatch, openRereview | OK | |

## Coverage → web/src/pages/watch/CoveragePage.tsx
Already called by the page: getWatchCoverage, listLicences, listMedicines, listWatchSources

| Item (data or action) | Source (client.ts fn → field) | Status | Note |
|---|---|---|---|
| "2 of 5 licences with a reliance link" | getWatchCoverage → licences_with_reliance_link, licences_total | OK | |
| "3 licences the watch cannot match" | none defined. WatchCoverage has only licences_without_link | PARTIAL | Unclear whether this equals total minus linked. Add licences_unmatchable, or confirm the definition. |
| "4 sources watched" | getWatchCoverage → sources_total | OK | |
| "1 source not delivering" | getWatchCoverage → unhealthy_sources (strings) | PARTIAL | Strings are not documented as source ids. Confirm they join to listWatchSources.id. |
| "Licences with no reliance link: 3" table (lic-0021, lic-0030, lic-0031) | getWatchCoverage → licences_without_link (ids); listLicences → gov_ref, gov_status, valid_to | OK | join |
| Medicine name per licence | listLicences → medicine_id; listMedicines → name | OK | join |
| Status "Licensed" / "Suspended" | listLicences → gov_status | OK | |
| "Valid to" | listLicences → valid_to | OK | |
| Source name "Agency A · notices" | listWatchSources → regulator, notes | PARTIAL | no display name field. Add name to WatchSource. |
| "Fetched automatically" / "Entered by hand" | listWatchSources → kind (feed / web_page / manual / staged) | OK | |
| Health "Healthy" / "Layout changed" | listWatchSources → health | OK | |
| Last success, items last 30 days (if shown) | listWatchSources → last_success_at, items_last_30_days | OK | |

## Inbox → web/src/pages/notifications/NotificationsPage.tsx
Already called by the page: listNotifications, ackNotification

| Item (data or action) | Source (client.ts fn → field) | Status | Note |
|---|---|---|---|
| "Not acknowledged 10" | listNotifications(state) → items; count over all pages | OK | |
| Filters Everything / Urgent / Escalated level 1 | listNotifications(state); severity and escalation_level in browser | OK | |
| Title "Reference approval suspended: CASE-1048" | listNotifications → title | OK | |
| Body text | listNotifications → body | OK | |
| "Open" link | listNotifications → link | OK | navigation |
| Tag "Check held", "Promotion", "Government record", "New files", "Spot check" | listNotifications → event (string) | OK | label map in browser |
| Age "20 days ago" | listNotifications → created_at | OK | |
| Countdown before escalation | listNotifications → ack_due_at | OK | |
| "Escalated, level 1" | listNotifications → escalation_level, state | OK | |
| Severity "Urgent" | listNotifications → severity | OK | |
| Action: Acknowledge | ackNotification(id) → Notification | OK | |

---

## Summary of gaps
MISSING: proposal read-back (Decisions); recently-used documents (Library); site name for watch matches (Matches); spot check completion time (Spot); validity dates for in-force law (Ask).
PARTIAL: reviewer on recommendation (Signing); waiver-to-check link (Signing); structured foreign source status (Signing); count of drafted questions in guard (Promote); evidence count (Spot); adoption keyed by version (Library); doc region, category, short code, description (Library); review status on notices (Notices); "approval relied on" link (Matches); "cannot match" count definition and source names (Coverage).
