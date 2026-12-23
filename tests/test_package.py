import csv
import gzip
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
EXPECTED = ROOT / "tests/expected/finance_row_counts.csv"


def test_every_expected_finance_file_exists_and_matches_its_count():
    expected = {r["table_name"]: int(r["row_count"]) for r in csv.DictReader(EXPECTED.open())}
    assert len(expected) == 9
    for table, n in expected.items():
        path = ROOT / "data/finance_csv" / f"{table}.csv.gz"
        with gzip.open(path, "rt", newline="", encoding="utf-8") as f:
            assert sum(1 for _ in csv.reader(f)) - 1 == n, table


def test_vpic_expected_list_has_97_tables():
    rows = list(csv.DictReader((ROOT / "tests/expected/vpic_row_counts.csv").open()))
    assert len(rows) == 97
    assert sum(int(r["row_count"]) for r in rows) == 10_997_188
