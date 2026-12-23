export const REQUIRED_DATABASES = [{ type: "database", path: "md:vPIC_finance_data_synthetic", alias: "vPIC_finance_data_synthetic" }, { type: "database", path: "md:vpic_mirror", alias: "vpic_mirror" }];

const DB = "vPIC_finance_data_synthetic";
const SCHEMA = "bronze";
const SCHEMAS = ["bronze"];
const FIRST_TABLE = "suppliers";
const TITLE = "Finance bronze data: contents and quality";
const SUBTITLE = "Synthetic procure-to-pay data in vPIC_finance_data_synthetic, stored as text exactly as it arrived.";
const AS_OF_SQL = `SELECT strftime(max(loaded_at), '%Y-%m-%d %H:%M UTC') AS as_of FROM "vPIC_finance_data_synthetic"."bronze"."_load_audit"`;
const MISSING_NOTE = "Blank means only spaces. Placeholder means text such as N/A, null, none or TBD. Case-only variants counts extra spellings that differ only by capitals. Load columns starting with _ and the data_quality_log table are left out.";
const MISSPELL_NOTE = "Rare spellings one or two letters away from a much more common one, plus country names that differ from the usual name for the same country_id. These are suggestions to review.";
const MISSPELL_HEAD = ["Column", "Probably meant", "Other spellings", "Rows", "Examples, with row counts"];
const KEYS_NOTE = "Duplicate key counts the extra rows beyond the first. Orphaned ID counts rows whose ID has no match; stray spaces and a trailing .0 are ignored first, and vehicle IDs are checked against vpic_mirror.";
const DIMENSION_NOTE = "Distinct values as stored, and again after trimming spaces and ignoring capitals. A gap between the two is untidy text, not real variety.";

const dateRules = (table: string, column: string): Rule[] => {
  const us = `regexp_full_match(${column}, '[0-9]{1,2}/[0-9]{1,2}/[0-9]{4}')`;
  const text = `regexp_full_match(${column}, '[0-9]{1,2}-[A-Za-z]{3}-[0-9]{4}')`;
  return [
    { table, column, check: "Date written as MM/DD/YYYY", bad: us, log: "date_format_us" },
    { table, column, check: "Date written as DD-Mon-YYYY", bad: text, log: "date_format_eu_text" },
    { table, column, check: "Impossible or unreadable date", bad: `${column} IS NOT NULL AND TRY_CAST(${column} AS DATE) IS NULL AND NOT ${us} AND NOT ${text}`, log: "date_format_bad" },
  ];
};
const amountRules = (table: string, column: string): Rule[] => {
  const comma = `regexp_full_match(${column}, '-?[0-9]+,[0-9]{2}')`;
  return [
    { table, column, check: "Currency symbol in amount", bad: `${column} LIKE '%$%'`, log: "amount_symbol" },
    { table, column, check: "Comma used as decimal point", bad: comma, log: "amount_comma_decimal" },
    { table, column, check: "Negative amount", bad: `${column} LIKE '-%'`, log: "amount_negative" },
    { table, column, check: "Other text that is not a number", bad: `${column} IS NOT NULL AND TRY_CAST(${column} AS DECIMAL(18, 2)) IS NULL AND ${column} NOT LIKE '%$%' AND NOT ${comma}` },
  ];
};
const idRules = (table: string, column: string): Rule[] => [
  { table, column, check: "Spaces around the ID", bad: `${column} <> trim(${column})`, log: "id_padded" },
  { table, column, check: "ID written as a decimal (.0)", bad: `${column} LIKE '%.0'`, log: "id_float" },
];
const notNumber = (table: string, ...columns: string[]): Rule[] =>
  columns.map((column) => ({ table, column, check: "Not a number", bad: `${column} IS NOT NULL AND TRY_CAST(${column} AS DOUBLE) IS NULL` }));
const shape = (table: string, column: string, regex: string, like: string): Rule => ({ table, column, check: `Not in the form ${like}`, bad: `NOT regexp_full_match(${column}, '${regex}')` });
const currency = (table: string, column: string, log?: string): Rule => ({ table, column, check: "Not a 3-letter capital code", bad: `NOT regexp_full_match(${column}, '[A-Z]{3}')`, log });

