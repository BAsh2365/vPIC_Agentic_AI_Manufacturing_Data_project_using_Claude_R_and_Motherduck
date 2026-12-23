-- One row per supplier_id. Near-copies of a supplier stay, and point to the original.
CREATE OR REPLACE TABLE silver.suppliers AS
WITH country_alias(alias, country_id) AS (
  VALUES ('usa', 6), ('u.s.a.', 6), ('united states', 6), ('us', 6), ('untied states', 6),
         ('uk', 5), ('u.k.', 5), ('united kingdom', 5), ('great britain', 5), ('england', 5),
         ('korea', 15), ('korea, republic of', 15), ('s. korea', 15), ('deutschland', 2), ('germnay', 2),
         ('czechia', 48), ('czech rep.', 48), ('méxico', 12), ('mexcio', 12)
),
raw AS (
  SELECT *, regexp_replace(trim(supplier_name), ' Limited$', ' Ltd.') AS name,
    regexp_extract(regexp_replace(trim(supplier_name), ' Limited$', ' Ltd.'), '^([^ ]+) +([^ ]+) +(.+)$', ['brand', 'kind', 'suffix']) AS part
  FROM bronze.suppliers
),
-- Names are brand + kind + legal suffix. The common words of each kind, and each currency's
-- usual suffix, give every plausible name; a misspelled one is matched to the nearest.
brands AS (SELECT part.brand AS brand FROM raw GROUP BY ALL HAVING count(*) >= 10),
kinds AS (SELECT part.kind AS kind FROM raw GROUP BY ALL HAVING count(*) >= 10),
suffixes AS (SELECT default_currency, mode(part.suffix) AS suffix FROM raw GROUP BY ALL),
names AS (SELECT default_currency, brand || ' ' || kind || ' ' || suffix AS name FROM brands, kinds, suffixes),
matched AS (
  SELECT r.supplier_id, arg_min(n.name, damerau_levenshtein(lower(r.name), lower(n.name))) AS name
  FROM raw AS r JOIN names AS n USING (default_currency)
  WHERE damerau_levenshtein(lower(r.name), lower(n.name)) <= 2
  GROUP BY ALL
),
clean AS (
  SELECT
    r.supplier_id,
    coalesce(m.name, r.name) AS supplier_name,
    coalesce(silver.parse_id(r.country_id), a.country_id, c.id) AS country_id,
    upper(trim(r.default_currency)) AS default_currency,
    replace(upper(trim(r.payment_terms)), 'NET ', 'NET') AS payment_terms,
    trim(r.primary_category) AS primary_category,
    nullif(trim(r.tax_id), '') AS tax_id,
    silver.parse_date(r.created_at) AS created_at,
    r.created_at AS raw_created_at,
    r._loaded_at
  FROM raw AS r
  LEFT JOIN matched AS m USING (supplier_id)
  LEFT JOIN country_alias AS a ON a.alias = lower(trim(r.country_name))
  LEFT JOIN vpic_mirror.vpic.country AS c ON lower(c.name) = lower(trim(r.country_name))
)
SELECT s.supplier_id, s.supplier_name, s.country_id, c.name AS country_name, s.default_currency, s.payment_terms,
  s.primary_category, s.tax_id, s.created_at,
  nullif(min(s.supplier_id) OVER (PARTITION BY s.supplier_name, s.country_id, s.default_currency, s.payment_terms,
                                               s.primary_category, s.tax_id, s.raw_created_at), s.supplier_id) AS duplicate_of_supplier_id,
  s._loaded_at
FROM clean AS s
LEFT JOIN vpic_mirror.vpic.country AS c ON c.id = s.country_id
ORDER BY s.supplier_id;
