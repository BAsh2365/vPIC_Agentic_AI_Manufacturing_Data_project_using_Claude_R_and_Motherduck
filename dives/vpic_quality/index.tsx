import { useMemo, useState } from "react";
import { useDiveState, useSQLQuery } from "@motherduck/react-sql-query";

export const REQUIRED_DATABASES = [{ type: "database", path: "md:vpic_mirror", alias: "vpic_mirror" }];

const DB = "vpic_mirror";
const SCHEMA = "vpic";
const SCHEMAS = ["vpic", "main"];
const FIRST_TABLE = "make";
const TITLE = "vPIC mirror: contents and quality";
const SUBTITLE = "NHTSA vehicle reference data in vpic_mirror, copied from the local Postgres database.";
const AS_OF_SQL = `SELECT strftime(max(finished_at), '%Y-%m-%d %H:%M') || ' (clock of the PC that ran the copy)' AS as_of FROM "vpic_mirror"."main"."flight_tracker"`;
const MISSING_NOTE = "Many vPIC columns are optional, so NULL here often means not applicable, not an error. Blank means only spaces. Placeholder means text such as N/A, none, unknown or TBD, which can be a real choice in the small lookup tables.";
const MISSPELL_NOTE = "Pairs of names that differ by a single character, ignoring capitals. Names with digits or single-letter words are left out. Some pairs are different companies, so check before merging. Up to 300 pairs.";
const MISSPELL_HEAD = ["Column", "Name", "Similar names", "Rows", "Similar name"];
const KEYS_NOTE = "Duplicate key counts the extra rows beyond the first. Orphaned ID counts rows whose ID has no match in the parent table.";
const DIMENSION_NOTE = "Counts of the main vPIC dimensions, each beside the SQL that produced it.";

const V = `"vpic_mirror"."vpic"`;
const numericElement = `elementid IN (SELECT id FROM ${V}."element" WHERE datatype IN ('int', 'decimal'))`;
const lookupElement = `elementid IN (SELECT id FROM ${V}."element" WHERE coalesce(lookuptable, '') <> '')`;
const updatedFirst = (table: string): Rule => ({ table, column: "updatedon", check: "Updated before it was created", bad: "updatedon < createdon" });
const innerSpaces = (table: string): Rule => ({ table, column: "name", check: "Double space inside the name", bad: "trim(name) LIKE '%  %'" });
const RULES: Rule[] = [
  { table: "wmi", column: "wmi", check: "Not 3 or 6 valid VIN characters", bad: "NOT regexp_full_match(wmi, '([A-HJ-NPR-Z0-9]{3}){1,2}')" },
  { table: "vinexception", column: "vin", check: "Not 17 valid VIN characters", bad: "NOT regexp_full_match(vin, '[A-HJ-NPR-Z0-9]{17}')" },
  { table: "wmiyearvalidchars", column: "char", check: "Character not allowed in a VIN (I, O, Q or a symbol other than |)", bad: `"char" <> '|' AND NOT regexp_full_match("char", '[A-HJ-NPR-Z0-9]')` },
  { table: "pattern", column: "attributeid", check: "Text where the element expects a number", bad: `${numericElement} AND TRY_CAST(attributeid AS DOUBLE) IS NULL` },
  { table: "pattern", column: "attributeid", check: "Lookup value that is not a whole number", bad: `${lookupElement} AND TRY_CAST(attributeid AS INTEGER) IS NULL` },
  { table: "vehiclespecpattern", column: "attributeid", check: "Text where the element expects a number", bad: `${numericElement} AND TRY_CAST(attributeid AS DOUBLE) IS NULL` },
  { table: "vehiclespecpattern", column: "attributeid", check: "Lookup value that is not a whole number", bad: `${lookupElement} AND TRY_CAST(attributeid AS INTEGER) IS NULL` },
  { table: "wmi_vinschema", column: "yearfrom", check: "Start year after end year", bad: "yearfrom > yearto" },
  { table: "vehiclespecschema_year", column: "year", check: "Year outside 1980 to 2028", bad: "year NOT BETWEEN 1980 AND 2028" },
  innerSpaces("manufacturer"), innerSpaces("make"), innerSpaces("model"), innerSpaces("vinschema"),
  updatedFirst("make"), updatedFirst("model"), updatedFirst("pattern"), updatedFirst("vinschema"), updatedFirst("wmi"), updatedFirst("vehiclespecschema"),
];

