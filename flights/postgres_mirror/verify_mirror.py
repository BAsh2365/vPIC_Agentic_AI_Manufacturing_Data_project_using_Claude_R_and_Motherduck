"""Check that every vPIC table reached MotherDuck with the expected row count.

Reads the MotherDuck token from MOTHERDUCK_TOKEN. Exits 1 and names each problem.
"""
import csv
import sys
from pathlib import Path

import duckdb

EXPECTED = Path(__file__).resolve().parents[2] / "tests" / "expected" / "vpic_row_counts.csv"


def compare(expected: dict[str, int], actual: dict[str, int]) -> list[str]:
    """One message per problem; an empty list means the mirror matches."""
    problems = []
    for table, n in expected.items():
        if table not in actual:
            problems.append(f"missing: {table}")
        elif actual[table] != n:
            problems.append(f"mismatch: {table} expected {n} got {actual[table]}")
    return problems + [f"unexpected: {t}" for t in actual if t not in expected]


def mirrored_counts(con) -> dict[str, int]:
    """Exact count(*) of every mirrored table, not the catalog's estimate."""
    tables = [r[0] for r in con.execute(
        "SELECT table_name FROM duckdb_tables() "
        "WHERE database_name = 'vpic_mirror' AND schema_name = 'vpic' ORDER BY table_name").fetchall()]
    counts = {}
    for table in tables:
        ident = '"' + table.replace('"', '""') + '"'
        counts[table] = con.execute(f"SELECT count(*) FROM vpic_mirror.vpic.{ident}").fetchone()[0]
    return counts


def tracked_tables(con, log: str = "vpic_mirror.main.flight_tracker") -> int:
    """How many tables the latest run logged. The log keeps every past run, so older rows must not count."""
    return con.execute(f"SELECT count(DISTINCT source_table) FROM {log} "
                       f"WHERE run_id = (SELECT arg_max(run_id, finished_at) FROM {log})").fetchone()[0]


def main() -> None:
    with EXPECTED.open(newline="") as f:
        expected = {r["table_name"]: int(r["row_count"]) for r in csv.DictReader(f)}
    con = duckdb.connect("md:")
    if not con.execute("SELECT count(*) FROM MD_ALL_DATABASES() WHERE alias = 'vpic_mirror'").fetchone()[0]:
        sys.exit("database vpic_mirror does not exist: run run_mirror.ps1 first")
    problems = compare(expected, mirrored_counts(con))
    tracked = tracked_tables(con)
    if tracked < len(expected):
        problems.append(f"the latest run logged {tracked} tables, expected {len(expected)}")
    if problems:
        print("\n".join(problems))
        sys.exit(1)
    print(f"{len(expected)} tables match")


if __name__ == "__main__":
    main()
