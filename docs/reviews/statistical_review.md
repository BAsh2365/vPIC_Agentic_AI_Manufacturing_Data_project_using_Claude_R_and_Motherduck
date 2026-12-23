# Statistical review: Car Part Failure Prediction

Reviewed: fresh clone at commit e38cd62. Line numbers refer to `dashboard/Part_failures_Dashboard.Rmd`. "Recomputed" means I ran the Rmd's own chunks on the parquet files in the clone, then ran extra checks on the results.

## 1. What this analysis claims (my own words)

- **Question.** Given what owners have already told NHTSA, will at least one owner complain about part type P on car C in the next 12 months? Secondary questions: which part types get the most complaints, and does trouble with one part lead to engine trouble?
- **Unit of analysis.** Prediction: one part type (17) on one "car" (make, model, model year) at one 1 January. A "car" is a whole product line for a year, not a vehicle. ANOVA: one car model with one part type. Causal page: matched pairs of cars.
- **Outcome.** 1 if at least one complaint naming the part is filed in the window. It measures reporting, which mixes defects, sales volume, publicity and willingness to complain.
- **Data.** Real: 311,592 NHTSA complaints on 1,950 cars (24 brands, model years 2012-2022), recalls, and vPIC build data. Synthetic: ERP purchasing data, used for one plot and one rejected feature.
- **Models.** Lasso logistic regression (main), BIC-selected logistic, random forest, and a Z score of last year's count. Trained on 2017-2023, tuned on 2024, tested on 2025.
- **Tests.** Bootstrap over car models, DeLong, design-effect-corrected likelihood ratios, one-way ANOVA with Shapiro-Wilk and Levene, Welch, Friedman, Holm-corrected signed-rank tests, and propensity matching with McNemar's test and negative controls.
- **Main claims.** (a) Reports are predictable: PR AUC 0.787 against 0.240 for no skill. (b) The three real models are effectively tied. (c) Part types differ (F = 6.2), with electrical and engine on top. (d) An electrical report is followed by 12 points more engine reports, about 5 of which also appear for unrelated parts: "a sign of a link, not proof".

## 2. Overall verdict

The prediction work is sound: the time split is real, the bootstrap respects clustering, calibration is good, and every headline metric reproduces. The weak points are interpretation. The causal page rejects a causal null using a test its own negative controls also fail, the age chart is explained with a statement the data contradict, and the published forecasts use an age that is one year too low. None of these overturns the main predictive result.

## 3. Critical Flaws (Must Fix)

### S1. "We reject H0" on the causal page is not supported once the page's own negative controls are used
- **Where:** Can We Say Why?, lines 1380, 1387-1395; Conclusions, line 1528; README, "Can we say why a part fails?"
- **Protocol:** 2 (statistical claims); causal language.
- **What is wrong:** H0 is causal, E[Y(1) - Y(0)] = 0. McNemar's p = 0.002 tests only whether matched groups differ, for any reason including leftover confounding. Over 2019-2024 the same test also "rejects" for parts the page says should not break an engine (in 2024 alone it does not: seats p = 0.34, wipers p = 0.12). The control-adjusted estimate is shown only for six pooled years, while the headline test uses 2024 only.
- **Evidence (recomputed):**

| Estimate | Points | 95% range | McNemar p |
|---|---|---|---|
| Electrical, 2024 (headline) | +11.7 | 3.7 to 19.5 | 0.002 |
| **Electrical minus checks, 2024 (not shown)** | **+6.2** | **-3.6 to 15.5** | |
| Electrical minus checks, 2019-2024 (shown) | +6.1 | 1.0 to 11.0 | |
| Check: seats, 2019-2024 | +6.1 | 1.2 to 10.8 | 0.001 |
| Check: wipers, 2019-2024 | +3.5 | -2.0 to 8.5 | 0.038 |
| Both checks pooled | +4.6 | 0.4 to 8.7 | < 0.001 |

  The pooled result also depends on which check is subtracted: minus seats alone it is +4.5 (-1.1 to 10.0); minus wipers alone it is +7.1 (1.4 to 12.6).
