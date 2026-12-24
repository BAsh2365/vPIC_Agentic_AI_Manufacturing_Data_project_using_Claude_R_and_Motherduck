"""Quick checks on the dashboard's data and on the knitted page. No R needed.
The full check, which runs every code panel, is in test_dashboard.R."""
import html
import json
import re

import duckdb
import pytest
from conftest import ROOT

DASH = ROOT / "dashboard"
RMD = (DASH / "Part_failures_Dashboard.Rmd").read_text(encoding="utf-8")
PAGE = (DASH / "Part_Failures_Dashboard.html").read_text(encoding="utf-8")
WIDGETS = [json.loads(w)["x"] for w in re.findall(r'<script type="application/json" data-for="htmlwidget-[^"]+">(.*?)</script>', PAGE, re.S)]
CHARTS = [w for w in WIDGETS if "layout" in w]


def rows(sql):
    return duckdb.sql(re.sub(r"\{(\w+)\}", lambda m: f"'{(DASH / 'data' / m[1]).as_posix()}.parquet'", sql)).fetchall()


def text_of(title):
    return (title.get("text") if isinstance(title, dict) else title) or ""


# ---- Data ----

@pytest.mark.parametrize("column", ["make", "model", "model_year", "odi_number", "filed", "components", "crash", "fire"])
def test_complaints_have_no_blanks(column):
    assert rows(f"SELECT count(*) FROM {{nhtsa_complaints}} WHERE {column} IS NULL OR trim({column}::VARCHAR) = ''") == [(0,)]


def test_copies_of_a_complaint_agree():
    """Only one copy of each complaint is kept, so the copies must not say different things."""
    assert rows("""SELECT count(*) FROM (SELECT 1 FROM {nhtsa_complaints} GROUP BY odi_number
                   HAVING count(DISTINCT (make, model_year, filed, components, crash, fire)) > 1)""") == [(0,)]


def test_dates_are_possible():
    assert rows("SELECT count(*) FROM {nhtsa_complaints} WHERE year(filed) < model_year - 2 OR model_year NOT BETWEEN 2012 AND 2022") == [(0,)]


def test_the_2025_test_year_is_complete():
    assert rows("SELECT max(filed) >= DATE '2025-12-31', count(DISTINCT month(filed)) FILTER (year(filed) = 2025) FROM {nhtsa_complaints}") == [(True, 12)]


def test_vpic_has_one_row_per_car():
    """A second row would double that car's reports when the tables are joined."""
    assert rows("SELECT count(*) - count(DISTINCT (make, model, model_year)) FROM {vpic_specs}") == [(0,)]


def test_vpic_blanks_are_blank_not_zero():
    """An unknown engine must arrive as NULL. A 0 here would pull the averages down."""
    assert rows("SELECT count(*) FROM {vpic_specs} WHERE engine_litres <= 0 OR cylinders <= 0") == [(0,)]
    assert rows("SELECT count(*) > 0 FROM {vpic_specs} WHERE engine_litres IS NULL") == [(True,)]


# ---- Knitted page ----

def test_page_was_knitted_after_the_last_edit():
    """Every heading in the Rmd is on the page. Edit the Rmd, never the HTML, then knit."""
    page = " ".join(html.unescape(re.sub(r"<[^>]+>", "", PAGE)).split())
    titles = [t for t in re.findall(r"^### ([^{\n]+?)(?: \{[^}]*\})?\s*$", RMD, re.M) if "`" not in t and "'" not in t]
    assert len(titles) > 40
    assert [t for t in titles if " ".join(t.split()) not in page] == []


def test_page_shows_no_broken_numbers():
    text = re.sub(r"<[^>]+>", " ", re.sub(r"<(script|style)\b.*?</\1>", " ", PAGE, flags=re.S))
    assert re.findall(r".{0,40}(?:\bNaN\b|\bNA\b|`r |Error in ).{0,40}", text) == []


def test_every_chart_names_both_axes():
    assert len(CHARTS) > 30
    unnamed = [(i, axis) for i, chart in enumerate(CHARTS) for axis, setup in chart["layout"].items()
               if re.fullmatch(r"[xy]axis\d*", axis) and not text_of(setup.get("title"))]
    assert unnamed == []
