# Runs the whole dashboard in a sandbox and checks it. About 5 minutes. From the repo root:
#   Rscript tests/test_dashboard.R
# Nothing in the repo is changed. Exits with status 1 if a check fails.
# The quick checks that need no R are in test_dashboard.py.
options(width = 160)
root <- normalizePath("."); stopifnot(file.exists(file.path(root, "dashboard", "Part_failures_Dashboard.Rmd")))
setwd(file.path(root, "dashboard"))
bad <- 0
check <- function(what, ok, detail = "") { ok <- isTRUE(ok); if (!ok) bad <<- bad + 1; cat(if (ok) "ok    " else "FAIL  ", what, if (!ok && any(nzchar(detail))) paste0("\n      ", paste(detail, collapse = "\n      ")), "\n", sep = "") }
near <- function(a, b, tol = 1e-8) length(a) == length(b) && all(is.finite(a), is.finite(b)) && max(abs(a - b)) <= tol

# ---- 1. Run every code panel, then every number written into the text ----
L <- readLines("Part_failures_Dashboard.Rmd", encoding = "UTF-8")
from <- grep("^```\\{r", L); to <- vapply(from, function(i) i + which(L[(i + 1):length(L)] == "```")[1], 0)
label <- sub("^```\\{r ([^,}]+).*", "\\1", L[from]); E <- new.env(parent = globalenv()); shown <- list(); failed <- character(); warned <- character()
for (k in which(label != "close")) {
  value <- tryCatch(withCallingHandlers({ v <- NULL; for (x in parse(text = L[(from[k] + 1):(to[k] - 1)], encoding = "UTF-8", keep.source = FALSE)) v <- eval(x, E); v },
    warning = function(w) { warned <<- c(warned, paste0(label[k], ": ", conditionMessage(w))); invokeRestart("muffleWarning") }),
    error = function(e) { failed <<- c(failed, paste0(label[k], ": ", conditionMessage(e))); NULL })
  shown[[label[k]]] <- value
}
check(paste("all", length(from) - 1, "code panels run without an error"), length(failed) == 0, failed)
# One warning is known and harmless: in some redraws of the SUTVA check a rare brand is missing. Both sides of that comparison use the same brand
warned <- unique(warned[!grepl("was built under R version|^why-test: prediction from rank-deficient fit", warned)])
check("no unexpected warnings (the knit hides them)", length(warned) == 0, warned)
in_code <- unlist(Map(seq, from, to)); text <- L[-in_code]; inline <- unlist(regmatches(text, gregexpr("`r [^`]+`", text)))
said <- vapply(inline, function(x) tryCatch({ v <- eval(parse(text = substr(x, 4, nchar(x) - 1)), E); if (length(v) == 1) as.character(v) else paste("LENGTH", length(v)) }, error = function(e) paste("ERROR", conditionMessage(e))), "")
broken <- is.na(said) | !nzchar(said) | grepl("^ERROR|^LENGTH|\\bNA\\b|NaN|\\bInf\\b", said)
check(paste("all", length(inline), "numbers in the text have a value"), !any(broken), paste(inline[broken], "->", said[broken]))
if (length(failed)) quit(status = 1)
suppressWarnings(rm(list = c("value", "v", "x"))); attach(as.list(E), name = "dashboard", warn.conflicts = FALSE)

# ---- 2. Cleaning and blanks ----
q1 <- function(sql) DBI::dbGetQuery(con, sql)[[1]]
check("each complaint is kept once", q1("SELECT count(*) - count(DISTINCT odi_number) FROM complaints") == 0)
check("no complaint is lost when duplicates are removed", q1("SELECT count(DISTINCT odi_number) FROM read_parquet('data/nhtsa_complaints.parquet')") == n_complaints)
check("a complaint counts once per type of part", q1("SELECT count(*) - count(DISTINCT (odi_number, part)) FROM failures") == 0)
check("no blanks reach the models", !anyNA(panel[c("y", "part", X_all)]))
check("one row per car, part and date", !anyDuplicated(panel[c("as_of", "make", "model", "model_year", "part")]))
check("counts are never negative", min(panel$part_all, panel$part_12m, panel$car_all, panel$recalls, panel$next_12m) >= 0)
check("recent counts never exceed older totals", all(panel$part_3m <= panel$part_12m & panel$part_12m <= panel$part_all & panel$part_12m <= panel$car_12m))
check("every unknown engine size carries its flag", all((panel$no_engine_size > min(panel$no_engine_size)) == is.na(specs$engine_litres[match(panel$car, paste(specs$make, specs$model, specs$model_year))])))
check("averages leave blanks out instead of counting them as 0", near(stat_of("Engine size (liters)", "Mean"), mean(specs$engine_litres, na.rm = TRUE)) && stat_of("Engine size (liters)", "Min") > 0)
check("blank counts on the page match the data", all(dq_miss$absent == sum(is.na(specs$vpic_model))) && dq_miss_of("Engine size") == sum(is.na(specs$engine_litres)) && dq_miss_of("Cylinders") == sum(is.na(specs$cylinders)))
check("other ways to fill blanks move PR AUC by less than 0.005", all(abs(dq_sens$ap - dq_sens$ap[1]) < 0.005), paste(dq_sens$Handling, round(dq_sens$ap, 4)))

