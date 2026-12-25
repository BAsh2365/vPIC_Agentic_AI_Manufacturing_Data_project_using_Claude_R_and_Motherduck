import subprocess
import sys

import duckdb
import pytest

from bronze_loader import FINANCE_TABLES
import deploy_flight
from deploy_flight import build_source, config_map, flight_config
from flight import parse_expected, run

DB = "vPIC_finance_data_synthetic"


def test_missing_base_url_is_a_clear_error(con):
    with pytest.raises(RuntimeError, match="CSV_BASE_URL"):
        run(con, {"TARGET_DATABASE": DB})


def test_expected_count_mismatch_names_the_table(con, csv_dir):
    with pytest.raises(RuntimeError, match="suppliers: expected 4, loaded 3"):
        run(con, {"TARGET_DATABASE": DB, "CSV_BASE_URL": str(csv_dir),
                  "TABLES": "suppliers", "EXPECTED_COUNTS": "suppliers:4"})


def test_failed_count_check_keeps_the_previous_load(con, csv_dir):
    config = {"TARGET_DATABASE": DB, "CSV_BASE_URL": str(csv_dir), "TABLES": "suppliers", "MOTHERDUCK_FLIGHT_RUN_ID": "good"}
    run(con, config)
    with pytest.raises(RuntimeError, match="expected 4, loaded 3"):
        run(con, {**config, "EXPECTED_COUNTS": "suppliers:4", "MOTHERDUCK_FLIGHT_RUN_ID": "bad"})
    assert con.execute(f'SELECT DISTINCT _run_id FROM "{DB}".bronze.suppliers').fetchall() == [("good",)]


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


def test_built_source_is_single_file_and_compiles():
    src = build_source()
    assert "from bronze_loader import" not in src
    assert "def load_bronze" in src and "def main" in src
    compile(src, "flight.py", "exec")
    assert len(src.encode()) < 200_000   # Flight source limit


def test_built_source_runs_without_the_loader_module(tmp_path):
    """A Flight has only the one file, so the built source must load on its own."""
    (tmp_path / "main.py").write_text(build_source(), encoding="utf-8")
    code = "import main; print(len(main.FINANCE_TABLES), main.run.__name__, main.load_bronze.__name__)"
    out = subprocess.run([sys.executable, "-c", code], cwd=tmp_path,
                         stdin=subprocess.DEVNULL, capture_output=True, text=True)
    assert out.stdout.split() == ["9", "run", "load_bronze"], out.stderr


def test_expected_counts_config_covers_all_nine_tables():
    config = flight_config("https://example.test/csv")
    assert config["CSV_BASE_URL"] == "https://example.test/csv"
    assert config["TABLES"] == ""
    assert set(parse_expected(config["EXPECTED_COUNTS"])) == set(FINANCE_TABLES)
    assert parse_expected(config["EXPECTED_COUNTS"])["gl_entries"] == 345751


def test_run_and_wait_prints_logs_that_carry_time_zone_timestamps(monkeypatch, capsys):
    """MotherDuck's log rows hold TIMESTAMPTZ values, which DuckDB can't hand to
    Python without pytz. Stand-in macros return the same column types."""
    con = duckdb.connect()
    con.execute("CREATE MACRO MD_RUN_FLIGHT(flight_id) AS TABLE SELECT 'run-1' AS run_id, 1::UBIGINT AS run_number")
    con.execute("CREATE MACRO MD_GET_FLIGHT_RUN(flight_id, run_number) AS TABLE SELECT 'RUN_STATUS_SUCCEEDED' AS status")
    con.execute('CREATE MACRO MD_GET_FLIGHT_LOGS(flight_id, run_number, "order", "limit") AS TABLE '
                "SELECT 1 AS line_number, now() AS logged_at, 'OK suppliers' AS line")
    monkeypatch.setattr(deploy_flight, "POLL_SECONDS", 0)
    status = deploy_flight.run_and_wait(con, "11866ec5-2a64-48e4-a5f8-1291e2f564c9")
    assert status == "SUCCEEDED"
    assert "OK suppliers" in capsys.readouterr().out


def test_config_map_keeps_each_value_with_its_key():
    """DuckDB numbers the ? marks in MAP {?: ?, ?: ?} keys first, which scrambles pairs."""
    config = flight_config("https://example.test/csv")
    sql, args = config_map(config)
    stored = duckdb.connect().execute(f"SELECT {sql}", args).fetchone()[0]
    assert stored == config
