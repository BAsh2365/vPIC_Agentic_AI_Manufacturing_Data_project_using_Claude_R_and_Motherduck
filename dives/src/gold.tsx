export const REQUIRED_DATABASES = [{ type: "database", path: "md:vPIC_finance_data_synthetic", alias: "vPIC_finance_data_synthetic" }];

const DB = "vPIC_finance_data_synthetic";
const SCHEMA = "gold";
const SCHEMAS = ["gold"];
const FIRST_TABLE = "ml_receipts";
const G = `"vPIC_finance_data_synthetic"."gold"`;

const LINEAGE: { table: string; from: string; grain: string; how: string }[] = [
  { table: "settings", from: "Typed in by hand", grain: "The whole project",
    how: "Not from your data. These are choices: a 5% failure threshold, a $1,000,000 budget per plant, the train, valid and test dates, and how strongly small groups are pulled towards the average." },
  { table: "fx_rates", from: "silver: gl_entries, goods_receipts, po_lines, purchase_orders", grain: "One currency",
    how: "The ledger posts every delivery in USD. Dividing that posting by quantity × price gives the exchange rate the ledger used. The table keeps the median per currency." },
  { table: "receipts", from: "silver: goods_receipts, po_lines, purchase_orders, suppliers, cost_centers, gl_entries; vpic_mirror: manufacturer, make, model; gold: settings, fx_rates", grain: "One delivery",
    how: "Joins each delivery to its order, supplier, plant, brand and model, and converts amounts to USD. Gaps are filled only where another table states the same fact, such as the model named in the part description." },
  { table: "ml_receipts", from: "gold: receipts, settings", grain: "One delivery whose order has a date",
    how: "Keeps what was known when the order was placed, and adds past failure rates counted only from deliveries that arrived before the order date. Outcomes start with y_." },
  { table: "failure_rates", from: "gold: receipts", grain: "One supplier, brand, model, plant or part",
    how: "Counts high-failure deliveries per group, with a 95% range. Each group is compared with the failures expected from its own delivery sizes, because some sizes cross the 5% cutoff more easily than others." },
  { table: "plant_budget", from: "gold: receipts, settings", grain: "One part category at one plant",
    how: "Splits the $1,000,000 by what the plant spent on each part before 2025, then multiplies by that part's average reject cost." },
  { table: "supplier_options", from: "gold: receipts, settings", grain: "One supplier of one part category",
    how: "Puts each supplier's results before 2025 (base_) next to its 2025 results (test_), to check whether picking on past results would have worked." },
];

const KPI_SQL = `SELECT count(*) AS deliveries,
  avg(high_failure::INTEGER) AS high_failure_rate,
  1000000 * sum(rejected_cost_usd) / sum(received_value_usd) AS reject_cost_per_million,
  (SELECT count(*) FROM ${G}."failure_rates" WHERE unusually_high) AS flagged,
  (SELECT count(*) FROM ${G}."failure_rates") AS groups
FROM ${G}."receipts"`;

const SIZE_SQL = `SELECT qty_ordered, count(*) AS deliveries, avg(high_failure::INTEGER) AS high_failure_rate
FROM ${G}."receipts"
WHERE qty_ordered IS NOT NULL
GROUP BY ALL
ORDER BY qty_ordered`;

const PERSIST_SQL = `WITH ranked AS (
  SELECT *, ntile(4) OVER (PARTITION BY part_category ORDER BY base_failure_rate_smoothed, supplier_id) AS quarter
  FROM ${G}."supplier_options"
  WHERE base_receipts >= 5
)
SELECT CASE quarter WHEN 1 THEN '1 (lowest smoothed rate)' WHEN 4 THEN '4 (highest smoothed rate)' ELSE quarter::VARCHAR END AS supplier_group,
  round(100 * sum(base_failures) / sum(base_receipts), 1) AS pct_high_failure_before_2025,
  round(100 * sum(test_failures) / sum(test_receipts), 1) AS pct_high_failure_in_2025
FROM ranked
GROUP BY quarter
ORDER BY quarter`;

const SPLIT_SQL = `SELECT split, min(order_date)::VARCHAR AS first_order, max(order_date)::VARCHAR AS last_order,
  count(*) AS deliveries, sum(y_high_failure)::BIGINT AS high_failures,
  round(100 * avg(y_high_failure), 2) AS pct_high_failure
FROM ${G}."ml_receipts"
GROUP BY ALL
ORDER BY first_order`;

const PLANTS_SQL = `SELECT plant_id::VARCHAR AS plant_id, any_value(plant_name) AS plant_name, sum(past_spend_usd) AS spend
FROM ${G}."plant_budget"
GROUP BY ALL
ORDER BY spend DESC`;

const LEVELS: [string, string][] = [["supplier", "Suppliers"], ["make", "Brands"], ["model", "Models"], ["plant", "Plants"], ["part_category", "Parts"]];
const pct = (v: unknown, d = 1) => `${(100 * N(v)).toFixed(d)}%`;
const usd = (v: unknown) => `$${Math.round(N(v)).toLocaleString("en-US")}`;