# ---- 3. Averages, spread and splits ----
check("training features are scaled to average 0 and SD 1", near(colMeans(train[X_num]), rep(0, length(X_num))) && near(apply(train[X_num], 2, sd), rep(1, length(X_num))))
check("years don't overlap: learn to 2023, tune 2024, test 2025", max(train$target_year) == 2023 && all(valid$target_year == 2024) && all(test$target_year == 2025))
check("inputs stop before the date, outcomes start on it", all(q1("SELECT count(*) FROM failures WHERE filed < DATE '2025-01-01'") == sum(test$part_all), q1("SELECT count(*) FROM failures JOIN (SELECT DISTINCT make, model, model_year FROM complaints WHERE filed < DATE '2025-01-01') USING (make, model, model_year) WHERE year(filed) = 2025") == sum(test$next_12m)))
check("the whole test year has been observed", AS_OF >= as.Date("2025-12-31"))
check("quartiles and medians match base R", near(unlist(stats_all[1, c("Median", "Q1", "Q3")]), unname(quantile(per_vehicle$complaints, c(0.5, 0.25, 0.75)))))

# ---- 4. Models and statistics, recalculated in a different way ----
ap2 <- function(y, s) { o <- order(-s); y <- y[o]; mean((cumsum(y) / seq_along(y))[y == 1]) }                       # exact when scores are not tied
auc2 <- function(y, s) { r <- rank(s); (sum(r[y == 1]) - sum(y) * (sum(y) + 1) / 2) / (sum(y) * sum(1 - y)) }       # rank-sum formula
check("PR AUC", near(ap2(test$y, sc[[L_main <- "Penalized logistic"]]), T_log$`PR AUC`, 1e-4))
check("ROC AUC, all four models", near(vapply(sc, function(s) auc2(test$y, s), 0), tab$`ROC AUC`[2:5]))
cm <- table(factor(hit[[L_main]], c(FALSE, TRUE)), test$y); po <- sum(diag(cm)) / sum(cm); pe <- sum(rowSums(cm) * colSums(cm)) / sum(cm)^2
check("precision, recall, F1 and Kappa", near(c(cm[2, 2] / sum(cm[2, ]), cm[2, 2] / sum(cm[, 2]), 2 * cm[2, 2] / (2 * cm[2, 2] + cm[2, 1] + cm[1, 2]), (po - pe) / (1 - pe)), unlist(T_log[c("Precision", "Recall", "F1", "Kappa")])))
set.seed(1); luck <- runif(nrow(test)); check("random guesses score no better than the no-skill line", abs(ap_f(test$y, luck) - base_rate) < 0.02 && abs(auc_f(test$y, luck) - 0.5) < 0.02)
check("the main model beats both no skill and the Z score", all(sig$`Significant?`[1:2] == "Yes") && T_log$`PR AUC` > T_z$`PR AUC`)
check("predicted chances are between 0 and 1, and right on average", all(test$p >= 0 & test$p <= 1) && abs(mean(test$p) - base_rate) < 0.03)
check("cutoffs come from 2024 only", near(unlist(cut), vapply(M, function(m) best_cut(valid$y, m(valid)), 0)))
check("BIC choice: removing any kept feature makes BIC worse", all(lr_terms$bic[lr_terms$term != "part"] > 0))
check("ANOVA matches aov(), Welch and Friedman agree", near(summary(aov(av_1$y ~ av_1$g))[[1]]$`F value`[1], av_1$table[1, 4]) && all(c(av_1$table[1, 5], av_1$welch, av_fried$p.value) < 0.05))
wp <- why_1$pairs; b <- sum(wp$treated > wp$control); d <- sum(wp$treated < wp$control)
check("McNemar p-value and the treated vs. control gap", near(min(1, 2 * pbinom(min(b, d), b + d, 0.5)), why_row("Electrical system")$p) && near((b - d) / nrow(wp), why_row("Electrical system")$effect))
check("matching narrowed every gap", all(abs(why_1$balance$After) < abs(why_1$balance$Before)))
check("fake treatments rarely look real", why_fake <= 0.1, why_fake)

# ---- 5. Charts can be read ----
plots <- Filter(function(x) inherits(x, "plotly"), shown); title_of <- function(a) if (is.list(a$title)) a$title$text else a$title
unnamed <- unlist(lapply(names(plots), function(n) { l <- plotly::plotly_build(plots[[n]])$x$layout
  lapply(grep("^[xy]axis[0-9]*$", names(l), value = TRUE), function(a) if (!any(nzchar(title_of(l[[a]])))) paste(n, a)) }))
check(paste("both axes are named on all", length(plots), "charts"), length(plots) > 30 && length(unnamed) == 0, unnamed)
grouped <- Filter(function(n) length(unique(unlist(lapply(plotly::plotly_build(plots[[n]])$x$data, function(d) if (!isFALSE(d$showlegend)) d$name)))) > 1, names(plots))
no_legend <- Filter(function(n) isFALSE(plotly::plotly_build(plots[[n]])$x$layout$showlegend), grouped)
check("charts that compare groups have a legend", length(no_legend) == 0, no_legend)
used <- unique(c(drivers$feature, X_all, "part")); check("every feature has a plain name", all(used %in% names(labels)) && !anyNA(labels[used]))

cat(if (bad) paste(bad, "checks failed\n") else "All checks passed\n"); quit(status = as.integer(bad > 0))
