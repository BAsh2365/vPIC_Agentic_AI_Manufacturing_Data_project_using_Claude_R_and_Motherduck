"""Collect real part-failure reports from NHTSA's public API (no key needed).

Writes data/nhtsa_complaints.parquet (one row per complaint and part) and
data/nhtsa_recalls.parquet (one row per recall campaign and vehicle).
VINs and the owners' written descriptions are never saved.
Run: python fetch_nhtsa.py   (answers are cached, so it can be stopped and restarted.
To get new complaints, delete the nhtsa_cache folder first)
"""
import json, os, sys, tempfile, time, urllib.error, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from pathlib import Path
import duckdb

MAKES = ("FORD CHEVROLET GMC RAM DODGE JEEP CHRYSLER CADILLAC BUICK TOYOTA LEXUS HONDA ACURA NISSAN SUBARU MAZDA "
         "HYUNDAI KIA VOLKSWAGEN AUDI BMW MERCEDES-BENZ VOLVO TESLA").split()
YEARS = range(2012, 2023)
WORKERS = 5
OUT = Path(__file__).parent / "data"
CACHE = Path(sys.argv[1] if len(sys.argv) > 1 else tempfile.gettempdir()) / "nhtsa_cache"


def get(path, **params):
    url = f"https://api.nhtsa.gov/{path}?{urllib.parse.urlencode(params)}"
    for wait in (2, 5, 15, 30, None):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "python"}), timeout=60) as r:
                body = json.load(r)
            return body.get("results") or body.get("Results") or []
        except urllib.error.HTTPError as e:
            if e.code in (400, 404):      # NHTSA answers this way when a vehicle has no records
                return []
            if wait is None:
                raise
        except (OSError, ValueError):
            if wait is None:
                raise
        time.sleep(wait)


def iso(text, order):
    try:
        return datetime.strptime(text, order).date().isoformat()
    except (TypeError, ValueError):
        return None


def models(job):
    make, year = job
    rows = get("products/vehicle/models", modelYear=year, make=make, issueType="c")
    return [(make, m, year) for m in sorted({r["model"] for r in rows})]


def vehicle(job):
    make, model, year = job
    file = CACHE / (urllib.parse.quote(f"{make}_{model}_{year}", safe="") + ".json")
    if file.exists():
        return json.loads(file.read_text())
    key = dict(make=make, model=model, modelYear=year)
    complaints = [[make, model, year, c["odiNumber"], iso(c["dateComplaintFiled"], "%m/%d/%Y"), c["components"],
                   bool(c["crash"]), bool(c["fire"])] for c in get("complaints/complaintsByVehicle", **key)]
    recalls = [[make, model, year, r["NHTSACampaignNumber"], iso(r["ReportReceivedDate"], "%d/%m/%Y"), r["Component"]]
               for r in get("recalls/recallsByVehicle", **key)]
    part = file.with_suffix(".tmp")       # so that stopping halfway never leaves a broken file in the cache
    part.write_text(json.dumps([complaints, recalls]))
    part.replace(file)
    return complaints, recalls


def main():
    CACHE.mkdir(parents=True, exist_ok=True); OUT.mkdir(exist_ok=True)
    with ThreadPoolExecutor(WORKERS) as pool:
        jobs = [v for group in pool.map(models, [(m, y) for m in MAKES for y in YEARS]) for v in group]
        print(len(jobs), "vehicles", flush=True)
        complaints, recalls = [], []
        for i, (c, r) in enumerate(pool.map(vehicle, jobs), 1):
            complaints += c; recalls += r
            if i % 200 == 0:
                print(i, len(complaints), len(recalls), flush=True)
    db = duckdb.connect()
    for name, cols, rows in (
        ("nhtsa_complaints", "make text, model text, model_year int, odi_number bigint, filed date, components text, crash boolean, fire boolean", complaints),
        ("nhtsa_recalls", "make text, model text, model_year int, campaign text, received date, component text", recalls)):
        tmp = CACHE / f"_{name}.jsonl"
        names = [c.split()[0] for c in cols.split(", ")]
        tmp.write_text("\n".join(json.dumps(dict(zip(names, r))) for r in rows), encoding="utf-8")
        spec = ", ".join(f"'{c.split()[0]}': '{c.split()[1]}'" for c in cols.split(", "))
        db.sql(f"copy (select distinct * from read_json('{tmp.as_posix()}', format='newline_delimited', columns={{{spec}}}) order by all) "
               f"to '{(OUT / (name + '.parquet')).as_posix()}' (format parquet, compression zstd)")
        print(name, len(rows), flush=True)


if __name__ == "__main__":
    main()
