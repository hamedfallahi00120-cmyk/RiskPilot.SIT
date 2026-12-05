# ES Trading Journal — Catalog and Support Table Columns v1.0

Column-level definitions for catalog, integration, audit, and custom-field tables. Types,
nullability, defaults, and foreign keys are generated from the proposed DDL.

### `schema_migrations`

| Column | Type | Null | Default | Key |
|--------|------|------|---------|-----|
| `version` | INTEGER | NO |  | PK |
| `name` | TEXT | NO |  |  |
| `checksum` | TEXT | NO |  |  |
| `applied_at_utc` | TEXT | NO | `strftime('%Y-%m-%dT%H:%M:%fZ','now')` |  |
| `app_version` | TEXT | NO |  |  |
| `notes` | TEXT | YES |  |  |

**Constraints.** Primary key is the numeric migration version; checksum detects drift; append-only by convention.

### `app_meta`

| Column | Type | Null | Default | Key |
|--------|------|------|---------|-----|
| `key` | TEXT | NO |  | PK |
| `value` | TEXT | NO |  |  |
| `updated_at_utc` | TEXT | NO | `strftime('%Y-%m-%dT%H:%M:%fZ','now')` |  |

**Constraints.** Key/value metadata; app, DB schema, export, EA adapter, and metric definition versions are stored separately; app-managed.

### `app_settings`

| Column | Type | Null | Default | Key |
|--------|------|------|---------|-----|
| `key` | TEXT | NO |  | PK |
| `value_json` | TEXT | NO |  |  |
| `updated_at_utc` | TEXT | NO | `strftime('%Y-%m-%dT%H:%M:%fZ','now')` |  |

**Constraints.** Key/value JSON preferences; language, theme, timezone, calendar, and defaults live here; app-managed.

### `trading_accounts`

| Column | Type | Null | Default | Key |
|--------|------|------|---------|-----|
| `id` | TEXT | NO |  | PK |
| `display_name` | TEXT | NO |  |  |
| `broker` | TEXT | YES |  |  |
| `server` | TEXT | YES |  |  |
| `platform` | TEXT | NO | `'manual'` |  |
| `environment` | TEXT | NO | `'unknown'` |  |
| `account_alias` | TEXT | NO |  |  |
| `base_currency` | TEXT | NO |  |  |
| `starting_balance_micros` | INTEGER | NO | `0` |  |
| `is_active` | INTEGER | NO | `1` |  |
| `created_at_utc` | TEXT | NO | `strftime('%Y-%m-%dT%H:%M:%fZ','now')` |  |
| `updated_at_utc` | TEXT | NO | `strftime('%Y-%m-%dT%H:%M:%fZ','now')` |  |
| `deleted_at_utc` | TEXT | YES |  |  |

**Constraints.** Alias is required and unique among active rows; base currency is 3 characters; starting balance is non-negative; environment is constrained; deactivate instead of deleting referenced rows.

### `instruments`

| Column | Type | Null | Default | Key |
|--------|------|------|---------|-----|
| `id` | TEXT | NO |  | PK |
| `symbol` | TEXT | NO |  |  |
| `display_name` | TEXT | NO |  |  |
| `asset_class` | TEXT | NO |  |  |
| `market_venue` | TEXT | NO |  |  |
| `currency` | TEXT | NO |  |  |
| `quantity_unit` | TEXT | NO | `'contract'` |  |
| `is_active` | INTEGER | NO | `1` |  |
| `created_at_utc` | TEXT | NO | `strftime('%Y-%m-%dT%H:%M:%fZ','now')` |  |
| `updated_at_utc` | TEXT | NO | `strftime('%Y-%m-%dT%H:%M:%fZ','now')` |  |
| `deleted_at_utc` | TEXT | YES |  |  |

**Constraints.** Symbol + venue + asset class unique among active rows; asset class and quantity unit are constrained; deactivate instead of deleting referenced rows.

### `instrument_specs`

