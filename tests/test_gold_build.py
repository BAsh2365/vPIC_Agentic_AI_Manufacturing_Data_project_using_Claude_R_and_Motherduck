"""Gold tables: correct joins and money, no future information in the features, and real problems get caught."""
import pytest

from build_gold import SQL
from build_silver import DB, build
from truth import gen

G = f'"{DB}".gold'
S = f'"{DB}".silver'


@pytest.fixture(scope="module")
def gold(db):
    build(db, SQL)
    return db


def one(con, sql):
    return con.execute(sql).fetchone()[0]


def test_exchange_rates_come_back_from_the_ledger(gold):
    rates = dict(gold.execute(f"SELECT currency, usd_per_unit FROM {G}.fx_rates").fetchall())
    assert rates == pytest.approx(gen.FX_TO_USD, rel=1e-3)


def test_receipts_keeps_every_silver_receipt_once(gold):
    n, keys = gold.execute(f"SELECT count(*), count(DISTINCT receipt_id) FROM {G}.receipts").fetchone()
    assert n == keys == one(gold, f"SELECT count(*) FROM {S}.goods_receipts")


def test_receipt_value_matches_the_ledger(gold):
    assert one(gold, f"""SELECT count(*) FROM {G}.receipts AS r JOIN {S}.gl_entries AS g ON g.source_id = r.receipt_id AND g.account_code = '1400'
                         WHERE abs(g.debit - r.received_value_usd) > 0.01 + 0.0002 * g.debit""") == 0


def test_every_receipt_has_supplier_plant_brand_and_almost_all_a_model(gold):
    assert one(gold, f"SELECT count(*) FROM {G}.receipts WHERE supplier_name IS NULL OR plant_name IS NULL OR make_name IS NULL OR received_value_usd IS NULL") == 0
    assert one(gold, f"SELECT count(*) FROM {G}.receipts WHERE model_name IS NULL") < 10


def test_label_follows_the_threshold_in_settings(gold):
    limit = one(gold, f"SELECT failure_rate_threshold FROM {G}.settings")
    assert one(gold, f"SELECT count(*) FROM {G}.receipts WHERE high_failure <> (qty_rejected >= {limit} * qty_received)") == 0
    assert one(gold, f"SELECT count(*) FROM {G}.ml_receipts AS m JOIN {G}.receipts AS r USING (receipt_id) WHERE m.y_high_failure <> r.high_failure::INTEGER") == 0


def test_split_is_by_time_and_covers_every_row(gold):
    rows = gold.execute(f"SELECT split, min(order_date), max(order_date) FROM {G}.ml_receipts GROUP BY ALL ORDER BY 2").fetchall()
    assert [r[0] for r in rows] == ["train", "valid", "test"]
    assert rows[0][2] < rows[1][1] and rows[1][2] < rows[2][1]


@pytest.mark.parametrize("entity", ["supplier", "make", "model", "plant"])
def test_history_uses_only_receipts_from_before_the_order(gold, entity):
    wrong = one(gold, f"""
        WITH sample AS (SELECT * FROM {G}.ml_receipts WHERE hash(receipt_id) % 200 = 0),
        redo AS (
          SELECT s.receipt_id, count(r.receipt_id) AS n
          FROM sample AS s LEFT JOIN {G}.receipts AS r ON r.{entity}_id = s.{entity}_id AND r.received_date < s.order_date
          GROUP BY ALL)
        SELECT count(*) FROM redo JOIN sample USING (receipt_id) WHERE n <> {entity}_prior_receipts""")
    assert wrong == 0


def test_only_y_columns_and_nothing_else_reveal_the_outcome(gold):
    cols = {c for (c,) in gold.execute(f"SELECT column_name FROM duckdb_columns() WHERE schema_name = 'gold' AND table_name = 'ml_receipts'").fetchall()}
    assert not cols & {"qty_rejected", "qty_received", "reject_rate", "rejected_cost_usd", "received_date", "days_late", "high_failure"}
    assert {c for c in cols if c.startswith("y_")} == {"y_high_failure", "y_any_reject", "y_reject_rate", "y_rejected_cost_usd"}


def test_failure_rates_add_up_at_every_level(gold):
    total = one(gold, f"SELECT count(*) FROM {G}.receipts")
    for level in ("supplier", "make", "plant", "part_category"):
        assert one(gold, f"SELECT sum(receipts) FROM {G}.failure_rates WHERE level = '{level}'") == total
    assert one(gold, f"SELECT count(*) FROM {G}.failure_rates WHERE NOT (rate_low <= high_failure_rate AND high_failure_rate <= rate_high)") == 0


def test_plant_budget_spends_exactly_the_budget(gold):
    assert one(gold, f"SELECT max(abs(b - (SELECT plant_budget_usd FROM {G}.settings))) FROM (SELECT sum(budget_usd) AS b FROM {G}.plant_budget GROUP BY plant_id)") < 1


def test_supplier_options_keep_2025_apart(gold):
    base, later = gold.execute(f"SELECT sum(base_receipts), sum(test_receipts) FROM {G}.supplier_options").fetchone()
    assert base == one(gold, f"SELECT count(*) FROM {G}.ml_receipts WHERE split <> 'test'")
    assert later == one(gold, f"SELECT count(*) FROM {G}.ml_receipts WHERE split = 'test'")


def test_a_planted_bad_supplier_is_flagged(gold):
    """The original data has no real failure pattern, so plant one and check the tables show it."""
    bad = one(gold, f"SELECT supplier_id FROM {G}.receipts GROUP BY ALL ORDER BY count(*) DESC, supplier_id LIMIT 1")
    try:
        gold.execute(f"""UPDATE {S}.goods_receipts SET qty_rejected = greatest(1, qty_received // 5)
                         WHERE hash(receipt_id) % 3 = 0 AND po_line_id IN (
                           SELECT po_line_id FROM {S}.po_lines JOIN {S}.purchase_orders USING (po_number) WHERE supplier_id = '{bad}')""")
        build(gold, SQL)
        assert gold.execute(f"SELECT id FROM {G}.failure_rates WHERE level = 'supplier' ORDER BY z_score DESC LIMIT 1").fetchone() == (bad,)
        assert one(gold, f"SELECT unusually_high FROM {G}.failure_rates WHERE level = 'supplier' AND id = '{bad}'")
    finally:
        build(gold)
        build(gold, SQL)
