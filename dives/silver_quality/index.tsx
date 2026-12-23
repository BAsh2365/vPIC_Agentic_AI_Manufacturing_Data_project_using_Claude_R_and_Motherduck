import { useMemo, useState } from "react";
import { useDiveState, useSQLQuery } from "@motherduck/react-sql-query";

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
