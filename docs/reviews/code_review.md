# Code review: vPIC part-failure project (commit e38cd62)

## 1. What this project does

A portfolio project that asks: will owners report a given type of part on a given car (make, model, model year) as failing in the next 12 months?

Data flow:
- `scripts/generate_finance.py` (seed 42) makes synthetic ERP purchasing CSVs, with errors injected on purpose and logged.
- A MotherDuck Flight (`flights/finance_csv_bronze`) loads those CSVs into bronze, all columns as text.
- A vendored MotherDuck recipe (`flights/postgres_mirror`) copies 97 vPIC tables from a local Postgres into `vpic_mirror`; `verify_mirror.py` checks row counts.
- `silver/` SQL types and cleans bronze, logs every change and scores itself against the injected errors. `gold/` SQL builds receipts, a modeling table, failure rates, a budget and supplier options.
- `dashboard/fetch_nhtsa.py` downloads real complaints and recalls from NHTSA; `export_motherduck.py` snapshots MotherDuck tables to parquet.
- `dashboard/Part_failures_Dashboard.Rmd` (flexdashboard) builds features, fits four models, runs a matched treated/control analysis and an ANOVA, and renders HTML.
- `dives/` holds four React/TSX data apps over bronze, silver, gold and vPIC, assembled from shared sources by `build.sh`.

Run and test: Python scripts run by hand with `MOTHERDUCK_TOKEN`; the dashboard is knitted in R; `pytest` from the repo root rebuilds bronze, silver and gold in local DuckDB. There is no CI.

## 2. Summary

| Severity | Count |
|---|---|
| Critical | 0 |
| Major | 1 |
| Minor | 9 |
| Trivial | 4 |
| Info | 1 |

Verdict: the pipeline is careful and well tested for a learning project (91/91 tests pass, no committed secrets found, generator output matches the committed data). The one thing I would fix before showing the results is C1: the matched analysis picks its cars using complaints filed in the future, which changes published numbers, though not the headline conclusion. Severities are calibrated to a portfolio project; C2, C3 and C4 would rate higher in production.

## 3. Findings

### C1. Treated/control car set is chosen using future complaints
- Severity: **major**. Type: Functional Correctness.
- Where: `dashboard/Part_failures_Dashboard.Rmd:513` (`why_cars`); contradicts the comments at lines 241 and 502.
- What: the car list is `SELECT DISTINCT make, model, model_year FROM complaints WHERE model_year < Y`, with no filter on `filed`. A car is included if it has any complaint at any time, including after year Y. A car nobody had complained about before Y enters the analysis only because something was filed later, in Y or Y+1 (the treatment and outcome years).
- Evidence: for Y=2024, 113 of 1,950 cars had no complaint before 2024, and 68 had their first one in 2025 or later. For Y=2019 it is 150 of 1,259. I ran the Rmd's own `load-data` and `why-test` chunks twice, once as published and once with the filter added:

| Row | Published | Filtered |
|---|---|---|
| Electrical, 2024 | +11.7 points | +13.0 |
| Fuel, 2024 | +16.0 | +15.0 |
| Seats (negative control), 2024 | +4.8 (p=0.34) | +1.2 (p=0.88) |
| Electrical, 2019-2024 | +10.6 | +11.5 |
| Seats, 2019-2024 | +6.1 | +4.8 |

- Why it matters: it is selection on future information in an analysis that says it only uses the past, and the README table and dashboard numbers change. The direction of the conclusion holds.
- Fix, then re-knit and update the README table (also recheck the windows/wipers row, the net-of-checks figure and the SUTVA checks, which I did not re-run):
```r
FROM (SELECT DISTINCT make, model, model_year FROM complaints
      WHERE model_year < ", Y, " AND year(filed) < ", Y, ")
```

### C2. A failed row-count check leaves the bad data already in bronze
- Severity: **minor**. Type: Data Integrity and Integration.
- Where: `flights/finance_csv_bronze/flight.py:56-61`, `bronze_loader.py:56-72`.
- What: `run()` calls `load_bronze` (which does `CREATE OR REPLACE` on every table) and only then compares counts. There is no transaction. `check_sources` reads one row per file, so a truncated or damaged file passes it; a failure part-way also leaves tables from two different runs.
- Evidence: reproduced locally. Loaded 5 rows with `EXPECTED_COUNTS=suppliers:5`, then a 2-row file: the run raised "expected 5, loaded 2" and bronze held 2 rows.
- Why it matters: the next silver build would consume the bad load. The run does fail visibly.
- Fix: load and check inside one transaction, as `silver/build_silver.py` already does.
```python
con.execute("BEGIN")
try:
    audit = load_bronze(...)
    ...  # raise on count mismatch
    con.execute("COMMIT")
except Exception:
    con.execute("ROLLBACK"); raise
```

