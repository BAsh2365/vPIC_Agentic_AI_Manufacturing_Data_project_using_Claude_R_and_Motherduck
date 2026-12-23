"""The shared cleaning rules in silver/sql/01_rules.sql, one messy value at a time."""
import datetime as dt
from decimal import Decimal

import pytest

from build_silver import DB, run_file


@pytest.fixture
def rule(con):
    run_file(con, "01_rules.sql")
    return lambda name, value: con.execute(f'SELECT "{DB}".silver.{name}(?::VARCHAR)', [value]).fetchone()[0]


@pytest.mark.parametrize("raw, clean", [
    ("1234.50", "1234.50"), ("$1,234.50", "1234.50"), ("1234,50", "1234.50"), ("$1,003,166,517.97", "1003166517.97"),
    ("1,234", "1234.00"), ("1.234,50", "1234.50"), ("-10.63", "-10.63"), ("$805.50", "805.50"), (" 7.00 ", "7.00"),
    ("abc", None), ("", None), (None, None),
])
def test_parse_amount(rule, raw, clean):
    assert rule("parse_amount", raw) == (None if clean is None else Decimal(clean))


@pytest.mark.parametrize("raw, clean", [
    ("2025-03-01", dt.date(2025, 3, 1)), ("03/01/2025", dt.date(2025, 3, 1)), ("01-Mar-2025", dt.date(2025, 3, 1)),
    ("12/25/2024", dt.date(2024, 12, 25)), ("2025-02-30", None), ("02/30/2025", None), ("soon", None), (None, None),
])
def test_parse_date(rule, raw, clean):
    assert rule("parse_date", raw) == clean


@pytest.mark.parametrize("raw, clean", [("984", 984), (" 984 ", 984), ("984.0", 984), ("984.5", None), ("x", None), (None, None)])
def test_parse_id(rule, raw, clean):
    assert rule("parse_id", raw) == clean


@pytest.mark.parametrize("name, raw, issue", [
    ("date_issue", "2025-03-01", None), ("date_issue", "03/01/2025", "date_format_us"), ("date_issue", "01-Mar-2025", "date_format_eu_text"),
    ("date_issue", "2025-02-30", "date_format_bad"), ("date_issue", None, "null"),
    ("amount_issue", "10.00", None), ("amount_issue", "$1,234.50", "amount_symbol"), ("amount_issue", "1234,50", "amount_comma_decimal"),
    ("amount_issue", "-3.00", "amount_negative"), ("amount_issue", None, "null"), ("amount_issue", "abc", "amount_unreadable"),
])
def test_issue_names_match_the_error_log(rule, name, raw, issue):
    assert rule(name, raw) == issue
