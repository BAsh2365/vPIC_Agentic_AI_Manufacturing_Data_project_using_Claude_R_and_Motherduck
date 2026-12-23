import { useMemo, useState } from "react";
import { useDiveState, useSQLQuery } from "@motherduck/react-sql-query";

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

const GOLD_SQL: Record<string, { file: string; sql: string }> = {
  "settings": {
    "file": "gold/sql/01_settings.sql",
    "sql": "CREATE OR REPLACE TABLE gold.settings AS\nSELECT\n  0.05::DOUBLE AS failure_rate_threshold,   -- a receipt is a \"high failure\" when rejected / received is at least this\n  1000000::DOUBLE AS plant_budget_usd,      -- yearly parts budget for one plant\n  DATE '2024-01-01' AS valid_from,          -- orders before this train the model\n  DATE '2025-01-01' AS test_from,           -- orders from here on are only for the final test\n  20::DOUBLE AS smoothing_receipts;         -- small groups are pulled towards the average as if they had this many average receipts more"
  },
  "fx_rates": {
    "file": "gold/sql/02_receipts.sql",
    "sql": "-- Exchange rates: receipts are posted to account 1400 in USD, so posting / (quantity * price) is the rate the ledger used.\nCREATE OR REPLACE TABLE gold.fx_rates AS\nSELECT p.currency, median(g.debit / (r.qty_received * l.unit_price)) AS usd_per_unit, count(*) AS receipts_used\nFROM silver.gl_entries AS g\nJOIN silver.goods_receipts AS r ON r.receipt_id = g.source_id\nJOIN silver.po_lines AS l USING (po_line_id)\nJOIN silver.purchase_orders AS p USING (po_number)\nWHERE g.source_type = 'goods_receipt' AND g.account_code = '1400' AND r.qty_received * l.unit_price > 0\nGROUP BY ALL ORDER BY ALL;"
  },
  "receipts": {
    "file": "gold/sql/02_receipts.sql",
    "sql": "-- One row per goods receipt, with everything known about it. Holds the outcome, so it is not a model input.\n-- Gaps in silver are filled only where another table gives the same fact:\n--   manufacturer <- the order's cost center; model <- the vehicle named in the part description;\n--   brand <- the model's brand; received date <- the ledger posting of the receipt.\nCREATE OR REPLACE TABLE gold.receipts AS\nWITH lines AS (\n  SELECT *, substr(part_description, length(part_category) + 6) AS vehicle FROM silver.po_lines\n),\nvehicle_model AS (\n  SELECT vehicle, min(model_id) AS model_id FROM lines WHERE model_id_valid GROUP BY ALL HAVING count(DISTINCT model_id) = 1\n),\nmodel_make AS (\n  SELECT l.model_id, min(p.make_id) AS make_id\n  FROM lines AS l JOIN silver.purchase_orders AS p USING (po_number)\n  WHERE l.model_id_valid AND p.make_id_valid GROUP BY ALL HAVING count(DISTINCT p.make_id) = 1\n),\nfilled_lines AS (\n  SELECT l.* EXCLUDE (model_id), CASE WHEN l.model_id_valid THEN l.model_id ELSE v.model_id END AS model_id\n  FROM lines AS l LEFT JOIN vehicle_model AS v USING (vehicle)\n),\norder_make AS (\n  SELECT l.po_number, min(m.make_id) AS make_id FROM filled_lines AS l JOIN model_make AS m USING (model_id) GROUP BY ALL\n),\nposted AS (\n  SELECT source_id AS receipt_id, min(entry_date) AS entry_date FROM silver.gl_entries WHERE source_type = 'goods_receipt' GROUP BY ALL\n)\nSELECT r.receipt_id, r.po_line_id, l.po_number,\n  p.supplier_id, s.supplier_name, s.country_name AS supplier_country, s.payment_terms,\n  c.manufacturer_id AS plant_id, mf.name AS plant_name, c.plant_country_id, p.cost_center_id,\n  mk.id AS make_id, mk.name AS make_name, l.model_id, mo.name AS model_name,\n  l.part_category, l.unit_of_measure, p.order_date, l.requested_delivery_date,\n  coalesce(r.received_date, g.entry_date) AS received_date,\n  date_diff('day', l.requested_delivery_date, coalesce(r.received_date, g.entry_date)) AS days_late,\n  r.warehouse, l.quantity AS qty_ordered, r.qty_received, r.qty_rejected,\n  r.qty_rejected / r.qty_received AS reject_rate,\n  r.qty_rejected >= t.failure_rate_threshold * r.qty_received AS high_failure,\n  p.currency, l.unit_price * f.usd_per_unit AS unit_price_usd,\n  r.qty_received * l.unit_price * f.usd_per_unit AS received_value_usd,\n  r.qty_rejected * l.unit_price * f.usd_per_unit AS rejected_cost_usd\nFROM silver.goods_receipts AS r\nCROSS JOIN gold.settings AS t\nJOIN filled_lines AS l USING (po_line_id)\nJOIN silver.purchase_orders AS p USING (po_number)\nJOIN silver.suppliers AS s USING (supplier_id)\nJOIN silver.cost_centers AS c USING (cost_center_id)\nLEFT JOIN gold.fx_rates AS f ON f.currency = p.currency\nLEFT JOIN order_make AS om ON om.po_number = p.po_number\nLEFT JOIN posted AS g USING (receipt_id)\nLEFT JOIN vpic_mirror.vpic.manufacturer AS mf ON mf.id = c.manufacturer_id\nLEFT JOIN vpic_mirror.vpic.make AS mk ON mk.id = CASE WHEN p.make_id_valid THEN p.make_id ELSE om.make_id END\nLEFT JOIN vpic_mirror.vpic.model AS mo ON mo.id = l.model_id\nORDER BY r.receipt_id;"
  },
  "ml_receipts": {
    "file": "gold/sql/03_ml_receipts.sql",
    "sql": "-- The modeling table: one row per receipt whose order has a date.\n-- Every column is known when the order is placed, except the outcomes, which all start with y_.\n-- Histories count only receipts that arrived before the order date. The average they are smoothed\n-- towards comes from receipts before valid_from, so it never sees validation or test outcomes.\nCREATE OR REPLACE TABLE gold.ml_receipts AS\nWITH supplier_day AS (\n  SELECT supplier_id, received_date, sum(count(*)) OVER w AS n, sum(sum(high_failure::INTEGER)) OVER w AS f\n  FROM gold.receipts WHERE supplier_id IS NOT NULL AND received_date IS NOT NULL\n  GROUP BY supplier_id, received_date WINDOW w AS (PARTITION BY supplier_id ORDER BY received_date)\n),\nmake_day AS (\n  SELECT make_id, received_date, sum(count(*)) OVER w AS n, sum(sum(high_failure::INTEGER)) OVER w AS f\n  FROM gold.receipts WHERE make_id IS NOT NULL AND received_date IS NOT NULL\n  GROUP BY make_id, received_date WINDOW w AS (PARTITION BY make_id ORDER BY received_date)\n),\nmodel_day AS (\n  SELECT model_id, received_date, sum(count(*)) OVER w AS n, sum(sum(high_failure::INTEGER)) OVER w AS f\n  FROM gold.receipts WHERE model_id IS NOT NULL AND received_date IS NOT NULL\n  GROUP BY model_id, received_date WINDOW w AS (PARTITION BY model_id ORDER BY received_date)\n),\nplant_day AS (\n  SELECT plant_id, received_date, sum(count(*)) OVER w AS n, sum(sum(high_failure::INTEGER)) OVER w AS f\n  FROM gold.receipts WHERE plant_id IS NOT NULL AND received_date IS NOT NULL\n  GROUP BY plant_id, received_date WINDOW w AS (PARTITION BY plant_id ORDER BY received_date)\n),\naverage AS (\n  SELECT avg(high_failure::INTEGER) AS rate FROM gold.receipts, gold.settings WHERE received_date < valid_from\n)\nSELECT r.receipt_id, r.order_date,\n  CASE WHEN r.order_date < t.valid_from THEN 'train' WHEN r.order_date < t.test_from THEN 'valid' ELSE 'test' END AS split,\n  r.supplier_id, r.make_id, r.model_id, r.plant_id, r.part_category,\n  r.supplier_country, r.payment_terms, r.plant_country_id, r.currency, r.unit_of_measure,\n  r.qty_ordered, r.unit_price_usd, r.qty_ordered * r.unit_price_usd AS order_value_usd,\n  date_diff('day', r.order_date, r.requested_delivery_date) AS promised_days,\n  month(r.order_date) AS order_month,\n  coalesce(supplier_day.n, 0)::INTEGER AS supplier_prior_receipts,\n  (coalesce(supplier_day.f, 0) + t.smoothing_receipts * a.rate) / (coalesce(supplier_day.n, 0) + t.smoothing_receipts) AS supplier_prior_failure_rate,\n  coalesce(make_day.n, 0)::INTEGER AS make_prior_receipts,\n  (coalesce(make_day.f, 0) + t.smoothing_receipts * a.rate) / (coalesce(make_day.n, 0) + t.smoothing_receipts) AS make_prior_failure_rate,\n  coalesce(model_day.n, 0)::INTEGER AS model_prior_receipts,\n  (coalesce(model_day.f, 0) + t.smoothing_receipts * a.rate) / (coalesce(model_day.n, 0) + t.smoothing_receipts) AS model_prior_failure_rate,\n  coalesce(plant_day.n, 0)::INTEGER AS plant_prior_receipts,\n  (coalesce(plant_day.f, 0) + t.smoothing_receipts * a.rate) / (coalesce(plant_day.n, 0) + t.smoothing_receipts) AS plant_prior_failure_rate,\n  r.high_failure::INTEGER AS y_high_failure,\n  (r.qty_rejected > 0)::INTEGER AS y_any_reject,\n  r.reject_rate AS y_reject_rate,\n  r.rejected_cost_usd AS y_rejected_cost_usd\nFROM gold.receipts AS r\nCROSS JOIN gold.settings AS t\nCROSS JOIN average AS a\nASOF LEFT JOIN supplier_day ON supplier_day.supplier_id = r.supplier_id AND r.order_date > supplier_day.received_date\nASOF LEFT JOIN make_day ON make_day.make_id = r.make_id AND r.order_date > make_day.received_date\nASOF LEFT JOIN model_day ON model_day.model_id = r.model_id AND r.order_date > model_day.received_date\nASOF LEFT JOIN plant_day ON plant_day.plant_id = r.plant_id AND r.order_date > plant_day.received_date\nWHERE r.order_date IS NOT NULL\nORDER BY r.order_date, r.receipt_id;"
  },
  "failure_rates": {
    "file": "gold/sql/04_failure_rates.sql",
    "sql": "-- Failure rate of every supplier, brand, model, plant and part category, over all years.\n-- For reports, not as model inputs: it includes the test year.\n-- One rejected piece is 10% of a 10-piece receipt but 0.1% of 1,000, so each group is compared with the\n-- failures expected from its own receipt sizes, not with the plain average.\nCREATE OR REPLACE TABLE gold.failure_rates AS\nWITH scored AS (\n  SELECT *, avg(high_failure::INTEGER) OVER (PARTITION BY qty_received) AS p FROM gold.receipts\n),\nlong AS (\n  SELECT 'supplier' AS level, supplier_id::VARCHAR AS id, supplier_name AS name, * FROM scored WHERE supplier_id IS NOT NULL\n  UNION ALL SELECT 'make' AS level, make_id::VARCHAR AS id, make_name AS name, * FROM scored WHERE make_id IS NOT NULL\n  UNION ALL SELECT 'model' AS level, model_id::VARCHAR AS id, model_name AS name, * FROM scored WHERE model_id IS NOT NULL\n  UNION ALL SELECT 'plant' AS level, plant_id::VARCHAR AS id, plant_name AS name, * FROM scored WHERE plant_id IS NOT NULL\n  UNION ALL SELECT 'part_category' AS level, part_category::VARCHAR AS id, part_category AS name, * FROM scored WHERE part_category IS NOT NULL\n),\ngrouped AS (\n  SELECT level, id, any_value(name) AS name, count(*) AS receipts, count_if(high_failure) AS high_failures,\n    sum(p) AS expected_failures, sum(p * (1 - p)) AS variance,\n    sum(qty_rejected) / sum(qty_received) AS unit_reject_rate,\n    sum(received_value_usd) AS received_value_usd, sum(rejected_cost_usd) AS rejected_cost_usd\n  FROM long GROUP BY level, id\n),\nrates AS (\n  SELECT *, high_failures / receipts AS high_failure_rate, 1.96 * 1.96 AS z2 FROM grouped\n)\nSELECT level, id, name, receipts, high_failures, high_failure_rate,\n  -- 95% Wilson interval\n  least(high_failure_rate, greatest(0, (high_failure_rate + z2 / (2 * receipts) - 1.96 * sqrt(high_failure_rate * (1 - high_failure_rate) / receipts + z2 / (4 * receipts * receipts))) / (1 + z2 / receipts))) AS rate_low,\n  greatest(high_failure_rate, least(1, (high_failure_rate + z2 / (2 * receipts) + 1.96 * sqrt(high_failure_rate * (1 - high_failure_rate) / receipts + z2 / (4 * receipts * receipts))) / (1 + z2 / receipts))) AS rate_high,\n  expected_failures, (high_failures - expected_failures) / nullif(sqrt(variance), 0) AS z_score,\n  -- Thousands of groups are compared, so some look bad by luck. 4 standard deviations keeps false alarms rare.\n  coalesce(expected_failures >= 5 AND (high_failures - expected_failures) / nullif(sqrt(variance), 0) >= 4, false) AS unusually_high,\n  unit_reject_rate, received_value_usd, rejected_cost_usd\nFROM rates ORDER BY level, z_score DESC NULLS LAST;"
  },
  "plant_budget": {
    "file": "gold/sql/05_budget.sql",
    "sql": "-- The budget of one plant, divided over part categories by what the plant bought before test_from.\nCREATE OR REPLACE TABLE gold.plant_budget AS\nWITH base AS (SELECT r.*, t.plant_budget_usd FROM gold.receipts AS r, gold.settings AS t WHERE r.order_date < t.test_from),\ncategory AS (SELECT part_category, sum(rejected_cost_usd) / sum(received_value_usd) AS reject_cost_rate FROM base GROUP BY ALL),\nplant AS (\n  SELECT plant_id, any_value(plant_name) AS plant_name, part_category, any_value(plant_budget_usd) AS plant_budget_usd,\n    count(*) AS receipts, sum(received_value_usd) AS past_spend_usd, sum(rejected_cost_usd) AS past_rejected_cost_usd\n  FROM base GROUP BY plant_id, part_category\n),\nshares AS (SELECT *, past_spend_usd / sum(past_spend_usd) OVER (PARTITION BY plant_id) AS spend_share FROM plant)\nSELECT s.plant_id, s.plant_name, s.part_category, s.receipts, s.past_spend_usd, s.past_rejected_cost_usd, s.spend_share,\n  s.spend_share * s.plant_budget_usd AS budget_usd, c.reject_cost_rate,\n  s.spend_share * s.plant_budget_usd * c.reject_cost_rate AS expected_rejected_usd\nFROM shares AS s JOIN category AS c USING (part_category)\nORDER BY s.plant_id, budget_usd DESC;"
  },
  "supplier_options": {
    "file": "gold/sql/05_budget.sql",
    "sql": "-- The choices: each supplier of each part category. base_ columns are what is known before test_from;\n-- test_ columns are what happened afterwards, to check whether choosing on base_ would have paid off.\nCREATE OR REPLACE TABLE gold.supplier_options AS\nWITH r AS (SELECT *, order_date < test_from AS base, smoothing_receipts AS k FROM gold.receipts, gold.settings WHERE order_date IS NOT NULL),\naverage AS (SELECT part_category, avg(high_failure::INTEGER) AS rate FROM r WHERE base GROUP BY ALL),\ngrouped AS (\n  SELECT part_category, supplier_id, any_value(supplier_name) AS supplier_name, any_value(k) AS k,\n    count_if(base) AS base_receipts, count_if(base AND high_failure) AS base_failures,\n    median(unit_price_usd) FILTER (base) AS base_unit_price_usd,\n    coalesce(sum(received_value_usd) FILTER (base), 0) AS base_spend_usd,\n    coalesce(sum(rejected_cost_usd) FILTER (base), 0) AS base_rejected_cost_usd,\n    count_if(NOT base) AS test_receipts, count_if(NOT base AND high_failure) AS test_failures,\n    coalesce(sum(received_value_usd) FILTER (NOT base), 0) AS test_spend_usd,\n    coalesce(sum(rejected_cost_usd) FILTER (NOT base), 0) AS test_rejected_cost_usd\n  FROM r GROUP BY part_category, supplier_id\n)\nSELECT g.part_category, g.supplier_id, g.supplier_name, g.base_receipts, g.base_failures,\n  (g.base_failures + g.k * a.rate) / (g.base_receipts + g.k) AS base_failure_rate_smoothed,\n  g.base_unit_price_usd, g.base_spend_usd, g.base_rejected_cost_usd,\n  g.test_receipts, g.test_failures, g.test_spend_usd, g.test_rejected_cost_usd\nFROM grouped AS g JOIN average AS a USING (part_category)\nORDER BY g.part_category, base_failure_rate_smoothed, g.supplier_id;"
  }
};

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