const RULES: Rule[] = [
  ...dateRules("purchase_orders", "order_date"), ...dateRules("po_lines", "requested_delivery_date"), ...dateRules("goods_receipts", "received_date"),
  ...dateRules("invoices", "invoice_date"), ...dateRules("invoices", "due_date"), ...dateRules("payments", "payment_date"), ...dateRules("gl_entries", "entry_date"), ...dateRules("suppliers", "created_at"),
  ...amountRules("po_lines", "unit_price"), ...amountRules("invoices", "subtotal"), ...amountRules("payments", "amount"),
  ...notNumber("invoices", "tax_amount", "total_amount"), ...notNumber("gl_entries", "debit", "credit"), ...notNumber("cost_centers", "annual_budget_usd"),
  ...notNumber("po_lines", "quantity"), ...notNumber("goods_receipts", "qty_received", "qty_rejected"),
  ...idRules("purchase_orders", "manufacturer_id"), ...idRules("purchase_orders", "make_id"), ...idRules("po_lines", "model_id"),
  { table: "purchase_orders", column: "buyer_email", check: "Not a valid email address", bad: "NOT regexp_full_match(buyer_email, '[^@ ]+@[^@ ]+[.][^@ ]+')" },
  { table: "purchase_orders", column: "po_status", check: "Not one of the five standard statuses", bad: "po_status NOT IN ('Open', 'Approved', 'Closed', 'Cancelled', 'Partially received')", log: "status_typo" },
  currency("purchase_orders", "currency", "currency_format"), currency("invoices", "currency"), currency("payments", "currency"), currency("suppliers", "default_currency"),
  shape("suppliers", "supplier_id", "SUP-[0-9]{5}", "SUP-00000"), shape("suppliers", "tax_id", "TX[0-9]{9}", "TX000000000"),
  shape("purchase_orders", "po_number", "PO-[0-9]{7}", "PO-0000000"), shape("po_lines", "po_line_id", "POL-[0-9]{8}", "POL-00000000"),
  shape("goods_receipts", "receipt_id", "GR-[0-9]{8}", "GR-00000000"), shape("invoices", "invoice_id", "INV-[0-9]{7}", "INV-0000000"),
  shape("payments", "payment_id", "PAY-[0-9]{7}", "PAY-0000000"), shape("gl_entries", "gl_entry_id", "GL-[0-9]{8}", "GL-00000000"),
];

const CASE_COLUMNS: [string, string][] = [
  ["purchase_orders", "po_status"], ["purchase_orders", "currency"], ["po_lines", "part_category"], ["po_lines", "unit_of_measure"], ["goods_receipts", "warehouse"],
  ["payments", "payment_method"], ["payments", "currency"], ["invoices", "currency"], ["invoices", "invoice_status"], ["suppliers", "supplier_name"], ["suppliers", "country_name"],
  ["suppliers", "payment_terms"], ["suppliers", "primary_category"], ["suppliers", "default_currency"], ["cost_centers", "department"], ["gl_entries", "account_name"],
];

