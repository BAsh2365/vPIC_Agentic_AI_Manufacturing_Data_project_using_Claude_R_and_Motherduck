---
name: vpic-project
description: Project setup, data science rules and review standards for the vPIC car part failure project (Python, DuckDB, MotherDuck, R flexdashboard). Use when changing or reviewing the pipeline, SQL layers, tests, Dives or dashboard, when adding a statistic, model or chart, when knitting the Rmd, or when someone asks how the project is set up.
metadata:
  owner: Bhargav Ashok
---

# vPIC part failure project

**Predicts which car parts owners will report as failing within 12 months.** It also explores why.

This is a learning project, not production code. Read `README.md` first.

## The data

| Source | Real? | Where |
|---|---|---|
| NHTSA complaints and recalls | Yes | `dashboard/data/nhtsa_*.parquet` |
| vPIC vehicle specifications | Yes | `vpic_mirror` in MotherDuck, copied to `dashboard/data/vpic_specs.parquet` |
| ERP purchasing | **No, synthetic** | `data/finance_csv/`, then bronze, silver and gold in MotherDuck |

Never present synthetic data as real. Never add made-up rows to real data.

The factory simulation in `simulation/` is also not real. Label its results "simulated".

## Setup

- Python 3.10+: `pip install -r requirements-dev.txt`
- Simulation only: `pip install -r simulation/requirements.txt`
- R 4.6 with the packages in the Rmd's `setup` chunk
- Pandoc, which comes with RStudio
- `MOTHERDUCK_TOKEN` as an environment variable, only for steps that touch MotherDuck

## Commands

Run from the repo root.

| Step | Command | Needs MotherDuck |
|---|---|---|
| Tests | `python -m pytest tests -q` | No |
| Dashboard test: runs every panel (about 5 minutes) | `Rscript tests/test_dashboard.R` | No |
| Rerun the factory simulation (about 3 minutes) | `python simulation/car_factory.py analyse` | No |
| Load bronze | `python flights/finance_csv_bronze/deploy_flight.py --csv-base-url [raw GitHub URL] --run` | Yes |
| Copy vPIC from Postgres | `flights/postgres_mirror/run_mirror.ps1`, then `verify_mirror.py` | Yes |
| Build silver, then gold | `python silver/build_silver.py`, then `python gold/build_gold.py` | Yes |
| Refresh dashboard tables | `python dashboard/export_motherduck.py` | Yes |
| Refresh complaints | `python dashboard/fetch_nhtsa.py` | No |
| Knit the dashboard | `rmarkdown::render("dashboard/Part_failures_Dashboard.Rmd")` in R (a few minutes) | No |

On Windows, DuckDB for R has no MotherDuck extension. The dashboard reads parquet copies there.

## Rules

1. **Secrets** live only in environment variables. Never write, print or commit a token or password.
   Only the owner's computer holds the SQL for the read-only Postgres role.
   Never commit it, and don't use `git add -A`.
2. **Ask the owner before pushing**, and run `git fetch` first: the owner also edits on GitHub.
3. Bronze keeps values exactly as loaded. Silver cleans and logs every change. Gold is for analysis.
4. Loads replace tables, so running one twice gives the same result.
5. Edit the Rmd, never the HTML. After a knit, check for unplanned changes in the model scores.
6. When a result changes, update it in the dashboard and the README.
7. Follow the [concise-writing](../concise-writing/SKILL.md) skill for all text.
8. Give each number its unit, time frame and uncertainty.

## Which reference to read

- Adding or changing a statistic, test, model or chart: [references/data-science.md](references/data-science.md)
- Reviewing code or results: [references/review.md](references/review.md)
- What was asked, decided and corrected so far: [docs/ai-log.md](../../../docs/ai-log.md)

## Skills used to build this project

| Skill | Used for |
|---|---|
| [superpowers](https://github.com/obra/superpowers) `executing-plans` | Carrying out the [bronze ingest plan](../../../docs/superpowers/plans/2026-12-22-motherduck-bronze-ingest.md) step by step |
| superpowers `test-driven-development` | Writing the loader, silver and gold tests before the code |
| `dataviz` (built into Claude Code) | Choosing chart types and accessible colors |
| `vpic-project` (this file) | Setup, rules and review standards |
| [concise-writing](../concise-writing/SKILL.md) | Every README, doc and report |

The MotherDuck MCP server was also used to run queries and check results. It is a tool, not a skill.
