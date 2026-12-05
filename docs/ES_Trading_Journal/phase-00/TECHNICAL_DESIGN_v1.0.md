# ES Trading Journal — Technical Design v1.0

| Field | Value |
|-------|-------|
| Status | Proposed for owner approval |
| Phase | 00 — Product Specification and Technical Design |
| Baseline HEAD | `8c0ec984651f46f12be7c8ac593e4c83089ac95b` |
| Product source | `ES_Trading_Journal_Developer_Handoff_FA.md` |
| Visual source | `references/ES_Trading_Journal_Blueprint_v0.2_Bilingual_Theme.html` |
| Scope | Local-first Windows desktop journal; no trading control; no NinjaTrader/Rithmic |

## 1. Architecture principles

1. **Local-first.** Core journaling works with no network, cloud account, or remote service.
2. **One-way boundaries.** UI calls application services; only the data layer touches SQLite
   and the file store. Domain code imports neither Electron nor React.
3. **Tested financial core.** P/L, risk, R, drawdown, adherence, and coverage live in a pure
   domain layer with exact decimal arithmetic and property tests.
4. **Source-neutral.** Manual, CSV, and future MT5/RiskPilot records enter through adapters
   that produce canonical domain records with provenance.
5. **Market separation.** ES Futures and index CFDs are separate instruments and datasets;
   no code path merges them silently.
6. **Reversible data.** Versioned migrations, soft deletes, audit history, and validated
   backups. No destructive migration without a backup and restore test.
7. **No trading control.** The application never sends orders, modifies stops, or changes
   EA settings. The future integration is read-only.

## 2. Component and dependency diagram

```mermaid
flowchart LR
  subgraph Renderer["Renderer (React + TypeScript)"]
    UI["Screens and components"]
    I18N["i18n and formatters"]
    THEME["Theme and accessibility"]
  end
  subgraph Bridge["Preload boundary"]
    API["Typed contextBridge API"]
    IPC["Allow-listed IPC channels"]
  end
  subgraph Main["Electron main process"]
    APP["Application services / use cases"]
    DOM["Domain layer: entities, invariants, metrics"]
    REPO["Repositories"]
    FILES["Managed file store"]
    MIG["Migration runner"]
    BACKUP["Backup and restore"]
    IMP["Source adapters: manual, CSV, future MT5"]
  end
  subgraph Storage["Local storage"]
    DB[("SQLite journal.db")]
    FS[("Evidence files")]
    BK[("Backup archives")]
  end
  UI --> API --> IPC --> APP
  I18N --> UI
  THEME --> UI
  APP --> DOM
  APP --> REPO
  APP --> FILES
  APP --> BACKUP
  APP --> IMP
  REPO --> DB
  MIG --> DB
  FILES --> FS
  BACKUP --> DB
  BACKUP --> FS
  BACKUP --> BK
  IMP --> DOM
  IMP --> REPO
```

Dependency rule: `renderer -> preload -> main/application -> domain` and
`main/data -> domain`; domain imports only standard TypeScript utilities and the approved
`decimal.js` primitive. No renderer module imports `better-sqlite3`, Node `fs`, or Electron
main modules.

## 3. Technology decision record (ADR-001)

**Decision.** Electron 33+ with React 18+, TypeScript, Vite, `better-sqlite3`, Kysely as a typed SQL query
builder, a small checksummed SQL migration runner over `better-sqlite3` (not ORM-generated migrations), Zod
for boundary validation, `decimal.js` for exact decimal operations, Vitest for unit/integration tests,
Playwright for Electron E2E, and `electron-builder` for a Windows NSIS installer. Owner approval: OD-01.

**Context.** The prototype is a dark, bilingual, information-dense web UI. The app needs
local SQLite, managed image files, fast offline startup, reliable RTL rendering, and a
maintainable build for a single Windows owner. The handoff allows Tauri or Electron only
after a feasibility assessment.

**Options considered.**

