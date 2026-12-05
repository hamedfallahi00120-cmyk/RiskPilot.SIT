# ES Trading Journal — Core Table Columns v1.0

Column-level definitions for the trade domain. Types, nullability, defaults, and foreign
keys are generated from the proposed DDL and must match it. Money, price, and quantity
columns are integer micros; timestamps are ISO-8601 UTC text; IDs are UUIDv7 text.

### `trading_days`

| Column | Type | Null | Default | Key |
|--------|------|------|---------|-----|
| `id` | TEXT | NO |  | PK |
| `trading_date` | TEXT | NO |  |  |
| `session_name` | TEXT | NO |  |  |
| `session_definition_id` | TEXT | YES |  | FK -> `session_definitions.id` |
| `account_id` | TEXT | YES |  | FK -> `trading_accounts.id` |
| `instrument_id` | TEXT | NO |  | FK -> `instruments.id` |
| `market_bias` | TEXT | NO | `'not_recorded'` |  |
| `daily_structure` | TEXT | YES |  |  |
| `market_condition` | TEXT | YES |  |  |
| `p2_p3_context` | TEXT | YES |  |  |
| `daily_vwap_context` | TEXT | YES |  |  |
| `previous_week_vwap_context` | TEXT | YES |  |  |
| `important_high_low_json` | TEXT | YES |  |  |
| `auction_levels_json` | TEXT | YES |  |  |
| `news_risk` | TEXT | YES |  |  |
| `news_notes` | TEXT | YES |  |  |
| `scenario_notes` | TEXT | YES |  |  |
| `invalidation_notes` | TEXT | YES |  |  |
| `plan_notes` | TEXT | YES |  |  |
| `daily_risk_limit_micros` | INTEGER | YES |  |  |
| `max_planned_trades` | INTEGER | YES |  |  |
| `risk_per_trade_micros` | INTEGER | YES |  |  |
| `max_contracts_micros` | INTEGER | YES |  |  |
| `checklist_json` | TEXT | YES |  |  |
| `status` | TEXT | NO | `'draft'` |  |
| `is_demo` | INTEGER | NO | `0` |  |
| `created_at_utc` | TEXT | NO | `strftime('%Y-%m-%dT%H:%M:%fZ','now')` |  |
| `updated_at_utc` | TEXT | NO | `strftime('%Y-%m-%dT%H:%M:%fZ','now')` |  |
| `deleted_at_utc` | TEXT | YES |  |  |

**Constraints.** Unique by date + session + instrument + optional account; `date(trading_date)` must equal itself; plan amounts are nullable and non-negative; `status` and `market_bias` are constrained enums; soft delete.

### `setups`

| Column | Type | Null | Default | Key |
|--------|------|------|---------|-----|
| `id` | TEXT | NO |  | PK |
| `trading_day_id` | TEXT | NO |  | FK -> `trading_days.id` |
| `instrument_id` | TEXT | NO |  | FK -> `instruments.id` |
| `account_id` | TEXT | YES |  | FK -> `trading_accounts.id` |
| `setup_type_id` | TEXT | YES |  | FK -> `setup_types.id` |
| `direction_thesis` | TEXT | NO | `'unclear'` |  |
| `entry_location` | TEXT | YES |  |  |
| `context_quality` | TEXT | NO | `'not_recorded'` |  |
| `market_condition` | TEXT | YES |  |  |
| `thesis_text` | TEXT | YES |  |  |
| `invalidation_text` | TEXT | YES |  |  |
| `planned_entry_price_micros` | INTEGER | YES |  |  |
| `planned_stop_price_micros` | INTEGER | YES |  |  |
| `planned_risk_micros` | INTEGER | YES |  |  |
| `status` | TEXT | NO | `'planned'` |  |
| `source` | TEXT | NO | `'manual'` |  |
| `source_event_id` | TEXT | YES |  | FK -> `ea_events.id` |
| `import_batch_id` | TEXT | YES |  | FK -> `import_batches.id` |
| `is_demo` | INTEGER | NO | `0` |  |
| `created_at_utc` | TEXT | NO | `strftime('%Y-%m-%dT%H:%M:%fZ','now')` |  |
| `updated_at_utc` | TEXT | NO | `strftime('%Y-%m-%dT%H:%M:%fZ','now')` |  |
| `deleted_at_utc` | TEXT | YES |  |  |

