# Phase 1 UI Review Package

## How to reproduce

```console
npm run screenshots
```

The script builds the app, starts `vite preview` on `127.0.0.1:4173`, and writes the
screenshots to `docs/phase-01/ui-review/`. The browser preview uses the in-memory
preview bridge only; it does not write to `localStorage` or SQLite.

- Viewport: 1480 × 980.
- Screens: Dashboard and Settings.
- Locales: English LTR and Persian RTL.
- Themes: Light, Dark, and System (system-light and system-dark use an emulated OS
  appearance).
- Persian screenshots use the Jalali calendar and the Tehran-style date display while
  the stored timezone remains `UTC` in the preview fixture.
- These are visual-review captures through the in-memory preview bridge. Production
  SQLite persistence is verified separately by the packaged headless launch.
- System captures emulate the OS appearance. The responsive top-navigation layout at
  `1100 px` and below is verified separately by the viewport check, not shown in this
  1480 px matrix.

## Screenshot matrix

| Mode               | Dashboard                                                       | Settings                                                      |
| ------------------ | --------------------------------------------------------------- | ------------------------------------------------------------- |
| English LTR, Light | ![dashboard-en-light](ui-review/dashboard-en-light.png)         | ![settings-en-light](ui-review/settings-en-light.png)         |
| English LTR, Dark  | ![dashboard-en-dark](ui-review/dashboard-en-dark.png)           | ![settings-en-dark](ui-review/settings-en-dark.png)           |
| Persian RTL, Light | ![dashboard-fa-rtl-light](ui-review/dashboard-fa-rtl-light.png) | ![settings-fa-rtl-light](ui-review/settings-fa-rtl-light.png) |
| Persian RTL, Dark  | ![dashboard-fa-rtl-dark](ui-review/dashboard-fa-rtl-dark.png)   | ![settings-fa-rtl-dark](ui-review/settings-fa-rtl-dark.png)   |
| System, OS Light   | ![dashboard-system-light](ui-review/dashboard-system-light.png) | ![settings-system-light](ui-review/settings-system-light.png) |
| System, OS Dark    | ![dashboard-system-dark](ui-review/dashboard-system-dark.png)   | ![settings-system-dark](ui-review/settings-system-dark.png)   |

`manifest.json` records the generation timestamp, viewport, combinations, and file list.

## What to inspect

- Sidebar stays on the correct side in RTL and LTR at desktop width; at `1100 px` and
  below it becomes a four-column top navigation.
- Navigation labels, page titles, badges, empty states, and validation copy are
  translated.
- Prices, dates, IDs, runtime values, and code stay left-to-right inside Persian pages.
- Light and dark both keep table headers, disabled controls, focus rings, badges, and
  hint text legible.
- The Settings form uses real localized labels and accessible names.
- Data-management actions are visibly disabled and labelled "Not available in Phase 1".
- No demo trade, metric, or evidence record appears.
