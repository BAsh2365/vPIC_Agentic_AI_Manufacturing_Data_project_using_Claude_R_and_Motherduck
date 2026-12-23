-- GROUP BY ALL without the load columns keeps one of each set of identical rows.
-- Amounts: a minus sign on a price, invoice or payment is a data-entry error here, not a credit:
-- invoice subtotals plus tax equal the totals only once it is removed.
CREATE OR REPLACE TABLE silver.cost_centers AS
SELECT b.cost_center_id, silver.parse_id(b.manufacturer_id) AS manufacturer_id,
  CASE WHEN b.manufacturer_id IS NOT NULL THEN mf.id IS NOT NULL END AS manufacturer_id_valid,
  trim(b.cost_center_name) AS cost_center_name, trim(b.department) AS department,
  silver.parse_id(b.plant_country_id) AS plant_country_id,
  silver.parse_amount(b.annual_budget_usd) AS annual_budget_usd, b._loaded_at
FROM bronze.cost_centers AS b
LEFT JOIN vpic_mirror.vpic.manufacturer AS mf ON mf.id = silver.parse_id(b.manufacturer_id)
ORDER BY b.cost_center_id;

CREATE OR REPLACE TABLE silver.po_lines AS
WITH b AS (
  SELECT * EXCLUDE (_source_file, _loaded_at, _run_id), max(_loaded_at) AS _loaded_at FROM bronze.po_lines GROUP BY ALL
),
categories AS (SELECT DISTINCT primary_category AS category FROM silver.suppliers),
matched AS (
  SELECT v.part_category, arg_min(c.category, damerau_levenshtein(lower(trim(v.part_category)), lower(c.category))) AS category
  FROM (SELECT DISTINCT part_category FROM b) AS v
  JOIN categories AS c ON damerau_levenshtein(lower(trim(v.part_category)), lower(c.category)) <= 1
  GROUP BY ALL
)
SELECT b.po_line_id, b.po_number, TRY_CAST(b.line_no AS INTEGER) AS line_no,
  silver.parse_id(b.model_id) AS model_id,
  CASE WHEN b.model_id IS NOT NULL THEN mo.id IS NOT NULL END AS model_id_valid,
  m.category AS part_category, b.part_description,
  TRY_CAST(b.quantity AS INTEGER) AS quantity,
  -- EA, ea and Each are one code. PC (piece) stays separate: nothing here says it is the same.
  CASE WHEN lower(trim(b.unit_of_measure)) IN ('ea', 'each') THEN 'EA' ELSE upper(trim(b.unit_of_measure)) END AS unit_of_measure,
  abs(silver.parse_amount(b.unit_price)) AS unit_price,
  silver.parse_date(b.requested_delivery_date) AS requested_delivery_date, b._loaded_at
FROM b
LEFT JOIN matched AS m USING (part_category)
LEFT JOIN vpic_mirror.vpic.model AS mo ON mo.id = silver.parse_id(b.model_id)
ORDER BY b.po_line_id;

CREATE OR REPLACE TABLE silver.goods_receipts AS
WITH b AS (
  SELECT * EXCLUDE (_source_file, _loaded_at, _run_id), max(_loaded_at) AS _loaded_at FROM bronze.goods_receipts GROUP BY ALL
)
SELECT receipt_id, po_line_id, silver.parse_date(received_date) AS received_date,
  TRY_CAST(qty_received AS INTEGER) AS qty_received, TRY_CAST(qty_rejected AS INTEGER) AS qty_rejected,
  nullif(upper(trim(warehouse)), '') AS warehouse, _loaded_at
FROM b ORDER BY receipt_id;

CREATE OR REPLACE TABLE silver.invoices AS
SELECT invoice_id, supplier_id, po_number, silver.parse_date(invoice_date) AS invoice_date, silver.parse_date(due_date) AS due_date,
  upper(trim(currency)) AS currency, abs(silver.parse_amount(subtotal)) AS subtotal, silver.parse_amount(tax_amount) AS tax_amount,
  silver.parse_amount(total_amount) AS total_amount, trim(invoice_status) AS invoice_status, _loaded_at
FROM bronze.invoices ORDER BY invoice_id;

CREATE OR REPLACE TABLE silver.payments AS
WITH b AS (
  SELECT * EXCLUDE (_source_file, _loaded_at, _run_id), max(_loaded_at) AS _loaded_at FROM bronze.payments GROUP BY ALL
)
SELECT payment_id, invoice_id, supplier_id, silver.parse_date(payment_date) AS payment_date,
  abs(silver.parse_amount(amount)) AS amount, upper(trim(currency)) AS currency,
  CASE WHEN lower(trim(payment_method)) = 'wire transfer' THEN 'Wire' ELSE trim(payment_method) END AS payment_method, _loaded_at
FROM b ORDER BY payment_id;

CREATE OR REPLACE TABLE silver.gl_entries AS
SELECT b.gl_entry_id, silver.parse_date(b.entry_date) AS entry_date, silver.parse_id(b.manufacturer_id) AS manufacturer_id,
  CASE WHEN b.manufacturer_id IS NOT NULL THEN mf.id IS NOT NULL END AS manufacturer_id_valid,
  b.cost_center_id, b.account_code, trim(b.account_name) AS account_name,
  silver.parse_amount(b.debit) AS debit, silver.parse_amount(b.credit) AS credit, b.source_type, b.source_id, b._loaded_at
FROM bronze.gl_entries AS b
LEFT JOIN vpic_mirror.vpic.manufacturer AS mf ON mf.id = silver.parse_id(b.manufacturer_id)
ORDER BY b.gl_entry_id;