- **Why it matters:** Negative controls that are not null signal bias (Lipsitch et al. 2010). A reader sees "we reject H0" and "An electrical problem adds 12 points", which is a causal verb on an estimate the page says is partly confounded.
- **Fix:** State the result as an association: "Matched cars with an electrical report were 12 points more likely to get an engine report (p = 0.002). Over 2019-2024 the same test also flags seats and wipers, so this does not reject the causal H0." Show the 2024 net estimate and its range next to the headline. Replace "adds" with "is followed by" on line 1528.

### S2. The age chart is explained with a false statement, and its steep start is a selection effect
- **Where:** Charts, "Failure chance by car age", lines 851-852; data from line 308.
- **Protocol:** 1 (selection and survivorship bias).
- **What is wrong:** The text says "Older cars here also come from earlier years, when fewer complaints were filed." The opposite is true. The likely intent was "earlier model years", but the reason given would still be wrong. Separately, a car enters the panel only after its first complaint, so the youngest group contains only cars that already had complaints.
- **Evidence (recomputed):** Average prediction year is 2019.5 for age 0 and 2025.0 for age 13. Age 13 exists only in 2025. Only 182 of 1,037 cars (18%) are in the panel at age 0, against 71% at age 1 and about 99% from age 10.

| Engine report in the next 12 months | Age 0 | Age 1 | Age 3 | Age 6 | Age 9 | Age 13 |
|---|---|---|---|---|---|---|
| Panel cars (shown) | 74% | 57% | 51% | 55% | 47% | 30% |
| All cars that ever got a complaint | 37% | 44% | 45% | 52% | 46% | 30% |

- **Why it matters:** The chart reads as "new cars are riskiest". With the fuller denominator the curve rises to about age 6 and then falls.
- **Fix:** Replace the second bullet with: "The youngest cars look worst partly because a car only enters after its first complaint: just 18% are in at age 0." Start the line at age 1 or 2, or plot the all-cars rate. That rate uses hindsight, so label it.

### S3. Watchlist and look-up forecasts use a car age that is one year too low
- **Where:** `features`, lines 242 and 267; used in the watchlist (line 1338) and "Look up a car" (line 1359).
- **Protocol:** 3 (model honesty).
- **What is wrong:** Age is `year(as_of) - model_year`. In training, `as_of` is always 1 January, so a 2018 car predicted through 2025 has age 7. The live forecast date is 21 December 2026, so the same car predicted through nearly all of 2027 gets age 8, where training would give 9.
- **Evidence (recomputed):** Adding the missing year lowers the average forecast from 21.6% to 20.1%. The change is above 5 points for 3.7% of the 33,150 rows, with a maximum of 9.3. On the 2025 test set, the same one-year error raises the average prediction from 23.3% to 25.3% (actual 24.0%). The watchlist picks the same 17 cars; wheels goes from 91% to 90% and tires from 54% to 50%.
- **Why it matters:** The effect is small, but it is a clear error in every published forecast, and the validated model never saw this setup.
- **Fix:** Use elapsed time, for example `age = round(as.numeric(as_of - as.Date(paste0(model_year, "-01-01"))) / 365.25)`. It leaves all training rows unchanged.

## 4. Statistical Caveats

### S4. Electrical and engine reports are often the same complaint, which the check parts cannot correct for
- **Where:** `why-test`, lines 500-518; lines 1414-1415. **Protocol:** 2.
- **What is wrong:** Matching ignores engine reports filed in the treatment year itself. Electrical complaints often name the engine too; seat and wiper complaints almost never do. The checks are therefore not comparable on this path.
- **Evidence:** In 2024, 24% of electrical and 34% of fuel system reports also name the engine, against 2% for seats and for wipers. Of treated cars, 80% had an engine report in 2024, against 17% of untreated cars. The estimate shrinks when this is handled:

