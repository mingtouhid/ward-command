## 2026-12-16 — BDFT Consecutive-Bed Rule, Mandatory Warning & Red Highlighting (R2.0.44)

### Added & Changed
- **Non-Consecutive Bed Assignment Rule (`bdftDistributeBatchOrphans`, `bdftAreBedsConsecutive`, `bdftFindConsecutiveConflictsInList`, `bdftCollectDistributionConflicts`):** Added constraint-aware distribution planning within each resident batch (most-constrained orphan first, 1-for-1 redistributed-bed swaps preserving equal load balance, and lowest-load conflict-free fallback) so residents are never assigned consecutive bed numbers whenever any conflict-free batch arrangement exists, without altering fixed ownership, batch boundaries, or occupied-bed filtering.
- **Mandatory Consecutive Bed Warnings (`bdftConsecWarningHtml`, `bdftFinaliseAndSave`, `bdftSaveCurrentEdits`, `bdftTransferBed`, `bdftHomeCard`):** Displays a mandatory warning banner listing affected residents and consecutive bed pairs across generated, interactive, read-only published, and Home BDFT views whenever consecutive bed assignments are inevitable or manually introduced; requires explicit confirmation before saving or finalising a board containing consecutive beds.
- **Red Accent Bed Highlighting (`.bed-tag.consecutive-conflict`, `.pill.consecutive-conflict`, `.bdft-consec-warn`):** Raised CSS specificity above dark/purple/reassigned overrides and added Minimal Dark/Light support so consecutive beds are highlighted unmistakably in red accent across interactive/published boards, PNG exports, and the Home BDFT card.
- **Tests:** Added unit tests in `tests/nurse-rules.test.mjs` covering MRV ordering, 1-for-1 equal-load swaps, skewed-load conflict avoidance, inevitable conflict detection, mandatory warning rendering, and confirmation gate enforcement.
- Client version: `R2.0.44`; service-worker cache: `ward-sync-pwa-r2.0.0-94`.

## 2026-12-16 — Center Login Screen on Wide Viewports (R2.0.43)

### Fixed
- **Login Screen Wide-Screen Alignment (`render`, `#app.app:has(> .login)` / `.ws-login-screen`):** Reset the legacy `220px` landscape sidebar left margin on `#app.app` whenever displaying the sign-in or session-loader screen so the login card centers symmetrically across wide desktop and tablet screens, and cleared lingering `.oa-mode` state on sign-out.
- Client version: `R2.0.43`; service-worker cache: `ward-sync-pwa-r2.0.0-93`.

## 2026-12-16 — Discharge Cleanup, Split PG & Faculty Rosters, Seamless Back Navigation & Discharge Notification Routing (R2.0.42)

### Fixed & Changed
- **Discharge Page Cleanup (`censusView`, `disWizBack`, `shell`, `wsMoreItemHeader`):** Removed the redundant **Admit patient** compact header title (`labels.census` context awareness + `roster-top` header class when `ui.ctab === "out"`) and hid the duplicate `Patient` picker card (`disel`) / `Continue` button whenever the discharge wizard (`ui.disForm`) or completion banner (`ui.disDone`) is active; Step 1 `Cancel` (`disWizBack`) returns smoothly to the patient page when opened from a snapshot.
- **Separate PG Rosters & Faculty Rosters Pages (`wardPgtRostersView`, `wardFacultyRostersView`, `wardRostersView`, `wsMoreMenuHtml`, `wsMoreMobileView`):** Split the combined Duty Rosters page into two dedicated routes—**PG Rosters** (`pgrosters`, `pgt_monthly` schedules only) and **Faculty Rosters** (`facultyrosters`, `faculty_weekly` schedules only)—across Mobile More, Persistent Wide/Tablet Sidebar, and legacy `#/rosters` links.
- **Seamless Phone Hardware & On-Screen Back Navigation (`wardOpenRoster`, `wardCloseRoster`, `wardRosterSyncFromRoute`, `syncRoute`, `notifFlush`):** Opening any roster now pushes `{ page, id }` onto `nav.stack` and browser history (`go(targetPage, id, true)`), while `syncRoute()` binds `wardRosterSelectedId` to `route.id` and `wardCloseRoster()` aligns with `history.back()`. Pressing phone hardware/gesture Back (or on-screen `← PG rosters` / `← Faculty rosters`) returns to the rosters grid instead of jumping back to More.
- **Discharge Notification -> Discharge Summary (`notifDest`, `notifRoleDest`, `notifFlush`):** Tapping a discharge push notification or inbox notification (`event_type === "discharge"`) now routes directly to the patient's **Discharge Summary** (`dsummary`) across clinical roles including Consultants.
- **Tests:** Updated navigation checks and added end-to-end tests in `tests/nurse-rules.test.mjs` covering discharge header/picker removal, separate PG & Faculty roster views, phone `popstate` back navigation from open rosters, and discharge/roster notification routing.
- Client version: `R2.0.42`; service-worker cache: `ward-sync-pwa-r2.0.0-92`.

## 2026-12-16 — Default Minimal Visual Theme (R2.0.41)

### Changed
- **Minimal Theme as Default (`currentStyle`, `applyStyle`, `setStyle`, early `<head>` initialisation):** Changed the default visual style from `classic` to `minimal` when `ward-command-style-v1` is unset, while continuing to honour explicit `ward-command-style-v1="classic"` selections across Minimal/Classic and Day/Night preferences.
- **Tests:** Updated theme initialisation tests in `tests/nurse-rules.test.mjs` to assert `data-style="minimal"` (`#ffffff` chrome) on empty storage and verify persisted `"classic"` opt-in behaviour.
- Client version: `R2.0.41`; service-worker cache: `ward-sync-pwa-r2.0.0-91`.

## 2026-12-16 — Automatic Push Registration & Launch Permission Prompt (R2.0.40)

### Added & Changed
- **Automatic New-Device Push Registration (`ensurePushOnLaunch`, `pushNeedsServerRegistration`, `writePushRegistrationRecord`, `saveLocalPushRegistration`):** Checks device Web Push registration (`ward-command-push-reg-v1` user + endpoint + 7-day TTL) on launch (`doCloudBoot`), login (`doLogin`), app resume (`visibilitychange`), and Service Worker readiness (`serviceWorker.register`). Whenever `Notification.permission === "granted"` and the device has no active subscription, has switched accounts, rotated endpoints, or has never been recorded with the active `S.userId`, Ward Sync silently subscribes (`Notifications.subscribe`) and registers with `ward_register_push_subscription` + syncs `loadServerNotifyPrefs()`.
- **Launch Notification Permission Check & Prompt (`classifyLaunchPushAction`, `pushLaunchPromptOverlay`, `allowLaunchPushNotifications`, `pushBlockedBannerHtml`, `recheckLaunchPushPermission`):** On eligible clinical sessions (`!isIntern() && !isNurse() && !isOfficeAdmin()`), checks `Notification.permission` automatically on launch:
  - When `"default"`, opens a dedicated `"Turn on notifications"` launch prompt whose **Allow notifications** button invokes `Notification.requestPermission()` directly inside the user tap gesture (ensuring iOS 16.4+ Home Screen PWA, Safari, Chrome, and Firefox compatibility) and immediately completes Web Push registration. Dismissing (**Not now**) snoozes for the active session and re-checks on the next launch.
  - When `"denied"`, surfaces a dismissible banner (`pushBlockedBannerHtml`) with **Recheck** and settings guidance, automatically transitioning to silent registration if permission is granted in browser/iOS Settings and the user returns to the app.
- **Session & Overlay Hygiene (`overlayOpen`, `overlayDepth`, `popTopOverlay`, `clearOverlayState`, `doLogout`, `expireSession`):** Integrates `ui.pushPrompt` into modal focus/stack management and clears prompt/banner state cleanly on logout or session expiry.
- **Tests:** Added automated unit and wiring tests in `tests/nurse-rules.test.mjs` covering new-device registration, account switch, endpoint rotation, TTL refresh, `"default"`/`"denied"` prompt decisions, and iOS gesture-safe `requestPermission` wiring.
- Client version: `R2.0.40`; service-worker cache: `ward-sync-pwa-r2.0.0-90`.

## 2026-12-16 — Office Admin Roster Management Redesign (R2.0.39)

