# Data science rules for this project

## What a row means

- **Model row:** one type of part on one car (make, model, model year) on one January 1.
- **Outcome:** at least one owner complaint about that part in the next 12 months. A complaint is not a confirmed defect.
- **Popularity:** popular cars get more complaints and there are no sales numbers. So don't rank brands by quality, and don't read a link as a cause.

## Splits and leakage

- Train on 2017 to 2023, tune on 2024, test on 2025. Never tune or pick a cutoff on 2025.
- Inputs may only use reports filed before the row's date.
- For treated vs. control tests, matching uses only history from **before** the treatment year. An earlier version broke this rule and made unrelated parts look harmful.

## Blanks and cleaning

- Count blanks before filling anything, and show the count. Separate "not in the source at all" from "in the source, but blank".
- Choose per field:

| Situation | Use | Example here |
|---|---|---|
| Nothing happened, and we would know if it had | 0 | Reports, recalls |
| Unknown, and a model needs a number | A stand-in plus a flag | Engine size: 0 and "not listed" |
| Unknown, in an average or a chart | Leave blank, show N | Engine size on Summary Statistics |
| "Time since" something that never happened | A long time, never 0 | 120 months |
| The source only ever says yes | No, described as "not listed" | Turbo, hybrid or electric |

- Don't drop rows with blanks without checking them. Cars missing from vPIC are reported far less often than the rest.
- Test the choice: refit with another way of filling and compare. For the penalized model, PR AUC stays at 0.787 with zeros, medians or no vPIC features at all.
- **Known gap:** 157 cars have an engine size but no cylinder count. They count as 0 cylinders without a flag of their own. A flag changed PR AUC by less than 0.001, so the model was left as it is.
- Plot each feature alone (average and spread, by period) and all together (correlations). Two pairs are above 0.9, so don't read the weight of one of them on its own.
- A flag suits prediction. Don't carry it over to a cause-and-effect estimate without checking.

## Metrics

- Main metric: PR AUC, always shown next to its no-skill value (the share of failures). Report ROC AUC, F1 and Kappa too.
- Don't lead with accuracy. Failures are the smaller class.
- Compare every model with a simple baseline.
- Rows about the same car model are related. For ranges, resample whole car models, not rows.

## Statistical tests

1. Write H₀ and H₁ first, and say what one row is.
2. Check the assumptions and show the checks: independence, normal residuals (Shapiro-Wilk, QQ plot), equal variance (Levene).
3. If a check fails, fix the design or use a test that doesn't need it (Welch, Friedman). Report both.
4. If a result depends on a random choice, repeat it many times and report how often the answer holds.
5. Correct for many comparisons (Holm).
6. Give the size of the effect and its range, not only the p-value.

## Causal questions

- Name the treatment, control, outcome, time order and unit.
- Match on propensity scores within 0.2 SDs of the logit. Standardized gaps should end below 0.1.
- Go through SUTVA, overlap and unmeasured causes one by one, and say which are not met.
- Always run a negative control: a part that shouldn't matter. If it "matters", the method is still biased.

## Charts

- Bars start at zero. Say so when an axis is on a log scale.
- Don't rely on color alone. Vary the shape, dash or texture too.
- Show n next to rates, and ranges next to estimates.
- For skewed counts, show the median and the spread, not only the average.
- Name both axes on every chart, with the unit or "share of what". Add a title to every color scale.
- Keep axis names to about 30 characters and put the explanation in the text beside the chart. Use `styled()`, which keeps legends and labels apart at every width.
- Use words a business reader knows. Keep the technical name next to them when a data scientist needs it, such as "Component 1".
- Say when the data is synthetic on the chart itself.

## Checking the dashboard

- `python -m pytest tests/test_dashboard.py -q`: data blanks, broken numbers and axis names. Takes seconds, no R needed.
- `python -m pytest tests/test_dashboard_spacing.py -q`: opens the page at five widths and fails if any chart text overlaps or is cut off. About a minute. Needs Edge or Chrome, and skips without one.
- `Rscript tests/test_dashboard.R`: runs every code panel and recalculates the statistics. Run it before each knit that changes code, but not at the same time: both use the same port for parallel work.
- The knit hides warnings. One is known and harmless: `why-test` warns about a "rank-deficient fit" when a redraw misses a rare brand. Any other warning fails the test.

## Sources

Austin (2011) <https://doi.org/10.1080/00273171.2011.568786> · VanderWeele & Hernán (2013) <https://doi.org/10.1515/jci-2012-0002> · Shi et al. (2020) <https://doi.org/10.1007/s40471-020-00243-4> · Saito & Rehmsmeier (2015) <https://doi.org/10.1371/journal.pone.0118432> · Delacre et al. (2019) <https://doi.org/10.5334/irsp.198> · Sisk et al. (2023) <https://doi.org/10.1177/09622802231165001> · Van Ness et al. (2023) <https://doi.org/10.1145/3580305.3599911> · [NIST e-Handbook](https://www.itl.nist.gov/div898/handbook/)
