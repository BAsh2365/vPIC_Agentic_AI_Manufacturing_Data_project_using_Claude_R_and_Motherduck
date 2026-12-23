-- Shared cleaning rules. Reading a value never fails: anything unreadable becomes NULL.
CREATE SCHEMA IF NOT EXISTS silver;

-- '$1,234.50', '1234,50' and '1.234,50' all mean 1234.50. A comma followed by one or two
-- final digits is a decimal point; every other comma separates thousands.
CREATE OR REPLACE MACRO silver.parse_amount(v) AS
  TRY_CAST(CASE
    WHEN regexp_full_match(trim(v), '[^,]*,[0-9]{1,2}') THEN replace(regexp_replace(trim(v), '[$. ]', '', 'g'), ',', '.')
    ELSE regexp_replace(trim(v), '[$, ]', '', 'g')
  END AS DECIMAL(18, 2));

CREATE OR REPLACE MACRO silver.parse_date(v) AS
  coalesce(
    TRY_STRPTIME(trim(v), '%Y-%m-%d'),
    TRY_STRPTIME(trim(v), '%m/%d/%Y'),
    TRY_STRPTIME(trim(v), '%d-%b-%Y')
  )::DATE;

-- ' 984 ' and '984.0' are 984; '984.5' is not an ID.
CREATE OR REPLACE MACRO silver.parse_id(v) AS
  CASE WHEN regexp_full_match(trim(v), '[0-9]+([.]0+)?') THEN TRY_CAST(split_part(trim(v), '.', 1) AS INTEGER) END;

-- Name what was wrong with a raw value, in the words data_quality_log uses. NULL means nothing.
CREATE OR REPLACE MACRO silver.date_issue(v) AS CASE
  WHEN v IS NULL THEN 'null'
  WHEN TRY_STRPTIME(trim(v), '%Y-%m-%d') IS NOT NULL THEN NULL
  WHEN TRY_STRPTIME(trim(v), '%m/%d/%Y') IS NOT NULL THEN 'date_format_us'
  WHEN TRY_STRPTIME(trim(v), '%d-%b-%Y') IS NOT NULL THEN 'date_format_eu_text'
  ELSE 'date_format_bad' END;

CREATE OR REPLACE MACRO silver.amount_issue(v) AS CASE
  WHEN v IS NULL THEN 'null'
  WHEN "vPIC_finance_data_synthetic".silver.parse_amount(v) IS NULL THEN 'amount_unreadable'
  WHEN v LIKE '%$%' THEN 'amount_symbol'
  WHEN regexp_full_match(trim(v), '[^,]*,[0-9]{1,2}') THEN 'amount_comma_decimal'
  WHEN trim(v) LIKE '-%' THEN 'amount_negative' END;

CREATE OR REPLACE MACRO silver.id_issue(v, known) AS CASE
  WHEN v IS NULL THEN 'null'
  WHEN NOT coalesce(known, false) THEN 'id_orphan'
  WHEN v <> trim(v) THEN 'id_padded'
  WHEN v LIKE '%.%' THEN 'id_float' END;