### Added & Changed
- **Separated Roster Management Landing Page (`oaRosterList`, `oaRosterSectionHtml`, `oaRosterLifecycleMeta`, `oaFilterRosters`, `oaOpenRosterHistory`):** Replaced the single-list type switcher with dedicated **PGT Duty Rosters** and **Faculty Duty Rosters** sections featuring independent search, period filter (`All periods`, `Current, drafts & upcoming`, `Last 3 months`, or specific month), status pills (`All`, `Active`, `Drafts`, `Scheduled`, `Historical`), Last Modified timestamps, version lineage badges, a **Revision History** modal with one-click historical draft restore (`office_admin_restore_roster_version`), and zero revoke buttons.
- **Five-Stage Guided Roster Creation Workflow (`oaRosterWizardView`, `oaRosterStage1Html`–`oaRosterStage5Html`, `oaWizardGoStep`):** Replaced the single-page form with a step-by-step desktop wizard (`1. Type & Details` -> `2. Groups & Staff` -> `3. Duty Allocation` -> `4. Notes & Preview` -> `5. Save & Publish`) preserving unsaved edits across step navigation, showing only type-relevant metadata (including Applicable Month auto-fill for PGT and 7-day weekly helper for Faculty), reusing canonical `OA.groupSets` / `residentId` group mappings and consultant directory (`OA.users`) without duplicate databases or identity tables, separating internal `adminRemarks` from printed `N.B.`/`Notes` with print-accurate A4 preview, and gating `Publish` behind an explicit validation & target-audience confirmation step.
- **Full-Month Excel-Like PGT Spreadsheet (`Stage 3`, `oaPgtSheetTable`, `oaSheet*`, `oaValidateRoster`):** Built an interactive continuous full-month spreadsheet retaining all standard PGT columns (`DATE`, `DAY`, `OPD`, `DTC 10-12`, `ECT`, `SUICIDE 8-2`, `SUICIDE 2-8`, `2-10 PM`, `10 PM to 8 AM`) with sticky top header, sticky left `DATE` & `DAY` columns, independent horizontal/vertical scrolling, Sunday & Today highlights, toolbar controls (**Add row**, **Remove row**, **Add column**, **Rename column**, **Remove column** with non-empty column confirmation and mandatory Date/Day lock), drag & `Shift+Click` range selection, inline editing, keyboard navigation (Arrows, Tab, Enter, F2, Escape, Delete), TSV Copy/Paste & multi-cell Paste, Fill Down, Undo/Redo stack, multi-token autocomplete (resident codes, names, and group IDs), and non-blocking cell + summary validation.
- **Faculty Roster & Word (`.docx`) Export (`oaRosterPreviewContent`, `oaBuildDocxDocumentXml`, `oaExportDocx`):** Combined `Day / Date` column with bold consultant full name and phone number directly beneath in both A4 Preview and `.docx` export (without duplicating the legacy faculty list below when inline assignments exist), dynamically expanded `OPD` column widths when `Group A–D` labels are used, compacted 29–31 day PGT `.docx` rows to guarantee single-page A4 output, and kept resident/consultant `wardRostersView()` & existing RPC contracts (`office_admin_save_roster_draft`, `office_admin_get_roster`, `office_admin_publish_roster`, `office_admin_restore_roster_version`) intact.
- **Audit Hardening (`oaRosterLineage`, `oaIsAutoRosterTitle`, `oaAutoSyncDatesIfEmpty`, `oaPersistCurrentDraft`, `oaRosterDateField`, `oaEnsureRosterContent`):** Fixed Stage 1 `.oa-date` inline layout and outside-click popup dismissal, scoped `oaRosterLineage` strictly to same-period versions so separate months/weeks do not mix in History, prevented `oaSyncRosterMeta` from overwriting custom titles, preserved legacy `c.faculty` phone records when unmapped, auto-generated calendar rows on valid date selection or Stage 1->2 transition, and extended `oaPersistCurrentDraft` read-back verification to `title`, `reference_number`, and `content` row counts.
- **Tests:** Expanded `tests/nurse-rules.test.mjs` covering lifecycle classification, landing search/period/status filters, same-period revision lineage, 5-stage persistence round-trip verification, leap-year auto-generation, custom title & legacy phone preservation, PGT spreadsheet row/column add/rename/remove guards, copy/paste/fill-down/undo, autocomplete & validation (including `CP` / group OPD tokens), Faculty combined Day/Date & phone layout, OOXML `.docx` generation (`w:gridCol` dynamic OPD sizing + single-page 31-day layout), and resident viewer compatibility.
- Client version: `R2.0.39`; service-worker cache: `ward-sync-pwa-r2.0.0-89`.

## 2026-12-16 — Selectable Minimal Visual Theme (Light & Dark) (R2.0.38)

### Added
- **Minimal Visual Theme (`ward-command-style-v1`, `data-style="minimal"`):** Added an additive **Minimal** visual theme (`Minimal Light` with white surfaces and black primary accents; `Minimal Dark` with black/charcoal surfaces and white primary accents) while preserving all existing Classic themes, accent palettes, density modes, and clinical status colours (`--ok`, `--warn`, `--danger`, flags, and badges).
- **Zero-Flash Early Initialisation & Theme Controls (`currentStyle`, `applyStyle`, `setStyle`, `syncThemeChrome`, `applyTheme`, `applyPalette`):** Reads `ward-command-style-v1` (defaulting to `"classic"` when unset) in the early `<head>` initialisation script alongside `data-theme`, `data-palette`, and `data-density`; sets synchronized `meta[name="theme-color"]` (`#ffffff` / `#000000` for Minimal, `#f6f4f9` / `#100e16` for Classic); and locks/notes the `Colour Theme` palette selector while Minimal is active without overwriting or clearing the user's saved palette for Classic.
- **Settings → Appearance UI (`setupView` `tab==="theme"`):** Added a **Visual Style** (`Classic` / `Minimal`) selector card above **Appearance** (`Day` / `Night`) with clear distinction between **Minimal** and the Classic **Monochrome** accent palette.
- **Persistent Primary Navigation Across Tablet & Wide Screens (`wardSyncIsDesktopNavWide`, `wardSyncIsPatientSplitWide`, `wsNavActiveKey`, `wsMoreMenuHtml`, `shell`, `render`, `#ward-sync-desktop-persistent-nav`):** Replaced the duplicate left `.side-nav` rail across all tablets and wide screens (`>= 768px`, both vertical/portrait and landscape/desktop) with the single persistent grouped primary navigation panel containing all routes from `Home` and `Patients` through `Log out`, retaining the full header bar across tablet/desktop views and using clean 2-pane patient detail (`← Patients` back bar + `snapView`) on vertical tablets and 3-pane patient master-detail (`Nav` + `Patient List` + `Patient Detail`) on wide landscape screens (`>= 1000px` landscape).
- **Navigation Mapping & Routing Fixes (`PAGE_TAB`, `WS_ICON_PACK_IDS`, `WS_MORE_PAGES`, `wsSelectMoreItem`, `wsRenderMoreContent`, `wsWardSettingsHub`, `wardPageShell`, `observeView`):** Deduplicated `Ward Settings` / `Ward Setup`; separated `BDFT` (`readonly`/`generate`) from `BDFT Settings` (`setup`) and wired `bdftView()` into `wsRenderMoreContent`; registered `reportsView` / `reports` and `pedit` in `PAGE_TAB`; aligned `handover` under `more`; fixed missing icons for `Connection & Sync` and `Duty Rosters`; stopped `wsRenderMoreContent("census")` from resetting `openRecentDischarges()`; added a visible `← Ward Settings` back link on ward sub-pages; and pointed `Flagged patients` cleanly to filtered patients.
- **Clinical Shell, Tablet & Login Coverage (`#ward-sync-minimal-theme-v1`):** Styled Mobile, Portrait/Landscape Tablet (Resident/Admin/Consultant), Intern workspace, Login screen, MSE/Lab modal layers, and legacy Dark/Night/OT selectors while preserving Classic corner radii across all elements (including navigation bar, selection highlights, cards, buttons, inputs, sheets, and chips) and keeping Nursing MAR (`html.ws-nurse`) and Office Admin (`#app.app.oa-mode`) isolated.
- **Tests:** Expanded `tests/nurse-rules.test.mjs` with automated tests for early `<head>` style initialisation, independent preference persistence, Appearance UI rendering, palette preservation under lock, and CSS dark/role-isolation coverage.
- Client version: `R2.0.38`; service-worker cache: `ward-sync-pwa-r2.0.0-88`.

## 2026-12-16 — Fix Step 5 Discharge Draft Restore & Confirm Button Failure (R2.0.37)

