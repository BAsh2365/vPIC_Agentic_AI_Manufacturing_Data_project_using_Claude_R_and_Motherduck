# Reviews, December 2026

Two Claude agents reviewed commit `e38cd62`. Each started with no background and had to read the repo first. The code reviewer followed CodeRabbit's severity scale; the CodeRabbit tool itself was not run. Line numbers in the reports refer to that commit.

- [Code review](code_review.md): 0 critical, 1 major, 9 minor, 4 trivial, 1 info
- [Statistical review](statistical_review.md): 3 must fix, 11 caveats, 6 visual suggestions

## What changed the results

| Result | Before | After | Why |
|---|---|---|---|
| Extra engine reports after an electrical report, 2024 | +12 points | +13 points | C1: cars first reported after the start date are no longer included |
| Same, seats (check part) | +5 points | +1 point | C1 |
| Electrical problem alone | +10 points | +6 points, could be zero | C1 |
| Conclusion of that test | "We reject H₀" | The groups differ, but this does not let us reject H₀ | S1: the same test also flags seats and wipers over six years |
| 12-month forecasts | Car age one year too low | Correct age | S3 |

The main model's test scores did not change.

## Code review

| Finding | Status |
|---|---|
| C1 Cars chosen with future complaints | Fixed |
| C2 Failed count check left bad data | Fixed, with a test |
| C3 Gold splits by order date, not arrival date | **Open.** Synthetic data that no current dashboard page uses. Fixing it means rebuilding gold in MotherDuck. |
| C4 Page link text went into SQL | Fixed in the code. The live Dive needs an update in MotherDuck. |
| C5 Check counted old log rows | Fixed, with a test |
| C6 Download cache | Fixed for interruptions. Refreshing is now explained in the script. |
| C7 Versions and CI | Partly: pytest is pinned. No R lock file or CI. |
| C8 No run instructions | Fixed: they are in the [project skill file](../../.claude/skills/vpic-project/SKILL.md) |
| C9 Typed-in verdicts | Partly: the ANOVA and treated vs. control verdicts are computed. Some other text is still typed. |
| C10 No tests for the dashboard | **Fixed** on December 24, 2026: `tests/test_dashboard.py` and `tests/test_dashboard.R` |
| T1 Names in HTML, T2 token name, T3 test paths | Fixed |
| T4 Old name in the plan, I1 license notes | Open |

## Statistical review

| Finding | Status |
|---|---|
| S1 "We reject H₀" | Fixed, and the 2024 net estimate is shown |
| S2 Wrong reason for the age chart | Fixed in the text. The chart is the same. |
| S3 Car age in forecasts | Fixed |
| S4 Same complaint names both parts | Sensitivity check added |
| S5 Only a third of treated cars matched | Added to the main README |
| S6 Verdicts too strong | Fixed |
| S7 Missing ranges | Fixed |
| S8 Missing baselines | Fixed |
| S9 ANOVA rests on one draw | Range over 1,000 draws and the blocked result added |
| S10 Fleet age in the yearly chart | Fixed |
| S11 Brand ranges and body type counts | Fixed |
| S12 Duplicate rule uses later data | Explained on the Data page, not changed: the reviewer measured a 0.003 effect on PR AUC |
| S13 Kinds of harm mixed | Fires and crashes are now separate |
| S14 Wording | Fixed in the main places |
| V2 Heatmap colors | Fixed |
| V6 Missing ranges | Partly: brands only |
| V1, V3, V4, V5 Titles and chart choices | Open: matters of style |
