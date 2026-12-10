# Owner-Verified Acceptance and Test Ledger

**Last updated:** 2026-12-10  
**Repository baseline observed:** main, latest commit found during this update: e711436e43b3e855ce34809c902a6a2e34d4ab38  
**Application/runtime in the supplied nine-stage report:** ES Trading Journal 0.1.0, database schema 4  
**Authority:** owner-reported acceptance statements and the owner-supplied Stage 1–9 test report.

## 0. Instructions for future AI agents — read before testing

This document is the current acceptance handoff and supersedes older statements that Windows acceptance, clean installation, or database persistence are still awaiting owner testing.

**Do not repeat the following owner-accepted tests unless the owner explicitly requests a retest or a relevant implementation change requires a narrowly scoped regression test:**

1. Native Windows application data persistence after closing and reopening the application.
2. Persistence while offline and after reconnecting online.
3. Windows Acceptance as a whole.
4. Clean uninstall/reinstall and successful relaunch of the reinstalled application.
5. The already completed Stage 1–9 test sessions described below.

Do not create a new test plan that asks the owner to repeat these checks. Do not rerun them simply because an older document or report still says NOT TESTED/BLOCKED. Read this ledger first and use its later owner confirmations to update the interpretation.

This is an evidence ledger, not authorization to modify application code, the production database, MT5, RiskPilot EA, or GitHub workflows. No source changes or CI runs are implied.

## 1. Owner-confirmed acceptance updates (2026-12-10)

### 1.1 Native database persistence — OWNER-VERIFIED PASS

The owner explicitly confirms that records added to the application remained present:
- after closing and reopening the application;
- while operating online;
- while operating offline; and
- after returning online.

This owner confirmation is consistent with the owner-executed Stage 6 report below, which records a QA-STAGE6 trade created and edited offline, followed by two application close/relaunch cycles while still offline, with the test data intact. The owner also reported normal operation after network reconnection.

**Disposition:** Native application persistence and online/offline continuity are accepted by the owner. Do not repeat the persistence, offline restart, or reconnection test as a pending acceptance task.

**Evidence classification:** OWNER-VERIFIED PASS. The supplied report does not include a database transaction trace or a hash comparison; do not upgrade this owner-confirmed result into an independently instrumented forensic verification.

### 1.2 Clean uninstall/reinstall — OWNER-VERIFIED PASS

The owner confirms that a previous application version was uninstalled and the application was installed again successfully, with no issue. The original Stage 1 owner report also records successful uninstall/reinstall followed by successful launch.

**Disposition:** Clean uninstall/reinstall acceptance is closed. Do not ask the owner to repeat uninstall/reinstall or clean-install testing.

**Scope limitation:** This confirms the clean uninstall/reinstall operation and successful relaunch. It does not, by itself, prove that user data survives uninstall. Data retention across uninstall was not separately demonstrated in the supplied Stage 5 report. The owner has nevertheless accepted Windows Acceptance and waived further Windows acceptance testing; do not reopen that gate without an explicit owner request.

### 1.3 Windows Acceptance — OWNER-ACCEPTED / CLOSED

The owner explicitly instructs that Windows Acceptance is accepted and that no further testing is required for it.

**Disposition:** Windows Acceptance is CLOSED by owner acceptance as of 2026-12-10. No additional Windows Acceptance test campaign is authorized or required.

This is an owner acceptance decision, not a claim that every optional or technical sub-check in the historical checklist was independently measured. The supplied Stage 7 report still lacks installer artifact/hash verification, a clean-profile run, an upgrade run, and complete Windows ACL evidence. These gaps are acknowledged and waived for the current acceptance decision; they must not be used to reopen the test campaign automatically.

## 2. Initial owner-reported Windows smoke test

The earlier owner report, recorded in WINDOWS_ACCEPTANCE.md §5.1 and RELEASE_GATE.md, states that:
- installation completed successfully;
- the application and main screen launched;
- English/Persian switching worked, with a small number of untranslated warnings;
- Light/Dark themes worked;
- close/relaunch worked; and
- uninstall/reinstall followed by relaunch worked.

The initial installation, language/theme smoke test, relaunch, and clean reinstall are complete. The remaining Persian warning issue is tracked separately in Issue #23:
https://github.com/hamedfallahi00120-cmyk/RiskPilot.SIT/issues/23

## 3. Supplied Stage 1–9 test report — historical results