### Fixed
- **Discharge Draft Restore State Isolation (`disDraftToCensusPatch`, `disDraftApply`, `censusDraft`, `readMedRows`, `openSnapDischargeNow`, `censusView`):** Prevented `disDraftApply` from copying the discharge draft's `meds` object (`{ sel, add }`) onto `ui.census.meds` (which holds Admit Patient medication rows as an array). Previously, after resuming a discharge draft via **Review draft** or **Continue editing**, any action calling `censusDraft()` — including Step 5 **Confirm discharge** (`disWizConfirm`), **Preview PDF** (`disReviewOpen`), **Save draft**, and step navigation — threw `TypeError: (list || []).map is not a function` in `readMedRows()`.
- **Global `escAttr` Helper & Confirmation Modal Render (`escAttr`, `disPreviewOverlay`, `disWizErrBannerHtml`, `disWizStep5Html`):** Defined `escAttr` at top-level alongside `esc` instead of only locally inside `patchFrozenSheetPick`. Previously, rendering `disPreviewOverlay()` with an inline PDF preview URL, or rendering inline wizard validation error links, threw `ReferenceError: escAttr is not defined` silently during async Step 5 **Confirm discharge** (`disWizConfirm`) and **Preview PDF** (`disReviewOpen`).
- **Step 5 Confirmation, Preview & Tablet Layout Resilience (`disWizConfirm`, `disReviewOpen`, `disClosePreview`, `.dis-wiz-foot`, `#disContinue`):** Added re-entry locks, patient-change guards, and error feedback around async Step 5 confirmation/preview calls, forced render when closing the preview sheet, flushed the desktop sticky wizard footer against the bottom card padding, and prevented flex-shrinking of `#disContinue` in tablet layout when Recent Discharges is long.
- **Tests:** Expanded `tests/nurse-rules.test.mjs` to cover `disDraftToCensusPatch` field isolation and non-array hardening in `readMedRows`.
- Client version: `R2.0.37`; service-worker cache: `ward-sync-pwa-r2.0.0-87`.

## 2026-12-16 — Radiological Investigations Category & Free-Text Findings (R2.0.36)

### Added
- **Radiological Investigations Category (`LAB_RAD_MODALITIES`, `labPanelChipsHtml`, `labToggleRad`, `labRadRowHtml`, `labGroupsHtml`):** Added a dedicated **Radiological investigations** category to the investigation report entry sheet (used by Interns via Patient view / Reports tab and by Residents/Admins) featuring quick-pick modalities (**USG**, **X-Ray**, **CT**, **MRI**, **Doppler**) plus **`+ Other radiology`** / **`+ Add another radiology study`** for custom or multiple scans.
- **Unconstrained Free-Text Findings Input (`labEval`, `labBuild`, `labToRow`, `labResultFromRow`):** Radiology rows provide an optional study/region label and a multi-line free-text findings `<textarea>` (`maxlength="1800"`) with zero unit fields, zero reference range constraints, and no abnormal/critical numeric flag restrictions.
- **Snapshot, Timeline, Record & Certificate PDF Integration (`labsCardHtml`, `labTableHtml`, `labRecordItems`, `exportPatientRecord`, `buildRecordPdf`, `certP2Labs`, `buildCertPdf`):** Added full-width wrapped findings display across All Reports, Clinical History, Patient Snapshot's `Latest Investigations`, Clinical History PDF exports, and Discharge Certificate Page 2 (`Radiology / Imaging`).
- **Database Migration (`migrations/r2_0_30_radiology_investigations.sql`):** Extended `public.lab_reports.department` CHECK constraint to permit `'radiology'`, raised `public.lab_results.value_text` CHECK constraint from 200 to 2000 characters, updated `ward_save_lab_report` (preserving 2 KB payload cap, OCR audit, and `ward_intern_save_lab_report` delegation), and added rollback + transaction-wrapped SQL verification scripts.
- **Tests:** Added unit & PDF tests in `tests/nurse-rules.test.mjs` covering radiology modalities, unique Postgres-safe `rad_*` codes, unconstrained free-text evaluation, length bounds, and multi-line PDF rendering.
- Client version: `R2.0.36`; service-worker cache: `ward-sync-pwa-r2.0.0-85`.

## 2026-12-15 — Five-Step Guided Discharge Workflow (R2.0.35)

### Changed
- **Guided 5-Step Discharge Wizard (`censusView`, `disWizStep1Html`–`disWizStep5Html`, `disWizGo`, `disWizConfirm`):** Divided the discharge form into five structured steps (`1. Clinical Details`, `2. Discharge Type`, `3. Medications`, `4. Instructions & Review`, `5. Final Review`) with an interactive progress indicator, persistent read-only patient baseline bar, back-without-loss navigation, inline validation error chips that jump directly to the failing step and field, and consolidated Step 5 edit shortcuts.
- **Step 5 Canonical Document Preview (`disBuildCertPreviewPdf`, `disPreviewOverlay`, `disReviewOpen`):** Renders a live two-page A4 discharge certificate PDF preview using the canonical `certModel` + `buildCertPdf` generator for certificate-eligible modes and preserves the referral summary preview for `transfer` discharges before explicit final confirmation via `dischargeFromCensus()` / `dischargeCommit()`.
- **Draft Autosave, Step Resume & Recovery (`disDraftBuildKeep`, `disDraftMergeChoice`, `disDraftSaveNow`, `disDraftScheduleAuto`, `disDraftLoadCloud`, `disDraftApply`):** Added `disStep` persistence inside the existing `version: 2` draft payload (`ward_save_discharge_draft` / `ws_dis_draft_<id>`), debounced autosave with save status indicator (`Saving`, `Saved & synced`, `Saved on this device only`, `Save failed`), automatic retry on reconnect, race-guarded cloud/local timestamp merging, and prefill consistency for `dx2`, `dx3`, and `comorb`.
- **Tests:** Added comprehensive unit tests in `tests/nurse-rules.test.mjs` covering step-scoped validation across ordinary, DAMA, and transfer discharges, MRD/meds/date checks, draft payload construction, and timestamp merge precedence.
- Client version: `R2.0.35`; service-worker cache: `ward-sync-pwa-r2.0.0-84`.

## 2026-12-15 — Instant Discharge Certificate PDF Delivery & Direct Print for Office Admin (R2.0.34)

### Added
- **Immediate Discharge Certificate Sync (`dischargeCommit`, `oaCertSyncForPatient`, `oaCertFlushPending`):** Immediately upon confirming an eligible ward discharge (`advice`, `request`, `dama`, `death`, `abscond`), the resident client generates the A4 binary PDF (`buildCertPdf`), uploads it atomically via `ward_office_cert_upsert`, refreshes if asynchronous Page 2 history loads new labs/scales, and persists retry markers in `ws_oa_cert_pending_v1` for reconnect recovery.
- **In-Place Overwrite on Certificate Modifications (`certQueueSave`, `certFlushEdit`, `certReset`, `dedSave`, `dedRestore`, `printDischargeCert`):** Any edit to discharge certificate wording/sections, Edit Discharge demographics/medications/mode changes, restores, or certificate re-prints immediately overwrites the active PDF in place (incrementing `revision` without retaining old PDF bytes) or deletes it automatically (`ward_office_cert_delete` + `oa_dcert_patient_sync_guard_trg`) if the mode becomes LAMA or Transfer.
- **Office Admin `Discharge PDFs` Workspace (`oaDischargeCertsView`, `oaCertDownload`, `oaCertPrint`, `oaCertPreview`, `oaPrintPdfBlob`):** Added an Office Admin workspace page with unread/re-print sidebar badges, Realtime broadcast (`oa-discharge-certs-live`) + focus/visibility + 20s polling live refresh, status/search filtering, inline A4 PDF preview modal, one-click PDF download, and direct browser print via same-origin `blob:` iframe (`navigator.share` on mobile).
- **Database Schema & Security (`migrations/r2_0_29_office_admin_discharge_certificates.sql`):** Added RLS-locked `private.office_admin_discharge_certificates` storing one active `bytea` PDF per discharge episode (`cert_id` PK on `public.discharge_certificates`), patient-sync cleanup trigger, `ward_office_cert_upsert`, `ward_office_cert_delete`, `office_admin_list_discharge_certificates`, and `office_admin_get_discharge_certificate_pdf`, with rollback and transaction-wrapped verification SQL scripts.
- **Tests:** Added unit tests in `tests/nurse-rules.test.mjs` verifying >64 KB multi-chunk binary `%PDF-` base64 round-tripping, status/re-print badge transitions across in-place revisions, and filter helpers.
- Client version: `R2.0.34`; service-worker cache: `ward-sync-pwa-r2.0.0-83`.

## 2026-12-14 — Fixed Bed Distribution Setup Page & Shorthand Translator (R2.0.33)

