"""MotherDuck Flight: load the nine finance CSVs into the bronze schema.

Stored by MotherDuck as: vPIC_finance_data_synthetic

Config (environment variables; empty means the default):
    TARGET_DATABASE   MotherDuck database (default vPIC_finance_data_synthetic)
    CSV_BASE_URL      required: https:// folder URL, or a local folder path
    TABLES            comma-separated table names (default: all nine)
    EXPECTED_COUNTS   optional "table:n,table:n"; a mismatch fails the run
"""
import logging
import os
import sys
import uuid
from typing import Mapping

import duckdb

from bronze_loader import FINANCE_TABLES, load_bronze, quote_ident

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s", stream=sys.stdout)
log = logging.getLogger("finance_csv_bronze")

DEFAULT_DATABASE = "vPIC_finance_data_synthetic"


def env(environ: Mapping[str, str], name: str, default: str = "") -> str:
    """Unset and empty both mean the default (same rule as the Postgres recipe)."""
    return (environ.get(name) or "").strip() or default


def parse_expected(raw: str) -> dict[str, int]:
    expected = {}
    for entry in (e.strip() for e in raw.split(",") if e.strip()):
        table, _, count = entry.partition(":")
        if not table.strip() or not count.strip().isdigit():
            raise RuntimeError(f"Bad EXPECTED_COUNTS entry {entry!r}; expected table:count")
        expected[table.strip()] = int(count)
    return expected


def run(con, environ: Mapping[str, str]) -> list[dict]:
    """Validate config, load the tables and check the row counts. If anything fails, the previous load stays."""
    base = env(environ, "CSV_BASE_URL")
    if not base:
        raise RuntimeError("CSV_BASE_URL is required: the folder or URL that holds the .csv.gz files")
    db = env(environ, "TARGET_DATABASE", DEFAULT_DATABASE)
    tables = [t.strip() for t in env(environ, "TABLES").split(",") if t.strip()] or list(FINANCE_TABLES)
    expected = parse_expected(env(environ, "EXPECTED_COUNTS"))
    run_id = env(environ, "MOTHERDUCK_FLIGHT_RUN_ID") or str(uuid.uuid4())

    con.execute("BEGIN")
    try:
        audit = load_bronze(con, db, base, tables, run_id)
        wrong = [f"{a['table_name']}: expected {expected[a['table_name']]}, loaded {a['rows_loaded']}"
                 for a in audit if expected.get(a["table_name"], a["rows_loaded"]) != a["rows_loaded"]]
        if wrong:
            raise RuntimeError("Row counts differ: " + "; ".join(wrong))
        con.execute("COMMIT")
    except Exception:
        con.execute("ROLLBACK")
        raise
    return audit


def main() -> None:
    try:
        db = env(os.environ, "TARGET_DATABASE", DEFAULT_DATABASE)
        con = duckdb.connect("md:")
        con.execute(f"CREATE DATABASE IF NOT EXISTS {quote_ident(db)}")
        audit = run(con, os.environ)
    except Exception as exc:
        log.error("FAILED %s: %s", type(exc).__name__, exc)
        sys.exit(1)
    for a in audit:
        log.info("OK   %-18s %9d rows", a["table_name"], a["rows_loaded"])
    log.info("Summary: %d tables, %d rows into %s.bronze (run %s)",
             len(audit), sum(a["rows_loaded"] for a in audit), db, audit[0]["run_id"])


if __name__ == "__main__":
    main()
