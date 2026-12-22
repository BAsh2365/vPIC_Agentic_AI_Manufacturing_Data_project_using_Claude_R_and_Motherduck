import subprocess
import sys

import pytest

from bronze_loader import FINANCE_TABLES
from deploy_flight import build_source, flight_config
from flight import parse_expected, run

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
    out = subprocess.run([sys.executable, "-c", code], cwd=tmp_path, capture_output=True, text=True)
    assert out.stdout.split() == ["9", "run", "load_bronze"], out.stderr


def test_expected_counts_config_covers_all_nine_tables():
    config = flight_config("https://example.test/csv")
    assert config["CSV_BASE_URL"] == "https://example.test/csv"
    assert config["TABLES"] == ""
    assert set(parse_expected(config["EXPECTED_COUNTS"])) == set(FINANCE_TABLES)
    assert parse_expected(config["EXPECTED_COUNTS"])["gl_entries"] == 345751
