"""Copy the gold tables the dashboard needs from MotherDuck into dashboard/data/*.parquet.

    python dashboard/export_gold.py

Needed on Windows, where DuckDB for R has no MotherDuck extension. Reads the token from MOTHERDUCK_TOKEN.
Run again after gold/build_gold.py, then knit the dashboard.
"""
import os
from pathlib import Path

import duckdb

DB = "vPIC_finance_data_synthetic"
TABLES = ["plant_budget", "receipts"]   # receipts only shows why the purchasing data was replaced
OUT = Path(__file__).resolve().parent / "data"


def main() -> None:
    if not os.environ.get("MOTHERDUCK_TOKEN"):
        raise SystemExit("Set MOTHERDUCK_TOKEN first")
    os.environ["motherduck_token"] = os.environ["MOTHERDUCK_TOKEN"]
    con = duckdb.connect("md:")
    OUT.mkdir(exist_ok=True)
    for table in TABLES:
        path = OUT / f"{table}.parquet"
        con.execute(f"COPY (FROM \"{DB}\".gold.{table}) TO '{path.as_posix()}' (FORMAT parquet, COMPRESSION zstd)")
        rows = duckdb.sql(f"SELECT count(*) FROM '{path.as_posix()}'").fetchone()[0]
        print(f"{table:14s} {rows:>9,} rows  {path.stat().st_size / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