| 2024 variant | Pairs | Points | 95% range | p |
|---|---|---|---|---|
| As published | 325 | +11.7 | 3.7 to 19.5 | 0.002 |
| Also matched on 2024 engine reports | 314 | +9.6 | 2.2 to 16.8 | 0.011 |
| Also matched on 2024 non-electrical complaints | 320 | +8.8 | 0.9 to 16.4 | 0.025 |
| Only cars with no engine report in 2024 | 136 | +8.8 | -2.3 to 20.3 | 0.14 |

  The last variant pooled over 2019-2024 gives +8.5 (4.1 to 12.9), so the association does not vanish. Same-year variables may be affected by the treatment, so these are sensitivity checks, not better estimates.
- **Fix:** Add one line and the "no engine report that year" row as a sensitivity check.

### S5. Matching keeps 36% of treated cars, and the README does not say so
- **Where:** line 1436 (disclosed); README result table (not disclosed). **Protocol:** 1.
- **Evidence:** 325 of 895 treated cars matched. An engine report followed for 76% of all treated cars but 54% of matched ones, so the matched group is not typical. This is neither the effect on all treated cars nor on all cars.
- **Fix:** Add "based on the 325 of 895 treated cars that had a close match" to the README.

### S6. "No false alarms: Met" and "No clear violation" claim more than the checks show
- **Where:** `why-rules`, lines 1446 and 1451. **Protocol:** 2.
- **What is wrong:** Shuffled treatment has no confounding by construction, so 0 false alarms in 100 shows only that the code does not invent effects. The real false-alarm test is the check parts, and that one fails (S1). For interference, p = 0.357 is a lack of evidence, not evidence of absence.
- **Evidence:** The interference estimate of -4 points has a 95% range of about -11 to +5, before any correction for clustering (926 cars, 281 models). It cannot rule out an effect as large as the main net result.
- **Fix:** Rename the row "The code does not invent effects". Change the interference verdict to "Not detected; range -11 to +5".

### S7. Dose and combination effects are read without enough uncertainty
- **Where:** lines 1447 and 1469. **Protocol:** 2 (point estimates without variance).
- **Evidence:** Dose effects are given with no range: 1 report +5.8 (1.3 to 10.4); 2 to 3 reports +19.8 (12.8 to 26.7); 4 or more +12.4 (2.0 to 21.6). The pattern is not steadily rising. For combinations, "+30 is close to the two added (+24)" compares ranges of 18 to 42, 0 to 20 and 1 to 27, so almost any interaction fits. The fuel-only and both groups also miss the page's own balance limit: largest gaps are 0.117 and 0.123 against 0.1.
- **Fix:** Add ranges to the dose text, drop the additivity sentence, and show the balance gap in the combination table (`gap` is already computed).

### S8. Headline tiles omit the baselines that matter
- **Where:** Overview line 696; Which Parts Fail? lines 1312 and 1315; baseline definition line 380. **Protocol:** 3 (baseline comparison).
- **Evidence:**
  - "Right part in 3 guesses: 81%" has no baseline. Last year's most reported part gets 78%, and always guessing the most common parts gets 66%. The model's gain over last year's part is +3.6 points (1.4 to 5.8), and for the first guess +5.0 (2.2 to 7.6). These gains are real but modest.
  - In 24% of these cars several parts tie for most reported, and any of them counts as right. Without ties, the model gets 79% and last year's part 76%.
  - "Rank correlation 0.99" is not evidence of skill: 2024 rates rank the 2025 parts equally well (0.99).
  - The Z score is a weak baseline, since 75% of test rows tie at zero. A logistic model on part type, reports ever and reports last year reaches PR AUC 0.739. Adding age and the car's recent reports gives 0.781, against 0.787 for the main model.
- **Fix:** Put "Last year's top part: 78%" in the tile note, say that ties count as right, and add the simple logistic model to the scorecard. Quote the rank correlation next to its 2024 equivalent.

