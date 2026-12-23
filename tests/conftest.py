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
