"""Build silver from the real CSVs in a local database and check it against the known truth."""
from decimal import Decimal

import duckdb
import pytest

from bronze_loader import FINANCE_TABLES, load_bronze
from build_silver import DB, build
from truth import ROOT, replay, vpic_rows

S = f'"{DB}".silver'
B = f'"{DB}".bronze'


@pytest.fixture(scope="module")
def truth(tmp_path_factory):
    return replay(tmp_path_factory.mktemp("replay"))


@pytest.fixture(scope="module")
def db():
    c = duckdb.connect()
    c.execute(f"ATTACH ':memory:' AS \"{DB}\"")
    c.execute("ATTACH ':memory:' AS vpic_mirror")
    c.execute("CREATE SCHEMA vpic_mirror.vpic")
    for table, rows in vpic_rows().items():
        c.execute(f"CREATE TABLE vpic_mirror.vpic.{table} (id INTEGER, name VARCHAR)")
        c.execute(f"INSERT INTO vpic_mirror.vpic.{table} SELECT unnest(?), unnest(?)", [[r[0] for r in rows], [r[1] for r in rows]])
    load_bronze(c, DB, str(ROOT / "data" / "finance_csv"), list(FINANCE_TABLES), "test")
    build(c)
    yield c
    c.close()


def one(db, sql):
    return db.execute(sql).fetchone()[0]


KEYS = {"suppliers": "supplier_id", "cost_centers": "cost_center_id", "purchase_orders": "po_number", "po_lines": "po_line_id",
        "goods_receipts": "receipt_id", "invoices": "invoice_id", "payments": "payment_id", "gl_entries": "gl_entry_id"}


@pytest.mark.parametrize("table, key", KEYS.items())
def test_one_row_per_key_and_none_lost(db, table, key):
    rows, keys = db.execute(f"SELECT count(*), count(DISTINCT {key}) FROM {S}.{table}").fetchone()
    assert rows == keys == one(db, f"SELECT count(DISTINCT {key}) FROM {B}.{table}")


# Every damaged cell must come back as the true value, except where the truth is gone.
def test_every_repairable_cell_equals_the_truth(db, truth):
    wrong, checked = [], 0
    for (table, column) in sorted({(t, c) for t, _, c in truth}):
        clean = dict(db.execute(f"SELECT {KEYS[table]}, {column} FROM {S}.{table}").fetchall())
        lost = {r for (r,) in db.execute(
            f"SELECT row_id FROM {S}.cleaning_log WHERE table_name = ? AND column_name = ? AND issue IN ('date_format_bad', 'id_orphan')",
            [table, column]).fetchall()}
        for (t, row, c), want in truth.items():
            if (t, c) != (table, column) or row in lost:
                continue
            got = clean[row]
            checked += 1
            if (got != Decimal(want)) if isinstance(got, Decimal) else (str(got) != want):
                wrong.append((t, row, c, want, got))
    assert checked > 14000
    assert wrong == []


def test_part_category_matches_the_description(db):
    assert one(db, f"SELECT count(*) FROM {S}.po_lines WHERE NOT starts_with(part_description, part_category || ' for ') OR part_category IS NULL") == 0


def test_impossible_dates_become_null(db):
    assert one(db, f"SELECT count(*) FROM {S}.purchase_orders WHERE order_date IS NULL") == \
        one(db, f"SELECT count(*) FROM {B}.purchase_orders WHERE order_date LIKE '%-02-30'") > 0


def test_unknown_vpic_ids_are_flagged_and_kept(db):
    for table, column in (("purchase_orders", "manufacturer_id"), ("po_lines", "model_id")):
        logged = one(db, f"""SELECT count(*) FROM {B}.data_quality_log WHERE "table" = '{table}' AND issue = 'id_orphan'""")
        assert one(db, f"SELECT count(*) FROM {S}.{table} WHERE NOT {column}_valid AND {column} IS NOT NULL") == logged > 0


def test_duplicate_suppliers_point_to_the_original(db):
    found = set(db.execute(f"SELECT supplier_id, duplicate_of_supplier_id FROM {S}.suppliers WHERE duplicate_of_supplier_id IS NOT NULL").fetchall())
    assert found == set(db.execute(f"""SELECT row_id, dirty_value FROM {B}.data_quality_log WHERE issue = 'duplicate_supplier_of'""").fetchall())


def test_code_variants_are_merged(db):
    values = lambda t, c: {v for (v,) in db.execute(f"SELECT DISTINCT {c} FROM {S}.{t}").fetchall()}
    assert values("suppliers", "payment_terms") == {"NET30", "NET45", "NET60", "NET90", "2/10 NET30"}
    assert values("po_lines", "unit_of_measure") == {"EA", "PC"}
    assert values("goods_receipts", "warehouse") == {"WH-A", "WH-B", "WH-C", None}
    assert values("payments", "payment_method") == {"ACH", "Wire", "Check", "SEPA"}
    assert values("purchase_orders", "po_status") == {"Open", "Approved", "Closed", "Cancelled", "Partially received"}
    assert all(len(v) == 3 and v.isupper() for v in values("purchase_orders", "currency"))


def test_amounts_agree_across_tables(db):
    assert one(db, f"SELECT count(*) FROM {S}.invoices WHERE abs(subtotal + tax_amount - total_amount) > 0.01") == 0
    assert one(db, f"""SELECT count(*) FROM {S}.payments AS p JOIN {S}.invoices AS i USING (invoice_id)
                       WHERE least(abs(p.amount - i.total_amount), abs(p.amount - i.total_amount / 2)) > 0.01""") == 0


def test_every_logged_error_is_found(db):
    assert one(db, f"SELECT sum(logged) FROM {S}.quality_score") == one(db, f"SELECT count(*) FROM {B}.data_quality_log")
    assert db.execute(f"SELECT * FROM {S}.quality_score WHERE missed > 0").fetchall() == []


def test_building_twice_gives_the_same_result(db):
    count = lambda: [one(db, f"SELECT count(*) FROM {S}.{t}") for t in [*KEYS, "cleaning_log", "quality_score"]]
    before = count()
    build(db)
    assert count() == before
