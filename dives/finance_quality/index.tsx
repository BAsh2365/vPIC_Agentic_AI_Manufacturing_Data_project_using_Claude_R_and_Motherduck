import { useMemo, useState } from "react";
import { useDiveState, useSQLQuery } from "@motherduck/react-sql-query";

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

// ---------- shared by all Dives (dives/src/kit.tsx) ----------
const THEMES = {
  light: { canvas: "#f8f8f8", text: "#231f20", muted: "#6a6a6a", grid: "#e0e0e0", accent: "#0777b3", skeleton: "#e9e9e9", control: "#ffffff", selected: "#dcedf6", code: "#efefef", danger: "#bc1200" },
  dark: { canvas: "#15191e", text: "#eef1f4", muted: "#a3adb8", grid: "#2b333c", accent: "#5aa9e0", skeleton: "#252c34", control: "#1d232a", selected: "#1d3a4d", code: "#1d232a", danger: "#ff8a7a" },
};
type Theme = typeof THEMES.light;
type Row = Record<string, unknown>;
type Col = { schema: string; table: string; name: string; type: string };
type Cell = string | number | null;

const N = (v: unknown): number => (v == null ? 0 : Number(v));
const S = (v: unknown): string => (v == null ? "" : String(v));
const fmt = (v: unknown) => N(v).toLocaleString("en-US");
const rowsOf = (q: { data?: unknown }): Row[] => (Array.isArray(q.data) ? (q.data as Row[]) : []);
const qi = (s: string) => `"${s.replace(/"/g, '""')}"`;
const qs = (s: string) => `'${s.replace(/'/g, "''")}'`;
const ref = (schema: string, table: string) => `${qi(DB)}.${qi(schema)}.${qi(table)}`;

const PLACEHOLDERS = "('n/a', 'na', 'null', 'none', 'nan', 'tbd', 'unknown', '-', '--', '?')";

// ---------- SQL builders ----------
const COLUMNS_SQL = `SELECT schema_name, table_name, column_name, data_type
FROM duckdb_columns()
WHERE database_name = ${qs(DB)} AND schema_name IN (${SCHEMAS.map(qs).join(", ")}) AND NOT internal
ORDER BY schema_name, table_name, column_index`;

function countsSql(tables: { schema: string; table: string }[]) {
  return tables
    .map((t) => `SELECT ${qs(t.schema)} AS schema_name, ${qs(t.table)} AS table_name, count(*) AS row_count FROM ${ref(t.schema, t.table)}`)
    .join("\nUNION ALL ");
}

