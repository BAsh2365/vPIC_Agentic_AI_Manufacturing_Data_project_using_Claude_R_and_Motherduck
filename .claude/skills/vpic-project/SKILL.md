---
name: vpic-project
description: Project setup, data science rules and review standards for the vPIC car part failure project (Python, DuckDB, MotherDuck, R flexdashboard). Use when changing or reviewing the pipeline, SQL layers, tests, Dives or dashboard, when adding a statistic, model or chart, when knitting the Rmd, or when someone asks how the project is set up.
metadata:
  owner: Bhargav Ashok
---

# vPIC part failure project

Predicts which types of car part owners will report as failing in the next 12 months, and explores why.
This is a learning project, not production code. Read `README.md` first for the full story.

## The data

| Source | Real? | Where |
|---|---|---|
| NHTSA complaints and recalls | Yes | `dashboard/data/nhtsa_*.parquet` |
| vPIC vehicle specifications | Yes | `vpic_mirror` in MotherDuck, copied to `dashboard/data/vpic_specs.parquet` |
| ERP purchasing | **No, synthetic** | `data/finance_csv/`, then bronze, silver and gold in MotherDuck |

Never present the synthetic data as real, and never add made-up rows to the real data.

## Setup

- Python 3.10+: `pip install -r requirements-dev.txt`
- R 4.6 with the packages loaded in the Rmd's `setup` chunk, plus pandoc (it comes with RStudio)
- `MOTHERDUCK_TOKEN` as an environment variable, only for steps that touch MotherDuck

## Commands

Run from the repo root.

| Step | Command | Needs MotherDuck |
|---|---|---|
| Tests | `python -m pytest tests -q` | No |
| Dashboard test: runs every panel (about 5 minutes) | `Rscript tests/test_dashboard.R` | No |
| Load bronze | `python flights/finance_csv_bronze/deploy_flight.py --csv-base-url [raw GitHub URL] --run` | Yes |
| Copy vPIC from Postgres | `flights/postgres_mirror/run_mirror.ps1`, then `verify_mirror.py` | Yes |
| Build silver, then gold | `python silver/build_silver.py`, then `python gold/build_gold.py` | Yes |
| Refresh dashboard tables | `python dashboard/export_motherduck.py` | Yes |
| Refresh complaints | `python dashboard/fetch_nhtsa.py` | No |
| Knit the dashboard | `rmarkdown::render("dashboard/Part_failures_Dashboard.Rmd")` in R (a few minutes) | No |

DuckDB for R has no MotherDuck extension on Windows, so the dashboard reads parquet copies there.

## Rules

1. **Secrets** live only in environment variables. Never write, print or commit a token or password.
   The SQL that creates the read-only Postgres role is kept only on the owner's computer. Never commit it, and don't use `git add -A`.
2. **Ask the owner before pushing**, and run `git fetch` first: the owner also edits on GitHub.
3. Bronze keeps values exactly as loaded. Silver cleans and logs every change. Gold is for analysis.
4. Loads replace tables, so running one twice gives the same result.
5. Edit the Rmd, never the HTML. After a knit, check that the model scores changed only if you meant them to.
6. When a result changes, update the dashboard text, the README and the numbers in both.
7. Keep the text short and plain. Give each number its unit, its time frame and its uncertainty.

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

The MotherDuck MCP server was also used to run queries and check results. It is a tool, not a skill.
