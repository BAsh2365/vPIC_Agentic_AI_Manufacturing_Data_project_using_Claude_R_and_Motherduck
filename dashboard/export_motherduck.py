"""Copy what the dashboard needs from MotherDuck into dashboard/data/*.parquet.

    python dashboard/export_motherduck.py

Runs each query in dashboard/sql (gold tables and the vPIC mirror) and copies gold.receipts.
Needed on Windows, where DuckDB for R has no MotherDuck extension. Reads the token from MOTHERDUCK_TOKEN.
Run again after gold/build_gold.py or a new vPIC mirror, then knit the dashboard.
"""
import os
from pathlib import Path

import duckdb

HERE = Path(__file__).resolve().parent
OUT = HERE / "data"


def main() -> None:
    if not os.environ.get("MOTHERDUCK_TOKEN"):
        raise SystemExit("Set MOTHERDUCK_TOKEN first")
    os.environ["motherduck_token"] = os.environ["MOTHERDUCK_TOKEN"]
    con = duckdb.connect("md:")
    OUT.mkdir(exist_ok=True)
    queries = {path.stem: path.read_text(encoding="utf-8") for path in sorted((HERE / "sql").glob("*.sql"))}
    queries["receipts"] = 'SELECT * FROM "vPIC_finance_data_synthetic".gold.receipts'
    for name, sql in queries.items():
        path = OUT / f"{name}.parquet"
        con.execute(f"COPY ({sql}) TO '{path.as_posix()}' (FORMAT parquet, COMPRESSION zstd)")
        rows = duckdb.sql(f"SELECT count(*) FROM '{path.as_posix()}'").fetchone()[0]
        print(f"{name:18s} {rows:>9,} rows  {path.stat().st_size / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
