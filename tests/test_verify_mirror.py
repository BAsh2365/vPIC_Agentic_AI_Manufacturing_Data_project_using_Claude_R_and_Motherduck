import duckdb
from verify_mirror import compare, tracked_tables


def test_compare_reports_missing_and_mismatch():
    assert compare({"make": 12469, "model": 32645}, {"make": 12000}) == [
        "mismatch: make expected 12469 got 12000", "missing: model"]


def test_compare_clean_is_empty():
    assert compare({"make": 12469}, {"make": 12469}) == []


def test_compare_reports_unexpected_table():
    assert compare({"make": 1}, {"make": 1, "extra": 5}) == ["unexpected: extra"]


def test_tracked_tables_ignores_older_runs():
    con = duckdb.connect()
    con.execute("CREATE TABLE log (run_id VARCHAR, source_table VARCHAR, finished_at TIMESTAMP)")
    con.execute("INSERT INTO log VALUES ('old', 'make', '2026-01-01'), ('old', 'model', '2026-01-01'), ('new', 'make', '2026-01-02')")
    assert tracked_tables(con, "log") == 1