function Lineage({ theme }: { theme: Theme }) {
  const [pick, setPick] = useDiveState<string>("source", "receipts");
  const t = LINEAGE.find((x) => x.table === pick) ?? LINEAGE[0];
  return (
    <>
      <Section id="lineage" title="All seven tables" note="Select a table to see how it was made and the SQL that built it." theme={theme}>
        <Grid theme={theme} label="Where each gold table came from" maxHeight={460} head={["Table", "One row is", "Made from"]} onRow={(i) => setPick(LINEAGE[i].table)} selected={LINEAGE.indexOf(t)}
          rows={LINEAGE.map((x) => [x.table, x.grain, x.from])} />
      </Section>
      <Section id="how" title={`How ${t.table} was made`} note={t.how} theme={theme}>
        <div key={t.table}><Sql sql={GOLD_SQL[t.table].sql} theme={theme} open /></div>
        <p className="mt-1 text-sm" style={{ color: theme.muted }}>From {GOLD_SQL[t.table].file} in the project. Copied into this Dive when it was published.</p>
      </Section>
    </>
  );
}

function SizeBars({ theme }: { theme: Theme }) {
  const q = useSQLQuery(SIZE_SQL);
  const rows = rowsOf(q);
  const max = Math.max(...rows.map((r) => N(r.high_failure_rate)), 0.0001);
  return (
    <Section id="size" title="High-failure deliveries by order size" note="The only clear pattern, and it comes from the 5% cutoff. One reject in 10 pieces is already 10%. Many larger deliveries have rejects of exactly 5%, which counts, but 12 of 250 is 4.8%, which does not." theme={theme}>
      <State query={q} theme={theme} height={260} empty="No deliveries.">
        <ul aria-label="Share of deliveries with high failure, by pieces ordered" style={{ maxWidth: 640 }}>
          {rows.map((r) => (
            <li key={S(r.qty_ordered)} className="flex items-center gap-3 py-1 text-sm" title={`${fmt(r.deliveries)} deliveries`}>
              <span className="text-right tabular-nums" style={{ width: 84, flexShrink: 0, color: theme.muted }}>{fmt(r.qty_ordered)} pieces</span>
              <span className="flex flex-1 items-center gap-2" style={{ minWidth: 0 }}>
                <span aria-hidden="true" style={{ width: `${(80 * N(r.high_failure_rate)) / max}%`, minWidth: 1, height: 16, background: theme.accent, borderRadius: "0 4px 4px 0" }} />
                <span className="tabular-nums">{pct(r.high_failure_rate)}</span>
              </span>
            </li>
          ))}
        </ul>
      </State>
      <Sql sql={SIZE_SQL} theme={theme} />
    </Section>
  );
}

function Rates({ theme }: { theme: Theme }) {
  const [level, setLevel] = useDiveState<string>("level", "supplier");
  const sql = `SELECT name, receipts, high_failures, expected_failures, high_failure_rate, rate_low, rate_high, z_score, unusually_high
FROM ${G}."failure_rates"
WHERE level = ${qs(level)} AND expected_failures >= 5
ORDER BY z_score DESC
LIMIT 25`;
  const q = useSQLQuery(sql, { placeholderData: () => undefined });
  return (
    <Section id="rates" title="Highest compared with what their delivery sizes predict" note="Top 25 groups with at least 5 expected failures. A group is flagged at 4 standard deviations, because some of thousands of groups look bad by luck." theme={theme}>
      <div className="mb-2 flex flex-wrap gap-2" role="group" aria-label="Group by">
        {LEVELS.map(([v, l]) => <Button key={v} theme={theme} on={level === v} aria-pressed={level === v} onClick={() => setLevel(v)}>{l}</Button>)}
      </div>
      <State query={q} theme={theme} height={300} empty="No group is large enough to judge.">
        <Grid theme={theme} label="Failure rates" head={["Name", "Deliveries", "High failures", "Expected", "Rate", "95% range", "Std. deviations", "Flagged"]} numeric={[1, 2, 3, 4, 5, 6]}
          rows={rowsOf(q).map((r) => [S(r.name), N(r.receipts), N(r.high_failures), N(r.expected_failures).toFixed(1), pct(r.high_failure_rate), `${pct(r.rate_low)} – ${pct(r.rate_high)}`, N(r.z_score).toFixed(1), r.unusually_high === true || r.unusually_high === "true" ? "Yes" : "No"])} />
      </State>
      <Sql sql={sql} theme={theme} />
    </Section>
  );
}

