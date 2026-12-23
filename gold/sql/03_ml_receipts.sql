-- The modeling table: one row per receipt whose order has a date.
-- Every column is known when the order is placed, except the outcomes, which all start with y_.
-- Histories count only receipts that arrived before the order date. The average they are smoothed
-- towards comes from receipts before valid_from, so it never sees validation or test outcomes.
CREATE OR REPLACE TABLE gold.ml_receipts AS
WITH supplier_day AS (
  SELECT supplier_id, received_date, sum(count(*)) OVER w AS n, sum(sum(high_failure::INTEGER)) OVER w AS f
  FROM gold.receipts WHERE supplier_id IS NOT NULL AND received_date IS NOT NULL
  GROUP BY supplier_id, received_date WINDOW w AS (PARTITION BY supplier_id ORDER BY received_date)
),
make_day AS (
  SELECT make_id, received_date, sum(count(*)) OVER w AS n, sum(sum(high_failure::INTEGER)) OVER w AS f
  FROM gold.receipts WHERE make_id IS NOT NULL AND received_date IS NOT NULL
  GROUP BY make_id, received_date WINDOW w AS (PARTITION BY make_id ORDER BY received_date)
),
model_day AS (
  SELECT model_id, received_date, sum(count(*)) OVER w AS n, sum(sum(high_failure::INTEGER)) OVER w AS f
  FROM gold.receipts WHERE model_id IS NOT NULL AND received_date IS NOT NULL
  GROUP BY model_id, received_date WINDOW w AS (PARTITION BY model_id ORDER BY received_date)
),
plant_day AS (
  SELECT plant_id, received_date, sum(count(*)) OVER w AS n, sum(sum(high_failure::INTEGER)) OVER w AS f
  FROM gold.receipts WHERE plant_id IS NOT NULL AND received_date IS NOT NULL
  GROUP BY plant_id, received_date WINDOW w AS (PARTITION BY plant_id ORDER BY received_date)
),
average AS (
  SELECT avg(high_failure::INTEGER) AS rate FROM gold.receipts, gold.settings WHERE received_date < valid_from
)
SELECT r.receipt_id, r.order_date,
  CASE WHEN r.order_date < t.valid_from THEN 'train' WHEN r.order_date < t.test_from THEN 'valid' ELSE 'test' END AS split,
  r.supplier_id, r.make_id, r.model_id, r.plant_id, r.part_category,
  r.supplier_country, r.payment_terms, r.plant_country_id, r.currency, r.unit_of_measure,
  r.qty_ordered, r.unit_price_usd, r.qty_ordered * r.unit_price_usd AS order_value_usd,
  date_diff('day', r.order_date, r.requested_delivery_date) AS promised_days,
  month(r.order_date) AS order_month,
  coalesce(supplier_day.n, 0)::INTEGER AS supplier_prior_receipts,
  (coalesce(supplier_day.f, 0) + t.smoothing_receipts * a.rate) / (coalesce(supplier_day.n, 0) + t.smoothing_receipts) AS supplier_prior_failure_rate,
  coalesce(make_day.n, 0)::INTEGER AS make_prior_receipts,
  (coalesce(make_day.f, 0) + t.smoothing_receipts * a.rate) / (coalesce(make_day.n, 0) + t.smoothing_receipts) AS make_prior_failure_rate,
  coalesce(model_day.n, 0)::INTEGER AS model_prior_receipts,
  (coalesce(model_day.f, 0) + t.smoothing_receipts * a.rate) / (coalesce(model_day.n, 0) + t.smoothing_receipts) AS model_prior_failure_rate,
  coalesce(plant_day.n, 0)::INTEGER AS plant_prior_receipts,
  (coalesce(plant_day.f, 0) + t.smoothing_receipts * a.rate) / (coalesce(plant_day.n, 0) + t.smoothing_receipts) AS plant_prior_failure_rate,
  r.high_failure::INTEGER AS y_high_failure,
  (r.qty_rejected > 0)::INTEGER AS y_any_reject,
  r.reject_rate AS y_reject_rate,
  r.rejected_cost_usd AS y_rejected_cost_usd
FROM gold.receipts AS r
CROSS JOIN gold.settings AS t
CROSS JOIN average AS a
ASOF LEFT JOIN supplier_day ON supplier_day.supplier_id = r.supplier_id AND r.order_date > supplier_day.received_date
ASOF LEFT JOIN make_day ON make_day.make_id = r.make_id AND r.order_date > make_day.received_date
ASOF LEFT JOIN model_day ON model_day.model_id = r.model_id AND r.order_date > model_day.received_date
ASOF LEFT JOIN plant_day ON plant_day.plant_id = r.plant_id AND r.order_date > plant_day.received_date
WHERE r.order_date IS NOT NULL
ORDER BY r.order_date, r.receipt_id;