### Added
- **Dedicated Fixed Bed Distribution Setup (`OA` `Fixed beds` + Admin `#/fixedbeds`):** Added a shared setup screen for `office_admin` (inside the isolated Office Administration workbench without patient/occupancy exposure) and clinical `admin` users (`More` -> `Administration` -> `Fixed Bed Setup`, plus shortcuts in BDFT Settings and the BDFT Admin sheet). Lists all eligible ward residents (`resident`, `admin`/`sr`) grouped by year (`3rd Year`, `2nd Year`, `1st Year`, and `Year not set`) with a space-separated bed input next to each resident's name, live conflict detection (`Keep here only`), unassigned active bed quick-append chips, and bulk translate/reset/save controls.
- **Built-in Bed Shorthand Translator & Suggestion Dropdown (`bdftBuildTranslatorCatalog`, `bdftResolveBedToken`, `bdftTranslateBedCode`, `bdftParseSpaceSeparatedBeds`, `bdftTokenAtCursor`, `bdftSuggestBeds`):** Automatically translates shorthand bed tokens into canonical active ward labels (for example `M2` -> `M-02`, `d5` -> `D-05`, `pc1` -> `PC-01`, `iso26` / `i26` -> `Iso-26`, `mx1` -> `MX-01`, `ddc3` -> `D-03`) on delimiter/paste/blur/pick while surfacing a cursor-aware suggestion dropdown showing section names, shorthand previews, and current ownership.
- **Fixed Bed RPCs (`migrations/r2_0_28_fixed_bed_distribution_setup.sql`):** Added `private.bdft_replace_fixed_bed_owners(text, jsonb)`, `public.office_admin_read_fixed_beds(uuid)`, `public.office_admin_save_fixed_beds(uuid, jsonb)`, and `public.ward_admin_save_fixed_beds(uuid, jsonb)` writing atomically to `public.bdft_bed_owners` while enforcing Office Admin privacy and non-resident role exclusions, plus rollback and transaction-wrapped verification SQL scripts.

### Fixed
- **Stale `fixedBedMatrix` clearing (`bdftLoadFromSupabase`):** Always wrote per-resident strings from server `bdft_bed_owners` (including empty string `""` when all beds are cleared) so cleared fixed bed ownership no longer leaves stale beds cached in `localStorage`.
- Client version: `R2.0.33`; service-worker cache: `ward-sync-pwa-r2.0.0-82`.

## 2026-12-13 — Hide Zero-Count Clinical Flag Links on Home (R2.0.32)

### Changed
- **Clinical flags card (`.r2-flags`):** Removed the `None:` dotted-link row (`r2-none` / `r146-zchip`) below the active flag chips on Home so only the active chips (`View all →` remains available in the card header) are displayed.
- Client version: `R2.0.32`; service-worker cache: `ward-sync-pwa-r2.0.0-81`.

## 2026-12-12 — Exclude Discharge Certificate Entries & Remove Banner Container Box (R2.0.31)

### Changed
- **Clinical History filter (`recSkipEventTitle`, `recSkipEvent`, `patientRecordItems`):** Excluded discharge-certificate-related activity entries (`Discharge certificate printed`/`re-printed`, `dcert-*` IDs, `dcert`/`cert` kinds, and certificate-wording-only `dedit` events) from both the Clinical History sheet (`recordView`) and exported Clinical History PDFs (`exportPatientRecord`), while preserving clinical events in the Activity log.
- **Unboxed Home hero medical banner (`.ws-mob-hero-anim`):** Removed the rounded border, background tint/fill, and horizontal inner padding around the 25px hero animation container across Light and Dark/Night/OT modes.
- Client version: `R2.0.31`; service-worker cache: `ward-sync-pwa-r2.0.0-80`.

## 2026-12-12 — Single-Sheet Newest-First Clinical History Redesign (R2.0.30)

### Changed
- **Newest-first clinical timeline (`recHistorySort`, `recordView`):** Reversed Clinical History ordering cleanly in `recordView` with minute-level causal tie-breaking (`Discharged` above `MSE`/`Med changes` above `Admission`), while preserving chronological `patientRecordItems` ordering for A4 PDF exports (`buildRecordPdf`) and hardening `dischargeSummaryView` admission lookup.
- **Unified single-sheet layout (`rec-sheet`, `recSummaryHtml`, `recSheetEntryHtml`):** Replaced per-entry floating cards and dot-rail with one continuous bordered sheet featuring a pinned top patient summary band (`Name`, `Age/Sex`, `Bed`, `JAIL`/`ML` legal flags, `Diagnosis`, `Hosp/MRD`, `Consultant`, entry count) and `1px` hairline dividers between entries.
- **Date, time & signal hierarchy (`recDateTimeParts`, `recAdmissionSheetHtml`, `recMedRowsHtml`):** Positioned structured date + time headers above every entry, added `Started` pills alongside `Changed`/`Paused`/`Stopped`, added left urgent accent bars for `Critical`/`High risk`/`Restraint` rows, and omitted duplicated demographics from the admission row.
- **Chronological single-sheet PDF export (`buildRecordPdf`, `exportPatientRecord`, `recAdmissionParts`):** Redesigned the exported Clinical History A4 PDF to match the single-sheet aesthetic (pinned top patient summary box with diagnosis/age-sex/bed/`JAIL`/`ML`/consultants/entry count, outer sheet border with `1px` hairline dividers, top date + time + category/clinician rows, red accent rail for urgent/critical rows, `Started`/`Changed`/`Stopped` medication pills, deduplicated admission details, and continuation page headers) while strictly preserving oldest-to-newest chronological order.
- Client version: `R2.0.30`; service-worker cache: `ward-sync-pwa-r2.0.0-79`.

## 2026-12-12 — Compact 25px Theme-Reactive Home Hero Medical Banner (R2.0.29)

### Changed
- **50% proportional hero banner & container (`medical-banner-25px.svg`, `medical-banner-25px.js`, `index.html`):** Reduced the Home hero medical strip and SVG height from `50px` to `25px` (`viewBox="0 0 390 25"`, `.ws-mob-hero-anim`, `.r2-medical-strip`, and `.ws-landscape-title-wave`), scaling the ECG waveform (`10` beats across `390px`), caregiver & wheelchair, frantic figure, ambulance, and stretcher rescue figures uniformly by `0.5` to preserve exact proportions.
- **Thinner, theme-reactive marquee typography (`#ws-medical-animation-theme`):** Replaced the heavy fixed-red Act 0 LED marquee (`WELCOME TO THE DEPARTMENT OF PSYCHIATRY- AMCH`) with thinner `font-weight: 400` strobe-free glyphs (`Share Tech Mono`) bound to CSS theme/palette tokens (`--ws-mb-led-ink`, `--ws-mb-led-glow`, `--ws-mb-led-core`) across Light and Dark/Night/OT modes and all accent palettes with high contrast, mounted synchronously via `[data-ws-medical-banner]` without interrupting animation on hero expand/collapse.
- **Service Worker:** Precached `./medical-banner-25px.js` and `./medical-banner-25px.svg` and bumped cache version to `ward-sync-pwa-r2.0.0-76`.

## 2026-12-12 — Fix BDFT Batch Persistence & Safeupdate Delete Error (R2.0.27)

### Fixed
- **Postgres `pg_safeupdate` error on `ward_bdft_save_setup` (`migrations/r2_0_27_bdft_safeupdate_and_read_state_fix.sql`):** Replaced `delete from public.bdft_bed_owners;` with `delete from public.bdft_bed_owners where bed_id is not null;` so admin BDFT saves and newly created resident batch assignments succeed instead of failing with `DELETE requires a WHERE clause`.
- **`ward_read_ward_state` BDFT metadata retention:** Included `bdft_batch`, `bdft_short`, and `bdft_order` in `v_residents` so `doCloudPull` preserves resident batch and initials across refreshes.
- **User creation & BDFT Settings race/initials fixes (`index.html`):** Awaited any in-flight `bdftSupabasePullPromise` inside `inviteUser`, guarded `bdftLoadFromSupabase` with monotonic `bdftLocalEditSeq` against overwriting newer local edits, fixed `bdftGetResidentShort` fallback to strip `"Dr"` titles (`bdftDocInitials`) instead of collapsing `"Dr Shabnam"` and `"Dr Siddeeq"` to `"DS"`, normalized doctor name comparisons in `bdftGetResidentBatch` / `bdftSaveResidentModal`, and deduplicated `payloadOwners` in `bdftSyncSetupToSupabase`.
- **Inactive duplicate bed exclusion (`bdftActiveBedLookup`, `bdftToWardBedNo`):** Excluded inactive beds (such as deactivated `ISO-26` / `bed_h0sttb` shadowing active `Iso-26` / `bed_4p275l`) when resolving bed IDs in `bdftSyncSetupToSupabase` and `bdftFinaliseAndSave`, preventing `Unknown bed` errors from `ward_bdft_save_setup`.
- Client version: `R2.0.28`; service-worker cache: `ward-sync-pwa-r2.0.0-75`.

## 2026-12-12 — Merge Upstream BDFT & Discharge Fixes with Nursing Staff Workspace (R2.0.26)

### Merged
- Merged upstream `origin/main` updates (`29a89e4`, `3114745`, `38026ca`, `7d59a65`): server-verified BDFT resident IDs and batch/short synchronization (`inviteUser`, `bdftLoadFromSupabase`, `bdftSyncSetupToSupabase`, `bdftCanonicalBatch`), discharge investigation history loading (`r17EnsureDischargeLabs`, `disReviewOpen`, `dcertView`), and simplified MSE/investigation presence checks.
- Preserved Nursing Staff exclusion (`isResidentRosterRole`) across `inviteUser`, `bdftSyncSetupToSupabase`, `bdftLoadFromSupabase`, `bdftSaveResidentModal`, and `syncWardResidentsWithBdft` so `nurse` accounts never enter BDFT synchronization.
- Client version: `R2.0.26`; service-worker cache: `ward-sync-pwa-r2.0.0-73`.

