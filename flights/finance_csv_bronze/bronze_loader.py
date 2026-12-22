"""Copy the finance CSVs into bronze tables, every column as text.

Bronze keeps what the reader gives: no cleaning, no dedup. DuckDB reads an empty
CSV field as NULL, so an empty string in a file is NULL in bronze.
"""
from typing import Sequence

FINANCE_TABLES: tuple[str, ...] = (
    "suppliers",
    "cost_centers",
    "purchase_orders",
    "po_lines",
    "goods_receipts",
    "invoices",
    "payments",
    "gl_entries",
    "data_quality_log",
)


def quote_ident(ident: str) -> str:
    return '"' + ident.replace('"', '""') + '"'


def csv_url(base: str, table: str) -> str:
    return base.rstrip("/") + f"/{table}.csv.gz"


def _read_csv(url: str) -> str:
    """read_csv() takes no bound parameters here, so the URL is escaped instead."""
    literal = "'" + url.replace("'", "''") + "'"
    return (f"read_csv({literal}, all_varchar = true, header = true, "
            "delim = ',', quote = '\"', escape = '\"')")


def check_sources(con, base: str, tables: Sequence[str]) -> None:
    """Read one row from every source, so a bad URL stops the run before any write."""
    for table in tables:
        url = csv_url(base, table)
        try:
            con.execute(f"SELECT * FROM {_read_csv(url)} LIMIT 1").fetchall()
        except Exception as exc:
            raise RuntimeError(f"cannot read {url}: {exc}") from exc


def load_bronze(con, db: str, base: str, tables: Sequence[str], run_id: str) -> list[dict]:
    """Replace each bronze table from its CSV and append one audit row per table."""
    check_sources(con, base, tables)
    schema = f"{quote_ident(db)}.bronze"
    con.execute(f"CREATE SCHEMA IF NOT EXISTS {schema}")
    con.execute(
        f"CREATE TABLE IF NOT EXISTS {schema}._load_audit ("
        "run_id VARCHAR, table_name VARCHAR, source_file VARCHAR, "
        "rows_loaded BIGINT, loaded_at TIMESTAMP)"
    )
    audit = []
    for table in tables:
        url = csv_url(base, table)
        target = f"{schema}.{quote_ident(table)}"
        # UTC on purpose: now()::TIMESTAMP would be local time on a laptop.
        con.execute(
            f"CREATE OR REPLACE TABLE {target} AS "
            "SELECT *, ?::VARCHAR AS _source_file, "
            "(now() AT TIME ZONE 'UTC')::TIMESTAMP AS _loaded_at, ?::VARCHAR AS _run_id "
            f"FROM {_read_csv(url)}",
            [url, run_id],
        )
        rows, loaded_at = con.execute(f"SELECT count(*), max(_loaded_at) FROM {target}").fetchone()
        row = {"run_id": run_id, "table_name": table, "source_file": url,
               "rows_loaded": rows, "loaded_at": loaded_at}
        con.execute(f"INSERT INTO {schema}._load_audit VALUES (?, ?, ?, ?, ?)", list(row.values()))
        audit.append(row)
    return audit