const KEYS: KeyRule[] = [
  { table: "suppliers", cols: ["supplier_id"] }, { table: "suppliers", cols: ["tax_id"] }, { table: "cost_centers", cols: ["cost_center_id"] }, { table: "purchase_orders", cols: ["po_number"] },
  { table: "po_lines", cols: ["po_line_id"] }, { table: "goods_receipts", cols: ["receipt_id"] }, { table: "invoices", cols: ["invoice_id"] }, { table: "payments", cols: ["payment_id"] }, { table: "gl_entries", cols: ["gl_entry_id"] },
];
const B = `"vPIC_finance_data_synthetic"."bronze"`;
const V = `"vpic_mirror"."vpic"`;
const asInt = (c: string) => `TRY_CAST(TRY_CAST(trim(${c}) AS DOUBLE) AS INTEGER)`;
const FKS: FkRule[] = [
  { table: "purchase_orders", column: "supplier_id", parent: `${B}."suppliers"`, parentColumn: "supplier_id" },
  { table: "purchase_orders", column: "cost_center_id", parent: `${B}."cost_centers"`, parentColumn: "cost_center_id" },
  { table: "purchase_orders", column: "manufacturer_id", parent: `${V}."manufacturer"`, parentColumn: "id", expr: asInt("manufacturer_id") },
  { table: "purchase_orders", column: "make_id", parent: `${V}."make"`, parentColumn: "id", expr: asInt("make_id") },
  { table: "po_lines", column: "po_number", parent: `${B}."purchase_orders"`, parentColumn: "po_number" },
  { table: "po_lines", column: "model_id", parent: `${V}."model"`, parentColumn: "id", expr: asInt("model_id") },
  { table: "goods_receipts", column: "po_line_id", parent: `${B}."po_lines"`, parentColumn: "po_line_id" },
  { table: "invoices", column: "supplier_id", parent: `${B}."suppliers"`, parentColumn: "supplier_id" },
  { table: "invoices", column: "po_number", parent: `${B}."purchase_orders"`, parentColumn: "po_number" },
  { table: "payments", column: "invoice_id", parent: `${B}."invoices"`, parentColumn: "invoice_id" },
  { table: "payments", column: "supplier_id", parent: `${B}."suppliers"`, parentColumn: "supplier_id" },
  { table: "gl_entries", column: "cost_center_id", parent: `${B}."cost_centers"`, parentColumn: "cost_center_id" },
  { table: "gl_entries", column: "manufacturer_id", parent: `${V}."manufacturer"`, parentColumn: "id", expr: asInt("manufacturer_id") },
  { table: "gl_entries", column: "source_id", parent: `${B}."goods_receipts"`, parentColumn: "receipt_id", where: "source_type = 'goods_receipt'" },
  { table: "gl_entries", column: "source_id", parent: `${B}."invoices"`, parentColumn: "invoice_id", where: "source_type = 'invoice'" },
  { table: "gl_entries", column: "source_id", parent: `${B}."payments"`, parentColumn: "payment_id", where: "source_type = 'payment'" },
  { table: "suppliers", column: "country_id", parent: `${V}."country"`, parentColumn: "id", expr: asInt("country_id") },
  { table: "cost_centers", column: "manufacturer_id", parent: `${V}."manufacturer"`, parentColumn: "id", expr: asInt("manufacturer_id") },
  { table: "cost_centers", column: "plant_country_id", parent: `${V}."country"`, parentColumn: "id", expr: asInt("plant_country_id") },
];

const MISSPELL_SQL = `WITH vals AS (
  SELECT 'purchase_orders.po_status' AS col, po_status AS v FROM ${B}."purchase_orders"
  UNION ALL SELECT 'po_lines.part_category', part_category FROM ${B}."po_lines"
  UNION ALL SELECT 'suppliers.supplier_name (word)', unnest(regexp_split_to_array(trim(supplier_name), ' +')) FROM ${B}."suppliers"
), spellings AS (
  SELECT col, lower(trim(v)) AS k, mode(trim(v)) AS v, count(*) AS n FROM vals GROUP BY ALL
), pairs AS (
  SELECT rare.col, rare.v AS found, rare.n, arg_min(common.v, damerau_levenshtein(rare.k, common.k)) AS meant
  FROM spellings AS rare JOIN spellings AS common
    ON rare.col = common.col AND common.n >= 10 * rare.n AND common.n >= 20 AND length(rare.k) >= 3
   AND damerau_levenshtein(rare.k, common.k) BETWEEN 1 AND CASE WHEN length(rare.k) >= 8 THEN 2 ELSE 1 END
  GROUP BY rare.col, rare.v, rare.n
), usual AS (
  SELECT country_id, mode(country_name) AS meant FROM ${B}."suppliers" WHERE country_id IS NOT NULL GROUP BY 1
), countries AS (
  SELECT 'suppliers.country_name' AS col, s.country_name AS found, count(*) AS n, u.meant
  FROM ${B}."suppliers" AS s JOIN usual AS u USING (country_id)
  WHERE s.country_name <> u.meant GROUP BY ALL
)
SELECT col, meant, count(*) AS spellings, sum(n) AS rows_affected,
  array_to_string((list(found || ' ' || n ORDER BY n DESC, found))[1:8], ',  ') AS examples
FROM (SELECT col, found, n, meant FROM pairs UNION ALL SELECT col, found, n, meant FROM countries)
GROUP BY col, meant
ORDER BY rows_affected DESC, col, meant`;

const pairSql = (table: string, items: [string, string][]) =>
  items.map(([label, col]) => `SELECT '${label}' AS dimension, count(DISTINCT ${col}) AS as_stored, count(DISTINCT lower(trim(${col}))) AS tidied FROM ${B}."${table}"`).join("\nUNION ALL ");
