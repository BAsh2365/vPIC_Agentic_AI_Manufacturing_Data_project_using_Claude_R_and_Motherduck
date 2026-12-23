# Review standards

Use two separate reviewers, one for code and one for statistics. Give each a fresh clone and no background, and have them explain the project in their own words before they judge it. Check every finding against the code or data before acting on it.

## Code review

Follows CodeRabbit's [review types and severity levels](https://docs.coderabbit.ai/guides/code-review-overview): critical, major, minor, trivial, info. Rate against a learning project, not production.

Check: correctness, secrets and permissions, SQL injection, error handling, reproducibility, safe re-runs, leakage between stages, dead code, test gaps, and docs that contradict the code.

## Statistical review

Sort findings into **Critical Flaws (Must Fix)**, **Statistical Caveats** and **Visual Improvements**.

1. **Aggregation and denominators:** no averages of averages, n shown beside rates, no silent exclusions.
2. **Uncertainty:** ranges on estimates, noise not sold as a trend, many comparisons corrected.
3. **Model honesty:** a baseline, scores from data the model never saw, calibration, no lone accuracy figure.
4. **Visual honesty:** bars from zero, no misleading dual axes, skew not hidden, colors that work for colorblind readers.
5. **Context:** every number has a time frame, unit and definition, and titles state the takeaway.

Also check that each test fits its design, that the wording matches the numbers beside it, and that the README matches the dashboard.