// ---------- UI pieces ----------
function Sql({ sql, theme, open }: { sql: string; theme: Theme; open?: boolean }) {
  const body = (
    <pre className="overflow-auto rounded p-3 text-xs" tabIndex={0} aria-label="SQL" style={{ background: theme.code, color: theme.text, maxHeight: 260, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
      {sql.length > 12000 ? sql.slice(0, 12000) + "\n-- … repeats the same pattern for the remaining tables" : sql}
    </pre>
  );
  if (open) return body;
  return (
    <details className="mt-2">
      <summary className="cursor-pointer py-2 text-sm" style={{ color: theme.accent }}>Show SQL</summary>
      {body}
    </details>
  );
}

function State({ query, theme, height = 120, empty, children }: {
  query: { isPending?: boolean; isError?: boolean; error?: unknown; data?: unknown };
  theme: Theme; height?: number; empty: string; children: React.ReactNode;
}) {
  if (query.isPending) return <div className="animate-pulse rounded" role="status" aria-label="Loading" style={{ height, background: theme.skeleton }} />;
  if (query.isError) return <p role="alert" className="text-sm" style={{ color: theme.danger }}>Could not load: {S(query.error)}</p>;
  if (rowsOf(query).length === 0) return <p className="text-sm" style={{ color: theme.muted }}>{empty}</p>;
  return <>{children}</>;
}

function Grid({ theme, head, rows, numeric = [], maxHeight = 340, onRow, selected, label }: {
  theme: Theme; head: string[]; rows: Cell[][]; numeric?: number[]; maxHeight?: number;
  onRow?: (i: number) => void; selected?: number; label: string;
}) {
  return (
    <div className="overflow-auto" style={{ maxHeight }} tabIndex={0} role="region" aria-label={label}>
      <table className="w-full text-sm">
        <thead>
          <tr>
            {head.map((h, i) => (
              <th key={i} className={`sticky top-0 py-2 pr-4 font-semibold ${numeric.includes(i) ? "text-right" : "text-left"}`} style={{ background: theme.canvas, color: theme.muted, whiteSpace: "nowrap" }}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, ri) => (
            <tr key={ri} className="border-t" style={{ borderColor: theme.grid, background: selected === ri ? theme.selected : undefined }}>
              {r.map((c, ci) => (
                <td key={ci} className={`py-1 pr-4 align-top ${numeric.includes(ci) ? "text-right tabular-nums" : ""}`} style={{ maxWidth: 420, overflowWrap: "break-word" }}>
                  {onRow && ci === 0 ? (
                    <button className="py-1 text-left underline focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500" aria-pressed={selected === ri} style={{ color: theme.accent }} onClick={() => onRow(ri)}>{S(c)}</button>
                  ) : c == null ? (
                    <span style={{ color: theme.muted }}>NULL</span>
                  ) : typeof c === "number" ? (
                    <span style={{ color: c === 0 ? theme.muted : theme.text }}>{fmt(c)}</span>
                  ) : c !== c.trim() ? (
                    <span title="Has leading or trailing spaces" style={{ whiteSpace: "pre-wrap" }}>[{c}]</span>
                  ) : c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Button({ theme, on, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement> & { theme: Theme; on?: boolean }) {
  return <button {...props} className="inline-flex h-11 items-center gap-2 rounded border px-3 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-50" style={{ background: on ? theme.selected : theme.control, color: theme.text, borderColor: theme.grid }} />;
}

function Section({ id, title, note, theme, children }: { id: string; title: string; note?: string; theme: Theme; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="mt-8">
      <h3 id={id} className="text-base font-semibold">{title}</h3>
      {note && <p className="mb-2 mt-1 text-sm" style={{ color: theme.muted }}>{note}</p>}
      {children}
    </section>
  );
}

function Chapter({ n, title, theme }: { n: number; title: string; theme: Theme }) {
  return <h2 className="mt-10 border-t pt-6 text-xl font-semibold" style={{ borderColor: theme.grid }}>{n}. {title}</h2>;
}

function SqlResult({ title, sql, theme }: { title: string; sql: string; theme: Theme }) {
  const q = useSQLQuery(sql);
  const rows = rowsOf(q);
  const head = rows.length ? Object.keys(rows[0]) : [];
  const numeric = head.map((h, i) => (rows.every((r) => typeof r[h] === "number" || typeof r[h] === "bigint") ? i : -1)).filter((i) => i >= 0);
  return (
    <div className="mt-4 grid gap-4 border-t pt-4 md:grid-cols-2" style={{ borderColor: theme.grid }}>
      <div style={{ minWidth: 0 }}>
        <h4 className="mb-1 text-sm font-semibold">{title}</h4>
        <State query={q} theme={theme} empty="No rows.">
          <Grid theme={theme} label={title} head={head.map((h) => h.replace(/_/g, " "))} numeric={numeric} rows={rows.map((r) => head.map((h, i) => (r[h] == null ? null : numeric.includes(i) ? N(r[h]) : S(r[h]))))} />
        </State>
      </div>
      <div style={{ minWidth: 0 }}><Sql sql={sql} theme={theme} open /></div>
    </div>
  );
}

const PAGE = 10;

function TableBrowser({ theme, cols, counts }: { theme: Theme; cols: Col[]; counts: ReturnType<typeof useSQLQuery> }) {
  const [picked, setPicked] = useDiveState<string>("table", FIRST_TABLE);
  const [search, setSearch] = useDiveState<string>("search", "");
  const [page, setPage] = useState(0);
  const tables = rowsOf(counts)
    .map((r) => ({ schema: S(r.schema_name), table: S(r.table_name), rows: N(r.row_count) }))
    .filter((t) => t.table.includes(search.trim().toLowerCase()));
  const mine = cols.filter((c) => c.table === picked);
  const schema = mine[0]?.schema;
  const total = N(rowsOf(counts).find((r) => S(r.table_name) === picked)?.row_count);
  const sampleSql = `SELECT COLUMNS(*)::VARCHAR\nFROM ${ref(schema ?? SCHEMA, picked)}\nORDER BY rowid\nLIMIT ${PAGE} OFFSET ${page * PAGE}`;
  const sample = useSQLQuery(sampleSql, { enabled: mine.length > 0 });
  const rows = rowsOf(sample);
  const pick = (i: number) => { setPicked(tables[i].table); setPage(0); };
  return (
    <>
      <Section id="tables" title="All tables" note="Select a table name to see its columns and rows below." theme={theme}>
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Filter tables by name" aria-label="Filter tables by name" className="mb-2 h-11 w-full rounded border px-3 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500" style={{ background: theme.control, color: theme.text, borderColor: theme.grid, maxWidth: 320 }} />
        <State query={counts} theme={theme} height={240} empty="No tables found.">
          <Grid theme={theme} label="All tables" maxHeight={300} head={["Table", "Schema", "Rows", "Columns"]} numeric={[2, 3]} onRow={pick} selected={tables.findIndex((t) => t.table === picked)}
            rows={tables.map((t) => [t.table, t.schema, t.rows, cols.filter((c) => c.table === t.table && c.schema === t.schema).length])} />
          {tables.length === 0 && <p className="text-sm" style={{ color: theme.muted }}>No table name contains “{search}”.</p>}
        </State>
      </Section>
      <Section id="contents" title={`Contents of ${picked}`} note={`${fmt(total)} rows, ${mine.length} columns. Values in [brackets] have leading or trailing spaces.`} theme={theme}>
        <p className="mb-2 text-sm" style={{ overflowWrap: "anywhere" }}>
          {mine.map((c, i) => <span key={c.name}>{i > 0 && ", "}<b>{c.name}</b> <span style={{ color: theme.muted }}>{c.type.toLowerCase()}</span></span>)}
        </p>
        <State query={sample} theme={theme} height={300} empty="This table has no rows.">
          <div style={{ opacity: sample.isFetching ? 0.6 : 1 }}>
            <Grid theme={theme} label={`Rows of ${picked}`} head={rows.length ? Object.keys(rows[0]) : []} rows={rows.map((r) => Object.values(r).map((v) => (v == null ? null : S(v))))} />
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
            <Button theme={theme} disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</Button>
            <Button theme={theme} disabled={(page + 1) * PAGE >= total} onClick={() => setPage(page + 1)}>Next</Button>
            <span style={{ color: theme.muted }}>Rows {fmt(page * PAGE + 1)}–{fmt(Math.min((page + 1) * PAGE, total))} of {fmt(total)}</span>
          </div>
        </State>
        <Sql sql={sampleSql} theme={theme} />
      </Section>
    </>
  );
}

// ---------- the page of the two bronze and vPIC Dives (dives/src/quality.tsx) ----------
// One scan per table; one output row per column.
function missingSql(cols: Col[]) {
  const byTable = new Map<string, Col[]>();
  cols.forEach((c) => {
    const key = `${c.schema}.${c.table}`;
    byTable.set(key, [...(byTable.get(key) ?? []), c]);
  });
  return [...byTable.values()]
    .map((list) => {
      const items = list.map((c) => {
        const v = qi(c.name);
        const text = c.type === "VARCHAR";
        const when = (cond: string) => (text ? `count(*) FILTER (${cond})` : "0");
        return `  {column_name: ${qs(c.name)}, rows_checked: count(*), nulls: count(*) FILTER (${v} IS NULL), blanks: ${when(`trim(${v}) = ''`)}, placeholders: ${when(`lower(trim(${v})) IN ${PLACEHOLDERS}`)}, extra_spaces: ${when(`${v} <> trim(${v}) AND trim(${v}) <> ''`)}, case_variants: ${text ? `count(DISTINCT trim(${v})) - count(DISTINCT lower(trim(${v})))` : "0"}}`;
      });
      return `SELECT ${qs(list[0].table)} AS table_name, unnest([\n${items.join(",\n")}\n], recursive := true)\nFROM ${ref(list[0].schema, list[0].table)}`;
    })
    .join("\nUNION ALL\n");
}

type Rule = { table: string; column: string; check: string; bad: string; log?: string };
function rulesSql(rules: Rule[]) {
  return rules
    .map((r, i) => `SELECT ${i} AS ord, ${qs(r.table)} AS table_name, ${qs(r.column)} AS column_name, ${qs(r.check)} AS check_name, count(*) FILTER (${r.bad}) AS n, count(*) AS rows_checked, min(${qi(r.column)}::VARCHAR) FILTER (${r.bad}) AS example FROM ${ref(SCHEMA, r.table)}`)
    .join("\nUNION ALL ") + "\nORDER BY ord";
}

type KeyRule = { table: string; cols: string[] };
type FkRule = { table: string; column: string; parent: string; parentColumn: string; expr?: string; where?: string };
function keysSql(keys: KeyRule[], fks: FkRule[]) {
  const dup = keys.map((k) => {
    const list = k.cols.map(qi).join(", ");
    const key = k.cols.length > 1 ? `(${list})` : list;
    return `SELECT 'Duplicate key' AS kind, ${qs(`${k.table} (${k.cols.join(", ")})`)} AS item, count(${key}) - count(DISTINCT ${key}) AS n, count(*) AS rows_checked, NULL AS example FROM ${ref(SCHEMA, k.table)}`;
  });
  const orphan = fks.map((f) => {
    const v = f.expr ?? qi(f.column);
    const bad = `${v} IS NOT NULL AND ${v} NOT IN (SELECT ${qi(f.parentColumn)} FROM ${f.parent} WHERE ${qi(f.parentColumn)} IS NOT NULL)`;
    const label = `${f.table}.${f.column} not in ${f.parent.replace(/"/g, "").split(".").slice(-1)[0]}`;
    return `SELECT 'Orphaned ID' AS kind, ${qs(label)} AS item, count(*) FILTER (${bad}) AS n, count(*) AS rows_checked, min(${qi(f.column)}::VARCHAR) FILTER (${bad}) AS example FROM ${ref(SCHEMA, f.table)}${f.where ? ` WHERE ${f.where}` : ""}`;
  });
  return `SELECT * FROM (\n${[...dup, ...orphan].join("\nUNION ALL ")}\n) ORDER BY n DESC, kind, item`;
}

function valuesCte(cols: [string, string][]) {
  return cols.map(([t, c]) => `SELECT ${qs(`${t}.${c}`)} AS col, ${qi(c)} AS v, count(*) AS n FROM ${ref(SCHEMA, t)} WHERE trim(${qi(c)}) <> '' GROUP BY ALL`).join("\n  UNION ALL ");
}
function caseSql(cols: [string, string][]) {
  return `WITH vals AS (
  ${valuesCte(cols)}
)
SELECT col, arg_max(v, n) AS most_common, count(*) AS spellings, sum(n) - max(n) AS rows_affected,
  array_to_string((list('[' || v || '] ' || n ORDER BY n DESC))[1:6], '   ') AS examples
FROM vals
GROUP BY col, lower(trim(v))
HAVING count(*) > 1
ORDER BY rows_affected DESC, col, most_common
LIMIT 200`;
}

function MissingValues({ theme, query, sql, tables }: { theme: Theme; query: ReturnType<typeof useSQLQuery>; sql: string; tables: string[] }) {
  const [only, setOnly] = useDiveState<string>("missingTable", "");
  const [clean, setClean] = useDiveState<boolean>("showClean", false);
  const keys = ["nulls", "blanks", "placeholders", "extra_spaces", "case_variants"];
  const sum = (r: Row) => keys.reduce((a, k) => a + N(r[k]), 0);
  const rows = rowsOf(query).filter((r) => (!only || S(r.table_name) === only) && (clean || sum(r) > 0)).sort((a, b) => sum(b) - sum(a));
  return (
    <Section id="missing" title="Missing values, stray spaces and capitalization, by column" note={MISSING_NOTE} theme={theme}>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <select value={only} onChange={(e) => setOnly(e.target.value)} aria-label="Table" className="h-11 rounded border px-2 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500" style={{ background: theme.control, color: theme.text, borderColor: theme.grid }}>
          <option value="">All tables</option>
          {tables.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
        <Button theme={theme} on={clean} aria-pressed={clean} onClick={() => setClean(!clean)}>{clean ? "Hide clean columns" : "Show clean columns"}</Button>
        <span className="text-sm" style={{ color: theme.muted }}>{query.isPending ? "" : `${fmt(rows.length)} columns shown`}</span>
      </div>
      <State query={query} theme={theme} height={300} empty="No columns found.">
        {rows.length === 0 ? <p className="text-sm" style={{ color: theme.muted }}>No problems found here.</p> : (
          <Grid theme={theme} label="Missing values by column" numeric={[2, 3, 4, 5, 6, 7]} head={["Table", "Column", "Rows", "NULL", "Blank", "Placeholder", "Extra spaces", "Case-only variants"]}
            rows={rows.map((r) => [S(r.table_name), S(r.column_name), N(r.rows_checked), ...keys.map((k) => N(r[k]))])} />
        )}
      </State>
      <Sql sql={sql} theme={theme} />
    </Section>
  );
}

function QueryTable({ id, title, note, theme, sql, head, pick, numeric, empty }: {
  id: string; title: string; note: string; theme: Theme; sql: string; head: string[]; pick: (r: Row) => Cell[]; numeric: number[]; empty: string;
}) {
  const q = useSQLQuery(sql);
  return (
    <Section id={id} title={title} note={note} theme={theme}>
      <State query={q} theme={theme} height={240} empty={empty}>
        <Grid theme={theme} label={title} head={head} numeric={numeric} rows={rowsOf(q).map(pick)} />
      </State>
      <Sql sql={sql} theme={theme} />
    </Section>
  );
}

const CASE_HEAD = ["Column", "Most common spelling", "Spellings", "Rows using another spelling", "Examples, with row counts"];
const casePick = (r: Row): Cell[] => [S(r.col), S(r.most_common), N(r.spellings), N(r.rows_affected), S(r.examples)];
const ruleNote = "Rows that break each rule, with one example. A zero means the rule was checked and nothing was found.";

function Checks({ theme, rulesQuery, rulesText }: { theme: Theme; rulesQuery: ReturnType<typeof useSQLQuery>; rulesText: string }) {
  return (
    <>
      <Section id="format" title="Wrong formats and values" note={ruleNote} theme={theme}>
        <State query={rulesQuery} theme={theme} height={300} empty="No rules.">
          <Grid theme={theme} label="Wrong formats and values" numeric={[3, 4]} head={["Table", "Column", "Problem", "Rows", "Rows checked", "Example"]}
            rows={[...rowsOf(rulesQuery)].sort((a, b) => N(b.n) - N(a.n)).map((r) => [S(r.table_name), S(r.column_name), S(r.check_name), N(r.n), N(r.rows_checked), r.example == null ? "" : S(r.example)])} />
        </State>
        <Sql sql={rulesText} theme={theme} />
      </Section>
      <QueryTable id="case" title="Same value, different capitals or spacing" note="Values that become identical after trimming spaces and ignoring capitals. Up to 200 groups, largest first." theme={theme} sql={caseSql(CASE_COLUMNS)} head={CASE_HEAD} numeric={[2, 3]} pick={casePick} empty="No values differ only by capitals or spaces." />
      <QueryTable id="misspelled" title="Likely misspellings" note={MISSPELL_NOTE} theme={theme} sql={MISSPELL_SQL} head={MISSPELL_HEAD} numeric={[2, 3]} pick={(r) => [S(r.col), S(r.meant), N(r.spellings), N(r.rows_affected), S(r.examples)]} empty="No likely misspellings found." />
      <QueryTable id="keys" title="Duplicate keys and orphaned IDs" note={KEYS_NOTE} theme={theme} sql={keysSql(KEYS, FKS)} head={["Problem", "Where", "Rows", "Rows checked", "Example"]} numeric={[2, 3]} pick={(r) => [S(r.kind), S(r.item), N(r.n), N(r.rows_checked), r.example == null ? "" : S(r.example)]} empty="No keys checked." />
    </>
  );
}

export default function DataQualityDive() {
  const [dark, setDark] = useState<boolean>(() => typeof window !== "undefined" && !!window.matchMedia?.("(prefers-color-scheme: dark)").matches);
  const theme = dark ? THEMES.dark : THEMES.light;
  const colsQ = useSQLQuery(COLUMNS_SQL);
  const cols: Col[] = useMemo(() => rowsOf(colsQ).map((r) => ({ schema: S(r.schema_name), table: S(r.table_name), name: S(r.column_name), type: S(r.data_type) })), [colsQ.data]);
  const tables = useMemo(() => [...new Map(cols.map((c) => [`${c.schema}.${c.table}`, { schema: c.schema, table: c.table }])).values()], [cols]);
  const ready = cols.length > 0;
  const counts = useSQLQuery(ready ? `SELECT * FROM (\n${countsSql(tables)}\n) ORDER BY row_count DESC, table_name` : "SELECT 1", { enabled: ready });
  const checked = useMemo(() => cols.filter((c) => c.schema === SCHEMA && !c.table.startsWith("_") && c.table !== "data_quality_log" && !c.name.startsWith("_")), [cols]);
  const missingText = useMemo(() => (ready ? missingSql(checked) : "SELECT 1"), [checked, ready]);
  const missing = useSQLQuery(missingText, { enabled: ready });
  const rulesText = useMemo(() => rulesSql(RULES), []);
  const rules = useSQLQuery(rulesText);
  const asOf = useSQLQuery(AS_OF_SQL);

  const countRows = rowsOf(counts);
  const problemCols = rowsOf(missing).filter((r) => ["nulls", "blanks", "placeholders", "extra_spaces", "case_variants"].some((k) => N(r[k]) > 0)).length;
  const kpis: [string, string, boolean][] = [
    ["Tables", fmt(tables.length), !ready],
    ["Columns", fmt(cols.length), !ready],
    ["Rows", fmt(countRows.reduce((a, r) => a + N(r.row_count), 0)), counts.isPending],
    [`of ${fmt(checked.length)} data columns have gaps or untidy text`, fmt(problemCols), missing.isPending],
  ];

  return (
    <main className="min-h-screen p-4 md:p-6" style={{ background: theme.canvas, color: theme.text, colorScheme: dark ? "dark" : "light" }}>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div style={{ minWidth: 0 }}>
          <h1 className="text-2xl font-semibold" style={{ overflowWrap: "anywhere" }}>{TITLE}</h1>
          <p className="text-sm" style={{ color: theme.muted }}>{SUBTITLE}{rowsOf(asOf)[0] ? ` Loaded ${S(rowsOf(asOf)[0].as_of)}.` : ""}</p>
        </div>
        <Button theme={theme} onClick={() => setDark(!dark)}>{dark ? "Light theme" : "Dark theme"}</Button>
      </header>
      {colsQ.isError && <p role="alert" className="mt-4 text-sm" style={{ color: theme.danger }}>Could not list the tables: {S(colsQ.error)}</p>}
      <section aria-label="Overall size" className="mt-6 grid grid-cols-2 gap-4 md:grid-cols-4">
        {kpis.map(([label, value, loading]) => (
          <div key={label}>
            {loading ? <div className="animate-pulse rounded" style={{ height: 40, background: theme.skeleton }} /> : <p className="text-3xl font-bold">{value}</p>}
            <p className="text-sm" style={{ color: theme.muted }}>{label}</p>
          </div>
        ))}
      </section>

      <Chapter n={1} title="Tables and their contents" theme={theme} />
      <TableBrowser theme={theme} cols={cols} counts={counts} />

      <Chapter n={2} title="Data errors" theme={theme} />
      <MissingValues theme={theme} query={missing} sql={missingText} tables={[...new Set(checked.map((c) => c.table))]} />
      <Checks theme={theme} rulesQuery={rules} rulesText={rulesText} />
      <Extra theme={theme} rules={rules} missing={missing} />

      <Chapter n={3} title="Overall counts and dimensions" theme={theme} />
      <p className="mt-1 text-sm" style={{ color: theme.muted }}>{DIMENSION_NOTE}</p>
      {DIMENSIONS.map((d) => <SqlResult key={d.title} title={d.title} sql={d.sql} theme={theme} />)}
    </main>
  );
}