const CASE_COLUMNS: [string, string][] = [
  ["manufacturer", "name"], ["make", "name"], ["model", "name"], ["enginemodel", "name"], ["vinschema", "name"], ["country", "name"],
  ["bodystyle", "name"], ["trailerbodytype", "name"], ["defs_make", "def"], ["defs_model", "def"], ["defs_body", "def"], ["element", "groupname"], ["element", "datatype"],
];
const KEYS: KeyRule[] = [
  ...["manufacturer", "make", "model", "wmi", "vinschema", "pattern", "element", "country", "vehicletype", "make_model", "manufacturer_make", "wmi_vinschema", "vehiclespecschema", "vehiclespecpattern", "vspecschemapattern", "wmiyearvalidchars"].map((table) => ({ table, cols: ["id"] })),
  { table: "manufacturer", cols: ["name"] }, { table: "make", cols: ["name"] }, { table: "wmi", cols: ["wmi"] }, { table: "vinexception", cols: ["vin"] },
  { table: "wmi_make", cols: ["wmiid", "makeid"] }, { table: "make_model", cols: ["makeid", "modelid"] }, { table: "manufacturer_make", cols: ["manufacturerid", "makeid"] },
];
const fk = (table: string, column: string, parent: string, parentColumn = "id"): FkRule => ({ table, column, parent: `${V}."${parent}"`, parentColumn });
const FKS: FkRule[] = [
  fk("wmi", "manufacturerid", "manufacturer"), fk("wmi", "makeid", "make"), fk("wmi", "vehicletypeid", "vehicletype"), fk("wmi", "countryid", "country"),
  fk("wmi_make", "wmiid", "wmi"), fk("wmi_make", "makeid", "make"), fk("make_model", "makeid", "make"), fk("make_model", "modelid", "model"),
  fk("manufacturer_make", "manufacturerid", "manufacturer"), fk("manufacturer_make", "makeid", "make"), fk("wmi_vinschema", "wmiid", "wmi"), fk("wmi_vinschema", "vinschemaid", "vinschema"),
  fk("pattern", "vinschemaid", "vinschema"), fk("pattern", "elementid", "element"), fk("vehiclespecschema", "makeid", "make"), fk("vehiclespecschema", "vehicletypeid", "vehicletype"),
  fk("vehiclespecschema_model", "vehiclespecschemaid", "vehiclespecschema"), fk("vehiclespecschema_model", "modelid", "model"), fk("vehiclespecschema_year", "vehiclespecschemaid", "vehiclespecschema"),
  fk("vspecschemapattern", "schemaid", "vehiclespecschema"), fk("vehiclespecpattern", "vspecschemapatternid", "vspecschemapattern"), fk("vehiclespecpattern", "elementid", "element"),
  fk("enginemodelpattern", "enginemodelid", "enginemodel"), fk("enginemodelpattern", "elementid", "element"), fk("defaultvalue", "elementid", "element"), fk("defaultvalue", "vehicletypeid", "vehicletype"),
  fk("wmiyearvalidchars", "wmi", "wmi", "wmi"),
];

const MISSPELL_SQL = `WITH names AS (
  SELECT 'manufacturer.name' AS col, trim(name) AS v FROM ${V}."manufacturer"
  UNION ALL SELECT 'make.name', trim(name) FROM ${V}."make"
), spellings AS (
  SELECT col, lower(v) AS k, any_value(v) AS v, count(*) AS n FROM names
  WHERE length(v) >= 8 AND NOT regexp_matches(v, '[0-9]|\\b[A-Za-z]\\b')
  GROUP BY ALL
)
SELECT a.col, a.v AS meant, count(*) AS spellings, sum(b.n) AS rows_affected,
  array_to_string(list(b.v ORDER BY b.v), ',  ') AS examples
FROM spellings AS a JOIN spellings AS b
  ON a.col = b.col AND left(a.k, 4) = left(b.k, 4) AND a.k < b.k
 AND abs(length(a.k) - length(b.k)) <= 1 AND damerau_levenshtein(a.k, b.k) = 1
GROUP BY a.col, a.v
ORDER BY a.col DESC, meant
LIMIT 300`;

