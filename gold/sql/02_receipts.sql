-- Exchange rates: receipts are posted to account 1400 in USD, so posting / (quantity * price) is the rate the ledger used.
CREATE OR REPLACE TABLE gold.fx_rates AS
SELECT p.currency, median(g.debit / (r.qty_received * l.unit_price)) AS usd_per_unit, count(*) AS receipts_used
FROM silver.gl_entries AS g
JOIN silver.goods_receipts AS r ON r.receipt_id = g.source_id
JOIN silver.po_lines AS l USING (po_line_id)
JOIN silver.purchase_orders AS p USING (po_number)
WHERE g.source_type = 'goods_receipt' AND g.account_code = '1400' AND r.qty_received * l.unit_price > 0
GROUP BY ALL ORDER BY ALL;

-- One row per goods receipt, with everything known about it. Holds the outcome, so it is not a model input.
-- Gaps in silver are filled only where another table gives the same fact:
--   manufacturer <- the order's cost center; model <- the vehicle named in the part description;
--   brand <- the model's brand; received date <- the ledger posting of the receipt.
CREATE OR REPLACE TABLE gold.receipts AS
WITH lines AS (
  SELECT *, substr(part_description, length(part_category) + 6) AS vehicle FROM silver.po_lines
),
vehicle_model AS (
  SELECT vehicle, min(model_id) AS model_id FROM lines WHERE model_id_valid GROUP BY ALL HAVING count(DISTINCT model_id) = 1
),
model_make AS (
  SELECT l.model_id, min(p.make_id) AS make_id
  FROM lines AS l JOIN silver.purchase_orders AS p USING (po_number)
  WHERE l.model_id_valid AND p.make_id_valid GROUP BY ALL HAVING count(DISTINCT p.make_id) = 1
),
filled_lines AS (
  SELECT l.* EXCLUDE (model_id), CASE WHEN l.model_id_valid THEN l.model_id ELSE v.model_id END AS model_id
  FROM lines AS l LEFT JOIN vehicle_model AS v USING (vehicle)
),
order_make AS (
  SELECT l.po_number, min(m.make_id) AS make_id FROM filled_lines AS l JOIN model_make AS m USING (model_id) GROUP BY ALL
),
posted AS (
  SELECT source_id AS receipt_id, min(entry_date) AS entry_date FROM silver.gl_entries WHERE source_type = 'goods_receipt' GROUP BY ALL
)
SELECT r.receipt_id, r.po_line_id, l.po_number,
  p.supplier_id, s.supplier_name, s.country_name AS supplier_country, s.payment_terms,
  c.manufacturer_id AS plant_id, mf.name AS plant_name, c.plant_country_id, p.cost_center_id,
  mk.id AS make_id, mk.name AS make_name, l.model_id, mo.name AS model_name,
  l.part_category, l.unit_of_measure, p.order_date, l.requested_delivery_date,
  coalesce(r.received_date, g.entry_date) AS received_date,
  date_diff('day', l.requested_delivery_date, coalesce(r.received_date, g.entry_date)) AS days_late,
  r.warehouse, l.quantity AS qty_ordered, r.qty_received, r.qty_rejected,
  r.qty_rejected / r.qty_received AS reject_rate,
  r.qty_rejected >= t.failure_rate_threshold * r.qty_received AS high_failure,
  p.currency, l.unit_price * f.usd_per_unit AS unit_price_usd,
  r.qty_received * l.unit_price * f.usd_per_unit AS received_value_usd,
  r.qty_rejected * l.unit_price * f.usd_per_unit AS rejected_cost_usd
FROM silver.goods_receipts AS r
CROSS JOIN gold.settings AS t
JOIN filled_lines AS l USING (po_line_id)
JOIN silver.purchase_orders AS p USING (po_number)
JOIN silver.suppliers AS s USING (supplier_id)
JOIN silver.cost_centers AS c USING (cost_center_id)
LEFT JOIN gold.fx_rates AS f ON f.currency = p.currency
LEFT JOIN order_make AS om ON om.po_number = p.po_number
LEFT JOIN posted AS g USING (receipt_id)
LEFT JOIN vpic_mirror.vpic.manufacturer AS mf ON mf.id = c.manufacturer_id
LEFT JOIN vpic_mirror.vpic.make AS mk ON mk.id = CASE WHEN p.make_id_valid THEN p.make_id ELSE om.make_id END
LEFT JOIN vpic_mirror.vpic.model AS mo ON mo.id = l.model_id
ORDER BY r.receipt_id;