**Constraints.** Belongs to one trading day; direction, context quality, and status are constrained enums; planned prices and risk are positive when present; source enum and optional source event.

### `positions`

| Column | Type | Null | Default | Key |
|--------|------|------|---------|-----|
| `id` | TEXT | NO |  | PK |
| `setup_id` | TEXT | NO |  | FK -> `setups.id` |
| `account_id` | TEXT | YES |  | FK -> `trading_accounts.id` |
| `instrument_id` | TEXT | NO |  | FK -> `instruments.id` |
| `external_position_id` | TEXT | YES |  |  |
| `side` | TEXT | NO |  |  |
| `trading_date` | TEXT | NO |  |  |
| `opened_at_utc` | TEXT | YES |  |  |
| `closed_at_utc` | TEXT | YES |  |  |
| `quantity_opened_micros` | INTEGER | NO | `0` |  |
| `quantity_closed_micros` | INTEGER | NO | `0` |  |
| `average_entry_price_micros` | INTEGER | YES |  |  |
| `average_exit_price_micros` | INTEGER | YES |  |  |
| `initial_stop_price_micros` | INTEGER | YES |  |  |
| `final_stop_price_micros` | INTEGER | YES |  |  |
| `initial_risk_micros` | INTEGER | YES |  |  |
| `gross_pnl_micros` | INTEGER | YES |  |  |
| `commission_micros` | INTEGER | YES |  |  |
| `fee_micros` | INTEGER | YES |  |  |
| `swap_micros` | INTEGER | YES |  |  |
| `net_pnl_micros` | INTEGER | YES |  |  |
| `currency` | TEXT | NO |  |  |
| `status` | TEXT | NO | `'draft'` |  |
| `source` | TEXT | NO | `'manual'` |  |
| `source_event_id` | TEXT | YES |  | FK -> `ea_events.id` |
| `import_batch_id` | TEXT | YES |  | FK -> `import_batches.id` |
| `is_demo` | INTEGER | NO | `0` |  |
| `created_at_utc` | TEXT | NO | `strftime('%Y-%m-%dT%H:%M:%fZ','now')` |  |
| `updated_at_utc` | TEXT | NO | `strftime('%Y-%m-%dT%H:%M:%fZ','now')` |  |
| `deleted_at_utc` | TEXT | YES |  |  |

**Constraints.** Quantity closed cannot exceed opened; active statuses require an open timestamp; closed status requires full quantity and a closure timestamp; open status requires zero closed quantity; partially closed requires a positive remainder; draft and cancelled require zero opened quantity; currency is 3 characters; external position ID is unique per source across soft deletes.

### `orders`

| Column | Type | Null | Default | Key |
|--------|------|------|---------|-----|
| `id` | TEXT | NO |  | PK |
| `position_id` | TEXT | NO |  | FK -> `positions.id` |
| `external_order_id` | TEXT | YES |  |  |
| `side` | TEXT | NO |  |  |
| `order_type` | TEXT | NO |  |  |
| `quantity_micros` | INTEGER | NO |  |  |
| `limit_price_micros` | INTEGER | YES |  |  |
| `stop_price_micros` | INTEGER | YES |  |  |
| `status` | TEXT | NO | `'unknown'` |  |
| `submitted_at_utc` | TEXT | YES |  |  |
| `updated_at_utc` | TEXT | NO | `strftime('%Y-%m-%dT%H:%M:%fZ','now')` |  |
| `source` | TEXT | NO | `'manual'` |  |
| `source_event_id` | TEXT | YES |  | FK -> `ea_events.id` |
| `import_batch_id` | TEXT | YES |  | FK -> `import_batches.id` |
| `created_at_utc` | TEXT | NO | `strftime('%Y-%m-%dT%H:%M:%fZ','now')` |  |
| `deleted_at_utc` | TEXT | YES |  |  |

**Constraints.** Quantity is positive; side, type, and status are constrained; external order ID is unique per source across soft deletes; belongs to one position; soft delete.

### `executions`