const DIMENSIONS = [
  { title: "Mirrored tables, without the flight_tracker log", sql: `SELECT count(DISTINCT source_table) AS mirrored_tables, sum(rows_loaded) AS rows_loaded
FROM "vpic_mirror"."main"."flight_tracker"
WHERE run_id = (SELECT arg_max(run_id, finished_at) FROM "vpic_mirror"."main"."flight_tracker")` },
  { title: "Main dimensions", sql: `SELECT 'Manufacturers' AS dimension, count(*) AS total, count(DISTINCT lower(trim(name))) AS distinct_names FROM ${V}."manufacturer"
UNION ALL SELECT 'Makes', count(*), count(DISTINCT lower(trim(name))) FROM ${V}."make"
UNION ALL SELECT 'Models', count(*), count(DISTINCT lower(trim(name))) FROM ${V}."model"
UNION ALL SELECT 'WMI codes', count(*), count(DISTINCT wmi) FROM ${V}."wmi"
UNION ALL SELECT 'VIN schemas', count(*), count(DISTINCT lower(trim(name))) FROM ${V}."vinschema"
UNION ALL SELECT 'Vehicle types', count(*), count(DISTINCT lower(trim(name))) FROM ${V}."vehicletype"
UNION ALL SELECT 'Countries', count(*), count(DISTINCT lower(trim(name))) FROM ${V}."country"
UNION ALL SELECT 'Body styles', count(*), count(DISTINCT lower(trim(name))) FROM ${V}."bodystyle"
UNION ALL SELECT 'Decoded elements', count(*), count(DISTINCT lower(trim(name))) FROM ${V}."element"` },
  { title: "WMI codes by vehicle type", sql: `SELECT coalesce(t.name, 'No vehicle type') AS vehicle_type,
  count(*) AS wmi_codes, count(DISTINCT w.manufacturerid) AS manufacturers
FROM ${V}."wmi" AS w
LEFT JOIN ${V}."vehicletype" AS t ON t.id = w.vehicletypeid
GROUP BY ALL ORDER BY wmi_codes DESC` },
  { title: "Countries with the most WMI codes", sql: `SELECT coalesce(c.name, 'No country') AS country, count(*) AS wmi_codes
FROM ${V}."wmi" AS w
LEFT JOIN ${V}."country" AS c ON c.id = w.countryid
GROUP BY ALL ORDER BY wmi_codes DESC LIMIT 10` },
  { title: "Makes with the most models", sql: `SELECT m.name AS make, count(DISTINCT mm.modelid) AS models
FROM ${V}."make_model" AS mm
JOIN ${V}."make" AS m ON m.id = mm.makeid
GROUP BY ALL ORDER BY models DESC, make LIMIT 10` },
  { title: "Elements with the most VIN patterns", sql: `SELECT e.name AS element, count(*) AS patterns, count(DISTINCT p.vinschemaid) AS vin_schemas
FROM ${V}."pattern" AS p
JOIN ${V}."element" AS e ON e.id = p.elementid
GROUP BY ALL ORDER BY patterns DESC LIMIT 10` },
  { title: "Model years covered", sql: `SELECT 'VIN schemas (start year)' AS source, min(yearfrom) AS first_year, max(yearfrom) AS last_year FROM ${V}."wmi_vinschema"
UNION ALL SELECT 'Vehicle spec schemas', min(year), max(year) FROM ${V}."vehiclespecschema_year"` },
];

const TEXT_NUMBERS_SQL = `SELECT e.name AS element, count(*) AS n, count(DISTINCT p.attributeid) AS different_values,
  array_to_string((list(DISTINCT p.attributeid ORDER BY p.attributeid))[1:5], ',  ') AS examples
FROM ${V}."pattern" AS p
JOIN ${V}."element" AS e ON e.id = p.elementid
WHERE e.datatype IN ('int', 'decimal') AND TRY_CAST(p.attributeid AS DOUBLE) IS NULL
GROUP BY ALL ORDER BY n DESC`;

function Extra({ theme }: { theme: Theme; rules: ReturnType<typeof useSQLQuery>; missing: ReturnType<typeof useSQLQuery> }) {
  return <QueryTable id="textnumbers" title="Numeric elements holding text, by element" note="Rows in pattern where the element is defined as a number but attributeid is not one." theme={theme} sql={TEXT_NUMBERS_SQL} head={["Element", "Rows", "Different values", "Examples"]} numeric={[1, 2]} pick={(r) => [S(r.element), N(r.n), N(r.different_values), S(r.examples)]} empty="Every numeric element holds numbers." />;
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