## 2026-12-10 — Count any existing MSE and investigation in discharge reminder (R2.0.22)

### Changed
- Discharge readiness now counts any non-deleted MSE or investigation for the patient, regardless of when it was recorded, investigation type, report count, or whether its local sync is still pending.
- A non-empty staged discharge-MSE draft also counts as present.
- The pre-discharge reminder now reports only whether an MSE or investigation is absent; it no longer describes older or unsynced records as ineligible.

### Preserved
- Deleted records do not count as present.
- No patient records or database schema changed.
- Client version: `R2.0.22`; service-worker cache: `ward-sync-pwa-r2.0.0-62`.

## 2026-12-10 — Restore saved investigations in discharge review (R2.0.21)

### Fixed
- Fetch the patient's full saved investigation history before checking MSE/investigation readiness during discharge.
- Flush queued investigation reports for that patient when online before treating them as server-saved; failed or still-pending reports remain excluded from the readiness check.
- Load investigation history before building the discharge certificate's page-two investigation section, then refresh the certificate after the history response arrives.

### Preserved
- No patient records or database schema changed.
- Client version: `R2.0.21`; service-worker cache: `ward-sync-pwa-r2.0.0-61`.

## 2026-12-09 — Medication Log Patient Identifiers, Custom Frequency Grid & Nurse Theme

### Changed
- **Medication Log patient identifiers (`nurseEventPatient`, `nurseMedLogView`, `nurseApply`, `applyRemote`, `ev`)**: Enriched synced and local `S.events` entries with resolved `bed` (`D-02`, `M-12`, `OBS`, or prior bed via `lastBedObj`) and `patientName`, and updated `nurseMedLogView` to display each row's blue bed pill and clickable patient name (`go('snap', ...)` for active ward patients).
- **4-box multi-row custom frequency builder (`freqPickHtml`, `freqGridAnalyze`, `freqGridParse`)**: Replaced the manual custom frequency textarea across both Nurse and Resident medication add/edit pickers with structured `Morn`, `Noon`, `Night`, `Days` input rows (`Blank = 0`, `+ Add taper / titration step`, live per-step `BD`/`TDS`/`HS`/`ODCM` preview hints, and clean edit pre-fill).
- **Date-aware multi-step schedule resolution (`nurseParseCustomDosing`, `nurseOrderSlots`, `freqShort`)**: Advances automatically through multi-phase taper/titration durations from `start_date`, classifying each active step cleanly as `BD` / `TDS` / `HS` / `ODCM`, handling finite course completion (`customCompleted`), and normalizing Unicode `×`, `f/b`, and newline-separated taper schedules.
- **Nurse exclusion from residents & BDFT**: Added centralized `isResidentRosterRole` + normalized `normRole` across client BDFT/directory helpers (`bdftLoadFromSupabase`, `bdftSaveCurrentEdits`, `bdftOpenResidentModal`, `bdftGetMyAssignedBeds`, `syncWardResidentsWithBdft`, `pgtPeople`, `usersView`) and applied Supabase migration `migrations/r2_0_26_nurse_bdft_resident_exclusion.sql` excluding `nurse` from `bdft_compute`, `ward_bdft_move`, `ward_sign_duty`, and clearing stale BDFT ownership/metadata on role transitions.
- Plain white minimal Nursing Staff theme (`html.ws-nurse`) with flat `#2563eb` / `#1d4ed8` blue accents, `#ffffff` surfaces, and no gradients (`background-image: none`); bumped service-worker cache to `ward-sync-pwa-r2.0.0-71` and expanded unit suite `tests/nurse-rules.test.mjs` (`10` passing tests).

## 2026-12-07 — Nursing Staff role & Medication Administration Record (R2.0.21)

### Added
- Dedicated `nurse` role (**Nursing Staff**) with isolated session tokens (`public.ward_nurse_sessions`), no shift sign-in required, and no access to MSE, labs, rating scales, discharge forms, clinical/PGT notes, handovers, tasks, resident phones, or BDFT.
- Purpose-built Nursing workspace (`nurseShell`):
  - **Round** (`#/home`): IST slot tabs (`AM`, `Noon`, `Eve`, `HS`, `All`) where `BD` maps strictly to Morning + Evening (`am`, `eve`) and `TDS` to Morning + Noon + Night (`am`, `pm`, `hs`); structured custom dosing triplets (`1-x-2`, `1-0-2`, `1-1-2`, `0-0-1`, `1-0-0`, fractional/tab expressions) classify automatically as `BD` / `TDS` / `HS` / `ODCM` with per-slot quantities (`1 tab`, `2 tabs`) while preserving full taper notes; live progress bar, clutter-free search + collapsible completed section, prominent bed/name/age/diagnosis header, 1-tap `Give`, patient-level `Give all`, `⋯` exception charting sheet (`Hold` / `Refused` / `Missed` with preset reasons and remarks), NPO oral safety confirmation, 8-second `Undo` toast, independent `SOS/PRN` quick charting, and `Custom` dose logging for unparsed free-text schedules.
  - **Patients** (`#/patients`) and **Patient Medication Chart** (`#/snap/:id` with Prev/Next bed navigation): bed, demographics, diagnosis, read-only safety flags (with vitals hidden), interactive Today's MAR grid, SOS/PRN controls, `+ Add drug` / `Edit` / `Pause` / `Resume` / `Stop`, and 30-day MAR history toggle, plus ward **Medication Log** (`#/nlog`).
- Resident/Consultant `Meds` tab now shows Today's MAR slot pills, remarks, and derived `BD`/`TDS`/`HS`/`ODCM` labels for custom dosing triplets.
- Clinical Admin and Office Admin user management support creating/editing `nurse` accounts while excluding them from BDFT and PGT directories.
- Pure rules unit suite `tests/nurse-rules.test.mjs` (`TZ=Asia/Kolkata node --test`) and applied Supabase migrations `migrations/r2_0_25_nurse_role.sql` + `migrations/r2_0_25b_nurse_read_state_fix.sql` (+ rollback and test scripts).

### Preserved
- Resident, Admin, Consultant, Intern, and Office Admin workflows remain unchanged; client version `R2.0.21`, service-worker cache `ward-sync-pwa-r2.0.0-64`.

## 2026-12-07 — Discharge form draft persistence (R2.0.19)

### Fixed
- Save and restore the full discharge form draft, including diagnoses, discharge mode/outcome, date/time, requester and transfer details, treatment/ECT values, advice/review, MRD number, and medication selections/new medication rows.
- Verify device storage writes instead of displaying a false success message when local storage is unavailable or full.
- Back drafts up to Supabase and reload the latest saved draft when a resident reopens the discharge form; retain device-only saving as an offline fallback with an explicit status message.
- Store drafts separately from completed discharge certificates. Ward-session RPCs enforce resident authorization, and drafts are removed in the same database transaction that changes a patient's status to discharged.

### Preserved
- The existing atomic discharge, transfer, discharge MSE/review, completed-certificate edit, and certificate-print workflows remain unchanged.
- Client version: `R2.0.19`; service-worker cache: `ward-sync-pwa-r2.0.0-59`.

## 2026-11-27 — Mobile resident Home hero card redesign

### Changed
- Redesigned the mobile residents Home hero card (`homeView()` when not in tablet mode) to default to a compact collapsed state with an **Expand** / **Collapse** pill toggle at the bottom right.
- Moved the resident-only medical banner animation (`./medical-banner-50px-v5.svg`) to the top of the card so it stays visible in both collapsed and expanded states.
- Placed the 4 primary summary tiles in a single row: **Total Patients**, **Observation**, **Admissions**, and **Discharges**, preserving existing navigation actions and the pulsing orange/blue/red indicator dots.
- Placed the 6 ward-category tiles inside the collapsible drawer in two 3-column rows ordered **Male**, **Female**, **DDC** and **Paying Cabin**, **Isolation**, **Extra Ward**.

### Preserved
- Tablet/landscape resident Home (`wsResidentLandscapeHome`), consultant mobile Home, intern Home, Office Admin, and all clinical workflows and indicator dots remain unchanged.
- Client version: `R2.0.17`; service-worker cache: `ward-sync-pwa-r2.0.0-47`.

## 2026-11-27 — Fix Transfer discharge referral form and record display