| Column | Type | Null | Default | Key |
|--------|------|------|---------|-----|
| `id` | TEXT | NO |  | PK |
| `position_id` | TEXT | NO |  | FK -> `positions.id` |
| `order_id` | TEXT | YES |  | FK -> `orders.id` |
| `external_order_id` | TEXT | YES |  |  |
| `external_deal_id` | TEXT | YES |  |  |
| `execution_type` | TEXT | NO |  |  |
| `side` | TEXT | NO |  |  |
| `quantity_micros` | INTEGER | NO |  |  |
| `price_micros` | INTEGER | NO |  |  |
| `occurred_at_utc` | TEXT | NO |  |  |
| `commission_micros` | INTEGER | YES |  |  |
| `fee_micros` | INTEGER | YES |  |  |
| `swap_micros` | INTEGER | YES |  |  |
| `source` | TEXT | NO | `'manual'` |  |
| `source_event_id` | TEXT | YES |  | FK -> `ea_events.id` |
| `import_batch_id` | TEXT | YES |  | FK -> `import_batches.id` |
| `is_canonical` | INTEGER | NO | `1` |  |
| `notes` | TEXT | YES |  |  |
| `created_at_utc` | TEXT | NO | `strftime('%Y-%m-%dT%H:%M:%fZ','now')` |  |
| `deleted_at_utc` | TEXT | YES |  |  |

**Constraints.** Quantity and price are positive; execution type and side are constrained; costs are nullable so unknown is not zero; external deal ID is unique per source across soft deletes when present; canonical flag distinguishes normalized legs; an execution may aggregate multiple deals.

### `deals`

| Column | Type | Null | Default | Key |
|--------|------|------|---------|-----|
| `id` | TEXT | NO |  | PK |
| `position_id` | TEXT | YES |  | FK -> `positions.id` |
| `execution_id` | TEXT | YES |  | FK -> `executions.id` |
| `external_deal_id` | TEXT | NO |  |  |
| `external_order_id` | TEXT | YES |  |  |
| `side` | TEXT | NO |  |  |
| `quantity_micros` | INTEGER | NO |  |  |
| `price_micros` | INTEGER | NO |  |  |
| `commission_micros` | INTEGER | YES |  |  |
| `fee_micros` | INTEGER | YES |  |  |
| `swap_micros` | INTEGER | YES |  |  |
| `realized_pnl_micros` | INTEGER | YES |  |  |
| `occurred_at_utc` | TEXT | NO |  |  |
| `source` | TEXT | NO | `'manual'` |  |
| `source_event_id` | TEXT | YES |  | FK -> `ea_events.id` |
| `import_batch_id` | TEXT | YES |  | FK -> `import_batches.id` |
| `reconciliation_status` | TEXT | NO | `'unmatched'` |  |
| `raw_payload_json` | TEXT | YES |  |  |
| `created_at_utc` | TEXT | NO | `strftime('%Y-%m-%dT%H:%M:%fZ','now')` |  |
| `deleted_at_utc` | TEXT | YES |  |  |

**Constraints.** External deal ID is unique per source across soft deletes; many deals may link to one canonical execution; position and execution are optional for unmatched deals; reconciliation status is constrained; raw payload is optional but preserved when imported.

### `trade_contexts`

| Column | Type | Null | Default | Key |
|--------|------|------|---------|-----|
| `id` | TEXT | NO |  | PK |
| `setup_id` | TEXT | NO |  | FK -> `setups.id` |
| `position_id` | TEXT | YES |  | FK -> `positions.id` |
| `absorption` | INTEGER | YES |  |  |
| `dam_pressure` | INTEGER | YES |  |  |
| `big_trades` | INTEGER | YES |  |  |
| `dom_confirmation` | INTEGER | YES |  |  |
| `footprint_confirmation` | INTEGER | YES |  |  |
| `price_reaction` | INTEGER | YES |  |  |
| `volume_profile_context` | TEXT | YES |  |  |
| `vwap_context` | TEXT | YES |  |  |
| `auction_context` | TEXT | YES |  |  |
| `other_evidence_json` | TEXT | YES |  |  |
| `notes` | TEXT | YES |  |  |
| `created_at_utc` | TEXT | NO | `strftime('%Y-%m-%dT%H:%M:%fZ','now')` |  |
| `updated_at_utc` | TEXT | NO | `strftime('%Y-%m-%dT%H:%M:%fZ','now')` |  |
| `deleted_at_utc` | TEXT | YES |  |  |

**Constraints.** Evidence observations are tri-state (0, 1, or NULL); one context per position, or one setup-level context when position is null; soft delete.

### `trade_reviews`

