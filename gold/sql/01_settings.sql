-- The choices behind gold. Change them here and run gold/build_gold.py again.
CREATE SCHEMA IF NOT EXISTS gold;

CREATE OR REPLACE TABLE gold.settings AS
SELECT
  0.05::DOUBLE AS failure_rate_threshold,   -- a receipt is a "high failure" when rejected / received is at least this
  1000000::DOUBLE AS plant_budget_usd,      -- yearly parts budget for one plant
  DATE '2024-01-01' AS valid_from,          -- orders before this train the model
  DATE '2025-01-01' AS test_from,           -- orders from here on are only for the final test
  20::DOUBLE AS smoothing_receipts;         -- small groups are pulled towards the average as if they had this many average receipts more