The owner supplied the complete Stage 1–9 report on 2026-12-10. The report identifies app version 0.1.0 and schema 4, but does not pin the tested source checkout to a Git commit SHA. Results below preserve what that report actually tested; later owner confirmations in §1 supersede earlier BLOCKED/NOT TESTED statements only for the specific accepted scopes.

| Stage | Supplied report result | Recorded scope and disposition |
|---|---|---|
| 1 — Trade Management | LOCAL_HTML PASS for tested UI workflows; WINDOWS_DESKTOP BLOCKED | Preview trade creation/edit, custom Setup Type creation, partial-fill arithmetic and validation were exercised. Preview data was in-memory and disappeared on reload. Native UI interaction was blocked at that time. Edit/archive of custom Setup Types and historical-reference behavior were not tested in that build. PR #19 was previously merged for custom Setup Type edit/archive; the old report must not be treated as proof that current main lacks the change. Do not repeat the completed Stage 1 session. |
| 2 — Analytics | Report says Analytics was a Phase-2 placeholder in the tested checkout | The report describes a placeholder screen, no analytics filters/formulas, and no usable closed-trade sample. This is a historical result for an unpinned local checkout, not a current-main implementation verdict. See §4. Do not rerun the old Stage 2 session automatically. |
| 3 — Psychology | LOCAL_HTML PASS; WINDOWS_DESKTOP NOT TESTED | Preview workflow covered creation, editing, reopening within the same in-memory session, and per-trade association. Native SQLite persistence for Psychology-specific records was not independently exercised in that stage. General native database persistence is owner-verified in §1.1; do not repeat the original Stage 3 session. |
| 4 — Backup / Restore / Import / Export | BLOCKED / reported not implemented in tested build | The tested 0.1.0 Preview showed disabled data-management actions and no real backup artifact. No destructive operation was attempted. Current-main source documentation describes Phase 6 data-management functionality; the historical runtime result is not a current-main implementation verdict. See §4. Do not repeat the old Stage 4 session automatically. |
| 5 — Data preservation / uninstall / reinstall | WINDOWS_DESKTOP BLOCKED in the supplied agent report | The report correctly avoided uninstalling because real user records existed and a verified backup was not available to that agent. The owner subsequently confirmed a successful clean uninstall/reinstall and closed Windows Acceptance (§1.2–1.3). The report did not establish whether user data survived uninstall; the owner waived further testing. Do not repeat. |
| 6 — Offline operation | OWNER-EXECUTED PASS on 2026-12-10 | Owner tested LOCAL_HTML while already loaded and Windows Desktop startup/relaunch offline; created/edited QA-STAGE6 data offline; closed/relaunched twice while offline; confirmed records remained; reconnected online and confirmed normal operation. No source, GitHub, firewall, registry, or system network configuration was changed. This is OWNER-ATTESTED PASS. Do not repeat. |
| 7 — Windows Release Acceptance | Partial evidence; report verdict BLOCKED at that time | Preview renderer inspection passed for its limited scope. Installed app/version and some environment details were observed. Installer artifact/hash, clean profile, upgrade, and complete ACL checks were not verified. The owner subsequently accepted Windows Acceptance and waived further tests (§1.3). Preserve these sub-checks as unverified, but do not reopen the gate. |
| 8 — Persian localization | FAIL (minor, bounded) in LOCAL_HTML; native validation-message result unverified | Two untranslated validation strings were observed in Persian: “Price is required.” and “At least one entry fill is required.” RTL/layout inspection passed in the inspected Preview; English regression passed. Raw technical identifiers were also noted for review. Issue #23 tracks the remaining warning translations. Do not repeat the original audit; a future targeted verification is appropriate only after an actual localization fix. |
| 9 — MT5 / RiskPilot integration | Tested runtime classified at readiness level 1 — UI only | The report observed MT5 and RiskPilot EA in a demo environment, with the EA copy runtime inactive and no end-to-end event flow verified. No orders were sent or modified. The report's claim that no Journal-side receiver exists is historical and must be reconciled with current-main source, which now contains a Journal-side integration/outbox UI and bridge. The EA-side exporter and a verified end-to-end payload/handshake were not established by the supplied report. Do not repeat the old Stage 9 environment inspection. A future integration test should occur only after the EA-side emitter and agreed contract are available, and must remain demo/read-only with no order routing. |

## 4. Source/runtime version mismatch — critical interpretation rule