| Column | Type | Null | Default | Key |
|--------|------|------|---------|-----|
| `id` | TEXT | NO |  | PK |
| `setup_id` | TEXT | NO |  | FK -> `setups.id` |
| `position_id` | TEXT | YES |  | FK -> `positions.id` |
| `reviewed_at_utc` | TEXT | YES |  |  |
| `execution_score` | INTEGER | YES |  |  |
| `rule_adherence` | TEXT | NO | `'unknown'` |  |
| `setup_quality_score` | INTEGER | YES |  |  |
| `context_accuracy_score` | INTEGER | YES |  |  |
| `exit_reason` | TEXT | YES |  |  |
| `quality_class` | TEXT | NO | `'unclassified'` |  |
| `review_notes` | TEXT | YES |  |  |
| `what_went_well` | TEXT | YES |  |  |
| `what_to_improve` | TEXT | YES |  |  |
| `created_at_utc` | TEXT | NO | `strftime('%Y-%m-%dT%H:%M:%fZ','now')` |  |
| `updated_at_utc` | TEXT | NO | `strftime('%Y-%m-%dT%H:%M:%fZ','now')` |  |
| `deleted_at_utc` | TEXT | YES |  |  |

**Constraints.** Scores are 1-10 or NULL; rule adherence and quality class are constrained; one review per position, or one setup-level review when position is null; soft delete.

### `psychology_reviews`

| Column | Type | Null | Default | Key |
|--------|------|------|---------|-----|
| `id` | TEXT | NO |  | PK |
| `setup_id` | TEXT | NO |  | FK -> `setups.id` |
| `position_id` | TEXT | YES |  | FK -> `positions.id` |
| `phase` | TEXT | NO |  |  |
| `mental_state` | TEXT | YES |  |  |
| `post_trade_emotion` | TEXT | YES |  |  |
| `confidence_score` | INTEGER | YES |  |  |
| `patience_score` | INTEGER | YES |  |  |
| `pressure_score` | INTEGER | YES |  |  |
| `focus_score` | INTEGER | YES |  |  |
| `fomo` | INTEGER | YES |  |  |
| `revenge_trading` | INTEGER | YES |  |  |
| `hesitation` | INTEGER | YES |  |  |
| `early_exit` | INTEGER | YES |  |  |
| `late_entry` | INTEGER | YES |  |  |
| `overtrading` | INTEGER | YES |  |  |
| `rule_violation` | INTEGER | YES |  |  |
| `size_increase` | INTEGER | YES |  |  |
| `thought_notes` | TEXT | YES |  |  |
| `review_notes` | TEXT | YES |  |  |
| `created_at_utc` | TEXT | NO | `strftime('%Y-%m-%dT%H:%M:%fZ','now')` |  |
| `updated_at_utc` | TEXT | NO | `strftime('%Y-%m-%dT%H:%M:%fZ','now')` |  |
| `deleted_at_utc` | TEXT | YES |  |  |

**Constraints.** Scores are 1-10 or NULL; behaviour flags are tri-state; unique by position + phase, or setup + phase when position is null; soft delete.

### `evidence_files`

| Column | Type | Null | Default | Key |
|--------|------|------|---------|-----|
| `id` | TEXT | NO |  | PK |
| `setup_id` | TEXT | YES |  | FK -> `setups.id` |
| `position_id` | TEXT | YES |  | FK -> `positions.id` |
| `trade_review_id` | TEXT | YES |  | FK -> `trade_reviews.id` |
| `evidence_type` | TEXT | NO |  |  |
| `original_filename` | TEXT | NO |  |  |
| `relative_path` | TEXT | NO |  |  |
| `mime_type` | TEXT | NO |  |  |
| `file_size_bytes` | INTEGER | NO |  |  |
| `sha256` | TEXT | YES |  |  |
| `captured_at_utc` | TEXT | YES |  |  |
| `notes` | TEXT | YES |  |  |
| `created_at_utc` | TEXT | NO | `strftime('%Y-%m-%dT%H:%M:%fZ','now')` |  |
| `updated_at_utc` | TEXT | NO | `strftime('%Y-%m-%dT%H:%M:%fZ','now')` |  |
| `deleted_at_utc` | TEXT | YES |  |  |

**Constraints.** At least one parent is required; relative path cannot be absolute, contain `..`, or contain a drive colon; hash is 64 characters when present; file size is positive; path unique among active rows; soft delete.