### Fixed
- **Referral Details UI:** Replaced the `<datalist>` input with Ward Sync's picker dropdown (`dtransferdeptPick`) reusing the hospital department list and `"Other"` custom department input, plus inline validation error messages and a dedicated **Referral Details** section when `Transfer` is selected.
- **Mode switching & drafts:** Preserved entered receiving department and reason for referral when switching away from `Transfer` and back during the same form session; synced picker state on draft restore and cleared drafts only after commit succeeds.
- **Error rollback:** Restored secondary/tertiary diagnoses, comorbidities, and treatment mode alongside admission status and bed assignment if the `ward_transfer_patient` RPC fails.
- **Record & read-state integration:** Exposed `patient_transfer_referrals` through `ward_read_ward_state` (`migrations/r2_0_23_transfer_referrals_read_state.sql`), hydrated `S.transferReferrals`, and displayed **Discharge mode: Transfer**, **Referred to**, and **Reason for referral** in the confirmation banner, recent discharges list, discharged patient snapshot, clinical record timeline, and record PDF export without generating a discharge certificate.

### Preserved
- Client version: `R2.0.16`; service-worker cache: `ward-sync-pwa-r2.0.0-46`.
- Existing discharge modes, certificate generation, Observation referral workflow, and `patient_transfer_referrals` / `ward_transfer_patient` backend remain intact.

## 2026-11-27 — Transfer discharge referral capture

### Added
- Selecting **Transfer** in either discharge entry point reveals required receiving-department and reason-for-referral fields. Department supports common suggestions and custom entry.
- Transfer details are saved in a dedicated, episode-keyed referral table through the atomic `ward_transfer_patient` RPC. The patient discharge, referral, timeline entry, notification details, and optional discharge MSE are committed together.
- Transfer uses a review/confirmation screen but does not generate or offer a printable discharge certificate.

### Preserved
- Existing discharge modes and the original discharge RPC remain unchanged.
- The transfer table is protected by RLS and has no direct client-role table grants.
- Client version: `R2.0.15`; service-worker cache: `ward-sync-pwa-r2.0.0-45`.

## 2026-11-22 — Final resident landscape home design

### Added
- Replaced the interim landscape override with the approved resident Home layout: fixed purple Ward Sync header, slim left navigation rail, separate resident greeting row, shift/timing chip, and Sign in/Sign out control beside the shift chip.
- Added a census summary and Psychiatry Ward section with the existing 390×65 animated medical SVG.
- Ward cards show active occupied bed numbers only. Selecting a bed opens that patient's record; empty sections display “No patients”.
- Added the BDFT action/status banner, clinical flags, Needs You Now, and on-duty team in the right column using existing data and clinical renderers.

### Preserved
- Resident landscape detection, mobile/portrait home, role permissions, clinical calculations, Supabase workflows, and duty sign-in/out functions remain unchanged.
- Service-worker app shell cache: ward-sync-pwa-r2.0.0-31.
- Client version: R2.0.14.

## 2026-11-21 — Office Admin faculty roster and workflow fixes

### Fixed
- Faculty roster suggestions use active consultant accounts from `public.residents`, linked by the canonical resident ID. Selecting a consultant fills the saved phone number beneath the name; existing roster entries are matched by account ID or normalized name.
- The existing faculty preview and editable Word export print the saved phone under the matching name.
- Roster dates are synchronised into the draft model before row, column, faculty, note, or group actions re-render the form. Calendar selections update the model immediately.
- Office Admin can save phone numbers for consultant accounts through the existing private phone store. Numbers remain excluded from the broad clinical ward-state response and are returned to the Office Admin users RPC only.

### Simplified
- Removed the separate “Mark ready for publication” stage. Office Admin can save a draft and publish it directly; older items already in review remain publishable or can be returned to draft.
- Removed the redundant Preview button because the document preview is already displayed in the builder.
- Roster action buttons use distinct semantic colours for date generation, additions, Word export, draft saving, publishing, and returning to draft.
- Client version remains `R2.0.12`; service-worker cache is `ward-sync-pwa-r2.0.0-27`.

## 2026-11-21 — Resident year migration applied

### Changed
- Client version stays `R2.0.12`. Service worker cache `ward-sync-pwa-r2.0.0-26`.
- `migrations/r20_14_office_admin_resident_year.sql` was applied to production on 2026-11-21 at about 20:05 IST. `office_admin_invite_user` and `office_admin_update_user` accept `p_year`. Anon and authenticated can execute them. Public cannot. Both still call `private.require_office_admin`.

## 2026-11-21 — BDFT year choices and PGT group rows

### Changed
- Client version stays `R2.0.12`. Service worker cache `ward-sync-pwa-r2.0.0-25`.
- The Office Admin Year field is a choice of `3rd Year`, `2nd Year`, or `1st Year`, the same labels as BDFT settings. It is prefilled from `residents.bdft_batch`. `migrations/r20_14_office_admin_resident_year.sql` accepts only those three values and was applied to production on 2026-11-21 at about 20:05 IST.
- A PGT group shows the name and BDFT short code on one row. Searching for a resident adds that person to the group, so the separate Add PGT button is gone. Below 700px each group card is its own row so the name, username, and search stay readable. The office sidebar stays visible. Below 430px the department title sits on its own header line, and the short-code chip matches the name chip height.

## 2026-11-21 — Office admin roster dates, faculty phones, and resident year

### Fixed
- Client version stays `R2.0.12`. Service worker cache `ward-sync-pwa-r2.0.0-24`.
- A valid roster date such as 21/11/2026 was rejected on review and publish. The check used a doubled backslash, so it looked for the characters `\d` instead of a real date. The check now accepts `YYYY-MM-DD`.
- PGT group setup lines up the resident search, BDFT short code, and remove button on one row. The group-set count sits on the name field, and the editor stacks to one column on a narrow window.

### Added
- Roster issue, start, and end dates keep dd/mm/yyyy typing and add the existing calendar button. The picker and the typed date stay on the same value.
- A faculty roster has a phone line under each faculty name. The phone is stored in the roster content and printed under that name. No schema change.
- New faculty rosters use the printable name Faculty Roster. A roster that already has another name keeps it.
- The Office Admin account form shows Year for residents only. It reads `residents.bdft_batch`. `migrations/r20_14_office_admin_resident_year.sql` was applied to production on 2026-11-21 at about 20:05 IST.
- On Home, the Total patients number is 1.5 times its previous size for residents and consultants. The label, colours, and other roles stay the same.

## 2026-11-21 — Permanent delete of inactive office accounts

### Added
- Client version stays `R2.0.12`. Service worker cache `ward-sync-pwa-r2.0.0-23`.
- Office Administration can permanently delete an inactive, non-admin account. The users table and the edit form ask for the exact username, then call `office_admin_delete_user`. Deleted is shown only after the server returns ok. A refusal, including clinical or roster records, shows the server message.
- `migrations/r20_13_office_admin_delete_user.sql` records the function and archive table applied to production on 2026-11-21 at about 16:18 IST. A one-off delete of 11 inactive test and legacy accounts with no clinical references was run at that time. The rows were archived in `private.deleted_accounts_archive`.

## 2026-11-21 — Office admin account checkbox

### Fixed
- Client version stays `R2.0.12`. Service worker cache `ward-sync-pwa-r2.0.0-22`.
- In the Office Admin edit-account form, Account active is a left-aligned checkbox with its label on the same line. The label toggles the checkbox.

### Changed
- `migrations/r20_12_office_admin_bdft_short.sql` was applied to production on 2026-11-21.

## 2026-11-21 — Office admin desktop and intern wide screens

### Changed
- Client version stays `R2.0.12`. Service worker cache `ward-sync-pwa-r2.0.0-21`.
- The Office Admin user form has a BDFT short name for resident and admin accounts. It is saved on `residents.bdft_short`. `migrations/r20_12_office_admin_bdft_short.sql` was applied to production on 2026-11-21. PGT membership stays matched by resident id.
- Office Administration is plain blue and white (`#1D4ED8`, `#EFF6FF`, `#F8FAFC`). Account lists are a compact table with search and a role filter. Ward setup and rosters use compact tables. Edits stay in the existing modal or roster editor, and a Saved toast appears only after the server returns. A save refreshes only the list it changed.
- Intern pages on a wide desktop stay inside a centred column. The bottom bar matches that column, shows an icon and a label on every tab, and uses a modest selected highlight. A connection line with colour and text is shown on desktop only. The phone intern layout is unchanged.

## 2026-11-21 — Session loader logo alignment

### Changed
- Matched the visible session-loader artwork to the native Android splash logo using the supplied 690 × 1536 screenshots as measurement references.
- Increased the visible logo bounds from approximately 248 × 284 px to 298 × 327 px and shifted it down to align its centre with the native splash artwork. The title and connection status remain in their existing positions.
- Advanced the app-shell service-worker cache to ward-sync-pwa-r2.0.0-19.

## 2026-11-21 — Session loader background correction

