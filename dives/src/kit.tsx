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
