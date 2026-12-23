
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
