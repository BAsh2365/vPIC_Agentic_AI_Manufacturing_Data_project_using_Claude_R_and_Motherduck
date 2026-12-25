# vPIC Agentic ML Project by Bhargav Ashok

Joining large datasets from different sources into one platform, with an AI coding agent, and turning them into a dashboard.

The project copies the US government's vehicle database (vPIC, 11 million rows) and a synthetic ERP purchasing system (727,000 rows) into [MotherDuck](https://motherduck.com/). It cleans them in bronze, silver, and gold layers, then uses R to predict which car parts owners will report as failing and what kind of parts fail (Tuned logistic regression model). [Claude Code](https://code.claude.com/docs) wrote most of the code, working from plans, tests, and rules set by me.

## Architecture: phase 1 and phase 2

### Phase 1: build the pipeline and dashboard

![Architecture: vPIC in PostgreSQL and synthetic finance CSVs are loaded by Claude Code, Python and MotherDuck, then feed the medallion layers and Dives, and finally an R flexdashboard](docs/architecture-phase-1.webp)

### Phase 2: add two independent reviewers

![Phase 2 architecture: the same pipeline, plus a Sonnet 5.6 subagent that reviews the code and an Opus 5.6 subagent that reviews the dashboard and statistics](docs/architecture-phase-2.webp)

| | Phase 1 | Phase 2 |
|---|---|---|
| **Pipeline and dashboard** | Built by Claude Code | Same design, with fixes from the reviews |
| **Code review** | Automated tests and my own review | Subagent 1 (Claude Sonnet 5.6), following CodeRabbit's review standards |
| **Statistics review** | Checks by the agent that wrote it, and my own review | Subagent 2 (Claude Opus 5.6), following a statistical review protocol |
| **What it changed** | | Corrected the treated vs. control results and the H₀ conclusion. See [the reviews](docs/reviews/README.md) |

Each reviewer worked on its own copy of the repo. It got its role and review rules, but no background on the project.

> **Two details the diagrams leave out.** The dashboard also uses owner complaints and recalls from NHTSA's public API, which were added later as the outcome to predict. It reads the MotherDuck tables themselves. The Dives are for exploring and checking the data.

## What this project practices

| Topic | How it is used here |
|---|---|
| Agentic data engineering | Claude Code writes, runs and checks the pipeline. The owner sets the goals, makes the decisions and approves pushes |
| Importing from different sources | A PostgreSQL database, CSV files and a web API, brought together |
| Modeling an ERP system | Suppliers, purchase orders, receipts, invoices, payments and ledger entries, linked to real vPIC IDs |
| Medallion architecture | Raw bronze, cleaned silver and ready-to-use gold tables |
| Learning MotherDuck | Flights (data loads), Dives (data apps), the MCP server and DuckDB SQL |
| Machine learning in R | Four models compared on a year they never saw, in a flexdashboard |
| Working safely with an agent | Skills, written context, guardrails and automated tests |

## The data

