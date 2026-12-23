export const REQUIRED_DATABASES = [{ type: "database", path: "md:vPIC_finance_data_synthetic", alias: "vPIC_finance_data_synthetic" }];

const DB = "vPIC_finance_data_synthetic";
const SCHEMA = "silver";
const SCHEMAS = ["silver"];
const FIRST_TABLE = "purchase_orders";
const B = `"vPIC_finance_data_synthetic"."bronze"`;
const V = `"vPIC_finance_data_synthetic"."silver"`;
const TABLES = ["suppliers", "cost_centers", "purchase_orders", "po_lines", "goods_receipts", "invoices", "payments", "gl_entries"];

const SUMMARY_SQL = `WITH sizes AS (
  ${TABLES.map((t) => `SELECT '${t}' AS table_name, (SELECT count(*) FROM ${B}."${t}") AS bronze_rows, (SELECT count(*) FROM ${V}."${t}") AS silver_rows`).join("\n  UNION ALL ")}
), actions AS (
  SELECT table_name,
    count(*) FILTER (action = 'fixed') AS fixed,
    count(*) FILTER (action = 'flagged') AS flagged,
    count(*) FILTER (action = 'left empty') AS left_empty
  FROM ${V}."cleaning_log" GROUP BY ALL
)
SELECT s.*, coalesce(a.fixed, 0) AS fixed, coalesce(a.flagged, 0) AS flagged, coalesce(a.left_empty, 0) AS left_empty
FROM sizes AS s LEFT JOIN actions AS a USING (table_name)
ORDER BY bronze_rows DESC`;

const OPEN_SQL = `SELECT table_name, column_name,
  CASE issue
    WHEN 'id_orphan' THEN 'ID does not exist in vPIC'
    WHEN 'duplicate_supplier_of' THEN 'Copy of another supplier'
    WHEN 'date_format_bad' THEN 'Impossible date, now empty'
    ELSE 'No value in the source' END AS problem,
  count(*) AS n, any_value(action) AS action, min(raw_value) AS example
FROM ${V}."cleaning_log"
WHERE action IN ('flagged', 'left empty')
GROUP BY ALL
ORDER BY n DESC, table_name, column_name`;

const SCORE_SQL = `SELECT * FROM ${V}."quality_score"
ORDER BY logged DESC, extra DESC, table_name, column_name`;

const ISSUES_SQL = `SELECT table_name, column_name, issue, count(*) AS n
FROM ${V}."cleaning_log" GROUP BY ALL ORDER BY table_name, column_name, issue`;

const CHECKS = [
  { title: "Do the amounts agree?", sql: `SELECT 'Invoices where subtotal + tax is not the total' AS check, count(*) AS problems, (SELECT count(*) FROM ${V}."invoices") AS rows_checked
FROM ${V}."invoices" WHERE abs(subtotal + tax_amount - total_amount) > 0.01
UNION ALL
SELECT 'Payments that are neither all nor half of the invoice', count(*), (SELECT count(*) FROM ${V}."payments")
FROM ${V}."payments" AS p JOIN ${V}."invoices" AS i USING (invoice_id)
WHERE least(abs(p.amount - i.total_amount), abs(p.amount - i.total_amount / 2)) > 0.01
UNION ALL
SELECT 'Ledger postings where debits and credits differ by over 1 cent', count(*) FILTER (gap > 0.01), count(*)
FROM (SELECT abs(sum(debit) - sum(credit)) AS gap FROM ${V}."gl_entries" GROUP BY source_type, source_id)` },
  { title: "Do the finance tables link up?", sql: [["po_lines", "po_number", "purchase_orders"], ["purchase_orders", "supplier_id", "suppliers"], ["purchase_orders", "cost_center_id", "cost_centers"], ["goods_receipts", "po_line_id", "po_lines"], ["invoices", "po_number", "purchase_orders"], ["payments", "invoice_id", "invoices"]]
    .map(([t, c, p]) => `SELECT '${t}.${c} not in ${p}' AS check, count(*) FILTER (${c} NOT IN (SELECT ${c} FROM ${V}."${p}")) AS problems, count(${c}) AS rows_checked FROM ${V}."${t}"`).join("\nUNION ALL ") },
  { title: "Distinct values before and after", sql: [["suppliers", "supplier_name"], ["suppliers", "country_name"], ["suppliers", "payment_terms"], ["purchase_orders", "po_status"], ["purchase_orders", "currency"], ["po_lines", "part_category"], ["po_lines", "unit_of_measure"], ["goods_receipts", "warehouse"], ["payments", "payment_method"]]
    .map(([t, c]) => `SELECT '${t}.${c}' AS column_name, (SELECT count(DISTINCT ${c}) FROM ${B}."${t}") AS bronze, (SELECT count(DISTINCT ${c}) FROM ${V}."${t}") AS silver`).join("\nUNION ALL ") },
];

