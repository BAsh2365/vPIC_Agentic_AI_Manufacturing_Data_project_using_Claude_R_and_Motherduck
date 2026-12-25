# Review standards

Use two separate reviewers, one for code and one for statistics. Give each a fresh clone and no background. Each explains the project before judging it. Check every finding against the code or data before acting on it.

## Code review

Follows CodeRabbit's [review types and severity levels](https://docs.coderabbit.ai/guides/code-review-overview): critical, major, minor, trivial, info. Rate against a learning project, not production.

Check:

- Correctness, error handling and dead code.
- Secrets, permissions and SQL injection.
- Reproducibility, safe re-runs and leakage between stages.
- Test gaps, and docs that contradict the code.

## Statistical review

Sort findings into **Critical Flaws (Must Fix)**, **Statistical Caveats** and **Visual Improvements**.

1. **Aggregation and denominators:** no averages of averages, n shown beside rates, no silent exclusions.
2. **Uncertainty:** ranges on estimates, noise not sold as a trend, many comparisons corrected.
3. **Model honesty:** a baseline, scores from data the model never saw, calibration, no lone accuracy figure.
4. **Visual honesty:** bars from zero, no misleading dual axes, visible skew, colorblind-safe colors.
5. **Context:** every number has a time frame, unit and definition, and titles state the takeaway.

Also check:

- Each test fits its design.
- The wording matches the numbers beside it.
- The README matches the dashboard.
