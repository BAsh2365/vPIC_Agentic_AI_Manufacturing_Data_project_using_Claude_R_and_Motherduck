import pytest

from flight import run

DB = "vPIC_finance_data_synthetic"


def test_missing_base_url_is_a_clear_error(con):
    with pytest.raises(RuntimeError, match="CSV_BASE_URL"):
        run(con, {"TARGET_DATABASE": DB})


def test_expected_count_mismatch_names_the_table(con, csv_dir):
    with pytest.raises(RuntimeError, match="suppliers: expected 4, loaded 3"):
        run(con, {"TARGET_DATABASE": DB, "CSV_BASE_URL": str(csv_dir),
                  "TABLES": "suppliers", "EXPECTED_COUNTS": "suppliers:4"})


def test_tables_filter_loads_only_named_tables(con, csv_dir):
    audit = run(con, {"TARGET_DATABASE": DB, "CSV_BASE_URL": str(csv_dir), "TABLES": "suppliers"})
    assert [a["table_name"] for a in audit] == ["suppliers"]


def test_empty_config_values_mean_the_defaults(con, csv_dir):
    audit = run(con, {"TARGET_DATABASE": "", "CSV_BASE_URL": str(csv_dir),
                      "TABLES": "suppliers", "EXPECTED_COUNTS": ""})
    assert audit[0]["rows_loaded"] == 3


def test_flight_run_id_is_used_when_present(con, csv_dir):
    audit = run(con, {"CSV_BASE_URL": str(csv_dir), "TABLES": "suppliers",
                      "MOTHERDUCK_FLIGHT_RUN_ID": "flight-run-7"})
    assert audit[0]["run_id"] == "flight-run-7"


def test_bad_expected_counts_stop_before_any_write(con, csv_dir):
    with pytest.raises(RuntimeError, match="EXPECTED_COUNTS"):
        run(con, {"CSV_BASE_URL": str(csv_dir), "TABLES": "suppliers", "EXPECTED_COUNTS": "suppliers=3"})
    assert con.execute("SELECT count(*) FROM duckdb_tables()").fetchone()[0] == 0
