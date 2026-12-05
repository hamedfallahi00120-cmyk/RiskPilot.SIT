# Phase 2 — UI Review Package

## What was captured

`npm run screenshots` builds the app, serves the Vite preview, seeds the in-memory demo
dataset, and captures six states in three language/direction modes and two themes:

- Dashboard
- Journal with demo data
- Journal empty state
- Trade detail
- Trade form
- Settings and catalogue

Modes: English LTR, Persian RTL, and system language. Themes: light and dark.

Files are named `<state>-<mode>-<theme>.png`, for example
`journal-demo-fa-rtl-dark.png`. The capture manifest is
`docs/phase-02/ui-review/manifest.json`.

## Visual checks performed

- Persian layout is RTL; sidebar, tables, forms, and dialog actions mirror correctly.
- English layout remains LTR; technical values and external IDs stay LTR in both modes.
- Light and dark themes use the Phase 1 tokens; no hard-coded phase-specific colors were
  introduced.
- The journal table shows position status, open/closed quantity, risk, net P/L, R,
  execution score, and rule adherence without mixing process quality with profit.
- Unknown net P/L and unknown R display as “Not available”, not as zero.
- The demo banner is visible when demo rows are hidden and when they are shown. Demo rows
  carry a visible badge.
- The trade detail shows aggregate results, executions, context tri-state badges, and
  review fields.
- The trade form separates basic fields, entry/exit fills, costs, context, and review.
  Entry is the only required fill; exits can remain empty for an open position.

## Reproduce

```console
npm run screenshots
```

The command writes to `docs/phase-02/ui-review/`. It uses the in-memory preview bridge;
the production SQLite path is covered by `tests/integration/trade-service.test.ts` and
`tests/integration/database.test.ts`.

For manual interaction:

```console
npm run build
npm run preview
```

Then open the journal, create a trade, open its detail, edit it, archive it, and exercise
the demo seed/remove controls in Settings & Data.

## Notes and limitations

- The preview bridge is in-memory. Refreshing the preview page resets preview trades.
- The browser preview does not exercise Electron IPC or `better-sqlite3`.
- Native Windows rendering and the installer are owner acceptance steps.
