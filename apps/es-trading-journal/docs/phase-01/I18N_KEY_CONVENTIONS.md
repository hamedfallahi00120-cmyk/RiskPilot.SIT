# Localization Key Conventions

## Catalog contract

- English is the source catalog: `src/i18n/locales/en.ts`.
- Persian must satisfy `TranslationShape`, which is derived from the English catalog.
- A parity test flattens both catalogs and fails when a key is missing, extra, or empty.
- Keys are presentation-only. Never store translated text in SQLite or export payloads.

## Naming rules

Use lower camel case and a stable screen/domain prefix:

```text
<area>.<section>.<item>
```

Examples:

- `nav.journal` — navigation label.
- `dashboard.metrics.closedTrades` — metric label.
- `settings.savePreferences` — action label.
- `toast.saveError` — notification text.
- `a11y.languageSelector` — accessible name.
- `validation.preferencesInvalid` — validation message.

Rules:

1. The first segment identifies the screen or shared area (`app`, `nav`, `shell`,
   `preferences`, `common`, `toast`, `validation`, `dashboard`, `journal`, `settings`,
   `a11y`, `errorBoundary`, `boot`).
2. The second segment identifies the block (`metrics`, `filters`, `columns`,
   `planned`, `data`, `versions`).
3. The final segment is a specific item. Do not encode English words in the key when
   the meaning can be described by role (`emptyTitle`, `phaseBody`, `saveSuccess`).
4. Shared words go under `common`; do not duplicate them per screen.
5. Interpolation placeholders use i18next syntax, for example
   `shell.dateTooltip` uses `{{timeZone}}` and `journal.summary` uses `{{count}}`.
   Every language must keep the same placeholders.
6. Arrays are allowed for repeated presentation content, for example
   `dashboard.foundation` or `preparation.planned`. Their length and order must match
   across languages.

## What must not be translated

Do not translate or transform persisted or technical values:

- Enum values and database keys: `system`, `light`, `dark`, `gregorian`, `jalali`,
  `USD`, `en`, `fa`, `dashboard`, `journal`.
- UUIDs, external platform IDs, broker/deal/order IDs, account aliases.
- ISO-8601 timestamps, timezone identifiers, prices, quantities, P/L values.
- SQL, JSON payloads, schema field names, source codes, and file paths.
- The literal `UTC` label for the UTC option.

Translate only the visible label around the value. For example, the stored timezone
value stays `America/New_York`, while the option label is localized.

## Direction and formatting

- Persian pages use `document.dir = "rtl"`; English pages use `"ltr"`.
- Wrap technical values in `<Ltr>` so they remain left-to-right inside RTL pages.
- Use `src/i18n/formatters.ts` for dates, numbers, money, prices, and quantities.
- Numeric formatters use Latin digits in both languages (`fa-IR-u-nu-latn`) so prices,
  quantities, and IDs are unambiguous.
- Date/time formatting is display-only. Canonical stored values stay ISO Gregorian UTC.
- Date-only display may use Persian digits. Timestamp fields use `-nu-latn` so their
  digits stay Latin even in Persian, while the selected calendar and timezone still
  apply to the display.
- The Jalali calendar changes display only; it never changes stored timestamps.

## Adding a key

1. Add the key to `en.ts` with a clear English label.
2. Add the same key to `fa.ts` with a real Persian translation; do not leave English
   text or an empty string.
3. Add it to the relevant component through `useTranslation()`.
4. Run `npm test` (catalog parity test) and `npm run typecheck`.
5. If the key is used in an accessibility label, tooltip, validation message, empty
   state, loading state, or notification, verify it is localized too.

## Runtime behavior

- The language preference is `system`, `en`, or `fa`.
- `system` resolves from the first OS language; Persian systems resolve to `fa`, all
  others to `en` in Phase 1.
- Manual language changes apply immediately without an app restart and persist in
  SQLite.