| Criterion | Electron + React | Tauri 2 + React |
|-----------|------------------|-----------------|
| RTL/web UI fidelity | Strong | Strong |
| Language/tooling | One language (TypeScript) | Rust + TypeScript split |
| SQLite and packaging | Mature | Maturing; WebView2 dependency |
| Installer size and memory | Large / higher | Small / lower |
| Security model | Explicit hardening required | Strong capability model |

**Why Electron.** One language across renderer, services, domain, and tests; bundled
Chromium for consistent Persian/RTL rendering; mature SQLite and installer tooling. Costs
(installer size, memory, attack surface) are mitigated by `contextIsolation`, `sandbox`, no
`nodeIntegration`, strict CSP, allow-listed preload, and no remote content. WPF/WinUI and
PySide6 were rejected for prototype-rebuild cost and weaker RTL packaging respectively.

**Consequences.** Larger installer than Tauri; Electron security upgrades must be tracked.
The framework-free domain layer survives a future shell change.

## 4. Proposed repository structure

```text
apps/es-trading-journal/
  package.json
  tsconfig.json
  vite.config.ts
  electron-builder.yml
  electron/
    main.ts
    preload.ts
    ipc/
      channels.ts
      handlers.ts
  src/
    app/
      App.tsx
      routes.tsx
      providers/
    features/
      dashboard/
      preparation/
      journal/
      evidence/
      psychology/
      analytics/
      integration/
      settings/
    components/
    i18n/
      en/
      fa/
      formatters.ts
    styles/
      tokens.css
      themes.css
      rtl.css
  domain/
    entities/
    value-objects/
    services/
    metrics/
    validation/
  data/
    db/
      connection.ts
      transaction.ts
    migrations/
      0001_initial.up.sql
    repositories/
    files/
      evidence-store.ts
    backup/
  shared/
    contracts/
    types/
    constants.ts
  tests/
    unit/
    integration/
    e2e/
    fixtures/
  scripts/
    migrate.ts
    verify-backup.ts
```

The existing `riskpilot-core` package, tests, docs, and media stay untouched. The journal is
an isolated application under `apps/es-trading-journal/`.

## 5. Layer responsibilities

| Layer | Owns | Must not own |
|-------|------|--------------|
| Renderer | Layout, forms, i18n, theme, accessibility, view state | SQL, file paths, financial formulas |
| Preload | Typed, allow-listed API surface | Business logic or raw Node access |
| Application | Use cases, transaction boundaries, authorization of local actions | UI rendering or SQL strings |
| Domain | Entities, invariants, P/L, R, drawdown, adherence, coverage | Electron, React, filesystem, clock side effects |
| Data | Repositories, migrations, SQLite, file store, backup | Trading rules or presentation text |
| Integration | Adapter translation, provenance, idempotency, reconciliation | Outbound trade commands |

## 6. Domain service boundaries

- `TradeService`: create setup/position, add entry/exit legs, close position, recalculate
  aggregates, enforce quantity and status invariants.
- `ReviewService`: execution review, psychology review, quality/outcome classification.
- `PreparationService`: trading-day upsert, plan fields, checklist.
- `EvidenceService`: validate, store, hash, link, soft-delete, purge.
- `AnalyticsService`: metric queries over filtered closed positions; N and coverage.
- `CatalogService`: accounts, instruments, instrument specs, sessions, setup types, custom
  fields.
- `BackupService`: snapshot, manifest, verify, restore, pre-restore safety copy.
- `ImportService`: CSV/JSON import and future event ingestion; deduplication and raw-event
  provenance.

Invariants enforced in the domain and database: no negative remaining quantity; closed
status requires full quantity; costs are not double counted; external IDs are unique per
source; tri-state fields preserve unknown; soft-deleted rows are excluded; cross-currency
aggregation is blocked; CFD records cannot carry CME order-flow evidence.

## 7. Persistence and migrations

- SQLite in WAL mode with `PRAGMA foreign_keys = ON`, `synchronous = FULL`, and a busy
  timeout. One writer process; the Electron main process owns the connection.
