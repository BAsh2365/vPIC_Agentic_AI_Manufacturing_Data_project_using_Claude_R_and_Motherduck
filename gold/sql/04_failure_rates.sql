-- Failure rate of every supplier, brand, model, plant and part category, over all years.
-- For reports, not as model inputs: it includes the test year.
-- One rejected piece is 10% of a 10-piece receipt but 0.1% of 1,000, so each group is compared with the
-- failures expected from its own receipt sizes, not with the plain average.
CREATE OR REPLACE TABLE gold.failure_rates AS
WITH scored AS (
  SELECT *, avg(high_failure::INTEGER) OVER (PARTITION BY qty_received) AS p FROM gold.receipts
),
long AS (
  SELECT 'supplier' AS level, supplier_id::VARCHAR AS id, supplier_name AS name, * FROM scored WHERE supplier_id IS NOT NULL
  UNION ALL SELECT 'make' AS level, make_id::VARCHAR AS id, make_name AS name, * FROM scored WHERE make_id IS NOT NULL
  UNION ALL SELECT 'model' AS level, model_id::VARCHAR AS id, model_name AS name, * FROM scored WHERE model_id IS NOT NULL
  UNION ALL SELECT 'plant' AS level, plant_id::VARCHAR AS id, plant_name AS name, * FROM scored WHERE plant_id IS NOT NULL
  UNION ALL SELECT 'part_category' AS level, part_category::VARCHAR AS id, part_category AS name, * FROM scored WHERE part_category IS NOT NULL
),
grouped AS (
  SELECT level, id, any_value(name) AS name, count(*) AS receipts, count_if(high_failure) AS high_failures,
    sum(p) AS expected_failures, sum(p * (1 - p)) AS variance,
    sum(qty_rejected) / sum(qty_received) AS unit_reject_rate,
    sum(received_value_usd) AS received_value_usd, sum(rejected_cost_usd) AS rejected_cost_usd
  FROM long GROUP BY level, id
),
rates AS (
  SELECT *, high_failures / receipts AS high_failure_rate, 1.96 * 1.96 AS z2 FROM grouped
)
SELECT level, id, name, receipts, high_failures, high_failure_rate,
  -- 95% Wilson interval
  least(high_failure_rate, greatest(0, (high_failure_rate + z2 / (2 * receipts) - 1.96 * sqrt(high_failure_rate * (1 - high_failure_rate) / receipts + z2 / (4 * receipts * receipts))) / (1 + z2 / receipts))) AS rate_low,
  greatest(high_failure_rate, least(1, (high_failure_rate + z2 / (2 * receipts) + 1.96 * sqrt(high_failure_rate * (1 - high_failure_rate) / receipts + z2 / (4 * receipts * receipts))) / (1 + z2 / receipts))) AS rate_high,
  expected_failures, (high_failures - expected_failures) / nullif(sqrt(variance), 0) AS z_score,
  -- Thousands of groups are compared, so some look bad by luck. 4 standard deviations keeps false alarms rare.
  coalesce(expected_failures >= 5 AND (high_failures - expected_failures) / nullif(sqrt(variance), 0) >= 4, false) AS unusually_high,
  unit_reject_rate, received_value_usd, rejected_cost_usd
FROM rates ORDER BY level, z_score DESC NULLS LAST;