| Column | Type | Null | Default | Key |
|--------|------|------|---------|-----|
| `id` | TEXT | NO |  | PK |
| `instrument_id` | TEXT | NO |  | FK -> `instruments.id` |
| `tick_size_micros` | INTEGER | NO |  |  |
| `tick_value_micros` | INTEGER | NO |  |  |
| `point_value_micros` | INTEGER | NO |  |  |
| `contract_multiplier_micros` | INTEGER | NO |  |  |
| `min_quantity_micros` | INTEGER | NO |  |  |
| `quantity_step_micros` | INTEGER | NO |  |  |
| `max_quantity_micros` | INTEGER | YES |  |  |
| `valid_from_utc` | TEXT | NO |  |  |
| `valid_to_utc` | TEXT | YES |  |  |
| `source` | TEXT | NO | `'manual'` |  |
| `notes` | TEXT | YES |  |  |
| `created_at_utc` | TEXT | NO | `strftime('%Y-%m-%dT%H:%M:%fZ','now')` |  |

**Constraints.** All size/value fields are positive; validity window must be ordered; one spec per instrument and valid-from instant; historical specs are retained.

### `session_definitions`

| Column | Type | Null | Default | Key |
|--------|------|------|---------|-----|
| `id` | TEXT | NO |  | PK |
| `name` | TEXT | NO |  |  |
| `timezone` | TEXT | NO |  |  |
| `start_local_time` | TEXT | YES |  |  |
| `end_local_time` | TEXT | YES |  |  |
| `is_active` | INTEGER | NO | `1` |  |
| `sort_order` | INTEGER | NO | `0` |  |
| `created_at_utc` | TEXT | NO | `strftime('%Y-%m-%dT%H:%M:%fZ','now')` |  |
| `updated_at_utc` | TEXT | NO | `strftime('%Y-%m-%dT%H:%M:%fZ','now')` |  |
| `deleted_at_utc` | TEXT | YES |  |  |

**Constraints.** Name unique among active rows; timezone is required; local times are optional text `HH:MM`; deactivate instead of deleting.

### `setup_types`

| Column | Type | Null | Default | Key |
|--------|------|------|---------|-----|
| `id` | TEXT | NO |  | PK |
| `name_en` | TEXT | NO |  |  |
| `name_fa` | TEXT | NO |  |  |
| `description_en` | TEXT | YES |  |  |
| `description_fa` | TEXT | YES |  |  |
| `is_system` | INTEGER | NO | `0` |  |
| `is_active` | INTEGER | NO | `1` |  |
| `sort_order` | INTEGER | NO | `0` |  |
| `created_at_utc` | TEXT | NO | `strftime('%Y-%m-%dT%H:%M:%fZ','now')` |  |
| `updated_at_utc` | TEXT | NO | `strftime('%Y-%m-%dT%H:%M:%fZ','now')` |  |
| `deleted_at_utc` | TEXT | YES |  |  |

**Constraints.** Bilingual labels required; name unique among active rows; system rows can be deactivated but not deleted.

### `integration_sources`

| Column | Type | Null | Default | Key |
|--------|------|------|---------|-----|
| `id` | TEXT | NO |  | PK |
| `source_type` | TEXT | NO |  |  |
| `display_name` | TEXT | NO |  |  |
| `platform` | TEXT | NO |  |  |
| `status` | TEXT | NO | `'disabled'` |  |
| `is_enabled` | INTEGER | NO | `0` |  |
| `last_seen_at_utc` | TEXT | YES |  |  |
| `configuration_json` | TEXT | YES |  |  |
| `created_at_utc` | TEXT | NO | `strftime('%Y-%m-%dT%H:%M:%fZ','now')` |  |
| `updated_at_utc` | TEXT | NO | `strftime('%Y-%m-%dT%H:%M:%fZ','now')` |  |
| `deleted_at_utc` | TEXT | YES |  |  |

**Constraints.** Display name unique among active rows; status enum; disabled by default; no credentials in configuration JSON.

### `ea_events`

| Column | Type | Null | Default | Key |
|--------|------|------|---------|-----|
| `id` | TEXT | NO |  | PK |
| `event_id` | TEXT | NO |  |  |
| `source_id` | TEXT | NO |  | FK -> `integration_sources.id` |
| `event_type` | TEXT | NO |  |  |
| `schema_version` | TEXT | NO |  |  |
| `external_id` | TEXT | YES |  |  |
| `occurred_at_utc` | TEXT | NO |  |  |
| `received_at_utc` | TEXT | NO |  |  |
| `idempotency_key` | TEXT | NO |  |  |
| `raw_payload_json` | TEXT | NO |  |  |
| `payload_sha256` | TEXT | YES |  |  |
| `created_at_utc` | TEXT | NO | `strftime('%Y-%m-%dT%H:%M:%fZ','now')` |  |