### Fixed
- Forced the session-verification screen background and background image to the exact splash navy (#001c65), including the full-screen login wrapper.
- Added a final, higher-specificity override after the legacy session-loader theme rules, which had been reapplying the light-theme radial gradient over the new loader.
- Advanced the service-worker app-shell cache to ward-sync-pwa-r2.0.0-18.

## 2026-11-21 — Seamless animated session loader

### Changed
- Replaced the multicolour session-verification spinner and white card with a full-screen deep navy loader matching the Android splash background (#001c65).
- Added the supplied heart-ECG SVG as a standalone asset. The upper medical team/bed artwork fades away while the ECG scroll and heart pulse continue; internal navy cut-outs now match the splash background exactly.
- Kept the Ward Sync title and secure-connection status text in white beneath the animation.
- Temporarily sets the browser theme colour to #001c65 during session verification and restores the previously selected theme colour when verification ends or the login screen is shown.
- Added the SVG to the service-worker precache and advanced the app-shell cache to ward-sync-pwa-r2.0.0-17.

### Preserved
- Native Android splash artwork, manifest configuration, authentication/session verification logic and backend calls remain unchanged.
- No patient data, database schema, clinical workflows or access-control rules changed.

## 2026-11-20 — Home medical animation

### Changed
- Added the supplied `medical-banner-60s.svg` unchanged between the ward-category tiles and the Observation/Admitted/Discharged row on the Home hero card.
- Constrained the display area to 65px maximum height while preserving the SVG's 390:65 aspect ratio.
- Replaced the previous 70px empty row gap with the animation strip; the existing hero tiles and their actions remain unchanged.
- Added the SVG to the service-worker precache and advanced the cache version to `ward-sync-pwa-r2.0.0-16`.

### Preserved
- The uploaded SVG source was committed without editing its contents.
- No patient data, database schema, Supabase calls, access control or clinical workflow logic changed.

## 2026-11-20 — Home hero tile layout

### Changed
- Moved the Observation tile from the ward-category grid into the final three-tile row, replacing Beds free. Its existing action still opens the Observation page.
- Removed the TODAY section label above the final row.
- Added a 70px separation before the final row to distinguish it from the two ward-category rows.
- Added an orange status dot to the Observation tile when its count is greater than zero; the existing blue Admission and red Discharge indicators are unchanged.
- Updated the displayed client build to `R2.0.11`, manifest metadata to `1.3.24`, and service-worker cache to `ward-sync-pwa-r2.0.0-15`.

### Preserved
- Ward-category counts and actions remain unchanged.
- Admission and discharge counts, actions and indicators remain unchanged.
- No patient data, database schema, Supabase calls, access control or clinical workflow logic changed.

## 2026-11-20 — Android logo-only splash

### Changed
- Dedicated Android splash artwork is now present at `icons/icon-512-maskable.png`: white heart-ECG medical emblem on opaque `#001c65`, matching the manifest background so no separate square tile is visible.
- Kept the 192px standard and maskable icons, 512px standard icon, iOS Apple touch icon, favicons and root compatibility launcher artwork unchanged.
- Kept manifest `background_color` and `theme_color` at `#001c65`.
- Bumped the app-shell service-worker cache to `ward-sync-pwa-r2.0.0-14` so clients fetch the updated splash artwork.

### Preserved
- Notification glyph and badge remain unchanged.
- No clinical workflows, Supabase calls, roles, patient data handling or navigation code changed.

## 2026-11-20 — Heart ECG icon integration

### Changed
- Integrated the approved Ward Sync heart-ECG PNG icon assets at the existing canonical paths under `icons/` and the root compatibility paths.
- Kept the manifest splash/theme background at `#001c65` to match the deep-blue icon artwork.
- Bumped the app-shell service-worker cache to `ward-sync-pwa-r2.0.0-13` so installed clients refresh the icon assets and app shell.
- Added legacy Apple touch and favicon paths to the service-worker precache.

### Preserved
- Notification glyph and badge assets remain separate and unchanged.
- No clinical workflows, Supabase calls, roles, patient data handling or navigation code were changed.

### Fixed

- Corrected the current November 2026 PGT roster's member short-code snapshots to match each linked resident's canonical BDFT code. This fixes My Duties attribution where duty cells used the updated codes (e.g. TA) but the preserved roster snapshot still held the old codes (e.g. TO). Historical names, duty assignments and non-current published rosters remain unchanged.

# Changelog

All notable changes from 2026-11-10 onward are recorded here. The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Dates are Asia/Calcutta. Older product history stays in `RELEASE-NOTES-*.md` and is not copied here.

## 2026-11-20
### Changed

- Updated the PWA manifest splash background and theme colour to `#001c65`, separated standard and maskable icon declarations, and aligned the initial HTML theme colour.
- Updated the service-worker app-shell cache to `ward-sync-pwa-r2.0.0-12`. The new PNG artwork still needs to replace the existing files under `icons/` and the root compatibility paths; this configuration commit does not itself replace binary image assets.

### Fixed

- Corrected PGT group-allocation matching in **My Duties**. Group labels such as “Group A” through “Group D” are now reliably normalised to the single-letter allocation tokens stored in OPD and evening-duty cells. Individual short-code assignments continue to match independently.



### Added

- Published PGT monthly rosters now support resident-only personal notes (up to 300 characters) and muted colour highlights on individual duty cells through an anchored contextual popup. Annotations are stored locally per signed-in resident and roster in browser storage only. The published roster remains read-only; annotation data is not sent to Supabase or other devices.

- Published PGT monthly rosters now open in a resident-specific **My Duties** view by default, with an **Entire Roster** switch preserving the existing full-table and annotation views. Duty matching uses the resident short code together with their PGT group and includes group, individual and combined (`+`) assignments. Multiple duties on one date remain separate and the monthly total counts assignments, not dates. Weekday OPD displays as OPD, Sunday OPD as Morning shift, 2–10 PM as Evening shift, and 10 PM–8 AM as Night shift; timings are not repeated in the personal list. Other duty types retain concise labels. The view is derived from the published roster and adds no Supabase writes or schema changes.

### Changed

- PGT group membership now uses a normalized resident-ID relationship with foreign keys to `public.residents.id`. The Office Admin picker selects registered active resident/admin profiles and derives names and BDFT short codes from the canonical account record; it no longer stores manually typed names or abbreviations. Active resident/admin BDFT short codes are unique.
- New and republished PGT rosters snapshot `residentId`, display name and BDFT code at publication. Existing published roster labels and assignments are preserved while resident IDs are backfilled. **My Duties** now matches the signed-in resident ID first; legacy text matching remains as a fallback, and duplicate short codes in historical snapshots are flagged instead of being treated as unique.
 
### Changed

- The resident PGT **My Duties** list now places the second duty item at the far edge of its row, reduces vertical spacing, and gives today's row a stronger accent-tinted background with a visible accent edge. This is presentation-only; date matching, resident attribution, duty ordering and the **Entire Roster** table are unchanged.
- Bumped the service-worker app-shell cache from `ward-sync-pwa-r2.0.0-10` to `ward-sync-pwa-r2.0.0-11` so installed clients refresh the updated `index.html`. The separate OCR cache is preserved.


## 2026-11-19

### Fixed

- Landscape tablet Home now places duty/sign-in beside Clinical Flags when the resident is not signed in; when a Needs You Now card is present, the duty and needs cards share the first row, with flags and schedule below. The on-duty team remains full-width.
- The Add Medication sheet now uses an explicit tablet-only class and docks as a narrow, vertically stacked panel on the right side of the landscape workspace. The patient list and clinical workflows are unchanged.
- The existing BDFT left-aligned bed chips / See BDFT action and compact patient-detail tab layouts are retained.


### Changed

- The Home BDFT card now treats the active ward-wide distribution for today or tomorrow as the source of truth, rather than relying only on the signed-in resident's personal assignment. The Make BDFT prompt is hidden once an active distribution exists. Bed numbers are shown in bed chips instead of being repeated in a summary line, and the complete distribution remains available in read-only view.
- BDFT push-notification taps are normalised to the published BDFT page. The notification route clears the distribution edit id and explicitly sets read-only mode, preventing a tap from opening the generation/edit terminal.
- PWA icon declarations now point to the canonical `icons/` directory and use separate regular and maskable 192px/512px assets. The service worker cache is `ward-sync-pwa-r2.0.0-3`; its precache includes the refreshed app icons, Apple touch icon, favicon, notification glyph and badge. The four root-level compatibility assets also precached by the service worker (`icon-192.png`, `icon-512.png`, `apple-touch-icon.png` and `favicon-32.png`) were refreshed from their canonical copies under `icons/`.

### Documentation and maintenance

- Repository documentation was refreshed: `structure.md` was added; `README.md`, `WARD_SYNC_ARCHITECTURE.md`, `privacy.html` and this changelog were updated; and the obsolete example commit subject in `.github/workflows/assemble-index.yml` was replaced. The HTML client label is `R2.0.8`, the inlined BDFT engine is `7.0`, and the current service-worker cache is `ward-sync-pwa-r2.0.0-4`; these values are separate version identifiers, not interchangeable release numbers.

## 2026-11-18

### Added

- Added the isolated `office_admin` workspace with PGT monthly and Faculty/VP/Resident Physician-GDMO weekly roster management, reusable PGT group sets, user management, and ward setup for unit settings, sections, beds and consultants.
- Added roster-builder functions for editable date ranges, adjustable columns and rows, notes, on-page preview and editable Word (`.docx`) export. PGT group configurations can be saved and reused; roster copies retain the month's selected group members and abbreviations.
- Added a published-roster library for staff. PGT monthly and Faculty weekly rosters are presented separately in a read-only view, with current, scheduled and archived status labels.

### Changed

- Office Admin uses an isolated desktop/landscape workbench with its own navigation and scrollable content area; it does not use the clinical mobile shell. The ward setup UI is configuration-only and states that patient identity and occupancy are not available in this workspace.
- Office Admin roster, saved-group, user and ward-setup reads use short-lived in-memory caches to reduce repeated RPC requests.
- The resident morning on-duty board groups sign-ins into OPD and IPD sections, displays resident photos with names/roles in a compact two-column layout, and collapses to one column on very narrow screens.
- Added a compact quick-action strip above the existing bottom navigation without replacing the primary navigation.

## 2026-11-17

### Fixed

- Intern role detection remains authoritative for the active session when the reduced intern read-state omits the full resident profile. This keeps interns in the reduced intern workspace instead of falling back to the standard patient shell.
- Intern navigation is pinned to the bottom of the screen and keeps all three navigation labels visible on phone layouts.

## 2026-11-16

### Changed

- Client version stays `R2.0.0`. Service worker cache is `ward-sync-pwa-r2.0.0-2`. On a consultant Home, the bed distribution card, the duty status card, and Today's schedule are not shown. The You need to know card keeps its patient lines and drops the action buttons. Resident, admin, and intern Home are unchanged.

## 2026-11-15

### Fixed

- Client version stays `R2.0.0`. Service worker cache `ward-sync-pwa-r2.0.0-1` so installed phones pick up this layout pass. The bottom bar stays at the bottom of the screen on every phone and tablet-portrait page, including short ones, and the last card can scroll clear of it. In the day theme the bell is a light circle with a dark icon and the red count stays visible. The greeting is 18px so "Good evening, Dr Touhid" fits beside a photo and a badge at 360px and wider.

### Changed

- Client version `R2.0.0` (service worker cache `ward-sync-pwa-r2.0.0`). Home is the dark dashboard: greeting with the sync line under the name, ward title, bed distribution, where/today overview, duty status, clinical flags, schedule, and on-duty team. At 469px the column is 400px and centred. Phones under 432px keep 16px side margins. The phone Home overview is compact: section gaps are 10px and the ward tiles are 58px. Tablet portrait puts the cards under the hero in two columns. Tablet landscape fills the screen. The bottom bar is a 64px icon row traced from the mockup. A wide landscape screen uses a sidebar of the existing pages. Day, night, accent, and density preferences still drive the colours. No clinical, auth, BDFT, or notification behaviour changed.

### Fixed

- Client version `R1.9.1` (service worker cache `ward-sync-pwa-r1.9.1`). A notification opens the page stored on it. A tap while the app is open is delivered to that window. A cold start keeps the same destination until sign-in and the ward list are ready. A missing record shows a short message and opens a safe page. The same notification id does not navigate twice in a row.

### Changed

- Database only, `R1.9.3`. `migrations/r19_3_weekly_cleanup.sql` was applied to Supabase on 2026-11-15. `ward_weekly_cleanup` runs every Sunday at 03:30 IST. It deletes scheduler run-log rows older than 7 days and notification events older than 30 days. Deliveries cascade. Held notifications are kept. The first run removed 18,927 scheduler log rows, 2 notification events, and 30 deliveries.
- Database only, `R1.9.0.1`. `migrations/r19_0_1_ect_dedupe_enforce.sql` was applied to Supabase. One accidental duplicate ECT session was removed (same patient, 14 Nov 2026, session 2 saved 36 seconds after session 1, no clinical data), that plan's `sessions_done` was set from 2 to 1, and unique index `ect_sessions_one_per_patient_ist_day` was created on `public.ect_sessions` (`patient_id`, `((session_at at time zone 'Asia/Kolkata')::date)`). This completes the Module 7 rule that the R1.9.0 migration had skipped.

### Added

- Keep-alive and storage alerts, not applied. `migrations/r19_2_keepalive_storage.sql` adds `ward_ping` and a monthly `ward_storage_check` (warn above 350 MB, urgent above 450 MB). A warn or urgent level inserts one `archive` / `admins` notification for that level each IST month and marks it ready to send. `.github/workflows/keepalive.yml` calls `ward_ping` every two days. Nothing here is applied to Supabase.
- Client version `R1.9.0` (service worker cache `ward-sync-pwa-r1.9.0`). Home shows today's or tomorrow's BDFT (IST). A distribution from yesterday or earlier leaves Home and Mine empty. Recent discharges are grouped by date. Residents see on-duty PGTs as a four-column photo grid. More has an All PGTs directory. One ECT session can be recorded per patient per day. Discharge can be reviewed and saved as a draft before confirm, with primary, secondary and tertiary diagnoses. DOR and DAMA certificates leave a line for the attendant's signature. A missing MSE or investigation is a reminder with Continue anyway, and no reason is required. Lithium and Clozapine side effects can be recorded for the bed owner. `migrations/r19_0_monitoring_directory_ect.sql` is not applied.

## 2026-11-10

### Added

- `WARD_SYNC_ARCHITECTURE.md` at the repository root. It describes Ward Sync as of `381a4c4` (2026-11-09): the static PWA, Supabase RPCs and RLS, the inlined BDFT v7.0 client (roster sync, local generation, finalise via `ward_bdft_save_distribution`, home card, persistence, `dispatch-bdft`, no JSONBin), ECT session completion through `ward_record_ect_session`, notifications, and the monthly Drive archive path. Edge functions `dispatch-notification` and `monthly-archive` are named as callers whose source is not in this tree.
- MSE insight Grade V (`g5`). Grades I–IV stay the stored keys `g1`–`g4`. Summary, patient MSE, and discharge certificate / PDF text take the label from the same option list.
- My profile page for the signed-in resident or admin. `migrations/r18_2_update_my_profile.sql` adds `ward_update_my_profile` (own username and display name only). Not applied.

### Changed

- Client version `R1.8.1` (`APP_VERSION` and service worker cache `ward-sync-pwa-r1.8.1`).
- Client version `R1.8.2`. More tiles are a smaller 3-column grid (names wrap to two lines; icon and name size unchanged). Admins open BDFT from the BDFT settings tile with the bed icon. The generation terminal has no Settings button. Resident Home shows a photo and two-line greeting, with the bell above the sync chip, and the unit name in place of Today. BDFT bed picking is grouped by section.
- Resident Home header is one row: avatar, left-aligned greeting and name, bell above the sync chip on the right.
- Client version `R1.8.3`. Admins see the same Home header and unit-name title as residents.
- Client version `R1.8.4`. The avatar header is 10% shorter, the sync chip sits above the bell, and admins and residents see that header on every page. The chip keeps a fixed width so a sync update does not move the avatar, name, or bell.
- Patients Mine for a resident is the beds currently assigned to them on the BDFT distribution, the same list as the Home beds card. Beds redistributed to them are included. Owned beds given to someone else are not. With no current assignment, the Home card stays blank and Mine shows no patients.
- Client version `R1.8.5`. Admins and residents can set, crop, and remove their own profile photo from My profile. The 256×256 JPEG replaces the single `ward_resident_photos` row (`migrations/r18_5_profile_photo.sql`, not applied) and the single `ws_my_photo_<id>` key. It is shown on My profile and in the header. Clear deletes that row. No photo history and no Storage.
- Residents no longer have a BDFT tile on More. That slot is My profile (username, display name, own phone, BDFT short name, owned beds, photo placeholder). Edit is self-only. The My phone tile is removed. If `ward_update_my_profile` is missing, phone and BDFT still save.
- Evening-duty residents see a Make BDFT card at the top of Home. It opens the existing generation terminal. Admins keep the BDFT tile and gain a BDFT settings tile that opens setup directly.
- BDFT distribution chips use the accent for owned beds and a separate colour for redistributed beds. The home card button is See BDFT.

### Fixed

- Client version `R1.8.6`. The header sync dot stays an 8×8 circle. The pill sizes to its label and stays right-aligned in a 118px column, so the bell and greeting do not move. Text ellipsizes only past that max. Service worker cache `ward-sync-pwa-r1.8.6`.
- Consultants see the Home Opinion count chip. It uses the same `opinionCount()` chip as residents and opens the patients list filtered to admission reason Opinion. That list stays view-only for consultants.
