"""Replay the seeded generator and record the true value behind every damaged cell."""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import generate_finance as gen  # noqa: E402


def replay(out: Path) -> dict[tuple[str, str, str], str]:
    """Write the CSVs to `out`; return {(table, row_id, column): true value} for damaged cells."""
    truth = {}

    class Recorder(gen.Mess):
        def typo(self, text):
            self.before_typo = text
            return super().typo(text)

        def note(self, table, row_id, column, issue, value):
            if issue == "typo":
                truth[table, row_id, column] = self.before_typo
            super().note(table, row_id, column, issue, value)

        def date(self, table, row_id, column, d, rate=0.04):
            v = super().date(table, row_id, column, d, rate)
            if v != d.isoformat():
                truth[table, row_id, column] = d.isoformat()
            return v

        def money(self, table, row_id, column, x, rate=0.03):
            v = super().money(table, row_id, column, x, rate)
            if v != f"{x:.2f}":
                truth[table, row_id, column] = f"{x:.2f}"
            return v

        def id_text(self, table, row_id, column, v, valid, rate=0.02):
            out = super().id_text(table, row_id, column, v, valid, rate)
            if out != str(v):
                truth[table, row_id, column] = str(v)
            return out

    original, argv = gen.Mess, sys.argv
    gen.Mess, sys.argv = Recorder, ["generate_finance.py", "--ids", str(ROOT / "scripts" / "vpic_ids.json"), "--out", str(out)]
    try:
        gen.main()
    finally:
        gen.Mess, sys.argv = original, argv
    return truth


def vpic_rows() -> dict[str, list[tuple]]:
    """The part of vPIC the finance data refers to: manufacturer, make, model and country."""
    ids = json.loads((ROOT / "scripts" / "vpic_ids.json").read_text())
    makes = [k for m in ids["manufacturers"] for k in m["makes"]]
    countries = {cid: name for cid, (name, _) in gen.SUPPLIER_COUNTRIES.items()}
    for m in ids["manufacturers"]:
        if m["country_id"]:
            countries.setdefault(m["country_id"], f"COUNTRY {m['country_id']}")
    return {
        "manufacturer": [(m["id"], m["name"]) for m in ids["manufacturers"]],
        "make": sorted({(k["id"], k["name"]) for k in makes}),
        "model": sorted({(x["id"], x["name"]) for k in makes for x in k["models"]}),
        "country": sorted(countries.items()),
    }
