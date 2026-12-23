-- One row for every value silver changed, removed, flagged or left empty.
CREATE OR REPLACE TABLE silver.cleaning_log AS
WITH found AS (
  SELECT 'suppliers' AS table_name, s.supplier_id AS row_id, unnest([
    {column_name: 'supplier_name', issue: CASE WHEN b.supplier_name LIKE '% Limited' THEN 'name_variant' WHEN b.supplier_name <> s.supplier_name THEN 'typo' END, raw_value: b.supplier_name, clean_value: s.supplier_name},
    {column_name: 'country_id', issue: CASE WHEN b.country_id IS NULL THEN 'null' END, raw_value: b.country_id, clean_value: s.country_id::VARCHAR},
    {column_name: 'country_name', issue: CASE WHEN b.country_name IS DISTINCT FROM s.country_name THEN 'country_variant' END, raw_value: b.country_name, clean_value: s.country_name},
    {column_name: 'payment_terms', issue: CASE WHEN b.payment_terms <> s.payment_terms THEN 'code_variant' END, raw_value: b.payment_terms, clean_value: s.payment_terms},
    {column_name: 'tax_id', issue: CASE WHEN b.tax_id IS NULL THEN 'null' END, raw_value: b.tax_id, clean_value: s.tax_id},
    {column_name: 'created_at', issue: silver.date_issue(b.created_at), raw_value: b.created_at, clean_value: s.created_at::VARCHAR},
    {column_name: 'supplier_id', issue: CASE WHEN s.duplicate_of_supplier_id IS NOT NULL THEN 'duplicate_supplier_of' END, raw_value: s.supplier_id, clean_value: s.duplicate_of_supplier_id}
  ], recursive := true)
  FROM silver.suppliers AS s JOIN bronze.suppliers AS b USING (supplier_id)
  UNION ALL
  SELECT 'cost_centers', s.cost_center_id, unnest([
    {column_name: 'plant_country_id', issue: CASE WHEN b.plant_country_id IS NULL THEN 'null' END, raw_value: b.plant_country_id, clean_value: s.plant_country_id::VARCHAR}
  ], recursive := true)
  FROM silver.cost_centers AS s JOIN bronze.cost_centers AS b USING (cost_center_id)
  UNION ALL
  SELECT 'purchase_orders', s.po_number, unnest([
    {column_name: 'manufacturer_id', issue: silver.id_issue(b.manufacturer_id, s.manufacturer_id_valid), raw_value: b.manufacturer_id, clean_value: s.manufacturer_id::VARCHAR},
    {column_name: 'make_id', issue: silver.id_issue(b.make_id, s.make_id_valid), raw_value: b.make_id, clean_value: s.make_id::VARCHAR},
    {column_name: 'order_date', issue: silver.date_issue(b.order_date), raw_value: b.order_date, clean_value: s.order_date::VARCHAR},
    {column_name: 'currency', issue: CASE WHEN b.currency IS DISTINCT FROM s.currency THEN 'currency_format' END, raw_value: b.currency, clean_value: s.currency},
    {column_name: 'po_status', issue: CASE WHEN b.po_status IS DISTINCT FROM s.po_status THEN 'status_typo' END, raw_value: b.po_status, clean_value: s.po_status},
    {column_name: 'buyer_email', issue: CASE WHEN b.buyer_email IS NULL THEN 'null' END, raw_value: b.buyer_email, clean_value: s.buyer_email}
  ], recursive := true)
  FROM silver.purchase_orders AS s JOIN bronze.purchase_orders AS b USING (po_number)
  UNION ALL
  SELECT 'po_lines', s.po_line_id, unnest([
    {column_name: 'model_id', issue: silver.id_issue(b.model_id, s.model_id_valid), raw_value: b.model_id, clean_value: s.model_id::VARCHAR},
    {column_name: 'part_category', issue: CASE WHEN b.part_category IS DISTINCT FROM s.part_category THEN 'typo' END, raw_value: b.part_category, clean_value: s.part_category},
    {column_name: 'quantity', issue: CASE WHEN b.quantity IS NULL THEN 'null' END, raw_value: b.quantity, clean_value: s.quantity::VARCHAR},
    {column_name: 'unit_of_measure', issue: CASE WHEN b.unit_of_measure IS DISTINCT FROM s.unit_of_measure THEN 'code_variant' END, raw_value: b.unit_of_measure, clean_value: s.unit_of_measure},
    {column_name: 'unit_price', issue: silver.amount_issue(b.unit_price), raw_value: b.unit_price, clean_value: s.unit_price::VARCHAR},
    {column_name: 'requested_delivery_date', issue: silver.date_issue(b.requested_delivery_date), raw_value: b.requested_delivery_date, clean_value: s.requested_delivery_date::VARCHAR},
    {column_name: 'po_line_id', issue: CASE WHEN b.copies > 1 THEN 'exact_duplicate_row' END, raw_value: b.copies || ' identical rows', clean_value: '1 row'}
  ], recursive := true)
  FROM silver.po_lines AS s
  JOIN (SELECT * EXCLUDE (_source_file, _loaded_at, _run_id), count(*) AS copies FROM bronze.po_lines GROUP BY ALL) AS b USING (po_line_id)
  UNION ALL
  SELECT 'goods_receipts', s.receipt_id, unnest([
    {column_name: 'received_date', issue: silver.date_issue(b.received_date), raw_value: b.received_date, clean_value: s.received_date::VARCHAR},
    {column_name: 'warehouse', issue: CASE WHEN b.warehouse IS NULL THEN 'null' WHEN b.warehouse <> s.warehouse THEN 'code_variant' END, raw_value: b.warehouse, clean_value: s.warehouse},
    {column_name: 'receipt_id', issue: CASE WHEN b.copies > 1 THEN 'exact_duplicate_row' END, raw_value: b.copies || ' identical rows', clean_value: '1 row'}
  ], recursive := true)
  FROM silver.goods_receipts AS s
  JOIN (SELECT * EXCLUDE (_source_file, _loaded_at, _run_id), count(*) AS copies FROM bronze.goods_receipts GROUP BY ALL) AS b USING (receipt_id)
  UNION ALL
  SELECT 'invoices', s.invoice_id, unnest([
    {column_name: 'po_number', issue: CASE WHEN b.po_number IS NULL THEN 'null' END, raw_value: b.po_number, clean_value: s.po_number},
    {column_name: 'invoice_date', issue: silver.date_issue(b.invoice_date), raw_value: b.invoice_date, clean_value: s.invoice_date::VARCHAR},
    {column_name: 'subtotal', issue: silver.amount_issue(b.subtotal), raw_value: b.subtotal, clean_value: s.subtotal::VARCHAR}
  ], recursive := true)
  FROM silver.invoices AS s JOIN bronze.invoices AS b USING (invoice_id)
  UNION ALL
  SELECT 'payments', s.payment_id, unnest([
    {column_name: 'payment_date', issue: silver.date_issue(b.payment_date), raw_value: b.payment_date, clean_value: s.payment_date::VARCHAR},
    {column_name: 'amount', issue: silver.amount_issue(b.amount), raw_value: b.amount, clean_value: s.amount::VARCHAR},
    {column_name: 'payment_method', issue: CASE WHEN b.payment_method IS DISTINCT FROM s.payment_method THEN 'code_variant' END, raw_value: b.payment_method, clean_value: s.payment_method},
    {column_name: 'payment_id', issue: CASE WHEN b.copies > 1 THEN 'exact_duplicate_row' END, raw_value: b.copies || ' identical rows', clean_value: '1 row'}
  ], recursive := true)
  FROM silver.payments AS s
  JOIN (SELECT * EXCLUDE (_source_file, _loaded_at, _run_id), count(*) AS copies FROM bronze.payments GROUP BY ALL) AS b USING (payment_id)
  UNION ALL
  SELECT 'gl_entries', s.gl_entry_id, unnest([
    {column_name: 'cost_center_id', issue: CASE WHEN b.cost_center_id IS NULL THEN 'null' END, raw_value: b.cost_center_id, clean_value: s.cost_center_id}
  ], recursive := true)
  FROM silver.gl_entries AS s JOIN bronze.gl_entries AS b USING (gl_entry_id)
)
SELECT *, CASE
  WHEN issue = 'exact_duplicate_row' THEN 'removed'
  WHEN issue IN ('id_orphan', 'duplicate_supplier_of') THEN 'flagged'
  WHEN clean_value IS NULL THEN 'left empty'
  ELSE 'fixed' END AS action
FROM found WHERE issue IS NOT NULL;
