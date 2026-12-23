-- manufacturer_id_valid and make_id_valid are false when vPIC has no such ID; NULL when there is no ID.
CREATE OR REPLACE TABLE silver.purchase_orders AS
WITH status_alias(alias, po_status) AS (
  VALUES ('open', 'Open'), ('approved', 'Approved'), ('aprroved', 'Approved'), ('closed', 'Closed'), ('closd', 'Closed'),
         ('cancelled', 'Cancelled'), ('canceled', 'Cancelled'),
         ('partially received', 'Partially received'), ('partially recieved', 'Partially received'), ('partial', 'Partially received')
)
SELECT
  b.po_number,
  silver.parse_id(b.manufacturer_id) AS manufacturer_id,
  CASE WHEN b.manufacturer_id IS NOT NULL THEN mf.id IS NOT NULL END AS manufacturer_id_valid,
  silver.parse_id(b.make_id) AS make_id,
  CASE WHEN b.make_id IS NOT NULL THEN mk.id IS NOT NULL END AS make_id_valid,
  b.supplier_id,
  b.cost_center_id,
  silver.parse_date(b.order_date) AS order_date,
  -- A cut-off code such as 'EU' or 'US$' is completed from the supplier's own currency.
  CASE WHEN regexp_full_match(upper(trim(b.currency)), '[A-Z]{3}') THEN upper(trim(b.currency))
       WHEN left(upper(trim(b.currency)), 2) = left(s.default_currency, 2) THEN s.default_currency END AS currency,
  st.po_status,
  lower(trim(b.buyer_email)) AS buyer_email,
  b._loaded_at
FROM bronze.purchase_orders AS b
LEFT JOIN silver.suppliers AS s USING (supplier_id)
LEFT JOIN status_alias AS st ON st.alias = lower(trim(b.po_status))
LEFT JOIN vpic_mirror.vpic.manufacturer AS mf ON mf.id = silver.parse_id(b.manufacturer_id)
LEFT JOIN vpic_mirror.vpic.make AS mk ON mk.id = silver.parse_id(b.make_id)
ORDER BY b.po_number;
