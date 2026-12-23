import gzip
import sys
from pathlib import Path

import duckdb
import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "flights" / "finance_csv_bronze"))
# Appended, not inserted: this folder has a flight.py of its own.
sys.path.append(str(ROOT / "flights" / "postgres_mirror"))
sys.path.append(str(ROOT / "silver"))
sys.path.append(str(ROOT / "gold"))

DB = "vPIC_finance_data_synthetic"

SUPPLIERS = (
    "supplier_id,supplier_name,country_id\r\n"
    "SUP-00001,Apex Metals GmbH,2\r\n"
    'SUP-00002,"Titan Parts Co., Ltd.",8\r\n'
    "SUP-00003,  Nova Rubber Inc. ,\r\n"
)
PURCHASE_ORDERS = (
    "po_number,manufacturer_id,amount,order_date,buyer_email\r\n"
    'PO-1, 984 ,"$1,234.50",2025-02-30,\r\n'
    "PO-2,985,10.00,2025-03-01,buyer01@example-oem.test\r\n"
)


@pytest.fixture
def con():
    c = duckdb.connect()
    c.execute(f"ATTACH ':memory:' AS \"{DB}\"")
    yield c
    c.close()


@pytest.fixture
def csv_dir(tmp_path):
    for name, text in (("suppliers", SUPPLIERS), ("purchase_orders", PURCHASE_ORDERS)):
        with gzip.open(tmp_path / f"{name}.csv.gz", "wb") as f:
            f.write(text.encode("utf-8"))
    return tmp_path


@pytest.fixture(scope="session")
def db():
    """Bronze and silver built locally from the real CSVs."""
    from bronze_loader import FINANCE_TABLES, load_bronze
    from build_silver import build
    from truth import vpic_rows

    c = duckdb.connect()
    c.execute(f"ATTACH ':memory:' AS \"{DB}\"")
    c.execute("ATTACH ':memory:' AS vpic_mirror")
    c.execute("CREATE SCHEMA vpic_mirror.vpic")
    for table, rows in vpic_rows().items():
        c.execute(f"CREATE TABLE vpic_mirror.vpic.{table} (id INTEGER, name VARCHAR)")
        c.execute(f"INSERT INTO vpic_mirror.vpic.{table} SELECT unnest(?), unnest(?)", [[r[0] for r in rows], [r[1] for r in rows]])
    load_bronze(c, DB, str(ROOT / "data" / "finance_csv"), list(FINANCE_TABLES), "test")
    build(c)
    yield c
    c.close()
