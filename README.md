# vPIC Agentic ML Project by Bhargav Ashok (VT Class of May 2027)

## Project Slide Deck Presentation on Material (Dec. 2026)
View and Download MP4 here in repo (unfortunately cannot run the video and embed it in the README, so please download the MP4 for the presentation): ![Slide Deck Video by Bhargav Ashok](https://github.com/BAsh2365/vPIC_Agentic_AI_Manufacturing_Data_project_using_Claude_R_and_Motherduck/blob/main/agentic_manufacturing_deck_B_Ashok.mp4)

- The target audience is someone with Data Science Knowledge and anyone with operational manufacturing knowledge (maybe inclined towards SBOM, ERP/MES) in a specific 
Buisness segment that combines the two areas.
- There are some typos in the video (that I have since fixed in the uploaded pptx slideshow)
- Any feedback is appreciated (it can be about material, slide deck info, tone and intonation, etc.)! While large parts of repo formatting and coding have largely become automated, understanding what to present, how to carry out the idea, and what to put in place become more important (conceptual planning in great detail, with human in the loop code review + statistical knowledge to supplement agents).

- Slideshow can be viewed here: ![Slide Deck](https://github.com/BAsh2365/vPIC_Agentic_AI_Manufacturing_Data_project_using_Claude_R_and_Motherduck/blob/main/agentic_car_manufacturing_deck_Ashok_Bhargav.pdf)

## Introduction

**Car owners report thousands of part failures to the US government each year.** This project asks which parts they will report next (and how we can predict that).

It works in five steps:

1. **Collect:** car records (vPIC), owner complaints (NHTSA) and synthetic purchasing data.
2. **Clean:** three layers in [MotherDuck](https://motherduck.com/), from raw to ready.
3. **Predict:** models in R learn from past complaints.
4. **Explain:** statistical tests ask which parts fail most, and why.
5. **Simulate:** a virtual car plant shows how parts and defects occur from methodologies of production lines.

**Why both?** The simulation runs on numbers we set. The machine learning (ML) model gives chances learned from real reports. Comparing them shows what each can tell a business.

[Claude Code](https://code.claude.com/docs) wrote most of the code. I set the plans, what to test for, frameworks, skills and rules. I also verify the code by understanding each script (the ML scropt is adapted crom my handwritten flex dashboard script in R). SQL Queries are also verified and checked with the data model/star schema.

## Abstract

* **Data:** 311,592 real complaints on 1,950 cars.
* **Prediction works:** the main model scores PR AUC 0.787, against 0.240 for no skill.
* **Parts differ:** electrical systems and engines get the most reports.
* **Cause is unproven:** electrical problems are linked to later engine reports, nothing more.
* **Simulation:** fixing defects at once cuts repair work 90%. Each car takes 2.1 hours longer.
* **Chance matters:** a fixed plan says 51 hours per car. Adding chance makes it 58.

## Terminology

| Term | Meaning |
|---|---|
| **NHTSA** | The US road safety agency. Owners file complaints there |
| **vPIC** | NHTSA's database of how each vehicle was built |
| **Car** | One make, model and year, such as Honda Accord 2016 |
| **Failure** | At least one owner complaint names the part. Nobody has confirmed it |
| **No skill** | The score a random guess would get |
| **PR AUC** | How well a model ranks real failures first. Higher is better |
| **ROC AUC** | Chance of ranking a failure above a non-failure. A guess gets 0.5 |
| **Kappa** | Measures Overall Model accuracy. Agreement beyond luck. 0 is luck and 1 is perfect |
| **ANOVA** | A test of whether group averages differ |
| **H₀** | Null Hypothesis: The starting assumption that nothing is going on |
| **p-value** | How often chance alone would give such a result under H₀ |
| **Propensity score** | A car's chance of having the problem. It pairs similar cars |
| **Deterministic** | Known Variables/conditions: The same settings always give the same answer |
| **Probabilistic** | (ML): The answer/result is derived from a chance or a range |
| **Discrete-event simulation (DES)** | A program that follows each car and part, event by event |
| **Jidoka** | Manufacturing methodoloy (more in DES section): Stop the line and fix a defect the moment someone spots it |
| **5S** | Methodology (More in DES section): Keep the workplace in order: sort, set in order, shine, standardize, sustain |
| **Tier 1, 2, 3** | Suppliers of main systems, smaller parts and raw materials |

## Tech stack

| Area | Tools |
|---|---|
| **Data platform** | MotherDuck (Flights, Dives, MCP server), DuckDB 1.5.6 (2.0.1 in R), PostgreSQL |
| **Languages** | Python 3.14, R 4.6.1, SQL, TypeScript (testing HTML) |
| **Python packages** | duckdb, tenacity, pytest |
| **Simulation** | Salabim 26.0.9, greenlet, Pillow, Matplotlib |
| **R: data and models** | tidyverse, DBI, duckdb, glmnet, ranger, pROC, cluster |
| **R: dashboard** | flexdashboard, rmarkdown, knitr, plotly, DT, kableExtra, scales, fishualize |
| **Dives** | React, `@motherduck/react-sql-query`, Node.js (build step) |
| **AI agents** | Claude Code with Opus 5.6. Sonnet 5.6 as code reviewer |
| **Agent skills** | Superpowers, dataviz, [vpic-project](.claude/skills/vpic-project/SKILL.md), [concise-writing](.claude/skills/concise-writing/SKILL.md) |
| **Testing** | pytest, an R test script, headless Edge or Chrome |
| **Diagrams and code hosting** | Excalidraw, GitHub |

## Results: the dashboard

![Overview page with the main results and key findings](docs/screenshots/overview.png)

**To view it:** download the Rmd and HTML files from [dashboard](dashboard).

## Results: machine learning metrics

**Question:** will owners report this part on this car within 12 months?

**Answer:** yes, reports are predictable. Scores cover 31,994 car and part pairs from 2025, unseen in training.

| Model | PR AUC | ROC AUC | F1 | Kappa |
|---|---|---|---|---|
| No skill | 0.240 | 0.500 | 0.387 | 0.000 |
| Z score of last year's reports | 0.621 | 0.782 | 0.635 | 0.517 |
| Random forest | 0.785 | 0.899 | 0.698 | 0.596 |
| Logistic regression, features chosen by BIC | 0.785 | 0.900 | 0.695 | 0.596 |
| **Penalized logistic regression (main model)** | **0.787** | **0.901** | 0.697 | **0.602** |

The top three models nearly tie, so the main model's lead could be luck.

**Limits:**

* A complaint is not a confirmed defect.
* Popular cars collect more complaints, so this doesn't rank car quality.
* Supplier results are synthetic and say nothing about real companies.

## Results: do some types of part get more reports?

**Yes. Electrical systems and engines get the most reports, and tires the fewest.**

* **Test:** one-way ANOVA on log counts for 17 part types (F = 6.2, p < 0.001).
* **Assumptions:** Shapiro-Wilk (p = 0.163) and Levene (p = 0.079) both pass. Normality verified with QQ-plot in dashboard after log transform is applied.
* **Stability:** 1,000 random draws gave the same answer. Both checks passed in 58%.
* **Cross-check:** Welch's ANOVA and Friedman's test agree.

## Results: can we say why a part fails?

**No. Electrical problems are linked to later engine reports, but no cause is proven.**

**Metrics used**

* Extra chance of an engine report, in percentage points with 95% ranges.
* McNemar's test on matched pairs. It is statistical test for paired binary data that evaluates whether proportions change between two conditions. McNemar's test can isolate a causal effect when paired with designs that control for time and confounding variables.
* Two check parts, seats and wipers, which shouldn't affect engines.

**Propensity score**

* Treated cars had an electrical report in 2024. Control cars had none.
* Matching paired 307 of 882 treated cars with a similar control.
* **H₀:** electrical problems make no difference to engine reports in 2025.

**What worked**

* Engine reports followed for 55% of treated cars and 42% of controls (p < 0.001).
* That is +13 points (6 to 20) in 2024.
* Over 2019 to 2024, the gap was +12 points (8 to 16).

**What didn't**

* The check parts also moved over six years, which signals bias.
* Subtracting them leaves +8 points (0 to 17) in 2024, which could be zero.
* Over six years, +7 points (3 to 12) remain.
* Cars with exactly one report show +7 points (-1 to 15, p = 0.14).
* SUTVA (Stable Unit Treatment Value Assumption) fails: "electrical problem" covers batteries, wiring and sensors. More on SUTVA assumptions: No interference: The outcome for any single unit (such as a person or group) depends only on the treatment they receive, not on the treatments assigned to other units. No hidden variations of treatment: There is only a single version of each treatment level, meaning the treatment is applied consistently across all subjects.
* Weighting serious parts more didn't help (PR AUC 0.778 vs. 0.780).

**Conclusion:** we can't reject H₀. A fair test needs sales numbers and repair records.

## What can the business and teams do about the data?

**Use ML to choose which parts to check. Use the simulation to test a change.**

### Fixed plan, chance and ML

| | Fixed plan (deterministic) | Plan with chance | ML (probabilistic) |
|---|---|---|---|
| **Who sets the numbers?** | We do | We do, plus the odds of bad luck | The model learns them from 311,592 complaints |
| **What comes out?** | One answer | A range | A chance from 0 to 100% |
| **What does it answer?** | How should the line run? | How far can bad luck push it? | Which parts will owners report next? |
| **Example** | Every car takes 51 hours | 58 on average. 9 in 10 cars take 49 to 66 | Parts given about a 75% chance were reported 74% of the time |
| **10-day supplier shutdown** | 8.6 days lost | 8.8 days lost | Can't answer |
| **Same, with 4 days of stock** | 0 days lost | 0.3 days lost | Can't answer |
| **Checked against real events?** | No | No | Yes, 2025 complaints |

A fixed plan hides delays. Chance adds about 7 hours to the average car.

### How they work together

1. **ML picks the part** that owners are likely to report.
2. **The plant measures** how often its own line gets that part wrong.
3. **The simulation prices it.** The measured rate replaces our 5% assumption.

**Step 2 can't be skipped.** A complaint rate is not a factory defect rate.

### Questions each team can ask

![Questions that manufacturers, sellers and mechanics could ask of this data, with an example decision process for a manufacturer](docs/application-diagram.webp)

| Team | Question | What the data offers | Still needed |
|---|---|---|---|
| **Manufacturer** | How does this data affect where I get my parts? | Which part types owners report most | Real supplier costs and quality |
| **Seller or consumer** | What car should I buy? What can I sell? | Reported parts for each car | Sales data |
| **Dealership or mechanic** | What should I stock and work on? | Repairs to expect, led by electrical and engine | Repair times and prices |
| **Dealership or mechanic** | Would some cars save or make money? | Nothing yet | Costs, prices and margins |

### Example workflow: a manufacturer

| Step | What to do | Tool here |
|---|---|---|
| **1. Study the plants** | Design experiments on failures, faults and revisions | ML ranks the parts to start with |
| **2. Contact suppliers** | Request an audit of raw materials, inventory and part costs | None yet |
| **3. Analyze both together** | Compare rework hours, sourcing, supplier costs and output | Simulation, for rework and output |
| **4. Test the budget** | Stress test it with a fixed plan, then with chance | Simulation, once costs are added |
| **5. Decide** | Budget and findings line up: proceed with a roadmap. They conflict: test more first | Your judgment |

## Factory simulation (DES)

According to Teamassurance.com, the 4 steps of Jidoka are: 

- Detect the abnormality. A sensor, a gauge, a visual check or an operator's judgement.
- Stop. The machine or the line halts, or the operator pulls the andon cord.
- Fix or correct the immediate condition. The team leader responds and the problem is contained.
- Investigate the root cause and install a countermeasure, so the abnormality does not recur.

According to Wikipedia, 5S is: is a workplace organization method that uses a list of five Japanese words: seiri (整理), seiton (整頓), seisō (清掃), seiketsu (清潔), and shitsuke (躾). These terms are often translated as 'sort', 'set in order', 'shine', 'standardize', and 'sustain'.[1] The list describes how to organize a work space for efficiency and effectiveness by identifying and sorting the items used, maintaining the area and items, and sustaining the new organizational system.

The goal of the simulation is to see if these methodologies help a production line: Reduce Time to product shipment (EOLT), Improve car defects/prevent large defects, see if both can work in tandem effectively, or if one is better than the other when strictly enforced.


<img width="846" height="650" alt="image" src="https://github.com/user-attachments/assets/84849c03-2f63-4292-8eeb-c436874fe484" />
<img width="845" height="565" alt="image" src="https://github.com/user-attachments/assets/5ac652de-036d-46fd-bf3e-8e8a9abda677" />
<img width="1234" height="611" alt="image" src="https://github.com/user-attachments/assets/4d2c4f59-a8b1-4a25-9de6-7f8a91f58999" />
<img width="1226" height="633" alt="image" src="https://github.com/user-attachments/assets/3cab712f-760b-4daf-8a3e-bdf00c7497f4" />

**One missing part stops a car plant, and spare stock decides how badly.** [car_factory.py](simulation/car_factory.py) follows each car from raw materials to final test.

![Animation of the simulated plant: three supplier tiers feed body, paint, assembly and final test, and red blocks are cars with a hidden defect](simulation/results/jidoka.gif)

| Question | Result |
|---|---|
| How long does a car take? | 58 working hours, 51 of them work |
| Does jidoka (stop and fix at once) help quality? | Repair work falls 90%. Faulty cars fall from 14.2 to 1.6 per 1,000 |
| Does jidoka save time? | No. Each car takes 2.1 hours longer |
| How long can a line stop last? | Output drops once stops average about 25 minutes |
| What does a 10-day plastics shutdown cost? | 8.8 days of output, starting about 13 days later |
| Does spare stock help? | Four days of stock cuts that loss to 0.3 days |

**All results are simulated.** Stage hours come from one blog. Defect, repair and stock numbers are assumptions.

**Conclusion (first pass through):** jidoka buys quality, not speed (even when paired with 5S methodology). It can show us where a process may take more time, or even tell us when defects are shipped out (which in turn causes reports/part failures). We can also see the intervals wherre a faulty car is shipped out (with no baseline methodology vs Jidoka). The range/variability is less, in this example, for a faulty car shipment  
when a manufacturing framework is applied. This shows that when we predict car failures, its important to note the processes for how the car is made, to see if you need to make a deicsion within your organization (regarding product quality to prevent massive report failures). Test both against budget before changing a real plant (did not include due to varying budgets set by different car manufacturers, more data is needed).

* The full report is here -> [report](simulation/results/report.html) explains jidoka, 5S and every assumption.

## Methods: architecture

### Phase 1: build the pipeline and dashboard

![Architecture: vPIC in PostgreSQL and synthetic finance CSVs are loaded by Claude Code, Python and MotherDuck, then feed the medallion layers and Dives, and finally an R flexdashboard](docs/architecture-phase-1.webp)

### Phase 2: add two independent reviewers

![Phase 2 architecture: the same pipeline, plus a Sonnet 5.6 subagent that reviews the code and an Opus 5.6 subagent that reviews the dashboard and statistics](docs/architecture-phase-2.webp)

| | Phase 1 | Phase 2 |
|---|---|---|
| **Pipeline and dashboard** | Built by Claude Code | Same design, with review fixes |
| **Code review** | Automated tests and my review | Claude Sonnet 5.6, using CodeRabbit's published standards |
| **Statistics review** | The authoring agent and my review | Claude Opus 5.6, using a statistical review protocol |
| **What it changed** | | Treated vs. control results and the H₀ conclusion ([reviews](docs/reviews/README.md)) |

Both reviewers used separate copies of the repo and got no project background.

**Missing from the diagrams:**

* NHTSA complaints and recalls feed the dashboard. I added them later.
* The dashboard reads MotherDuck tables. Dives only explore and check data.

## What this project practices

| Topic | Use here |
|---|---|
| Agentic data engineering | Claude Code builds and checks. I decide and approve pushes |
| Importing from different sources | PostgreSQL, CSV files and a web API |
| Modeling an ERP system | Suppliers, orders, receipts, invoices, payments and ledger entries |
| Medallion architecture | Raw bronze, cleaned silver, ready-to-use gold |
| MotherDuck | Flights, Dives, the MCP server and DuckDB SQL |
| Machine learning in R | Models compared on a year they never saw |
| Discrete-event simulation | A car plant and its suppliers |
| Working safely with an agent | Skills, written context, guardrails and tests |

## Methods: the data

| Source | Real? | Size | How it gets in |
|---|---|---|---|
| [NHTSA vPIC](https://vpic.nhtsa.dot.gov/), restored in PostgreSQL | Yes | 97 tables, 10,997,188 rows | MotherDuck's Postgres recipe, run locally |
| ERP purchasing data | **No, synthetic** | 9 CSV files, 727,086 rows | A MotherDuck Flight |
| [NHTSA complaints and recalls API](https://api.nhtsa.gov/complaints/complaintsByVehicle?make=honda&model=accord&modelYear=2016) | Yes | 311,592 complaints on 1,950 cars | `dashboard/fetch_nhtsa.py` |

**The synthetic data uses real vPIC IDs and planted errors.** The generator logs each error, which gives the cleaning tests an answer key.

## Methods: medallion layers

| Layer | Contents | Check |
|---|---|---|
| **Bronze** | Raw CSVs, all text | Row counts match |
| **Silver** | Clean types, dates, amounts, names and duplicates, with a change log | Finds all 34,193 planted errors |
| **Gold** | Receipts, failure rates, modeling table, plant budget, supplier options | Tests recompute the results separately |

Silver flags or blanks the errors it can't fix. `vpic_mirror` holds the 97 vPIC tables, unchanged.

## Methods: data model

**The gold layer follows a star schema.** The design uses guides from [Qlik](https://www.qlik.com/us/data-modeling) and [Microsoft](https://learn.microsoft.com/en-us/power-bi/guidance/star-schema).

* **Fact table:** events and numbers.
* **Dimension tables:** who, what and where.

### The star schema (gold)

One row in the fact table is **one goods receipt**.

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

`||` means exactly one, `|o` zero or one, and `o{` zero or many.

**This is the logical view.** In MotherDuck, `gold.receipts` is one wide table with names already joined.

| Dimension | Table | Key |
|---|---|---|
| Supplier | `silver.suppliers` | `supplier_id` |
| Plant | `vpic.manufacturer` | `id` |
| Make | `vpic.make` | `id` |
| Model | `vpic.model` | `id` |
| Cost center | `silver.cost_centers` | `cost_center_id` |
| Currency | `gold.fx_rates` | `currency` |

Dates are columns in the fact table. There is no date table.

### The tables

* **PK (primary key):** identifies a row.
* **FK (foreign key):** points to another table's key.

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
| `gl_entries` | 345,751 | A ledger posting | `gl_entry_id` | `cost_center_id`, `manufacturer_id` → `vpic.manufacturer`, `source_id` → set by `source_type` |

Silver also has `cleaning_log` and `quality_score`. Bronze has the same eight tables plus the error log.

**vPIC: vehicle reference data (real)**

These are the tables the project reads, plus `vinschema`. Each PK is `id`.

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

`pattern.attributeid` holds a value or another table's row ID, depending on the element.

**Dashboard files (parquet)**

| File | Real? | Rows | One row is | PK |
|---|---|---|---|---|
| `nhtsa_complaints` | Yes | 397,576 | A complaint listed under one car | `odi_number`, `make`, `model`, `model_year` |
| `nhtsa_recalls` | Yes | 6,141 | A recall listed under one car | `campaign`, `make`, `model`, `model_year` |
| `vpic_specs` | Yes | 3,572 | A car's body, engine and plant details | `make`, `model`, `model_year` |
| `part_reject_rates` | **No** | 3,443 | A make and part category | `make`, `part_category` |
| `suppliers` | **No** | 800 | A supplier's reject rate | None. The ID was left out, and names repeat |

* Complaints, recalls and `vpic_specs` join on `make`, `model` and `model_year`.
* One complaint can cover several cars, so 397,576 rows hold 311,592 complaints.
* `receipts.parquet` copies `gold.receipts`.

### How the keys were checked

**Queries checked the keys, because MotherDuck doesn't enforce them here.**

* Every PK is unique, with no blanks.
* Every filled-in FK inside silver and gold finds its match.
* Blank keys: 447 invoices, 3,482 ledger postings and 28 cost centers.
* Silver keeps and flags 276 unknown manufacturers and 715 unknown models.
* Another 814 orders have no make. Gold repairs these from related tables.
* Only one gold receipt still has no model.

## Methods: how Claude Code was used

| Practice | In this project |
|---|---|
| **Skills** | [Superpowers](https://github.com/obra/superpowers) for plans and tests, dataviz for charts, concise-writing for text |
| **Context** | A [written plan](docs/superpowers/plans/2026-12-22-motherduck-bronze-ingest.md) with goals, limits and expected row counts |
| **Tools** | The MotherDuck MCP server, for queries and checks |
| **Subagents** | Two independent reviewers ([reports and fixes](docs/reviews/README.md)) |
| **Guardrails** | LLM guardrails, security measures, code review |
| **Code checks** | 148 automated tests, plus an R script that runs every dashboard panel |
| **Honesty rules** | Cite sources, challenge assumptions, never invent data, flag luck |

**What worked for a small data project:**

1. Write the plan and expected results before any code.
2. Give the agent a way to check itself.
3. Build and review one layer at a time.
4. Question good results. Synthetic rejects proved random (PR AUC under 0.1), so I switched to real complaints.

The [AI log](docs/ai-log.md) records each request, result and mistake.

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
├── simulation/
│   ├── Run_Car_Factory.bat      Double-click to run
│   ├── car_factory.py           The model and live animation
│   ├── analysis.py              Experiments and report
│   ├── requirements.txt         Packages it needs
│   └── results/                 Report, clips and every run
├── tests/                       Automated tests and expected row counts
│   ├── test_dashboard.py        Dashboard data and charts
│   ├── test_dashboard_spacing.py       Chart text at five widths
│   ├── test_dashboard.R         Every dashboard panel and statistic
│   ├── test_simulation.py       The factory model
│   ├── test_scripts.py          Downloads, exports and Dive builds
│   ├── test_docs.py             Writing rules, links and test count
│   └── test_*.py                Bronze, silver, gold and the vPIC mirror
├── .claude/skills/
│   ├── vpic-project/            Setup, data science rules and review standards
│   └── concise-writing/         Writing rules for this repo
├── docs/
│   ├── ai-log.md                What was asked, done and corrected with the AI
│   ├── reviews/                 Code and statistics reviews, with each finding's status
│   ├── superpowers/plans/       The written plan for the bronze layer
│   ├── screenshots/             Dashboard screenshot
│   ├── application-diagram.webp        Who could use the results
│   └── architecture-phase-*.webp       Architecture diagrams for phases 1 and 2
└── requirements-dev.txt         Python packages for the tests
```

## Things to improve

- Code quality can be slightly better if I need to put a model into production (maybe into databricks with spark loads and faster processing for example).
- Data Modelling can imrpove with real time processing, Data Snapshots, backups, possibly using CDC and SCD for real time processing within motherduck.
- Creating an internal cost dashboard to compute pipeline cost if used for a realistic production pipeline.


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

### Simulation

* Salabim. *Discrete event simulation in Python*. <https://www.salabim.org/>
* SimPy. *Documentation*, compared with Salabim. <https://simpy.readthedocs.io/en/latest/>
* Igorweb. (2025). *How Long Does It Take to Manufacture a Car?* A blog with no references, used for stage hours. <https://igorweb.org/home/how-long-does-it-take-to-manufacture-a-car/>
* US EPA. *Lean Thinking and Methods - 5S*. <https://www.epa.gov/sustainability/lean-thinking-and-methods-5s>
* Toyota and Boise State University, listed under Other.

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

* Anthropic. *Claude Code*, with Claude Opus 5.6. Directed and reviewed by me (Bhargav Ashok). <https://code.claude.com/docs>
  * **Pipeline:** followed the [MotherDuck cookbook](https://github.com/motherduckdb/motherduck-cookbook) and [agent skills](https://github.com/motherduckdb/agent-skills).
  * **Code:** tests, SQL, Dives, the simulation and this README.
  * **Dashboard:** refactored from a separate R flexdashboard I had made.
  * **Modeling:** general feedback. Isolation forests did not pan out, even with directed feature engineering.
  * **Commits:** carry a `Co-Authored-By: Claude` line.
* Anthropic. *Claude Sonnet 5.6*, as a review subagent. It reviewed the code using CodeRabbit's published standards. The CodeRabbit tool itself was not run. [Report](docs/reviews/code_review.md). Also used for Slide deck formatting template.
* Anthropic. *Claude Opus 5.6*, as a second review subagent. It reviewed the dashboard and statistics. [Report](docs/reviews/statistical_review.md)
* Anthropic. *Claude Opus 5.5*. Used with a Python script to create the synthetic purchasing data.
* Vincent, J. *Superpowers* (skills for coding agents). <https://github.com/obra/superpowers>
* MotherDuck. *MCP server*, which connects the agent to the data. <https://motherduck.com/docs/sql-reference/mcp/>