### C3. Gold splits "known before the date" by order date, but outcomes arrive later
- Severity: **minor**. Type: Data Integrity and Integration (leakage).
- Where: `gold/sql/05_budget.sql:3,17-20`, `gold/sql/03_ml_receipts.sql:30`.
- What: `base_` columns in `supplier_options` are documented as "what is known before test_from", but use `order_date < test_from`. Many of those receipts (and their rejects) arrive after that date. The train/valid/test labels in `ml_receipts` have the same overlap. `plant_budget` uses the same filter.
- Evidence: built gold locally: 4,642 of 82,102 pre-2025 receipts (5.7%) were received in 2025 or later; 4,684 of 55,140 training receipts were received in 2024 or later.
- Why it matters: the "did past supplier results predict 2025?" check sees some of 2025. The dashboard models do not use these tables, which is why this is minor. The `ml_receipts` history features themselves are correct (`received_date < order_date`).
- Fix: for `base`, use `received_date < test_from`; define test as `order_date >= test_from`; drop or embargo the overlap. Update `test_supplier_options_keep_2025_apart`.

### C4. Gold Dive puts URL-controlled state straight into SQL
- Severity: **minor**. Type: Security and Privacy (SQL injection).
- Where: `dives/src/gold.tsx:132-136` (and the built `dives/gold_layer/index.tsx:135-139`).
- What: `plant` comes from `useDiveState`, which lives in the URL, and is interpolated unescaped: `WHERE plant_id = ${plant || "NULL"}`. Every other dynamic value in the Dives is escaped with `qs()`/`qi()`.
- Evidence: read the code; MotherDuck documents `useDiveState` as URL state that travels with a shared link. I did not test a crafted link, so I do not know what `useSQLQuery` allows (for example multiple statements).
- Why it matters: a crafted link would run attacker-chosen SQL text under the viewer's access. Reach is limited to people in the same MotherDuck organization and the data here is synthetic.
- Fix, then rebuild with `dives/build.sh`:
```ts
const plant = /^\d+$/.test(pick) ? pick : S(rowsOf(plants)[0]?.plant_id);
```

### C5. Mirror verification counts log rows from every past run
- Severity: **minor**. Type: Data Integrity and Integration.
- Where: `flights/postgres_mirror/verify_mirror.py:44-46`.
- What: `flight_tracker` is append-only, so after one good run `count(*) >= 97` is always true. If a later run fails for some tables, the old tables remain with matching counts and the verifier passes.
- Evidence: `flight.py` only inserts into the tracker; nothing clears it.
- Fix: count only the latest run.
```sql
SELECT count(DISTINCT source_table) FROM vpic_mirror.main.flight_tracker
WHERE run_id = (SELECT arg_max(run_id, finished_at) FROM vpic_mirror.main.flight_tracker)
```

### C6. NHTSA cache breaks on interruption and never refreshes
- Severity: **minor**. Type: Stability and Availability.
- Where: `dashboard/fetch_nhtsa.py:19, 56-63`.
- What: the cache file is written directly. A stop mid-write leaves truncated JSON that `json.loads` will raise on every later run, although the docstring says it can be stopped and restarted. Cache entries also never expire, so re-running to get new complaints silently returns the old ones for every cached car.
- Fix: write to `file.with_suffix(".tmp")` then `os.replace`; document or add a `--refresh` flag.

### C7. R and test dependencies are not pinned or fully listed; no CI
- Severity: **minor** (reproducibility). Type: Maintainability and Code Quality.
- Where: `dashboard/Part_failures_Dashboard.Rmd:21-35`, `requirements-dev.txt`; no `.github/`.
- What: the Rmd loads 13 packages but the comment installs only `duckdb` and `fishualize`; there is no `renv.lock` or recorded versions; `pytest` is unpinned. Python `duckdb` and `tenacity` are pinned, which is good.
- Fix: add `renv.lock` (or a `sessionInfo()` appendix), pin `pytest`, and optionally a small workflow that runs the 80-second test suite.

### C8. README does not say how to run or test anything
- Severity: **minor**. Type: Maintainability and Code Quality.
- Where: `README.md` (line 59 is the only instruction).
- What: no commands for the tests, the silver/gold builds, the Flight deploy or the knit. "Download the RMD file and HTML" is not enough to knit: the Rmd also needs `dashboard/data/` (and `dashboard/sql/` for live mode). The generator writes `.csv` while the repo holds `.csv.gz`, and no script does the compression.
- Fix: add a short "Run it" section with the commands in order, and say to clone the repo.

### C9. Dashboard verdicts are typed in, not computed
- Severity: **minor**. Type: Maintainability and Code Quality.
- Where: `Part_failures_Dashboard.Rmd:1000, 1034, 1040, 1061, 1125, 1315, 1378-1381, 1445-1455`.
- What: "Yes. We reject H₀", "(fails)", "(passes)", the Independence column, "Three rules are not met", "No clear violation" and similar stay the same whatever the data says. Other verdicts in the same file are computed (`beat_txt`, the H₀ line on the causes page), so the pattern already exists.
- Why it matters: after a data refresh the text can contradict the numbers beside it.
- Fix: derive them, for example `r if (av_1$table[1,5] < 0.05) "Yes. We reject" else "No. We can't reject"`.

