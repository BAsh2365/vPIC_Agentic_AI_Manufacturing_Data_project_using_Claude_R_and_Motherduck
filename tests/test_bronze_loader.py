from datetime import datetime, timedelta, timezone

import pytest

from bronze_loader import FINANCE_TABLES, csv_url, load_bronze

DB = "vPIC_finance_data_synthetic"


def test_loads_every_column_as_text_with_metadata(con, csv_dir):
    load_bronze(con, DB, str(csv_dir), ["suppliers"], "run-1")
    types = dict(con.execute(f"SELECT column_name, data_type FROM duckdb_columns() "
                             f"WHERE database_name = '{DB}' AND table_name = 'suppliers'").fetchall())
    assert {t for c, t in types.items() if c != "_loaded_at"} == {"VARCHAR"}
    assert types["_loaded_at"] == "TIMESTAMP"
    assert {"_source_file", "_loaded_at", "_run_id"} <= set(types)


def test_dirty_values_survive_unchanged(con, csv_dir):
    load_bronze(con, DB, str(csv_dir), ["purchase_orders"], "run-1")
    row = con.execute(f'SELECT manufacturer_id, amount, order_date, buyer_email '
                      f'FROM "{DB}".bronze.purchase_orders WHERE po_number = \'PO-1\'').fetchone()
    assert row == (" 984 ", "$1,234.50", "2025-02-30", None) or row == (" 984 ", "$1,234.50", "2025-02-30", "")


def test_rerun_replaces_not_appends(con, csv_dir):
    load_bronze(con, DB, str(csv_dir), ["suppliers"], "run-1")
    load_bronze(con, DB, str(csv_dir), ["suppliers"], "run-2")
    assert con.execute(f'SELECT count(*) FROM "{DB}".bronze.suppliers').fetchone()[0] == 3
    assert con.execute(f'SELECT count(*) FROM "{DB}".bronze._load_audit').fetchone()[0] == 2


def test_missing_source_stops_before_any_write(con, csv_dir):
    load_bronze(con, DB, str(csv_dir), ["suppliers"], "run-1")
    with pytest.raises(RuntimeError, match="nope.csv.gz"):
        load_bronze(con, DB, str(csv_dir), ["suppliers", "nope"], "run-2")
    assert con.execute(f'SELECT DISTINCT _run_id FROM "{DB}".bronze.suppliers').fetchall() == [("run-1",)]


def test_load_times_are_utc_whatever_the_session_time_zone(con, csv_dir):
    con.execute("SET TimeZone = 'Asia/Tokyo'")
    audit = load_bronze(con, DB, str(csv_dir), ["suppliers"], "run-1")
    loaded = con.execute(f'SELECT max(_loaded_at) FROM "{DB}".bronze.suppliers').fetchone()[0]
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    assert abs(now - loaded) < timedelta(minutes=5)
    assert abs(now - audit[0]["loaded_at"]) < timedelta(minutes=5)


def test_audit_rows_are_returned_and_url_is_built_from_base(con, csv_dir):
    audit = load_bronze(con, DB, str(csv_dir) + "/", ["suppliers"], "run-1")
    assert len(FINANCE_TABLES) == 9
    assert audit[0]["table_name"] == "suppliers"
    assert audit[0]["rows_loaded"] == 3
    assert audit[0]["run_id"] == "run-1"
    assert audit[0]["source_file"] == csv_url(str(csv_dir), "suppliers")