**Constraints.** Event ID and idempotency key are unique; raw payload is immutable; source is required; payload hash is optional; no update or delete through the app.

### `ea_event_processing`

| Column | Type | Null | Default | Key |
|--------|------|------|---------|-----|
| `event_id` | TEXT | NO |  | PK, FK -> `ea_events.id` |
| `status` | TEXT | NO | `'received'` |  |
| `attempts` | INTEGER | NO | `0` |  |
| `last_error` | TEXT | YES |  |  |
| `processed_at_utc` | TEXT | YES |  |  |
| `updated_at_utc` | TEXT | NO | `strftime('%Y-%m-%dT%H:%M:%fZ','now')` |  |

**Constraints.** One row per raw event; status enum; attempts non-negative; processing metadata may change while the raw event stays immutable.

### `import_batches`

| Column | Type | Null | Default | Key |
|--------|------|------|---------|-----|
| `id` | TEXT | NO |  | PK |
| `source_type` | TEXT | NO |  |  |
| `file_name` | TEXT | YES |  |  |
| `file_sha256` | TEXT | YES |  |  |
| `imported_at_utc` | TEXT | NO |  |  |
| `row_count` | INTEGER | NO | `0` |  |
| `status` | TEXT | NO | `'pending'` |  |
| `error_details` | TEXT | YES |  |  |
| `created_at_utc` | TEXT | NO | `strftime('%Y-%m-%dT%H:%M:%fZ','now')` |  |

**Constraints.** Status enum; row count non-negative; file hash optional; records provenance for CSV/JSON imports.

### `audit_log`

| Column | Type | Null | Default | Key |
|--------|------|------|---------|-----|
| `id` | TEXT | NO |  | PK |
| `occurred_at_utc` | TEXT | NO | `strftime('%Y-%m-%dT%H:%M:%fZ','now')` |  |
| `actor` | TEXT | NO | `'local_owner'` |  |
| `action` | TEXT | NO |  |  |
| `entity_type` | TEXT | NO |  |  |
| `entity_id` | TEXT | YES |  |  |
| `before_json` | TEXT | YES |  |  |
| `after_json` | TEXT | YES |  |  |
| `details_json` | TEXT | YES |  |  |
| `app_version` | TEXT | YES |  |  |

**Constraints.** Append-only; no foreign keys; entity type and ID are text; before/after JSON captures changes.

### `custom_field_definitions`

| Column | Type | Null | Default | Key |
|--------|------|------|---------|-----|
| `id` | TEXT | NO |  | PK |
| `entity_type` | TEXT | NO |  |  |
| `field_key` | TEXT | NO |  |  |
| `label_en` | TEXT | NO |  |  |
| `label_fa` | TEXT | NO |  |  |
| `field_type` | TEXT | NO |  |  |
| `options_json` | TEXT | YES |  |  |
| `is_required` | INTEGER | NO | `0` |  |
| `sort_order` | INTEGER | NO | `0` |  |
| `is_active` | INTEGER | NO | `1` |  |
| `created_at_utc` | TEXT | NO | `strftime('%Y-%m-%dT%H:%M:%fZ','now')` |  |
| `updated_at_utc` | TEXT | NO | `strftime('%Y-%m-%dT%H:%M:%fZ','now')` |  |
| `deleted_at_utc` | TEXT | YES |  |  |

**Constraints.** Entity type, field type, and bilingual labels are required; key unique per entity among active rows; deactivate instead of deleting.

### `custom_field_values`

| Column | Type | Null | Default | Key |
|--------|------|------|---------|-----|
| `id` | TEXT | NO |  | PK |
| `definition_id` | TEXT | NO |  | FK -> `custom_field_definitions.id` |
| `entity_id` | TEXT | NO |  |  |
| `value_text` | TEXT | YES |  |  |
| `value_number_micros` | INTEGER | YES |  |  |
| `value_date` | TEXT | YES |  |  |
| `value_json` | TEXT | YES |  |  |
| `created_at_utc` | TEXT | NO | `strftime('%Y-%m-%dT%H:%M:%fZ','now')` |  |
| `updated_at_utc` | TEXT | NO | `strftime('%Y-%m-%dT%H:%M:%fZ','now')` |  |

**Constraints.** One value per definition and entity; typed value columns; values are retained when a definition is deactivated.