const DIMENSIONS = [
  { title: "Database size, without the _load_audit table", sql: `SELECT count(DISTINCT table_name) AS tables, count(*) AS columns,
  (SELECT sum(rows_loaded) FROM ${B}."_load_audit"
   WHERE run_id = (SELECT arg_max(run_id, loaded_at) FROM ${B}."_load_audit")) AS rows_in_latest_load
FROM duckdb_columns()
WHERE database_name = 'vPIC_finance_data_synthetic' AND schema_name = 'bronze' AND table_name <> '_load_audit'` },
  { title: "Suppliers", sql: pairSql("suppliers", [["Suppliers (ID)", "supplier_id"], ["Supplier names", "supplier_name"], ["Country names", "country_name"], ["Country IDs", "country_id"], ["Payment terms", "payment_terms"], ["Primary categories", "primary_category"]]) },
  { title: "Purchase orders", sql: pairSql("purchase_orders", [["Purchase orders", "po_number"], ["Manufacturers (ID)", "manufacturer_id"], ["Makes (ID)", "make_id"], ["Currencies", "currency"], ["Statuses", "po_status"], ["Buyers", "buyer_email"]]) },
  { title: "Purchase order lines", sql: pairSql("po_lines", [["Order lines", "po_line_id"], ["Models (ID)", "model_id"], ["Part categories", "part_category"], ["Units of measure", "unit_of_measure"]]) },
  { title: "Receipts, invoices and payments", sql: [pairSql("goods_receipts", [["Warehouses", "warehouse"]]), pairSql("invoices", [["Invoices", "invoice_id"], ["Invoice statuses", "invoice_status"]]), pairSql("payments", [["Payments", "payment_id"], ["Payment methods", "payment_method"]])].join("\nUNION ALL ") },
  { title: "Cost centers and ledger", sql: [pairSql("cost_centers", [["Cost centers", "cost_center_id"], ["Departments", "department"]]), pairSql("gl_entries", [["Ledger accounts", "account_code"], ["Ledger source types", "source_type"]])].join("\nUNION ALL ") },
  { title: "Purchase orders by year", sql: `SELECT coalesce(strftime(coalesce(
    TRY_CAST(order_date AS DATE),
    TRY_STRPTIME(order_date, '%m/%d/%Y')::DATE,
    TRY_STRPTIME(order_date, '%d-%b-%Y')::DATE), '%Y'), 'No usable date') AS order_year,
  count(*) AS purchase_orders
FROM ${B}."purchase_orders"
GROUP BY ALL ORDER BY order_year` },
];

const LOG_SQL = `SELECT "table" AS table_name, "column" AS column_name, issue, count(*) AS logged, min(dirty_value) AS example
FROM ${B}."data_quality_log"
GROUP BY ALL
ORDER BY logged DESC, table_name, column_name`;

function Extra({ theme, rules, missing }: { theme: Theme; rules: ReturnType<typeof useSQLQuery>; missing: ReturnType<typeof useSQLQuery> }) {
  const log = useSQLQuery(LOG_SQL);
  const keys = useSQLQuery(keysSql(KEYS, FKS));
  const found = (r: Row): Cell => {
    const [t, c, issue] = [S(r.table_name), S(r.column_name), S(r.issue)];
    if (issue === "null") {
      const m = rowsOf(missing).find((x) => S(x.table_name) === t && S(x.column_name) === c);
      return m ? N(m.nulls) : "…";
    }
    if (issue === "exact_duplicate_row" || issue === "id_orphan") {
      const k = rowsOf(keys).find((x) => S(x.item) === `${t} (${c})` || S(x.item).startsWith(`${t}.${c} not in`));
      return k ? N(k.n) : "…";
    }
    const i = RULES.findIndex((x) => x.table === t && x.column === c && x.log === issue);
    if (i < 0) return "Not compared";
    const hit = rowsOf(rules).find((x) => N(x.ord) === i);
    return hit ? N(hit.n) : "…";
  };
  return (
    <Section id="log" title="The data_quality_log, compared with what these checks found" note="The generator logged each error it planted. Found can be higher because a few rows were duplicated after logging, and because some fields were empty for other reasons." theme={theme}>
      <State query={log} theme={theme} height={300} empty="The log is empty.">
        <Grid theme={theme} label="Logged issues compared with issues found" numeric={[3, 4]} head={["Table", "Column", "Issue", "Logged", "Found", "Example"]}
          rows={rowsOf(log).map((r) => [S(r.table_name), S(r.column_name), S(r.issue), N(r.logged), found(r), r.example == null ? "" : S(r.example)])} />
      </State>
      <Sql sql={LOG_SQL} theme={theme} />
    </Section>
  );
}