| Source | Real? | Size | How it gets in |
|---|---|---|---|
| [NHTSA vPIC](https://vpic.nhtsa.dot.gov/), restored in PostgreSQL | Yes | 97 tables, 10,997,188 rows | MotherDuck's Postgres recipe, run locally |
| ERP purchasing data | **No, synthetic** | 9 CSV files, 727,086 rows | A MotherDuck Flight that reads the CSVs from this repo |
| [NHTSA complaints and recalls API](https://api.nhtsa.gov/complaints/complaintsByVehicle?make=honda&model=accord&modelYear=2016) | Yes | 311,592 complaints on 1,950 cars | `dashboard/fetch_nhtsa.py`, saved as parquet files |

The synthetic data joins to vPIC through real manufacturer, make, model and country IDs. The generator adds errors on purpose, such as typos, mixed date formats and duplicates, and logs each one. That log is the answer key for testing the cleaning.

## Medallion layers

| Layer | What it holds | Check |
|---|---|---|
| **Bronze** | The CSVs as loaded, with every column kept as text | Row counts must match the expected counts |
| **Silver** | Fixed types, dates, amounts, names and duplicates, plus a log of every change | Finds all 34,193 errors the generator logged. Those that can't be fixed are flagged or left empty |
| **Gold** | Receipts, failure rates, a modeling table, a plant budget and supplier options | Tests recompute the results separately |

`vpic_mirror` is a separate MotherDuck database with the 97 vPIC tables, unchanged. Silver uses it to check IDs, and the dashboard uses it for engine size, body type and other vehicle details.

## Data model

The model is shown below with additional details, based on [Qlik's guide](https://www.qlik.com/us/data-modeling). The analysis layer is drawn as a star schema, following [Microsoft's guide](https://learn.microsoft.com/en-us/power-bi/guidance/star-schema): a **fact table** holds events and numbers, and **dimension tables** describe who, what, and where.


### The star schema (gold)

One row in the fact table is **one goods receipt**: one delivery of one order line.

```mermaid
erDiagram
    SUPPLIER ||--o{ RECEIPTS : "supplier_id"
    PLANT ||--o{ RECEIPTS : "plant_id"
    MAKE ||--o{ RECEIPTS : "make_id"
    MODEL |o--o{ RECEIPTS : "model_id"
    COST_CENTER ||--o{ RECEIPTS : "cost_center_id"
    CURRENCY ||--o{ RECEIPTS : "currency"
    RECEIPTS {
        varchar receipt_id PK
        varchar supplier_id FK
        int plant_id FK
        int make_id FK
        int model_id FK
        varchar cost_center_id FK
        varchar currency FK
        date order_date
        date received_date
        int qty_received
        int qty_rejected
        double received_value_usd
        double rejected_cost_usd
    }
    SUPPLIER {
        varchar supplier_id PK
        varchar supplier_name
        varchar country_name
        varchar payment_terms
    }
    PLANT {
        int id PK
        varchar name
    }
    MAKE {
        int id PK
        varchar name
    }
    MODEL {
        int id PK
        varchar name
    }
    COST_CENTER {
        varchar cost_center_id PK
        varchar department
        int plant_country_id
    }
    CURRENCY {
        varchar currency PK
        double usd_per_unit
    }
```

How to read it: `||` means exactly one, `|o` means zero or one, and `o{` means zero or many. So one supplier has many receipts.

**This is the logical view.** In MotherDuck, `gold.receipts` is one wide table: the supplier, plant, make and model names are already joined in. The dimensions come from these tables:

| Dimension | Table | Key |
|---|---|---|
| Supplier | `silver.suppliers` | `supplier_id` |
| Plant | `vpic.manufacturer` | `id` |
| Make | `vpic.make` | `id` |
| Model | `vpic.model` | `id` |
| Cost center | `silver.cost_centers` | `cost_center_id` |
| Currency | `gold.fx_rates` | `currency` |

There is no separate date table. Order, requested and received dates are columns in the fact table.

### The tables

PK = primary key, the column that identifies a row. FK = foreign key, a column that points to another table's key.

**Gold: ready for analysis (synthetic)**

| Table | Rows | One row is | PK | FK |
|---|---|---|---|---|
| `receipts` | 111,560 | A delivery | `receipt_id` | See the star schema, plus `po_line_id` and `po_number` |
| `ml_receipts` | 109,948 | A delivery with a known order date, ready for modeling | `receipt_id` | `receipt_id` → `receipts` |
| `failure_rates` | 3,251 | A supplier, make, model, plant or part category | `level`, `id` | `id`, depending on `level` |
| `plant_budget` | 3,597 | A plant and part category | `plant_id`, `part_category` | `plant_id` → `vpic.manufacturer` |
| `supplier_options` | 18,738 | A part category and supplier | `part_category`, `supplier_id` | `supplier_id` → `suppliers` |
| `fx_rates` | 17 | A currency's rate to US dollars | `currency` | None |
| `settings` | 1 | The thresholds and dates gold uses | None | None |

**Silver: cleaned purchasing data (synthetic)**

| Table | Rows | One row is | PK | FK |
|---|---|---|---|---|
| `suppliers` | 812 | A supplier. 12 duplicates are marked | `supplier_id` | `country_id` → `vpic.country` |
| `cost_centers` | 464 | A department at a plant | `cost_center_id` | `manufacturer_id` → `vpic.manufacturer`, `plant_country_id` → `vpic.country` |
| `purchase_orders` | 40,000 | An order | `po_number` | `supplier_id`, `cost_center_id`, `manufacturer_id` → `vpic.manufacturer`, `make_id` → `vpic.make` |
| `po_lines` | 141,156 | A line on an order | `po_line_id` | `po_number`, `model_id` → `vpic.model` |
| `goods_receipts` | 111,560 | A delivery | `receipt_id` | `po_line_id` |
| `invoices` | 30,953 | A supplier's bill | `invoice_id` | `po_number`, `supplier_id` |
| `payments` | 21,514 | A payment | `payment_id` | `invoice_id`, `supplier_id` |
| `gl_entries` | 345,751 | A ledger posting | `gl_entry_id` | `cost_center_id`, `manufacturer_id` → `vpic.manufacturer`, `source_id` → a receipt, invoice or payment, depending on `source_type` |

Silver also has `cleaning_log` (every change made) and `quality_score` (how many known errors were found). Bronze has the same eight tables as raw text, plus the generator's error log.

**vPIC: vehicle reference data (real)**

These are the tables the project reads, plus `vinschema`, which links two of them. The PK is `id` in each.

| Table | Rows | One row is | FK |
|---|---|---|---|
| `manufacturer` | 23,286 | A company that builds vehicles | None |
| `make` | 12,469 | A brand | None |
| `model` | 32,645 | A model | None |
| `make_model` | 32,645 | A link between a brand and a model | `makeid`, `modelid` |
| `wmi` | 13,074 | A maker code from the start of a VIN | `manufacturerid`, `vehicletypeid`, `countryid` (sometimes empty), `makeid` (mostly empty) |
| `vinschema` | 25,447 | A set of rules for reading a VIN | None |
| `wmi_vinschema` | 41,959 | The rules a maker code uses, and in which years | `wmiid`, `vinschemaid` |
| `pattern` | 1,690,007 | One vehicle detail, such as engine size | `vinschemaid`, `elementid` |
| `element` | 161 | The name of a kind of detail | None |
| `country`, `vehicletype`, `bodystyle`, `fueltype` | 199, 9, 71, 14 | A lookup value | None |

`pattern.attributeid` holds either a value or the ID of a row in another table, depending on the element.

**Dashboard files (parquet)**

| File | Real? | Rows | One row is | PK |
|---|---|---|---|---|
| `nhtsa_complaints` | Yes | 397,576 | A complaint listed under one car | `odi_number`, `make`, `model`, `model_year` |
| `nhtsa_recalls` | Yes | 6,141 | A recall listed under one car | `campaign`, `make`, `model`, `model_year` |
| `vpic_specs` | Yes | 3,572 | A car's body, engine and plant details | `make`, `model`, `model_year` |
| `part_reject_rates` | **No** | 3,443 | A make and part category | `make`, `part_category` |
| `suppliers` | **No** | 800 | A supplier's reject rate | None. The ID was left out, and names repeat |

Complaints, recalls and `vpic_specs` join on `make`, `model` and `model_year`. The complaint file has 311,592 different complaints, because one complaint can be listed under several versions of a car. `receipts.parquet` is a copy of `gold.receipts`.

### How the keys were checked

MotherDuck has no primary or foreign keys declared for these tables, so nothing enforces them. They were checked with queries instead:

- Every PK above is unique, with no missing values.
- Every link inside silver and gold finds its match, except where the key is empty: 447 invoices have no order number and 3,482 ledger postings have no cost center. Also, 28 cost centers have no plant country.
- Some bad IDs stay in silver on purpose and are marked as invalid: 276 orders have an unknown manufacturer and 715 order lines have an unknown model. Another 814 orders have no make.
- Gold repairs these from related tables. Only one receipt still has no model.

## The dashboard

**Question:** will owners report this type of part failing on this car in the next 12 months?

Results on 31,994 car and part pairs from 2025, which the models never saw:

| Model | PR AUC | ROC AUC | F1 | Kappa |
|---|---|---|---|---|
| No skill | 0.240 | 0.500 | 0.387 | 0.000 |
| Z score of last year's reports | 0.621 | 0.782 | 0.635 | 0.517 |
| Random forest | 0.785 | 0.899 | 0.698 | 0.596 |
| Logistic regression, features chosen by BIC | 0.785 | 0.900 | 0.695 | 0.596 |
| **Penalized logistic regression (main model)** | **0.787** | **0.901** | 0.697 | **0.602** |

The last three models are nearly tied, and the main model's small PR AUC lead over the other two could be luck.

To view it, download the RMD file and HTML dashboard from /dashboard.

**Keep in mind**

- A complaint is not a confirmed defect, and popular cars collect more complaints. This is not a ranking of car quality.
- The purchasing data is synthetic, so its supplier results say nothing about real companies.

## Can we say why a part fails?

> Does a car fail because other parts have already failed, or because one part fails? Do serious failures, such as an engine, count for more than minor ones, such as a windshield wiper? And how does that change the chance of a report?

**Short answer: there is a sign of a link, but not proof of a cause.** The dashboard's "Can We Say Why?" page compares a treated group with an untreated control group, using propensity score matching.

- **Treated:** cars with an electrical report in 2024. **Control:** similar cars with none.
- **H₀:** an electrical problem makes no difference to the chance of an engine report in 2025. **H₁:** it does.
- **Result:** an engine report followed for 55% of treated cars and 42% of control cars (McNemar's test, p < 0.001). Over six years the same test also flags parts that should not matter, so this does not let us reject H₀.
- **Who it covers:** the 307 of 882 treated cars that had a close match.

| Problem | Extra chance of an engine report, 2024 | 95% range | 2019 to 2024 | 95% range |
|---|---|---|---|---|
| Electrical system | +13 points | 6 to 20 | +12 points | 8 to 16 |
| Fuel system | +15 points | 8 to 21 | +10 points | 6 to 13 |
| *Check:* seats | +1 point | -7 to 10 | +5 points | 0 to 9 |
| *Check:* windows and wipers | +7 points | 0 to 15 | +4 points | -1 to 8 |

Seats and wipers should not break an engine, so the check rows should be zero. Taking them off leaves about 8 points for electrical problems in 2024 (95% range 0 to 17, so it could be zero) and 7 points over six years (3 to 12). Many electrical complaints also name the engine. Among cars with no engine report that year, the gap is only 5 points (0 to 10, which could also be zero).

**A tighter test: exactly one electrical report.** SUTVA needs one version of the treatment, and "one or more reports" mixes many. So the same test also runs with cars that had exactly one electrical report against cars with none.

| Electrical reports in the year | 2024 | 95% range | 2019 to 2024 | 95% range | 2019 to 2024, minus the checks | 95% range |
|---|---|---|---|---|---|---|
| One or more (main test) | +13 points | 6 to 20 | +12 points | 8 to 16 | +7 points | 3 to 12 |
| Exactly one | +7 points | -1 to 15 | +5 points | 0 to 9 | +1 point | -5 to 6 |

With exactly one report we can't reject H₀ for 2024 (p = 0.14). Over six years the groups still differ (p = 0.02), but almost nothing is left after the checks. Much of the main gap comes from cars with several reports, which could be a real build-up or just popular cars. This test was added after seeing the main result, so it is shown next to it and does not replace it.

**Why it is not proof.** Nobody assigns car problems at random. SUTVA also needs every treated car to get the same treatment, and an electrical problem can be many things (a battery, wiring or a sensor). The tighter test fixes the number of reports, not the kind of problem. We have no sales numbers either.

**Serious vs. minor parts.** Complaints about the engine alone involve a crash or fire 9 times as often as complaints about windows or wipers alone (5.0% vs. 0.6%). Engine cases are mostly fires, while airbag cases are mostly crashes. Counting serious parts for more did not improve the predictions (PR AUC 0.778, against 0.780 when all parts count equally). Complaints only say "engine" or "tires", so details such as melted O-rings or a faulty tire pressure sensor can't be compared.

Sales numbers and repair records would make a fair test possible.

## Do some types of part get more reports?

**Yes.** A one-way ANOVA rejects the idea that all 17 types of part have the same average (F = 6.2, p < 0.001). Electrical system and engine get the most reports, and tires the fewest.

Raw counts broke the ANOVA assumptions, so the test uses log counts and one randomly chosen part per car model. That version passes the Shapiro-Wilk test (p = 0.163) and Levene's test (p = 0.079). The random choice was repeated 1,000 times: the answer never changed, but both assumption tests passed in only 58% of the draws. Welch's ANOVA and Friedman's test agree with the result. The "Exploratory Analysis" menu has the box plot, the QQ plots and a page of summary statistics.

## Dashboard screenshot

![Overview page with the main results and key findings](docs/screenshots/overview.png)

## Video presentation and application diagram

![Questions that manufacturers, sellers and mechanics could ask of this data, with an example decision process for a manufacturer](docs/application-diagram.webp)

## How Claude Code was used

| Practice | In this project |
|---|---|
| **Skills** | [Superpowers](https://github.com/obra/superpowers) for carrying out plans step by step and writing tests first, and a data visualization skill for the types of charts wanted |
| **Context** | A [written plan](docs/superpowers/plans/2026-12-22-motherduck-bronze-ingest.md) with the goal, decisions, limits, and expected row counts |
| **Tools** | The MotherDuck MCP server, so the agent could query the data and check its own work given test framework |
| **Subagents** | Two independent reviewers: Sonnet 5.6 for the code, Opus 5.6 for the statistics. [Reports and fixes](docs/reviews/README.md) |
| **Guardrails** | LLM guardrails, security measures, code review |
| **Code checks** | 114 automated tests, an R script that runs every dashboard panel, row counts for every loaded table, and model scores recomputed in Python |
| **Honesty rules** | Cite sources, challenge assumptions, never invent data (unless specified for synthetic data), and say when a result could be luck |

What worked for a small data project:

1. Write the plan and the expected results before any code.
2. Give the agent a way to check itself, such as row counts, tests or an answer key.
3. Build one layer at a time, and review it before starting the next.
4. Question good results. Rejected deliveries in the synthetic data turned out to be random and not very accurate (PR AUC under 0.1, yikes), so the project switched to predicting real complaints.

The code and the statistics were each reviewed by a separate Claude agent that started with no background. Their reports, and what was done about each finding, are in [docs/reviews](docs/reviews/README.md).

## Project structure

```text
.
├── data/finance_csv/            Synthetic ERP data: 9 compressed CSV files
├── scripts/
│   ├── generate_finance.py      Creates the synthetic data
│   └── vpic_ids.json            Real vPIC IDs it uses
├── flights/
│   ├── finance_csv_bronze/      Flight that loads the CSVs into bronze
│   └── postgres_mirror/         Copies vPIC from PostgreSQL to MotherDuck
├── silver/                      Cleaning rules (SQL) and build script
├── gold/                        Analysis tables (SQL) and build script
├── dives/                       Four MotherDuck Dives: vPIC, bronze, silver, gold
├── dashboard/
│   ├── Part_failures_Dashboard.Rmd     Models, plots and text
│   ├── Part_Failures_Dashboard.html    The finished dashboard
│   ├── fetch_nhtsa.py           Downloads complaints and recalls
│   ├── export_motherduck.py     Copies MotherDuck tables for R
│   ├── sql/                     The queries it runs
│   └── data/                    Parquet files the dashboard reads
├── tests/                       Automated tests and expected row counts
│   ├── test_dashboard.py        Quick checks of the dashboard's data and charts
│   ├── test_dashboard_spacing.py       Opens the dashboard at five widths and checks that no text overlaps
│   └── test_dashboard.R         Runs every dashboard panel and rechecks the statistics
├── .claude/skills/vpic-project/ Setup, data science rules and review standards for agents
├── docs/
│   ├── ai-log.md                What was asked, done and corrected with the AI
│   ├── reviews/                 Code and statistics reviews, and the status of each finding
│   ├── superpowers/plans/       The written plan for the bronze layer
│   ├── screenshots/             Dashboard screenshot
│   └── architecture-phase-*.webp       Architecture diagrams for phases 1 and 2
└── requirements-dev.txt         Python packages for the tests
```

## Sources

### Data (primary)

* NHTSA. *Complaints and recalls API*. <https://api.nhtsa.gov/complaints/complaintsByVehicle?make=honda&model=accord&modelYear=2016>
* NHTSA. *Product Information Catalog and Vehicle Listing (vPIC)*. <https://vpic.nhtsa.dot.gov/>

### Data modeling

* Microsoft. *Understand star schema and the importance for Power BI*. Microsoft Learn. <https://learn.microsoft.com/en-us/power-bi/guidance/star-schema>
* Qlik. *What is data modeling?* <https://www.qlik.com/us/data-modeling>

### DuckDB and MotherDuck (official documentation)

* DuckDB. *Combining Schemas*. <https://duckdb.org/docs/2.0/data/multiple_files/combining_schemas>
* DuckDB. *How-to Guides*. <https://duckdb.org/docs/2.0/guides/>
* MotherDuck. *Using MotherDuck at MotherDuck: Loading Data from Postgres with DuckDB*. <https://motherduck.com/blog/pg%20to%20motherduck%20at%20motherduck/>
* MotherDuck. *R*. <https://motherduck.com/docs/integrations/language-apis-and-drivers/r/>

### Methods

* Rao, J. N. K., & Scott, A. J. (1984). On chi-squared tests for multiway contingency tables with cell proportions estimated from survey data. *Annals of Statistics, 12*(1), 46–60. <https://doi.org/10.1214/aos/1176346391>
* Liang, K.-Y., & Zeger, S. L. (1986). Longitudinal data analysis using generalized linear models. *Biometrika, 73*(1), 13–22. <https://doi.org/10.1093/biomet/73.1.13>
* Friedman, J., Hastie, T., & Tibshirani, R. (2010). Regularization paths for generalized linear models via coordinate descent. *Journal of Statistical Software, 33*(1). <https://doi.org/10.18637/jss.v033.i01>
* Rosenbaum, P. R., & Rubin, D. B. (1983). The central role of the propensity score in observational studies for causal effects. *Biometrika, 70*(1), 41–55. <https://doi.org/10.1093/biomet/70.1.41>
* Austin, P. C. (2011). An introduction to propensity score methods for reducing the effects of confounding in observational studies. *Multivariate Behavioral Research, 46*(3), 399–424. <https://doi.org/10.1080/00273171.2011.568786>
* VanderWeele, T. J., & Hernán, M. A. (2013). Causal inference under multiple versions of treatment. *Journal of Causal Inference, 1*(1), 1–20. <https://doi.org/10.1515/jci-2012-0002>
* Delacre, M., Leys, C., Mora, Y. L., & Lakens, D. (2019). Taking parametric assumptions seriously: Arguments for the use of Welch's F-test instead of the classical F-test in one-way ANOVA. *International Review of Social Psychology, 32*(1), 13. <https://doi.org/10.5334/irsp.198>
* NIST/SEMATECH. *e-Handbook of Statistical Methods*: [ANOVA](https://www.itl.nist.gov/div898/handbook/prc/section4/prc433.htm), [Levene's test](https://www.itl.nist.gov/div898/handbook/eda/section3/eda35a.htm), [Shapiro-Wilk test](https://www.itl.nist.gov/div898/handbook/prc/section2/prc213.htm).
* Shi, X., Miao, W., & Tchetgen Tchetgen, E. (2020). A selective review of negative control methods in epidemiology. *Current Epidemiology Reports, 7*(4), 190–202. <https://doi.org/10.1007/s40471-020-00243-4>
* Schwarz, G. (1978). Estimating the dimension of a model. *Annals of Statistics*, 6(2), 461–464. <https://doi.org/10.1214/aos/1176344136>
* Wilks, S. S. (1938). The large-sample distribution of the likelihood ratio for testing composite hypotheses. *Annals of Mathematical Statistics*, 9(1), 60–62. <https://doi.org/10.1214/aoms/1177732360>
* Breiman, L. (2001). Random forests. *Machine Learning*, 45, 5–32. <https://doi.org/10.1023/A:1010933404324>
* Saito, T., & Rehmsmeier, M. (2015). The precision-recall plot is more informative than the ROC plot when evaluating binary classifiers on imbalanced datasets. *PLOS ONE*. <https://doi.org/10.1371/journal.pone.0118432>
* DeLong, E. R., DeLong, D. M., & Clarke-Pearson, D. L. (1988). Comparing the areas under two or more correlated ROC curves. *Biometrics*, 44(3), 837–845. <https://doi.org/10.2307/2531595>

### Used by the review subagents

**Code review (Sonnet 5.6)**

* CodeRabbit. *Code review overview*, for the review types and severity levels. <https://docs.coderabbit.ai/guides/code-review-overview>
* CodeRabbit. *Skills*. <https://docs.coderabbit.ai/cli/skills>
* CodeRabbit. *Claude Code integration*. <https://docs.coderabbit.ai/cli/claude-code-integration>
* MotherDuck. *useDiveState* (read as a search summary). <https://motherduck.com/docs/sql-reference/motherduck-sql-reference/dives/use-dive-state/>

**Statistics review (Opus 5.6)**

* Lipsitch, M., Tchetgen Tchetgen, E., & Cohen, T. (2010). Negative controls: A tool for detecting confounding and bias in observational studies. *Epidemiology, 21*(3), 383–388. <https://pmc.ncbi.nlm.nih.gov/articles/PMC3053408/>
* Austin (2011), listed under Methods. Free copy: <https://pmc.ncbi.nlm.nih.gov/articles/PMC3144483/>
* NIST/SEMATECH. *e-Handbook of Statistical Methods*: [Randomized block designs](https://www.itl.nist.gov/div898/handbook/pri/section3/pri332.htm).
* Wasserstein, R. L., & Lazar, N. A. (2016). The ASA statement on p-values: Context, process, and purpose. *The American Statistician, 70*(2), 129–133 (found in search, not read in full). <https://doi.org/10.1080/00031305.2016.1154108>

### Other

* Schiettekatte, N., Brandl, S., & Casey, J. (2022). *fishualize: Color palettes based on fish species*. R package version 0.2.3. <https://doi.org/10.32614/CRAN.package.fishualize>
* Plotly. *Example apps*, used as the visual model for the dashboard. <https://plotly.com/examples/>
* Federal Reserve Bank of Chicago. *From the Assembly Line to Your Driveway: How Vehicles Move Through a Global Logistics Chain*, used for supply chain interpretation <https://www.chicagofed.org/publications/chicago-fed-insights/2026/global-automotive-logistics-chain>
* Boise State University. *The U.S. Automotive Industry Supply Chain: Challenges and Transformations* <https://www.boisestate.edu/cobe/blog/2025/02/the-u-s-automotive-industry-supply-chain-challenges-and-transformations/>
* Toyota. *Toyota Production System: A production system based on the philosophy of achieving the complete elimination of waste in pursuit of the most efficient methods* <https://global.toyota/en/company/vision-and-philosophy/production-system/>
* Excalidraw Diagrams. <https://github.com/excalidraw/excalidraw>
* CodeRabbit. *Documentation*, the standard for the code review. <https://docs.coderabbit.ai/>

**R packages:** [duckdb](https://CRAN.R-project.org/package=duckdb), [glmnet](https://CRAN.R-project.org/package=glmnet), [ranger](https://CRAN.R-project.org/package=ranger), [pROC](https://CRAN.R-project.org/package=pROC), [cluster](https://CRAN.R-project.org/package=cluster), [plotly](https://CRAN.R-project.org/package=plotly), [flexdashboard](https://CRAN.R-project.org/package=flexdashboard), [tidyverse](https://CRAN.R-project.org/package=tidyverse), [kableExtra](https://CRAN.R-project.org/package=kableExtra), [DT](https://CRAN.R-project.org/package=DT).

### AI assistance

* Anthropic. *Claude Code* (agentic coding tool), with Claude Opus 5.6. Used for the Motherduck pipeline (via agent recipe documentation found here: [motherduck cookbook](https://github.com/motherduckdb/motherduck-cookbook) and here: [Motherduck agent skills](https://github.com/motherduckdb/agent-skills)), tests, SQL in Motherduck, Motherduck Dashboard Dives, R dashboard reference refactor (different/seperate project I had made with flexdashbaord in R), general ML modelling feedback (types of models, considered anomaly detection with isolation forests, but did not pan out well, even wth directed feature engineering suggestions and metrics) and this README, directed and reviewed by me (Bhargav Ashok). Commits made with it carry a `Co-Authored-By: Claude` line. <https://code.claude.com/docs>
* Anthropic. *Claude Sonnet 5.6*, as a review subagent. It reviewed the code using CodeRabbit's published standards. The CodeRabbit tool itself was not run. [Report](docs/reviews/code_review.md)
* Anthropic. *Claude Opus 5.6*, as a second review subagent. It reviewed the dashboard and statistics. [Report](docs/reviews/statistical_review.md)
* Anthropic. *Claude Opus 5.5*. Used with a Python script to create the synthetic purchasing data.
* Vincent, J. *Superpowers* (skills for coding agents). <https://github.com/obra/superpowers>
* MotherDuck. *MCP server*, which connects the agent to the data. <https://motherduck.com/docs/sql-reference/mcp/>