function BeforeAfter({ theme }: { theme: Theme }) {
  const issues = useSQLQuery(ISSUES_SQL);
  const [pick, setPick] = useDiveState<string>("example", "suppliers|country_name|country_variant");
  const [t, c, i] = pick.split("|");
  const sql = `SELECT raw_value, clean_value, action, count(*) AS n, min(row_id) AS example_row
FROM ${V}."cleaning_log"
WHERE table_name = ${qs(t)} AND column_name = ${qs(c)} AND issue = ${qs(i)}
GROUP BY ALL
ORDER BY n DESC, raw_value
LIMIT 50`;
  const q = useSQLQuery(sql, { placeholderData: () => undefined });
  return (
    <Section id="examples" title="Before and after" note="Pick a problem to see the raw values and what silver holds now. Up to 50 pairs, most common first. Values in [brackets] have leading or trailing spaces." theme={theme}>
      <select value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Problem to show" className="mb-2 h-11 w-full rounded border px-2 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500" style={{ background: theme.control, color: theme.text, borderColor: theme.grid, maxWidth: 520 }}>
        {rowsOf(issues).length === 0 && <option value={pick}>{`${t}.${c}: ${i}`}</option>}
        {rowsOf(issues).map((r) => {
          const v = [r.table_name, r.column_name, r.issue].map(S).join("|");
          return <option key={v} value={v}>{`${S(r.table_name)}.${S(r.column_name)}: ${S(r.issue)} (${fmt(r.n)})`}</option>;
        })}
      </select>
      <State query={q} theme={theme} height={240} empty="Nothing was changed for this problem.">
        <Grid theme={theme} label="Values before and after" head={["Bronze", "Silver", "Action", "Rows", "Example row"]} numeric={[3]}
          rows={rowsOf(q).map((r) => [r.raw_value == null ? null : S(r.raw_value), r.clean_value == null ? null : S(r.clean_value), S(r.action), N(r.n), S(r.example_row)])} />
      </State>
      <Sql sql={sql} theme={theme} />
    </Section>
  );
}

