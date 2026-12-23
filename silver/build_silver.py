"""Build the silver schema in vPIC_finance_data_synthetic from bronze.

    python silver/build_silver.py

Reads the MotherDuck token from MOTHERDUCK_TOKEN. Runs silver/sql/*.sql in name order
inside one transaction, so a failure leaves the previous silver tables in place.
Bronze and vpic_mirror are only read.
"""
import os
from pathlib import Path

import duckdb

DB = "vPIC_finance_data_synthetic"
SQL = Path(__file__).resolve().parent / "sql"


def run_file(con, name: str, folder: Path = SQL) -> None:
    con.execute(f'USE "{DB}"')
    con.execute((folder / name).read_text(encoding="utf-8"))


def build(con, folder: Path = SQL) -> None:
    """Run every .sql file of a folder in one transaction."""
    con.execute("BEGIN")
    try:
        for path in sorted(folder.glob("*.sql")):
            try:
                run_file(con, path.name, folder)
            except duckdb.Error as exc:
                raise RuntimeError(f"{path.name}: {exc}") from exc
        con.execute("COMMIT")
    except Exception:
        con.execute("ROLLBACK")
        raise


def main() -> None:
    if not os.environ.get("MOTHERDUCK_TOKEN"):
        raise SystemExit("Set MOTHERDUCK_TOKEN first")
    os.environ["motherduck_token"] = os.environ["MOTHERDUCK_TOKEN"]
    con = duckdb.connect("md:")
    build(con)
    for table, rows in con.execute(
        "SELECT table_name, estimated_size FROM duckdb_tables() WHERE database_name = ? AND schema_name = 'silver' ORDER BY 1", [DB]
    ).fetchall():
        print(f"{table:18s} {rows:>9,} rows")
    print("Error log: {:,} logged, {:,} found, {:,} missed".format(
        *con.execute("SELECT sum(logged), sum(found), sum(missed) FROM silver.quality_score").fetchone()))


if __name__ == "__main__":
    main()
