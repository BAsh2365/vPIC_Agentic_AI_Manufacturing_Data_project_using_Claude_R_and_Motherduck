"""Create or update the finance CSV Flight by name, and optionally run it.

    python deploy_flight.py --name finance_csv_bronze --csv-base-url <url> [--run] [--dry-run]

Reads the MotherDuck token from MOTHERDUCK_TOKEN. Nothing secret is stored on the Flight.
"""
import argparse
import csv
import sys
import time
from pathlib import Path

import duckdb

HERE = Path(__file__).resolve().parent
COUNTS = HERE.parent.parent / "tests" / "expected" / "finance_row_counts.csv"
IMPORT_LINE = "from bronze_loader import"
POLL_SECONDS = 5
MAX_WAIT_SECONDS = 1800


def build_source() -> str:
    """A Flight is one file: the loader, then flight.py without its loader import."""
    loader = (HERE / "bronze_loader.py").read_text(encoding="utf-8")
    entry = (HERE / "flight.py").read_text(encoding="utf-8")
    entry = "\n".join(line for line in entry.splitlines() if not line.startswith(IMPORT_LINE))
    return f"{loader}\n\n{entry}\n"


def flight_config(csv_base_url: str) -> dict[str, str]:
    with COUNTS.open(newline="") as f:
        counts = ",".join(f"{r['table_name']}:{r['row_count']}" for r in csv.DictReader(f))
    return {
        "TARGET_DATABASE": "vPIC_finance_data_synthetic",
        "CSV_BASE_URL": csv_base_url,
        "TABLES": "",
        "EXPECTED_COUNTS": counts,
    }


def config_map(config: dict[str, str]) -> tuple[str, list]:
    """SQL and arguments for the config MAP. Keys and values are bound as two lists:
    DuckDB numbers the ? marks in MAP {?: ?, ?: ?} keys first, which scrambles the pairs."""
    return "MAP(?::VARCHAR[], ?::VARCHAR[])", [list(config), list(config.values())]


def deploy(con, name: str, config: dict[str, str]) -> str:
    """Create the Flight, or update the one with this name. Returns its id."""
    found = con.execute(
        'SELECT flight_id FROM MD_LIST_FLIGHTS(owner_only := true, "limit" := 1000) WHERE flight_name = ?',
        [name],
    ).fetchall()
    map_sql, map_args = config_map(config)
    body = [build_source(), (HERE / "requirements.txt").read_text(encoding="utf-8")]
    if found:
        flight_id = str(found[0][0])
        con.execute(
            "SELECT flight_id FROM MD_UPDATE_FLIGHT(flight_id := ?::UUID, source_code := ?, "
            f"requirements_txt := ?, config := {map_sql})", [flight_id, *body, *map_args],
        ).fetchall()
        print(f"Updated Flight {name} ({flight_id})")
        return flight_id
    flight_id = str(con.execute(
        "SELECT flight_id FROM MD_CREATE_FLIGHT(name := ?, source_code := ?, "
        f"requirements_txt := ?, config := {map_sql})", [name, *body, *map_args],
    ).fetchone()[0])
    print(f"Created Flight {name} ({flight_id})")
    return flight_id


def run_and_wait(con, flight_id: str) -> str:
    """Start a run, wait for it to end, print its logs, return its final status."""
    run_id, number = con.execute(
        "SELECT run_id, run_number FROM MD_RUN_FLIGHT(flight_id := ?::UUID)", [flight_id]
    ).fetchone()
    print(f"Run {number} started (run id {run_id})")
    deadline = time.monotonic() + MAX_WAIT_SECONDS
    status = "PENDING"
    while status in ("PENDING", "RUNNING"):
        if time.monotonic() > deadline:
            raise RuntimeError(f"run {number} still {status} after {MAX_WAIT_SECONDS} s")
        time.sleep(POLL_SECONDS)
        status = con.execute(
            "SELECT status FROM MD_GET_FLIGHT_RUN(flight_id := ?::UUID, run_number := ?::UBIGINT)",
            [flight_id, number],
        ).fetchone()[0].removeprefix("RUN_STATUS_")
    logs = con.execute(
        "SELECT COLUMNS(*)::VARCHAR FROM MD_GET_FLIGHT_LOGS(flight_id := ?::UUID, run_number := ?::UBIGINT, "
        "\"order\" := 'asc', \"limit\" := 400)", [flight_id, number],
    )
    for row in logs.fetchall():
        print("  ", *row)
    print(f"Run {number} ended: {status}")
    return status


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--name", default="finance_csv_bronze")
    ap.add_argument("--csv-base-url", required=True)
    ap.add_argument("--run", action="store_true", help="run the Flight and wait for it")
    ap.add_argument("--dry-run", action="store_true", help="show what would be sent, change nothing")
    args = ap.parse_args()
    config = flight_config(args.csv_base_url)
    if args.dry_run:
        print(f"{args.name}: {len(build_source().encode())} bytes of source")
        for key, value in config.items():
            print(f"  {key} = {value!r}")
        return
    con = duckdb.connect("md:")
    flight_id = deploy(con, args.name, config)
    if args.run and run_and_wait(con, flight_id) != "SUCCEEDED":
        sys.exit(1)


if __name__ == "__main__":
    main()
