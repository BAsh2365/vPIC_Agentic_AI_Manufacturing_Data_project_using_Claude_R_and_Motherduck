-- Compare cleaning_log with the generator's own log, cell by cell.
-- extra = found here but never logged, such as code variants the generator did not record.
CREATE OR REPLACE TABLE silver.quality_score AS
WITH logged AS (
  SELECT DISTINCT "table" AS table_name, row_id, "column" AS column_name, issue FROM bronze.data_quality_log
)
SELECT
  coalesce(l.table_name, c.table_name) AS table_name,
  coalesce(l.column_name, c.column_name) AS column_name,
  coalesce(l.issue, c.issue) AS issue,
  count(l.row_id) AS logged,
  count(*) FILTER (l.row_id IS NOT NULL AND c.row_id IS NOT NULL) AS found,
  count(*) FILTER (c.row_id IS NULL) AS missed,
  count(*) FILTER (l.row_id IS NULL) AS extra,
  count(*) FILTER (c.action = 'fixed') AS fixed,
  count(*) FILTER (c.action = 'removed') AS removed,
  count(*) FILTER (c.action = 'flagged') AS flagged,
  count(*) FILTER (c.action = 'left empty') AS left_empty
FROM logged AS l
FULL JOIN silver.cleaning_log AS c
  ON c.table_name = l.table_name AND c.row_id = l.row_id AND c.column_name = l.column_name AND c.issue = l.issue
GROUP BY ALL
ORDER BY table_name, column_name, issue;