### S9. The ANOVA answer rests on one random 6% of the data
- **Where:** ANOVA page, lines 482-486, 1000, 1061. **Protocol:** 2; test fits design.
- **What is wrong:** Each model has all 17 counts, which is a block design. NIST's advice is to block nuisance factors. The page instead keeps one random part per model: 232 of 3,944 values, 13 or 14 per part. The main conclusion is safe, but the details depend on the draw.
- **Evidence:** H0 was rejected in all 1,000 draws (largest p = 0.0001). But the "31% of the variation" ranges from 22% to 40% across draws, and F from 3.9 to 9.0. Electrical has the top mean in 48% of draws and engine in 42%. With car model as a block on all rows, F = 297 (16 and 3,696 df), and it stays far below 0.001 after a Greenhouse-Geisser correction (epsilon 0.63).
- **Also:** The highlighted draw passes both checks, but only 58% of draws do (Shapiro-Wilk 63%, Levene 94%). The page discloses this, which is good. "Pass" still means "no violation found with about 14 values per group".
- **Fix:** Lead with the blocked or Friedman result on all rows, and present the one-part-per-model ANOVA as the assumption-friendly check. Write "about 31% (22% to 40% across draws)".

### S10. The year-by-year change mixes cause with fleet age, and gives no reason
- **Where:** heatmap text, line 884. **Protocol:** 1 (Simpson's paradox), 2.
- **Evidence:** In 2016 the fleet was at most 4 years old; in 2026 it is 4 to 14. Comparing 4-year-old cars only, engine rises from 13% to 19% (not 24%), and airbags fall from 18% to 3%. So the direction holds, but about half of the engine rise disappears. 2026 is also a partial year, and engine peaked in 2025 at 26%.
- **Fix:** Add "Cars were also older by 2026. Among 4-year-old cars, engine rose from 13% to 19%."

### S11. Brand and body-type rates have no ranges and depend on how NHTSA splits models
- **Where:** lines 910 and 925. **Protocol:** 1 (n visibility), 2.
- **Evidence:** Clustered 95% ranges are wide: Jeep 58% (47 to 68), Tesla 52% (36 to 66), Ford 35% (16 to 52), Lexus 3% (2 to 5). Jeep and Tesla cannot be ordered. Brands listed as many trims spread their complaints over more rows. The body-type chart shows no n; pickups are 73 cars and sedans and similar 885.
- **Fix:** Add error bars to the brand chart and n to the body-type legend. The "not a quality ranking" note is good; add the trim point to it.

### S12. Removing duplicates uses future information and drops 464 listed vehicles
- **Where:** lines 204-209; Data page lines 749 and 758. **Protocol:** 1 and 3 (leakage).
- **What is wrong:** A complaint listed under several trims goes to the trim with the most complaints over all years, including the test year and later. The page says features only use reports filed before the prediction date.
- **Evidence:** Counting only pre-2025 complaints moves 6,293 of 311,592 complaints (2.0%). Refitting the BIC feature set changes test PR AUC from 0.785 to 0.782, so the leak is negligible. The step also takes 2,414 listed vehicles to 1,950, which is not stated. About 24,000 complaints (7.7%) name no mapped part and are left out of the part counts; the page says they are left out but not how many.
- **Fix:** Break ties with a rule that does not use future counts, or disclose it. State both counts.

### S13. "Serious" compares different kinds of harm
- **Where:** lines 1381 and 1493-1503; README. **Protocol:** 5 (definitions).
- **Evidence:** The 9-times ratio reproduces (5.04% against 0.55%, n = 29,821 and 8,908). But engine cases are nearly all fires (4.5% fire, 0.6% crash), while airbag cases are nearly all crashes (21.8% crash, 0.3% fire). Airbags are often reported because a crash happened. Engine is also not among the most serious: speed control (23%), airbags (22%) and brakes (9%) rank higher.
- **Fix:** Split the bars into crash and fire, and add "A crash may be why the part was reported, not its result."

### S14. Smaller wording points
- **Line 803 (synthetic reject rate):** it passes BIC, and only 3% of shuffles do as well. By the 5% rule used elsewhere, that is significant. The valid reason to drop it is that the data are synthetic, so say it is a chance result and that this is why prior knowledge matters.
- **Line 1125:** "Every overall metric is at least 0.51" mixes scales with different no-skill values, and the 0.51 is the Z score's Kappa. The Metrics Guide itself says PR AUC has no fixed pass mark. Remove it.
- **Lines 690 and 695:** "Which car parts will fail next?" and "Failures caught" describe reports. "Reports caught" would match the definition on line 796.

## 5. Visual Improvements

- **V1. Titles repeat the axes** (check 5). Nearly all are labels, such as "Complaints per year" and "ROC AUC by model". Use the takeaway, for example "Engine and electrical lead; tires get the fewest reports".
- **V2. Heatmap colors** (check 4, line 877). The scale runs brown, rust, red, gold. Bright red sits in the middle and draws the eye more than the highest values. Use a single-hue scale that only gets lighter.
- **V3. Similar hues in the cluster plot** (check 4, line 861). Red, rust and orange groups are hard to separate at 65% opacity even with different symbols. With a silhouette of 0.12 the groups are not distinct, so consider small multiples or removing the plot. Six groups was also the largest number tried.
- **V4. Low-information chart** (line 1188). "ROC AUC by model" shows 0.899, 0.900 and 0.901 as equal bars that the scorecard already lists. Remove it, or plot PR AUC differences with their ranges.
- **V5. ANOVA box plot** (line 1019). Boxes hide the pile-up at zero for rare parts. Add jittered points or the share of models with zero reports.
- **V6. Missing uncertainty** (check 2). Add ranges to the age lines, the "other parts" bars and the seriousness bars. Show n on the chart, not only on hover.

## 6. Checked and sound

- **Reproduction.** Scorecard, ANOVA, assumption tests, causal estimates, seriousness and guess-rate figures all match the rendered HTML. The README's model, causal and ANOVA figures match the dashboard.
- **Split integrity.** Training, tuning and test years are separate, scaling is learned on 2017-2023, and cutoffs come from 2024. The only leak found is S12.
- **Class imbalance.** PR AUC is the main metric and is shown against its no-skill value of 0.240.
- **Calibration.** All ten bins are within 2.3 points of the diagonal. Brier score 0.099, against 0.186 for predicting the training base rate.
- **Model comparison.** The bootstrap resamples whole car models, the page warns that DeLong ignores clustering, and near-ties are called ties.
- **Averages of averages.** Rates are computed from raw rows. The reject rate is weighted by receipts.
- **Multiple comparisons.** Holm correction for 136 part pairs; a strict threshold for 800 suppliers.
- **Matching.** The 0.2 caliper and 0.1 balance limit follow Austin (2011). All ten covariates are below 0.1 for the main 2024 comparison (maximum 0.077). Over 200 random matching orders, the estimate stayed between 9 and 15 points and p below 0.05. A sign-flip test by car model gives p = 0.005, so clustering does not explain the raw difference.
- **ANOVA independence.** Brand does not explain the residuals of the one-part-per-model version (p = 0.21).
- **Axes.** Bars start at zero and there are no dual axes.
- **Honesty.** Synthetic data is labeled wherever it appears, and the limits on complaints and sales are stated repeatedly.

## 7. Not checked, and why

- **Full knit.** I ran the chunks, not the whole document. I did not re-run the likelihood-ratio and reject-rate chunks, or compare the feature-shuffling results; those numbers are read from the HTML.
- **Raw sources.** NHTSA's API, MotherDuck and vPIC were not queried. I relied on the parquet files.
- **The purchasing pipeline** (34,193 logged errors, 91 tests), because it does not feed the main claims.
- **The "+19 for seats" from an earlier version,** because that code is not in the current files.
- **Layout in a browser.** Visual points come from the Rmd and the eight screenshots, of which I viewed all eight. The newer pages (Summary Statistics, ANOVA, Can We Say Why?) have no screenshot, so I judged those charts from code.
- **Reporting delay** in the last weeks of 2026, which could slightly lower the live forecasts.

## 8. Sources used

Read for this review:
- NIST/SEMATECH e-Handbook, randomized block designs: https://www.itl.nist.gov/div898/handbook/pri/section3/pri332.htm
- Lipsitch, Tchetgen Tchetgen and Cohen (2010), negative controls: https://pmc.ncbi.nlm.nih.gov/articles/PMC3053408/
- Austin (2011), propensity score methods: https://pmc.ncbi.nlm.nih.gov/articles/PMC3144483/

Found in search, not read in full:
- Wasserstein and Lazar (2016), ASA statement on p-values: https://tandfonline.com/doi/full/10.1080/00031305.2016.1154108
