# Phase 8 release notes

## Release identity

| Item                | Value                          |
| ------------------- | ------------------------------ |
| Product             | ES Trading Journal             |
| Application version | `0.1.0`                        |
| Database schema     | `5`                            |
| Backup format       | `1.0`                          |
| Metric definitions  | Phase 5 catalogue, unchanged   |
| EA adapter version  | Phase 7 contract, unchanged    |
| Release type        | Release candidate for owner QA |

The version is intentionally unchanged in Phase 8. Phase 8 hardens the existing product and
does not change trading semantics. The owner may tag `v0.1.0` after the Windows acceptance
run.

## What changed in Phase 8

### Security

- Every Electron IPC handler now validates that the caller is the app's own main frame.
- The packaged app ignores `VITE_DEV_SERVER_URL`; a dev server can only be used by an
  unpackaged build.
- Added a response-header CSP and tightened the renderer: sandbox, context isolation, no
  Node integration, no webview, no window opens, no external navigation, no DevTools in
  packaged builds, and all permission requests denied.
- Main process sets `umask(0o077)`. Data root is `0700`; database, WAL, evidence, logs, and
  exports are `0600`.
- SQLite `secure_delete` is enabled.
- Main-process startup, restore, and integration errors are redacted before logging.
- JSON, CSV, and backup export are blocked when a record contains a credential-like field
  or free-text value.

### Verification

- Added release QA renderer matrix: English/Persian × Light/Dark/System × all screens.
- Added error, chart, and long-label render coverage, plus dialog focus, Tab trap, Escape,
  and focus-restore coverage.
- Added schema 4→5 migration coverage with real records and referential-integrity checks.
- Added POSIX permission coverage.
- Added static security invariants for IPC, CSP, sandbox, network listeners, and dynamic code.
- Added a 2,000-trade plus 100-evidence-file performance benchmark and machine-readable
  results.

### Documentation

- Release QA report, security review, performance report, user guide, packaging guide, and
  deferred-work list under `docs/phase-08/`.

## What did not change

- No new trading rule, entry/exit rule, daily loss limit, trade cap, sizing rule, or setup
  criterion.
- No change to Phase 0 metric definitions or Phase 5 golden fixtures.
- No change to the Phase 7 MT5 event contract or reconciliation semantics.
- No database migration. Schema stays at 5.
- No NinjaTrader or Rithmic integration.
- No order routing, live trading control, or network listener.

## Versioning policy

- **Application**: Semantic Versioning. Patch releases fix defects, minor releases add
  backward-compatible features, major releases may change data or workflow contracts.
- **Database schema**: monotonically increasing integer. Migrations are additive and
  forward-only. A backup with a newer schema is rejected until the app is updated.
- **Backup format**: `MAJOR.MINOR`. The current app accepts major `1`; a major `2` archive
  requires a newer app. Minor changes are additive and readable by the same major.
- **Metric definitions**: versioned separately. Changing a metric definition requires a new
  metric version and a release note; historical values must not be silently reinterpreted.
- **EA adapter / event contract**: versioned separately. A breaking event change requires a
  new adapter version and a migration or dual-read window.
- **Downgrade**: not supported. Restore an older backup into the newer app; do not open a
  newer database with an older app.

## Migration compatibility matrix

| Installed schema | Backup schema 1–4                  | Backup schema 5 | Backup schema 6+ |
| ---------------- | ---------------------------------- | --------------- | ---------------- |
| 5                | Compatible; migrates after restore | Compatible      | Rejected         |
| 4 or older       | Update the app first               | Update the app  | Update the app   |

Backup format matrix:

| Backup format | Installed app | Result                          |
| ------------- | ------------- | ------------------------------- |
| `1.x`         | 0.1.0         | Accepted                        |
| `2.x`         | 0.1.0         | Rejected (`FORMAT_UNSUPPORTED`) |
| Malformed     | 0.1.0         | Rejected before any write       |

Schema migration path for a clean install: `0001 → 0002 → 0003 → 0004 → 0005`.

## Known limitations

- A Windows x64 NSIS installer was cross-built in the Linux workspace from the
  `better-sqlite3` 13.2 Node-API prebuild. It was not launched on Windows; install, first
  launch, update, and uninstall remain owner/CI gates. The recommended release build is
  `npm run dist` on Windows x64.
- Windows file ACL behavior and installer/uninstaller behavior are not verified here.
- Live MT5 terminal and EA payloads are not verified; the EA-side emitter is blocked on the
  owner's MQL5 source.
- Disk-full and abrupt-power-loss behavior is implemented defensively but not fault-injected.
- No code signing; Windows SmartScreen may warn.
- No encryption at rest; rely on OS full-disk encryption and account separation.
- `style-src 'unsafe-inline'` remains for current inline styling.
- Evidence-heavy performance and multi-hour soak testing are not measured.
- NinjaTrader and Rithmic are not implemented.

## Upgrade instructions

1. Create a backup in **Data Management**.
2. Close the app.
3. Install the new package over the existing installation.
4. Start the app. Additive migrations run automatically.
5. Verify the schema version in **Settings & Data → Versions**.
6. Open a trade, run analytics, and restore a test backup before recording live trades.

## Rollback instructions

Application rollback is not supported after a schema migration. Restore the pre-upgrade
backup with the matching or newer app. Do not copy an old `journal.db` over a newer one
while the app is running.