function Budget({ theme }: { theme: Theme }) {
  const plants = useSQLQuery(PLANTS_SQL);
  const [pick, setPick] = useDiveState<string>("plant", "");
  const plant = /^\d+$/.test(pick) ? pick : S(rowsOf(plants)[0]?.plant_id);   // pick comes from the URL, so only accept a number
  const sql = `SELECT part_category, past_spend_usd, spend_share, budget_usd, reject_cost_rate, expected_rejected_usd
FROM ${G}."plant_budget"
WHERE plant_id = ${plant || "NULL"}
ORDER BY budget_usd DESC`;
  const q = useSQLQuery(sql, { enabled: plant !== "", placeholderData: () => undefined });
  const sum = (k: string) => rowsOf(q).reduce((a, r) => a + N(r[k]), 0);
  return (
    <Section id="budget" title="One plant's budget by part" note="The split follows past spending. It is a starting point, not a recommendation. Reject cost leaves out downtime and rework, which the data does not have." theme={theme}>
      <select value={plant} onChange={(e) => setPick(e.target.value)} aria-label="Plant" className="mb-2 h-11 w-full rounded border px-2 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500" style={{ background: theme.control, color: theme.text, borderColor: theme.grid, maxWidth: 420 }}>
        {rowsOf(plants).map((r) => <option key={S(r.plant_id)} value={S(r.plant_id)}>{S(r.plant_name)}</option>)}
      </select>
      <State query={plants.isError ? plants : q} theme={theme} height={300} empty="This plant has no past orders.">
        <p className="mb-2 text-sm"><b>{usd(sum("expected_rejected_usd"))}</b> of the {usd(sum("budget_usd"))} budget is expected to go to rejected parts.</p>
        <Grid theme={theme} label="Budget by part" head={["Part", "Spent before 2025", "Share", "Budget", "Reject cost rate", "Expected reject cost"]} numeric={[1, 2, 3, 4, 5]}
          rows={rowsOf(q).map((r) => [S(r.part_category), usd(r.past_spend_usd), pct(r.spend_share), usd(r.budget_usd), pct(r.reject_cost_rate, 2), usd(r.expected_rejected_usd)])} />
      </State>
      <Sql sql={sql} theme={theme} />
    </Section>
  );
}

export default function GoldDive() {
  const [dark, setDark] = useState<boolean>(() => typeof window !== "undefined" && !!window.matchMedia?.("(prefers-color-scheme: dark)").matches);
  const theme = dark ? THEMES.dark : THEMES.light;
  const colsQ = useSQLQuery(COLUMNS_SQL);
  const cols: Col[] = useMemo(() => rowsOf(colsQ).map((r) => ({ schema: S(r.schema_name), table: S(r.table_name), name: S(r.column_name), type: S(r.data_type) })), [colsQ.data]);
  const tables = useMemo(() => [...new Map(cols.map((c) => [c.table, { schema: c.schema, table: c.table }])).values()], [cols]);
  const ready = tables.length > 0;
  const counts = useSQLQuery(ready ? `SELECT * FROM (\n${countsSql(tables)}\n) ORDER BY row_count DESC, table_name` : "SELECT 1", { enabled: ready });
  const kpi = useSQLQuery(KPI_SQL);
  const k = rowsOf(kpi)[0] ?? {};
  const kpis: [string, string][] = [
    ["deliveries", fmt(k.deliveries)],
    ["had 5% or more rejected", pct(k.high_failure_rate)],
    ["reject cost per $1,000,000 spent", usd(k.reject_cost_per_million)],
    [`of ${fmt(k.groups)} groups flagged as unusually high`, fmt(k.flagged)],
  ];

  return (
    <main className="min-h-screen p-4 md:p-6" style={{ background: theme.canvas, color: theme.text, colorScheme: dark ? "dark" : "light" }}>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div style={{ minWidth: 0 }}>
          <h1 className="text-2xl font-semibold">Finance gold data: sources, SQL and results</h1>
          <p className="text-sm" style={{ color: theme.muted }}>Built from the silver tables. The data is synthetic, and failure means parts rejected on delivery, not cars failing on the road.</p>
        </div>
        <Button theme={theme} onClick={() => setDark(!dark)}>{dark ? "Light theme" : "Dark theme"}</Button>
      </header>
      <section aria-label="Key figures" className="mt-6 grid grid-cols-2 gap-4 md:grid-cols-4">
        {kpis.map(([label, value], i) => (
          <div key={i}>
            {kpi.isPending ? <div className="animate-pulse rounded" style={{ height: 40, background: theme.skeleton }} /> : <p className="text-3xl font-bold">{kpi.isError ? "–" : value}</p>}
            <p className="text-sm" style={{ color: theme.muted }}>{label}</p>
          </div>
        ))}
      </section>

      <Chapter n={1} title="Where the tables came from" theme={theme} />
      <Lineage theme={theme} />
      <Chapter n={2} title="What fails more often" theme={theme} />
      <SizeBars theme={theme} />
      <Rates theme={theme} />
      <Chapter n={3} title="The $1,000,000 plant budget" theme={theme} />
      <Budget theme={theme} />
      <SqlResult title="Did past supplier results predict 2025?" sql={PERSIST_SQL} theme={theme} />
      <Chapter n={4} title="The table for modeling" theme={theme} />
      <SqlResult title="Train, valid and test rows in ml_receipts" sql={SPLIT_SQL} theme={theme} />
      <Chapter n={5} title="Gold tables and their contents" theme={theme} />
      {colsQ.isError && <p role="alert" className="mt-4 text-sm" style={{ color: theme.danger }}>Could not list the tables: {S(colsQ.error)}</p>}
      <TableBrowser theme={theme} cols={cols} counts={counts} />
    </main>
  );
}

