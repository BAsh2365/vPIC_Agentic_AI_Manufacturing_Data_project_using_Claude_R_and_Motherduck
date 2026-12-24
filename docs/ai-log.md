# AI log

The main points of conversation between Bhargav Ashok and Claude Code (Claude Opus 5.6) on this project, December 22 to 24, 2026.

Claude wrote this log from the session transcript. Requests are summarized, not quoted. Links point to the commit where each change landed. Numbers are the ones reported at the time; where a later step corrected one, the log says so.

- [Part 1: Data engineering and MotherDuck](#part-1-data-engineering-and-motherduck)
- [Part 2: Data science and machine learning](#part-2-data-science-and-machine-learning)
- [What the AI got wrong](#what-the-ai-got-wrong)

## Part 1: Data engineering and MotherDuck

### 1. Load the raw data (bronze)

- **Asked:** carry out a written plan to load the finance CSVs into MotherDuck and copy the vPIC database from Postgres.
- **Done:** a MotherDuck Flight loads 9 finance tables (727,086 rows) from this repo. All 97 vPIC tables (10,997,188 rows) were mirrored. Row counts matched the expected counts.
- **Feedback from the AI:** keep bronze as text, exactly as it arrived, and do all cleaning in silver.
- **Problem:** the Flight's first run failed because of a bug in the AI's deploy script. It was fixed and given a test ([7fb234c](https://github.com/BAsh2365/vPIC_Agentic_AI_Manufacturing_Data_project_using_Claude_R_and_Motherduck/commit/7fb234c)).

### 2. See what is wrong with the data

- **Asked:** a report for each database with table contents, error counts and overall sizes, using MotherDuck's agent skills.
- **Done:** two Dives (live MotherDuck reports), one for finance and one for vPIC ([e41adc7](https://github.com/BAsh2365/vPIC_Agentic_AI_Manufacturing_Data_project_using_Claude_R_and_Motherduck/commit/e41adc7)).
- **Found:** 716 order lines with a model that doesn't exist, 276 orders with a missing manufacturer, exact duplicate rows in three tables, and 22,419 receipts with no warehouse, which the error log didn't list.

### 3. Clean the data (silver)

- **Asked:** convert types safely, handle mixed date and amount formats, remove exact duplicates, flag bad IDs instead of deleting them, and score the cleaning against the error log.
- **Done:** 8 silver tables. All 34,193 logged errors were found, 96,942 values were fixed and 683 duplicates were removed. Every change is kept in `silver.cleaning_log` ([5dcc5ca](https://github.com/BAsh2365/vPIC_Agentic_AI_Manufacturing_Data_project_using_Claude_R_and_Motherduck/commit/5dcc5ca)).
- **Feedback from the AI:** negative amounts are sign errors, not refunds, because invoices only add up that way. Amounts are in 17 currencies, so they can't be added up without exchange rates.

### 4. Build tables for modeling (gold)

- **Asked:** tables ready for machine learning in Python or R, covering failures by part manufacturer, brand and model.
- **Done:** 7 gold tables ([62b8a1f](https://github.com/BAsh2365/vPIC_Agentic_AI_Manufacturing_Data_project_using_Claude_R_and_Motherduck/commit/62b8a1f)) and a Dive that shows where each came from and the SQL behind it ([4e466bd](https://github.com/BAsh2365/vPIC_Agentic_AI_Manufacturing_Data_project_using_Claude_R_and_Motherduck/commit/4e466bd)).
- **Feedback from the AI:** the rejected parts in the synthetic data are random, so no supplier, brand or model really stands out. This became the turning point of the project (see [Part 2](#1-first-attempt-find-unusual-part-manufacturers)).

### 5. Add real data from NHTSA

- **Asked:** whether NHTSA data can be scraped, and that nothing be planted in the data.
- **Answered:** scraping isn't needed, because the data is public. The project uses NHTSA's public API. Real complaints are kept apart from the synthetic finance data.

### 6. Connect the dashboard to MotherDuck

- **Asked:** make sure the dashboard uses the gold tables and the vPIC mirror.
- **Done:** R reads everything through DuckDB ([dee9c14](https://github.com/BAsh2365/vPIC_Agentic_AI_Manufacturing_Data_project_using_Claude_R_and_Motherduck/commit/dee9c14)). vPIC supplies 10 candidate features and gold supplies the part manufacturer plot.
- **Limit:** MotherDuck has no DuckDB extension for R on Windows, so on Windows the dashboard reads saved copies. The live connection for Mac and Linux is written but untested.

### 7. Independent code review

- **Asked:** a separate agent, with no background, to review the code using CodeRabbit's standards.
- **Done:** Sonnet 5.6 reported 1 major, 9 minor, 4 trivial and 1 info finding. The CodeRabbit tool itself was not run. Fixes are in [4ec79a3](https://github.com/BAsh2365/vPIC_Agentic_AI_Manufacturing_Data_project_using_Claude_R_and_Motherduck/commit/4ec79a3).
- **Most useful for the pipeline:** a load that fails its row count check now keeps the previous good data. See the [status of every finding](reviews/README.md).

### 8. Document the data model

- **Asked:** add the tables, their contents and their primary and foreign keys to the README, following Microsoft's and Qlik's guides.
- **Done:** a star schema, table lists and key checks ([dde3b51](https://github.com/BAsh2365/vPIC_Agentic_AI_Manufacturing_Data_project_using_Claude_R_and_Motherduck/commit/dde3b51)), later edited by Bhargav.
- **Feedback from the AI:** the star schema is a logical view, because `gold.receipts` is really one wide table. MotherDuck doesn't enforce keys on these tables, so they were checked with queries.

## Part 2: Data science and machine learning

### 1. First attempt: find unusual part manufacturers

- **Asked:** an R dashboard that uses an isolation forest to find unusual manufacturers, with a Z score and a random forest as baselines.
- **Result:** poor. The isolation forest scored PR AUC 0.064 against 0.056 for no skill ([7a93dd0](https://github.com/BAsh2365/vPIC_Agentic_AI_Manufacturing_Data_project_using_Claude_R_and_Motherduck/commit/7a93dd0)).
- **Feedback from the AI:** unusual is not the same as likely to fail. The rejects are random, so even a perfect model could only reach a PR AUC of about 0.11.

### 2. Change the question

- **Asked:** predict part failures instead of anomalies, improve the features, choose them with BIC, and aim for metrics of 0.5 or more.
- **Done:** the model now predicts whether owners will report a part in the next year, from 311,592 real NHTSA complaints ([c524a32](https://github.com/BAsh2365/vPIC_Agentic_AI_Manufacturing_Data_project_using_Claude_R_and_Motherduck/commit/c524a32)).
- **Feedback from the AI:** 0.5 is not a universal pass mark. PR AUC has to be compared with its no-skill level, which is 0.24 here.

### 3. Improve and test the model

- **Asked:** drop in deviance tests, likelihood ratios, scaling, penalized coefficients, combined features and ROC plots. One complaint counts as a failure.
- **Done:** a penalized logistic regression became the main model ([dee9c14](https://github.com/BAsh2365/vPIC_Agentic_AI_Manufacturing_Data_project_using_Claude_R_and_Motherduck/commit/dee9c14)).

| Model, tested on 2025 | PR AUC | ROC AUC | Kappa |
|---|---|---|---|
| No skill | 0.240 | 0.500 | 0 |
| Z score | 0.621 | 0.782 | 0.517 |
| Random forest | 0.785 | 0.899 | 0.596 |
| Logistic with BIC | 0.785 | 0.900 | 0.596 |
| **Penalized logistic** | **0.787** | **0.901** | **0.602** |

- **Feedback from the AI:** the top three are nearly tied, so the lead could be luck. Rows about the same car are related, so the p-values were corrected. Tires, wheels and parts never reported before still score below 0.5 on PR AUC.

### 4. Can we say why a part fails?

- **Asked:** would propensity scores, difference-in-differences or an A/B test fit?
- **Answered:**
  - **A/B test:** no. Nobody can randomly assign car problems in past data.
  - **Difference-in-differences:** not in its basic form. Reports were already rising before recalls.
  - **Propensity scores:** partly. They only correct for what was measured, and there are no sales numbers.
- **Done:** a "Can We Say Why?" page that also tests seats and wipers, which shouldn't break an engine ([ddde12e](https://github.com/BAsh2365/vPIC_Agentic_AI_Manufacturing_Data_project_using_Claude_R_and_Motherduck/commit/ddde12e)). "Serious" was agreed to mean a crash or fire.

### 5. Summary statistics, ANOVA and a treated vs. control test

- **Asked:** summary statistics, an ANOVA with its assumptions checked, and a formal hypothesis test with a treated and a control group that is checked against SUTVA.
- **Done:** all three ([d8359db](https://github.com/BAsh2365/vPIC_Agentic_AI_Manufacturing_Data_project_using_Claude_R_and_Motherduck/commit/d8359db)).
- **ANOVA:** some parts do get more reports (F = 6.2, p < 0.001). Log counts passed the Shapiro-Wilk and Levene tests, but both passed in only 58% of 1,000 random draws. Welch's and Friedman's tests agree with the result.
- **SUTVA:** "one version of treatment" is not met, because an electrical problem can be many things.

### 6. Independent statistics review

- **Asked:** a second agent, with no background, to review the statistics.
- **Done:** Opus 5.6 reported 3 must-fix findings, 11 caveats and 6 visual suggestions ([report](reviews/statistical_review.md)).
- **What changed:** the claim "we reject H₀" was withdrawn, because the same test also flags seats and wipers. The code review also found that 113 of 1,950 cars were included by mistake. The main model's test scores didn't change.

### 7. Can SUTVA be met?

- **Asked:** can the unit be redefined or randomly assigned, and should the hypothesis be replaced?
- **Answered:** keep the hypothesis and add a tighter one next to it. Random assignment isn't possible with this data.
- **Done:** a second test compares cars with exactly one electrical report to cars with none ([c42a5c0](https://github.com/BAsh2365/vPIC_Agentic_AI_Manufacturing_Data_project_using_Claude_R_and_Motherduck/commit/c42a5c0)).

| Electrical reports in the year | Extra engine reports, 2024 | 2019 to 2024, minus the checks |
|---|---|---|
| One or more | +13 points (6 to 20) | +7 (3 to 12) |
| Exactly one | +7 points (-1 to 15) | +1 (-5 to 6) |

- **Feedback from the AI:** with exactly one report, H₀ can't be rejected for 2024. This test was added after seeing the first result, so it doesn't replace it.

### 8. What do the cluster chart's components mean?

- **Asked:** what do Component 1 and Component 2 show?
- **Answered:** they are two summary scores from PCA. The first is mostly engine or not, and the second is mostly airbags against electronics. Together they show 32% of the differences between cars, and the groups overlap a lot (silhouette 0.12).
- **Done:** the axes now have names that say this ([2bf5344](https://github.com/BAsh2365/vPIC_Agentic_AI_Manufacturing_Data_project_using_Claude_R_and_Motherduck/commit/2bf5344)).

### 9. Audit the dashboard's cleaning, statistics and charts

- **Asked:** check the cleaning steps (blanks, fill-ins, and whether they should be 0 or blank), confirm them with plots, recheck the model statistics, check that charts are readable, and run every code panel.
- **Cleaning:** the complaints have no blanks. In vPIC, engine size is unknown for 538 of 1,950 cars and the cylinder count for 586. A new Data Quality page shows this, with the choice made for each field and why.
- **Zero or blank?** Zero for report counts, because no report really means none. Blank for averages. In the model, a 0 plus a flag that means "unknown".
- **Effect on the results:** none that matters. PR AUC stays at 0.787 with zeros, medians or no vPIC features at all.
- **Statistics:** the test rows, scores, logistic regression, ANOVA and the treated vs. control p-value were recalculated in Python and matched. The matching itself and the two tuned models were not refitted in Python.
- **Charts:** 18 of 30 charts had an axis with no name, and some labels were unclear. All 33 now name both axes. The car lookup also said "100.0%" where the watchlist said "> 99%"; both now say "> 99%".
- **Done:** every panel ran without an error. Two test files now check the dashboard: a quick one in Python, and one in R that runs every panel.
- **Feedback from the AI:** 157 cars have no cylinder count and no flag for it. Adding one didn't improve the model, so it is written down instead of changed.

## What the AI got wrong

| Mistake | How it was found | Correction |
|---|---|---|
| Said small orders fail more because of their size | The AI, while building the gold Dive | The exact 5% cutoff causes it: 12 rejects in 250 is 4.8%, so it doesn't count as a failure |
| Said seat problems looked as harmful as electrical ones (+19 points) | The AI, while redesigning the test | Groups were unbalanced and used history from the same year. The latest figure is +1 point for 2024 |
| Said "we reject H₀" | Statistics review | Withdrawn. The groups differ, but the test also flags unrelated parts |
| Included cars whose first complaint came after the start date | Code review | Removed. Electrical problems alone went from +10 to +6 points, which could be zero |
| Used a car age one year too low in the forecasts | Statistics review | Fixed |
| Labeled blank engine sizes "such as electric cars" | Dashboard audit | Only 84 of those 538 cars are listed as hybrid or electric. The label now says "not listed" |
| Left an axis name off 18 of 30 charts | Dashboard audit | Added, with a test |
| Checked the chart labels at one window width only | Bhargav, on a wider screen | Legends covered axis names, and labels touched the bars. Fixed for every chart, with a test at five widths |
| A bug in the deploy script made the first Flight run fail | The failed run | Fixed, with a test |