export default function SilverDive() {
  const [dark, setDark] = useState<boolean>(() => typeof window !== "undefined" && !!window.matchMedia?.("(prefers-color-scheme: dark)").matches);
  const theme = dark ? THEMES.dark : THEMES.light;
  const colsQ = useSQLQuery(COLUMNS_SQL);
  const cols: Col[] = useMemo(() => rowsOf(colsQ).map((r) => ({ schema: S(r.schema_name), table: S(r.table_name), name: S(r.column_name), type: S(r.data_type) })), [colsQ.data]);
  const tables = useMemo(() => [...new Map(cols.map((c) => [c.table, { schema: c.schema, table: c.table }])).values()], [cols]);
  const ready = tables.length > 0;
  const counts = useSQLQuery(ready ? `SELECT * FROM (\n${countsSql(tables)}\n) ORDER BY row_count DESC, table_name` : "SELECT 1", { enabled: ready });
  const summary = useSQLQuery(SUMMARY_SQL);
  const score = useSQLQuery(SCORE_SQL);
  const open = useSQLQuery(OPEN_SQL);
  const total = (q: { data?: unknown }, k: string) => rowsOf(q).reduce((a, r) => a + N(r[k]), 0);
  const kpis: [string, string, { isPending?: boolean; isError?: boolean }][] = [
    [`of ${fmt(total(score, "logged"))} logged errors found`, fmt(total(score, "found")), score],
    ["values fixed", fmt(total(summary, "fixed")), summary],
    ["duplicate rows removed", fmt(total(summary, "bronze_rows") - total(summary, "silver_rows")), summary],
    ["values flagged or left empty", fmt(total(summary, "flagged") + total(summary, "left_empty")), summary],
  ];

  return (
    <main className="min-h-screen p-4 md:p-6" style={{ background: theme.canvas, color: theme.text, colorScheme: dark ? "dark" : "light" }}>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div style={{ minWidth: 0 }}>
          <h1 className="text-2xl font-semibold">Finance silver data: cleaning results</h1>
          <p className="text-sm" style={{ color: theme.muted }}>Typed, cleaned copies of the bronze finance tables. Silver changes only when it is rebuilt.</p>
        </div>
        <Button theme={theme} onClick={() => setDark(!dark)}>{dark ? "Light theme" : "Dark theme"}</Button>
      </header>
      <section aria-label="Result of the cleaning" className="mt-6 grid grid-cols-2 gap-4 md:grid-cols-4">
        {kpis.map(([label, value, q], i) => (
          <div key={i}>
            {q.isPending ? <div className="animate-pulse rounded" style={{ height: 40, background: theme.skeleton }} /> : <p className="text-3xl font-bold">{q.isError ? "–" : value}</p>}
            <p className="text-sm" style={{ color: theme.muted }}>{label}</p>
          </div>
        ))}
      </section>

      <Chapter n={1} title="What changed from bronze" theme={theme} />
      <Section id="summary" title="By table" note="Only exact duplicate rows were removed. Flagged and empty values stay in the tables." theme={theme}>
        <State query={summary} theme={theme} height={300} empty="No silver tables found.">
          <Grid theme={theme} label="Changes by table" head={["Table", "Bronze rows", "Silver rows", "Duplicates removed", "Values fixed", "Flagged", "Left empty"]} numeric={[1, 2, 3, 4, 5, 6]}
            rows={rowsOf(summary).map((r) => [S(r.table_name), N(r.bronze_rows), N(r.silver_rows), N(r.bronze_rows) - N(r.silver_rows), N(r.fixed), N(r.flagged), N(r.left_empty)])} />
        </State>
        <Sql sql={SUMMARY_SQL} theme={theme} />
      </Section>
      <BeforeAfter theme={theme} />

      <Chapter n={2} title="What is still open" theme={theme} />
      <Section id="open" title="Values cleaning could not settle" note="These need a decision in gold: leave them out, group them as unknown, or fill them from another table." theme={theme}>
        <State query={open} theme={theme} height={300} empty="Nothing is open.">
          <Grid theme={theme} label="Open problems" head={["Table", "Column", "Problem", "Rows", "Action", "Example"]} numeric={[3]}
            rows={rowsOf(open).map((r) => [S(r.table_name), S(r.column_name), S(r.problem), N(r.n), S(r.action), r.example == null ? "" : S(r.example)])} />
        </State>
        <Sql sql={OPEN_SQL} theme={theme} />
      </Section>

      <Chapter n={3} title="Score against data_quality_log" theme={theme} />
      <Section id="score" title="Every kind of error" note="Found means silver spotted the same problem in the same cell. Not logged counts problems the generator never recorded, mostly spelling variants of codes." theme={theme}>
        <State query={score} theme={theme} height={300} empty="No scores found.">
          <Grid theme={theme} label="Score by error" head={["Table", "Column", "Issue", "Logged", "Found", "Missed", "Not logged", "Fixed", "Removed", "Flagged", "Left empty"]} numeric={[3, 4, 5, 6, 7, 8, 9, 10]}
            rows={rowsOf(score).map((r) => [S(r.table_name), S(r.column_name), S(r.issue), ...["logged", "found", "missed", "extra", "fixed", "removed", "flagged", "left_empty"].map((k) => N(r[k]))])} />
        </State>
        <Sql sql={SCORE_SQL} theme={theme} />
      </Section>

      <Chapter n={4} title="Checks on the cleaned data" theme={theme} />
      {CHECKS.map((d) => <SqlResult key={d.title} title={d.title} sql={d.sql} theme={theme} />)}

      <Chapter n={5} title="Silver tables and their contents" theme={theme} />
      {colsQ.isError && <p role="alert" className="mt-4 text-sm" style={{ color: theme.danger }}>Could not list the tables: {S(colsQ.error)}</p>}
      <TableBrowser theme={theme} cols={cols} counts={counts} />
    </main>
  );
}

