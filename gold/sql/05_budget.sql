-- The budget of one plant, divided over part categories by what the plant bought before test_from.
CREATE OR REPLACE TABLE gold.plant_budget AS
WITH base AS (SELECT r.*, t.plant_budget_usd FROM gold.receipts AS r, gold.settings AS t WHERE r.order_date < t.test_from),
category AS (SELECT part_category, sum(rejected_cost_usd) / sum(received_value_usd) AS reject_cost_rate FROM base GROUP BY ALL),
plant AS (
  SELECT plant_id, any_value(plant_name) AS plant_name, part_category, any_value(plant_budget_usd) AS plant_budget_usd,
    count(*) AS receipts, sum(received_value_usd) AS past_spend_usd, sum(rejected_cost_usd) AS past_rejected_cost_usd
  FROM base GROUP BY plant_id, part_category
),
shares AS (SELECT *, past_spend_usd / sum(past_spend_usd) OVER (PARTITION BY plant_id) AS spend_share FROM plant)
SELECT s.plant_id, s.plant_name, s.part_category, s.receipts, s.past_spend_usd, s.past_rejected_cost_usd, s.spend_share,
  s.spend_share * s.plant_budget_usd AS budget_usd, c.reject_cost_rate,
  s.spend_share * s.plant_budget_usd * c.reject_cost_rate AS expected_rejected_usd
FROM shares AS s JOIN category AS c USING (part_category)
ORDER BY s.plant_id, budget_usd DESC;

-- The choices: each supplier of each part category. base_ columns are what is known before test_from;
-- test_ columns are what happened afterwards, to check whether choosing on base_ would have paid off.
CREATE OR REPLACE TABLE gold.supplier_options AS
WITH r AS (SELECT *, order_date < test_from AS base, smoothing_receipts AS k FROM gold.receipts, gold.settings WHERE order_date IS NOT NULL),
average AS (SELECT part_category, avg(high_failure::INTEGER) AS rate FROM r WHERE base GROUP BY ALL),
grouped AS (
  SELECT part_category, supplier_id, any_value(supplier_name) AS supplier_name, any_value(k) AS k,
    count_if(base) AS base_receipts, count_if(base AND high_failure) AS base_failures,
    median(unit_price_usd) FILTER (base) AS base_unit_price_usd,
    coalesce(sum(received_value_usd) FILTER (base), 0) AS base_spend_usd,
    coalesce(sum(rejected_cost_usd) FILTER (base), 0) AS base_rejected_cost_usd,
    count_if(NOT base) AS test_receipts, count_if(NOT base AND high_failure) AS test_failures,
    coalesce(sum(received_value_usd) FILTER (NOT base), 0) AS test_spend_usd,
    coalesce(sum(rejected_cost_usd) FILTER (NOT base), 0) AS test_rejected_cost_usd
  FROM r GROUP BY part_category, supplier_id
)
SELECT g.part_category, g.supplier_id, g.supplier_name, g.base_receipts, g.base_failures,
  (g.base_failures + g.k * a.rate) / (g.base_receipts + g.k) AS base_failure_rate_smoothed,
  g.base_unit_price_usd, g.base_spend_usd, g.base_rejected_cost_usd,
  g.test_receipts, g.test_failures, g.test_spend_usd, g.test_rejected_cost_usd
FROM grouped AS g JOIN average AS a USING (part_category)
ORDER BY g.part_category, base_failure_rate_smoothed, g.supplier_id;
