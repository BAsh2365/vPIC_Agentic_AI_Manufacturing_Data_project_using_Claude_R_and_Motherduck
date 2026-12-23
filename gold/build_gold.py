"""Build the gold schema in vPIC_finance_data_synthetic from silver.

    python gold/build_gold.py

Reads the MotherDuck token from MOTHERDUCK_TOKEN. The failure threshold, plant budget and
train/valid/test dates are in gold/sql/01_settings.sql; change them there and run this again.
"""
import os
import sys
from pathlib import Path

import duckdb

HERE = Path(__file__).resolve().parent
sys.path.append(str(HERE.parent / "silver"))
from build_silver import DB, build  # noqa: E402

SQL = HERE / "sql"


def main() -> None:
    if not os.environ.get("MOTHERDUCK_TOKEN"):
        raise SystemExit("Set MOTHERDUCK_TOKEN first")
    os.environ["motherduck_token"] = os.environ["MOTHERDUCK_TOKEN"]
    con = duckdb.connect("md:")
    build(con, SQL)
    for table, rows in con.execute(
        "SELECT table_name, estimated_size FROM duckdb_tables() WHERE database_name = ? AND schema_name = 'gold' ORDER BY 1", [DB]
    ).fetchall():
        print(f"{table:18s} {rows:>9,} rows")


if __name__ == "__main__":
    main()
