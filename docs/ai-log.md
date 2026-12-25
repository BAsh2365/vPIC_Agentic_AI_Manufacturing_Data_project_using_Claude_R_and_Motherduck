# AI log

**What Bhargav Ashok asked Claude Code to do, December 22 to 25, 2026.** Claude Opus 5.6 did the work and wrote this log.

- Requests are summarized, not quoted.
- Links point to the commit with each change.
- Numbers date from that step. The log notes later corrections.

Contents:

- [Part 1: Data engineering and MotherDuck](#part-1-data-engineering-and-motherduck)
- [Part 2: Data science and machine learning](#part-2-data-science-and-machine-learning)
- [What the AI got wrong](#what-the-ai-got-wrong)

## Part 1: Data engineering and MotherDuck

### 1. Load the raw data (bronze)

- **Asked:** load the finance CSVs and copy vPIC from Postgres, following a written plan.
- **Done:** a MotherDuck Flight loads 9 finance tables (727,086 rows).
- **Done:** all 97 vPIC tables (10,997,188 rows) copied, with matching row counts.
- **AI feedback:** keep bronze as raw text. Clean everything in silver.
- **Problem:** a bug in the AI's deploy script failed the first run. Fixed, with a test ([7fb234c](https://github.com/BAsh2365/vPIC_Agentic_AI_Manufacturing_Data_project_using_Claude_R_and_Motherduck/commit/7fb234c)).

### 2. See what is wrong with the data

- **Asked:** a report per database, showing contents, errors and sizes.
- **Done:** two Dives, one for finance and one for vPIC ([e41adc7](https://github.com/BAsh2365/vPIC_Agentic_AI_Manufacturing_Data_project_using_Claude_R_and_Motherduck/commit/e41adc7)).
- **Found:**
  - 716 order lines with a model that doesn't exist.
  - 276 orders with a missing manufacturer.
  - Exact duplicate rows in three tables.
  - 22,419 receipts with no warehouse, which the error log missed.

### 3. Clean the data (silver)

- **Asked:** safe type conversion, duplicate removal, flagged bad IDs and a cleaning score.
- **Done:** 8 silver tables, with every change logged ([5dcc5ca](https://github.com/BAsh2365/vPIC_Agentic_AI_Manufacturing_Data_project_using_Claude_R_and_Motherduck/commit/5dcc5ca)).
- **Result:** found all 34,193 logged errors, fixed 96,942 values and removed 683 duplicates.
- **AI feedback:** negative amounts are sign errors, not refunds. The invoices only add up that way.
- **AI feedback:** amounts use 17 currencies, so totals need exchange rates.

### 4. Build tables for modeling (gold)

- **Asked:** tables ready for machine learning, covering failures by manufacturer, brand and model.
- **Done:** 7 gold tables ([62b8a1f](https://github.com/BAsh2365/vPIC_Agentic_AI_Manufacturing_Data_project_using_Claude_R_and_Motherduck/commit/62b8a1f)) and a Dive showing their SQL ([4e466bd](https://github.com/BAsh2365/vPIC_Agentic_AI_Manufacturing_Data_project_using_Claude_R_and_Motherduck/commit/4e466bd)).
- **AI feedback:** synthetic rejects are random, so nothing stands out. This turned the project ([Part 2](#1-first-attempt-find-unusual-part-manufacturers)).

### 5. Add real data from NHTSA

- **Asked:** whether scraping NHTSA is allowed, and that nothing be planted.
- **Answered:** NHTSA has a public API, so scraping isn't needed.
- **Done:** real complaints stay apart from the synthetic data.

### 6. Connect the dashboard to MotherDuck

- **Asked:** make the dashboard use the gold tables and the vPIC mirror.
- **Done:** R reads everything through DuckDB ([dee9c14](https://github.com/BAsh2365/vPIC_Agentic_AI_Manufacturing_Data_project_using_Claude_R_and_Motherduck/commit/dee9c14)).
- **Used for:** vPIC supplies 10 candidate features. Gold supplies the part manufacturer plot.
- **Limit:** Windows reads saved copies, because DuckDB for R lacks the MotherDuck extension there.
- **Untested:** the live connection for Mac and Linux.

### 7. Independent code review

- **Asked:** a separate agent to review the code against CodeRabbit's standards.
- **Done:** Sonnet 5.6 reported 1 major, 9 minor, 4 trivial and 1 info finding.
- **Fixed in:** [4ec79a3](https://github.com/BAsh2365/vPIC_Agentic_AI_Manufacturing_Data_project_using_Claude_R_and_Motherduck/commit/4ec79a3). The CodeRabbit tool itself was not run.
- **Most useful:** a failed load now keeps the previous good data ([all findings](reviews/README.md)).

### 8. Document the data model

- **Asked:** add tables, contents and keys to the README, following Microsoft and Qlik.
- **Done:** a star schema, table lists and key checks ([dde3b51](https://github.com/BAsh2365/vPIC_Agentic_AI_Manufacturing_Data_project_using_Claude_R_and_Motherduck/commit/dde3b51)). Bhargav edited it later.
- **AI feedback:** the star schema is a logical view. `gold.receipts` is one wide table.
- **AI feedback:** MotherDuck doesn't enforce these keys, so queries checked them.

## Part 2: Data science and machine learning

### 1. First attempt: find unusual part manufacturers

- **Asked:** an isolation forest dashboard, with Z score and random forest baselines.
- **Result:** poor. PR AUC was 0.064, against 0.056 for no skill ([7a93dd0](https://github.com/BAsh2365/vPIC_Agentic_AI_Manufacturing_Data_project_using_Claude_R_and_Motherduck/commit/7a93dd0)).
- **AI feedback:** unusual doesn't mean likely to fail.
- **AI feedback:** rejects are random, so a perfect model reaches only about 0.11.

### 2. Change the question

- **Asked:** predict part failures, improve features, use BIC and aim for 0.5 or more.
- **Done:** the model predicts next-year owner reports from 311,592 real complaints ([c524a32](https://github.com/BAsh2365/vPIC_Agentic_AI_Manufacturing_Data_project_using_Claude_R_and_Motherduck/commit/c524a32)).
- **AI feedback:** 0.5 is no universal pass mark. No skill scores 0.24 here.

### 3. Improve and test the model

- **Asked:** deviance tests, likelihood ratios, scaling, penalties, combined features and ROC plots.
- **Agreed:** one complaint counts as a failure.
- **Done:** a penalized logistic regression became the main model ([dee9c14](https://github.com/BAsh2365/vPIC_Agentic_AI_Manufacturing_Data_project_using_Claude_R_and_Motherduck/commit/dee9c14)).

| Model, tested on 2025 | PR AUC | ROC AUC | Kappa |
|---|---|---|---|
| No skill | 0.240 | 0.500 | 0 |
| Z score | 0.621 | 0.782 | 0.517 |
| Random forest | 0.785 | 0.899 | 0.596 |
| Logistic with BIC | 0.785 | 0.900 | 0.596 |
| **Penalized logistic** | **0.787** | **0.901** | **0.602** |

- **AI feedback:** the top three nearly tie, so the lead could be luck.
- **AI feedback:** rows about one car are related, so p-values were corrected.
- **Weak spot:** tires, wheels and never-reported parts score below 0.5 on PR AUC.

### 4. Can we say why a part fails?

- **Asked:** would propensity scores, difference-in-differences or an A/B test fit?
- **Answered:**
  - **A/B test:** no. Nobody can randomly assign past car problems.
  - **Difference-in-differences:** not in its basic form. Reports already rose before recalls.
  - **Propensity scores:** partly. They miss unmeasured causes, such as sales numbers.
- **Done:** a "Can We Say Why?" page with seats and wipers as checks ([ddde12e](https://github.com/BAsh2365/vPIC_Agentic_AI_Manufacturing_Data_project_using_Claude_R_and_Motherduck/commit/ddde12e)).
- **Agreed:** "serious" means a crash or fire.

### 5. Summary statistics, ANOVA and a treated vs. control test

- **Asked:** summary statistics, a checked ANOVA and a hypothesis test checked against SUTVA.
- **Done:** all three ([d8359db](https://github.com/BAsh2365/vPIC_Agentic_AI_Manufacturing_Data_project_using_Claude_R_and_Motherduck/commit/d8359db)).
- **ANOVA:** some parts get more reports (F = 6.2, p < 0.001).
- **Assumptions:** both checks passed on log counts, but in only 58% of draws.
- **Cross-check:** Welch's and Friedman's tests agree.
- **SUTVA:** not met. An electrical problem can be many things.

### 6. Independent statistics review

- **Asked:** a second agent to review the statistics.
- **Done:** Opus 5.6 reported 3 must-fix findings, 11 caveats and 6 visual suggestions ([report](reviews/statistical_review.md)).
- **Withdrawn:** "we reject H₀". The same test also flags seats and wipers.
- **Fixed:** 113 of 1,950 cars were included by mistake. Test scores didn't change.

### 7. Can SUTVA be met?

- **Asked:** redefine the unit, assign it randomly, or replace the hypothesis?
- **Answered:** keep the hypothesis and add a tighter one. Random assignment isn't possible.
- **Done:** a test of exactly one electrical report against none ([c42a5c0](https://github.com/BAsh2365/vPIC_Agentic_AI_Manufacturing_Data_project_using_Claude_R_and_Motherduck/commit/c42a5c0)).

| Electrical reports in the year | Extra engine reports, 2024 | 2019 to 2024, minus the checks |
|---|---|---|
| One or more | +13 points (6 to 20) | +7 (3 to 12) |
| Exactly one | +7 points (-1 to 15) | +1 (-5 to 6) |

- **AI feedback:** with exactly one report, 2024 can't reject H₀.
- **AI feedback:** this test came after the first result, so it doesn't replace it.

### 8. What do the cluster chart's components mean?

- **Asked:** what do Component 1 and Component 2 show?
- **Answered:** they are summary scores from PCA.
  - **Component 1:** mostly engine or not.
  - **Component 2:** mostly airbags against electronics.
- **Limit:** they show 32% of the differences. Groups overlap a lot (silhouette 0.12).
- **Done:** the axis names now say this ([2bf5344](https://github.com/BAsh2365/vPIC_Agentic_AI_Manufacturing_Data_project_using_Claude_R_and_Motherduck/commit/2bf5344)).

### 9. Audit the dashboard's cleaning, statistics and charts

- **Asked:** check blanks, statistics, chart readability and every code panel.
- **Cleaning:** complaints have no blanks. A new Data Quality page explains each choice.
- **Blanks in vPIC:** engine size for 538 of 1,950 cars, cylinders for 586.
- **Zero or blank?**
  - Report counts use 0, because no report means none.
  - Averages stay blank.
  - The model uses 0 plus an "unknown" flag.
- **Effect:** none that matters. PR AUC stays at 0.787 however blanks are filled.
- **Statistics:** Python matched the scores, logistic regression, ANOVA and treated vs. control p-value.
- **Not refitted in Python:** the matching and the two tuned models.
- **Charts:** 18 of 30 lacked an axis name. All 33 now have both.
- **Labels:** the car lookup said "100.0%". It now says "> 99%".
- **Tests:** every panel ran without errors. Python and R tests now check the dashboard.
- **Known gap:** 157 cars lack a cylinder count and a flag. A flag didn't help.

### 10. Simulate a car factory

- **Asked:** compare Salabim and SimPy, then simulate suppliers and a plant with a visual.
- **Answered:** Salabim, for its built-in animation. SimPy ran faster but draws nothing.
- **Done:** a clickable simulation of three supplier tiers and four plant stages.
- **Result:** a car takes 58 working hours. Jidoka cuts repair work 90% but adds 2.1 hours.
- **AI feedback:** the stage hours come from a blog that contradicts itself.
- **AI feedback:** Toyota's page never mentions 5S, so the EPA's page supports it.
- **Limit:** defect, repair and stock numbers are assumptions. All results are simulated.

### 11. Shorten the writing

- **Asked:** apply a concise writing format across the repo, as a skill.
- **Done:** the `concise-writing` skill, with a test for sentence length.
- **Left as written:** the two review reports and the bronze plan, which are records.

### 12. Use a textbook format and compare the simulation with ML

- **Asked:** put the report, README and dashboard in textbook order, and explain jidoka and 5S.
- **Asked:** compare fixed parameters (the simulation) with probabilities (ML).
- **Done:** introduction, abstract and terminology come first. Two new dashboard pages cover teams and the factory.
- **AI feedback:** the simulation was not deterministic, because it includes random breakdowns and defects.
- **Done:** a new fixed plan switches chance off, so all three can be compared.
- **Result:** the fixed plan says 51 hours per car. Chance makes it 58.
- **Limit:** ML scores never feed the simulation. A complaint rate is not a defect rate.

## What the AI got wrong

| Mistake | Found by | Correction |
|---|---|---|
| Said small orders fail more because of size | The AI, building the gold Dive | The 5% cutoff causes it. 12 rejects in 250 is 4.8%, so it passes |
| Said seats looked as harmful as electrical (+19 points) | The AI, redesigning the test | Groups were unbalanced. The latest figure is +1 point for 2024 |
| Said "we reject H₀" | Statistics review | Withdrawn. The test also flags unrelated parts |
| Included cars first reported after the start date | Code review | Removed. Electrical alone fell from +10 to +6 points, possibly zero |
| Used a car age one year too low in forecasts | Statistics review | Fixed |
| Labeled blank engine sizes "such as electric cars" | Dashboard audit | Only 84 of those 538 are hybrid or electric. Now "not listed" |
| Left an axis name off 18 of 30 charts | Dashboard audit | Added, with a test |
| Checked chart labels at one width only | Bhargav, on a wider screen | Fixed for every chart, with a test at five widths |
| Broke the first Flight run with a deploy bug | The failed run | Fixed, with a test |
| Gave the simulated final test too little capacity | The AI, on the first run | It favored jidoka unfairly. The test stage now has spare capacity |