### C10. Test coverage stops at the loads and SQL layers
- Severity: **minor**. Type: Maintainability and Code Quality.
- What: nothing tests the Rmd logic (features, matching, metrics; C1 would be caught by a test that features use only past rows), `fetch_nhtsa.py`, `export_motherduck.py`, the Dives (including whether the built `index.tsx` files match `src/`), or the mirror `flight.py`.
- Fix: move the R data preparation into a sourced `.R` file and add a few `testthat` checks; add a test that concatenates the Dive sources and compares.

### T1. API car names are placed in unescaped HTML
- Severity: **trivial**. Type: Security and Privacy. Where: `Rmd:1339-1340`.
- `kbl(..., escape = FALSE)` covers the whole table, including make/model strings from the NHTSA API. The source is trusted in practice. Fix: `Car = htmltools::htmlEscape(nice_car(car))`.

### T2. Live mode reads a differently cased variable
- Severity: **trivial**. Type: Functional Correctness. Where: `Rmd:180`.
- R checks `motherduck_token`; every Python script requires `MOTHERDUCK_TOKEN`. With only the latter set on Linux/Mac, the dashboard silently uses the parquet snapshot. Fix: accept both and `Sys.setenv` accordingly.

### T3. `test_package.py` depends on the working directory
- Severity: **trivial**. Type: Maintainability. Where: `tests/test_package.py:5,12,18`.
- Running it from `tests/` gives 2 failures (reproduced). Use `Path(__file__).resolve().parent.parent`, as `conftest.py` does.

### T4. The plan document names the old Postgres database
- Severity: **trivial**. Type: Maintainability. Where: `docs/superpowers/plans/2026-12-22-motherduck-bronze-ingest.md:5,19,262`.
- It says `vpic_lite`; the code uses `vPIC_database`. Add a one-line note that the plan is historical.

### I1. Third-party code and licensing
- Severity: **info**. Type: Maintainability.
- `flights/postgres_mirror/flight.py` is MotherDuck's recipe, used unchanged, but the file itself carries no source link, version or license note, and the repo has no LICENSE. Add a header comment and check the cookbook's license terms.

## 4. Checked and sound

- Tests: `91 passed in 77.52s`, matching the README's "91 automated tests".
- Secrets: no token or key pattern found in history (excluding the rendered HTML); `create_readonly_role.sql` has only the placeholder password in all committed versions; `.env` is ignored; no local user paths found in source or HTML.
- Credentials handling: the mirror passes Postgres credentials through libpq env vars, attaches `READ_ONLY`, and avoids printing URLs; `run_mirror.ps1` uses hidden prompts.
- SQL construction: identifiers and literals are quoted correctly in the loader, mirror, deploy script and Dives (except C4). The `MAP` parameter-ordering workaround is correct and tested.
- Idempotency: bronze uses `CREATE OR REPLACE`; silver and gold run each build in one transaction.
- Generator: replaying it produced CSVs byte-identical to the nine committed files.
- Model code: scaling is learned on 2017-2023 only; history features use reports filed before the prediction date; cutoffs and tuning use 2024; synthetic reject rate is excluded from predictors; bootstrap resamples whole car models.
- `ml_receipts` history features use only receipts received before the order date (also tested).
- NHTSA recall dates really are day-first here: 6,141 rows, no null dates. Component names left unmapped are non-car-part or catch-all entries (plus trailer hitches, interior lighting, communication, which are small).
- Dive sources: all four built `index.tsx` files match `src/` plus `gold/sql` (line endings ignored).
- README claims spot-checked against the committed HTML and code (test count, main metrics, feature description) showed no contradiction apart from the effects of C1.

## 5. Not checked, and why

- Anything needing MotherDuck or Postgres credentials: Flight deploy and run, mirror, export, live mode, the Dives in a browser.
- Full knit of the dashboard (too slow), so model metrics and ANOVA numbers were not recomputed. Only the matched-analysis chunk was re-run.
- TypeScript type-check or lint of the Dives (no toolchain in the repo, and no new installs allowed).
- Statistical validity of the matching, ANOVA and likelihood ratio choices beyond code correctness.
- The CodeRabbit CLI was not installed or run; this is a manual review using its published categories and severities.
- Outside this clone: the coordinator session's repository status shows an uncommitted change to `flights/postgres_mirror/create_readonly_role.sql`. I did not look at it. That file holds a password placeholder, so check it does not contain a real password before committing.

## 6. Sources used

- https://docs.coderabbit.ai/guides/code-review-overview.md
- https://docs.coderabbit.ai/cli/skills.md
- https://docs.coderabbit.ai/cli/claude-code-integration.md
- https://motherduck.com/docs/sql-reference/motherduck-sql-reference/dives/use-dive-state/ (via search summary)