- The proposed schema is `schema/0001_initial_part1.proposed.sql` and `schema/0001_initial_part2.proposed.sql`. It becomes
  `data/migrations/0001_initial.up.sql` in Phase 1 after owner approval.
- `schema_migrations(version, name, checksum, applied_at_utc, app_version)` records applied files;
  `PRAGMA user_version` mirrors the latest version for diagnostics.
- Each migration runs in a transaction. The runner refuses a checksum mismatch, a missing
  migration, or a downgrade. Production is forward-only; development may use a down script.
- Before any migration that changes or removes data, the app creates a verified backup and
  records it in `app_meta`. A failed migration leaves the database unchanged.
- No destructive migration is shipped without a tested restore path. Existing data is never
  silently overwritten.
- `app_meta` stores `app_version`, `db_schema_version`, `export_version`, and
  `ea_adapter_version` separately. `schema_migrations` is the source of truth for DB state.

## 8. Managed file storage

- Default root: `%LOCALAPPDATA%\ES-Trading-Journal\`.
- Database: `journal.db`; evidence: `evidence/YYYY/MM/<position_uuid>/<evidence_uuid>.<ext>`;
  backups: user-selected folder; logs: `logs/`.
- Only relative paths are stored in SQLite. The file store canonicalizes the resolved path
  and rejects traversal, symlinks, and paths outside the evidence root.
- Writes are atomic: temp file in the same directory, flush, then rename. A SHA-256 hash is
  computed on write and verified on read when present.
- Validate MIME by magic bytes, enforce a configurable size limit (default 25 MB), and allow
  PNG/JPEG/WebP in MVP. Original filenames are metadata, never path components.
- Deleting a trade soft-deletes metadata; it does not delete files. A separate confirmed
  purge removes orphaned files and writes an audit entry.

## 9. Source adapter boundary

| Adapter | Status | Input | Canonical output |
|---------|--------|-------|------------------|
| Manual | MVP-1 | User forms | Setup, position, executions, reviews, context |
| CSV import | MVP-2 | Versioned CSV with header mapping | Positions/executions with `source = csv_import` |
| MT5 / RiskPilot | Future Phase 4 (owner Phase 7) | Read-only events, verified at that gate | Positions/executions/deals with external IDs and raw event links |
| NinjaTrader / Rithmic | Not authorized | None | None |

Every adapter implements the same narrow interface: validate input, resolve account and
instrument mapping, produce canonical records, attach provenance, and report
duplicate/unmapped/error outcomes. Adapters never call trading APIs and never mutate EA
state. The future MT5 adapter is read-only and independently disableable. No NinjaTrader
adapter, dependency, research, or placeholder class is created in current phases.

Import event lifecycle is specified in `PRD_v1.0.md` §9.3 and mirrors
`ea_event_processing.status`.

## 10. Future read-only RiskPilot/MT5 contract

The envelope below is illustrative. It must be verified against the then-current MQL5 source
and MT5 history model at that gate (Phase 4 here; owner Phase 7). Field names and semantics in the handoff are not a claim
that the current EA emits them.

```json
{
  "schema_version": "1.0",
  "event_id": "uuid-generated-at-source",
  "event_type": "position.closed",
  "source": "MetaTrader5",
  "ea_name": "RiskPilot",
  "ea_version": "2.x",
  "account": {"broker": "BrokerName", "server": "DemoServer", "account_alias": "My-Demo"},
  "instrument": {"symbol": "US500.i", "asset_class": "index_cfd", "currency": "USD"},
  "position": {"position_id": "ext-pos", "deal_id": "ext-deal", "side": "BUY",
               "volume": 0.10, "entry_price": 6000.0, "exit_price": 6008.0,
               "sl": 5995.0, "tp": 6010.0, "realized_pnl": 8.00,
               "commission": 0.0, "swap": 0.0},
  "occurred_at": "2026-12-05T08:30:00Z",
  "idempotency_key": "broker-server-account-deal-id"
}
```

Event types to verify: `order.created`, `order.updated`, `order.cancelled`,
`deal.executed`, `position.opened`, `position.modified`, `position.partial_closed`,
`position.closed`, optional `account.snapshot`, and only well-defined non-sensitive
`risk.state.changed`. Requirements: unique event ID, schema version, event time, source,
account alias, idempotency key, raw payload preservation, duplicate/replay rejection,
out-of-order handling, and a health state. Transport is not implemented; the handoff
recommends a JSONL file outbox first and a loopback HTTP endpoint second. Loopback only,
random rotatable token, schema/size/range validation, rate limiting, and no credentials in
logs or exports.

## 11. Security and privacy design

| Threat | Impact | Control |
|--------|--------|---------|
| Local unauthorized user | Read or alter journal | Windows account isolation, per-user data directory, optional app lock later |
| Malicious import file | Code execution, data corruption | Schema validation, size limits, no code evaluation, transactional import |
| Path traversal or symlink | Read/write outside evidence root | Canonical path checks, no user absolute paths, reject symlinks |
| Renderer compromise | Local file/SQL access | `contextIsolation`, `sandbox`, no `nodeIntegration`, strict CSP, allow-listed IPC |
| SQL injection | Data loss or disclosure | Parameterized queries, no string-built SQL, typed repositories |
| Stored XSS in notes | Renderer compromise | Escape by default, no raw HTML rendering, CSP |
| Secret leakage | Credential exposure | Never store broker/API passwords; DPAPI for local integration token later; redact logs/exports |
| EA bridge abuse | Spoofed events, replay | Loopback binding, token/HMAC, timestamp window, idempotency, rate limit |
| Supply chain | Malicious dependency | Lockfile, pinned Electron, audit, code signing, review |
| Data loss | Lost journal | WAL, transactions, backup/restore tests, pre-migration backup |
| Privacy | Personal trading data leaves device | No telemetry by default; local exports only; warn before sharing |

No telemetry, analytics SDK, remote font, or cloud API is required for core operation. Logs
avoid identifiers and secrets; exports warn that they contain personal trading data.

## 12. Localization and theme implementation

- `i18next` with typed `en` and `fa` resources; no hard-coded user-facing strings in
  components. Missing keys fail the build or show a visible diagnostic in development.
- `document.documentElement.lang` and `dir` switch at the root. CSS uses logical properties
  (`margin-inline`, `padding-inline`, `border-inline`) and mirrored icons where directional.
- `Intl.NumberFormat` and `Intl.DateTimeFormat` use the selected locale and timezone.
  Prices, IDs, timestamps, quantities, hashes, and code blocks are wrapped in LTR containers
  with tabular Latin digits.
- Persian font: bundle Vazirmatn (or an approved licensed alternative) with Tahoma/Segoe UI
  fallback. English: Segoe UI/Inter fallback. No remote font request.
- Themes are CSS custom properties under `data-theme="light|dark"`. `system` resolves through
  `prefers-color-scheme` and a live listener. A pre-render script applies the saved theme to
  avoid a flash. Theme and language are stored in SQLite, not `localStorage`.
- Accessibility: semantic landmarks, labelled controls, focus-visible rings, 4.5:1 text
  contrast, 3:1 non-text contrast, reduced-motion support, keyboard shortcuts, and screen
  reader announcements for save/error states. Test with axe and keyboard-only flows.

## 13. Test strategy

| Level | Scope | Tools | Examples |
|-------|-------|-------|----------|
| Unit | Domain metrics, invariants, formatters, validation | Vitest, fast-check | Partial exits sum to position P/L; no double counting; undefined PF; R coverage |
| Integration | Repositories, migrations, transactions, file store, backup | Vitest + temp SQLite | Fresh migration; FK enforcement; rollback; path traversal rejection; restore validation |
| Contract | Zod schemas, IPC payloads, import/export | Vitest | Invalid payload rejected; export round-trip preserves provenance |
| E2E | Real Electron app | Playwright | Create setup with two entries and two exits; restart persists; language/theme; backup/restore |
| Accessibility | Keyboard and axe checks | Playwright + axe | All primary flows keyboard operable; no critical violations |
| Performance | Startup, large dataset, evidence thumbnails | Scripted benchmarks | 10k positions dashboard under agreed budget; no blocking UI |
| Migration | Fixture upgrade and rollback safety | Vitest + fixture DBs | Upgrade preserves rows; checksum mismatch refuses; backup before change |

Test data is synthetic. Tests use aliases, not real account identifiers, screenshots, or
credentials. Property tests cover: sum of execution legs equals position gross P/L; remaining
quantity never negative; closed status implies full quantity; tri-state survives round-trip;
ES/CFD aggregation is blocked. CI runs lint, typecheck, unit, integration, build, and E2E on
a Windows runner; the existing Python `riskpilot-core` tests remain independent.

## 14. Build, packaging, and release

- `electron-builder` produces an NSIS `.exe` installer for Windows x64, with an optional
  portable build. MSI is possible with WiX if the owner requires it.
- App ID, product name, version, icon, and publisher metadata are defined once. Code signing
  is recommended for release but is not required for local development.
- Auto-update is disabled by default because the app is local-first and private. A future
  update path requires a signed manifest and owner approval.
- Uninstall must not delete the journal database or evidence without explicit confirmation.
  Upgrade preserves data and runs migrations with a pre-migration backup.
- Release artifacts: installer, checksums, install/upgrade/uninstall notes, test report,
  backup/restore validation, and known issues. Phase 00 produces none of these.

## 15. Backup and restore approach

1. Create a consistent SQLite snapshot with the backup API or `VACUUM INTO`.
2. Write a manifest: app version, schema version, export version, timestamp, DB hash, and
   every evidence relative path with size and SHA-256.
3. Package the snapshot, manifest, and evidence files; compute the archive hash.
4. Verify by opening the snapshot read-only, running `PRAGMA integrity_check`, checking
   schema version and manifest hashes.
5. Restore only after validation; create a pre-restore backup of current data; restore to a
   staging directory, verify, then swap atomically.
6. Report missing files, hash mismatches, and version incompatibility; never overwrite
   silently. Test restore on a clean installation each release.

## 16. Delivery map and prerequisites

| Phase | Technical scope | Prerequisite |
|-------|-----------------|--------------|
| 00 | This package | Owner approval |
| 1 | Electron shell, SQLite, migrations, manual journal, dashboard, export, backup | OD-01 and schema approval |
| 2 | Evidence store, full analytics, filters, catalogues, custom fields | Phase 1 accepted |
| 3 | MAE/MFE only with verified price path | OD-14 resolved |
| 4 | Read-only MT5/RiskPilot ingestion and reconciliation | Contract verified against MQL5 source (owner Phase 7) |
| 5 | Installer, upgrade/uninstall, release validation | Phase 4 or deferred integration |
| Future | NinjaTrader/Rithmic adapter | Separate owner authorization |

## 17. Risks and mitigations

| Risk | Mitigation |
|------|------------|
| Electron installer size and memory | Accept for MVP; measure; Tauri fallback if a hard limit appears |
| SQLite single-writer contention | One main-process connection, short transactions, busy timeout |
| Migration data loss | Backup, transaction, fixture tests, restore drill |
| RTL layout regressions | Logical CSS, pseudo-localization, RTL visual tests |
| Chart direction confusion in RTL | Keep time axis LTR; localize labels and tooltips |
| Future contract drift | Verify against MQL5 source at the integration gate (owner Phase 7); keep raw events and versioned adapters |
| Scope creep toward trading control | Read-only boundary, explicit exclusions, review checklist |
| Owner rules incomplete | Store plans without enforcement; open decision register |

Traceability is in `TRACEABILITY_MATRIX_v1.0.md`; the data contract is in
`DATA_DICTIONARY_v1.0.md` and `schema/`; the metric contract is in `ANALYTICS_SPEC_v1.0.md`.