The supplied Stage 1–9 report identifies the tested application as version 0.1.0 / schema 4 but does not record the source commit SHA or prove that its local checkout matched the repository's current main branch.

During this documentation update, the current main source was found to differ materially from some negative implementation findings in the supplied report:
- Current main AnalyticsScreen.tsx is 825 lines and contains analytics datasets, filters, breakdowns, quality/psychology views, trace UI, and metric definitions; the report described an 18-line placeholder.
- Current main IntegrationScreen.tsx is 823 lines and uses the integration bridge, outbox path, import-run state, and import controls; the report stated that no receiver/import mechanism existed.
- The current application README describes Phase 5 analytics, Phase 6 backup/import/restore, and Phase 7 read-only MT5/RiskPilot Journal-side integration.

Therefore:
- Preserve the supplied report as a record of what the tested 0.1.0 runtime/local checkout showed.
- Do not copy its “not implemented” findings into current-main status without source/build reconciliation.
- Do not rerun the original nine-stage campaign merely to resolve the missing source SHA.
- Any future work must identify the exact source commit and installed artifact before making a new implementation claim.
- The current repository includes the Journal-side integration implementation; the RiskPilot EA-side event emitter is maintained outside this repository and was not proven end-to-end by Stage 9.

## 5. Existing merged work and known follow-up

PRs #18–#22 were previously merged. Their scope included Setup Type consistency and custom-type management, Preview persistence warnings, explicit simulation labeling for Preview data-management actions, and Psychology empty-state guidance. The previously reported test suite totals were 37 test files / 300 tests; these were reported in PR/work summaries, not independently established as GitHub Actions checks by this ledger.

Issue #23 remains the tracked Persian warning-translation follow-up. Its existence does not reopen installation, Windows Acceptance, persistence, offline, or the completed Stage 1–9 sessions.

## 6. No-repeat matrix for future agents

| Area | Current disposition | Future-agent instruction |
|---|---|---|
| Initial install and first launch | OWNER-VERIFIED PASS | Do not repeat. |
| English/Persian and Light/Dark smoke test | OWNER-VERIFIED PASS with minor localization issue | Do not repeat broadly; only targeted verification after Issue #23 fix. |
| Close/relaunch | OWNER-VERIFIED PASS | Do not repeat. |
| Clean uninstall/reinstall and relaunch | OWNER-VERIFIED PASS | Do not repeat. |
| Native DB persistence after restart | OWNER-VERIFIED PASS | Do not repeat. |
| Offline operation and offline restart persistence | OWNER-ATTESTED PASS | Do not repeat. |
| Online reconnection after offline test | OWNER-ATTESTED PASS | Do not repeat. |
| Windows Acceptance | OWNER-ACCEPTED / CLOSED | No further Windows Acceptance tests. |
| Stage 1–9 original test sessions | COMPLETED; see §3 | Do not rerun as a campaign. Respect the individual NOT TESTED/BLOCKED limits and the source/runtime mismatch in §4. |
| Persian warning translation | OPEN — Issue #23 | Only a narrow post-fix check if the implementation changes. |
| RiskPilot EA end-to-end ingestion | NOT ACCEPTED / NOT IMPLEMENTED END-TO-END | Future work only after EA exporter and contract are ready; do not repeat Stage 9's old environment scan. |

## 7. CI / workflow instruction for this documentation change

This change is documentation-only. The owner explicitly requested that no workflow or CI tests be run for this PR. The documentation commit is intended to use GitHub's [skip ci] commit-message convention. Do not add, enable, or modify workflows as part of this change. No test-suite result should be claimed for this documentation-only PR.

This instruction applies to this documentation update only. It does not globally disable or waive CI for future code changes.

## 8. Acceptance decision

- **Native database persistence:** OWNER-VERIFIED PASS.
- **Offline operation:** OWNER-ATTESTED PASS.
- **Clean uninstall/reinstall:** OWNER-VERIFIED PASS.
- **Windows Acceptance:** OWNER-ACCEPTED / CLOSED; further testing waived by the owner.
- **Original Stage 1–9 campaign:** completed and recorded; do not repeat.
- **Persian warning translations:** tracked by Issue #23.
- **RiskPilot EA end-to-end integration:** not yet accepted; requires the EA-side emitter and a verified event contract.

This ledger does not declare every product feature production-ready. It records completed owner acceptance, the historical test evidence, the remaining implementation boundaries, and the explicit instruction not to repeat completed tests.
