"""Checks scripts that talk to outside services, with the services faked. Nothing here goes online."""
import json
import shutil
import subprocess
import sys

import duckdb
import pytest
from conftest import ROOT

sys.path.insert(0, str(ROOT / "dashboard"))
import export_motherduck  # noqa: E402
import fetch_nhtsa  # noqa: E402

COMPLAINT = dict(odiNumber=1, dateComplaintFiled="03/09/2021", components="ENGINE", crash=False, fire=True)
RECALL = dict(NHTSACampaignNumber="21V001", ReportReceivedDate="03/09/2021", Component="ENGINE")


@pytest.fixture
def nhtsa(tmp_path, monkeypatch):
    calls = []

    def fake_get(path, **params):
        calls.append(path)
        return {"products/vehicle/models": [{"model": "A"}, {"model": "A"}],
                "complaints/complaintsByVehicle": [COMPLAINT, COMPLAINT],
                "recalls/recallsByVehicle": [RECALL]}[path]
    monkeypatch.setattr(fetch_nhtsa, "get", fake_get)
    monkeypatch.setattr(fetch_nhtsa, "CACHE", tmp_path / "cache")
    monkeypatch.setattr(fetch_nhtsa, "OUT", tmp_path / "out")
    monkeypatch.setattr(fetch_nhtsa, "MAKES", ["FORD"])
    monkeypatch.setattr(fetch_nhtsa, "YEARS", [2020])
    return calls


def test_nhtsa_download_reads_each_date_format_and_drops_copies(nhtsa, tmp_path):
    """NHTSA writes complaint dates month first and recall dates day first."""
    fetch_nhtsa.main()
    read = lambda name: duckdb.sql(f"FROM '{(tmp_path / 'out' / name).as_posix()}'").fetchall()
    complaints, recalls = read("nhtsa_complaints.parquet"), read("nhtsa_recalls.parquet")
    assert len(complaints) == 1 and str(complaints[0][4]) == "2021-03-09" and complaints[0][6:] == (False, True)
    assert len(recalls) == 1 and str(recalls[0][4]) == "2021-09-03"


def test_nhtsa_download_uses_its_cache(nhtsa):
    fetch_nhtsa.main()
    nhtsa.clear()
    fetch_nhtsa.main()
    assert nhtsa == ["products/vehicle/models"]


def test_bad_dates_become_blank():
    assert fetch_nhtsa.iso("99/99/2021", "%m/%d/%Y") is None and fetch_nhtsa.iso(None, "%m/%d/%Y") is None


def test_export_needs_a_token(monkeypatch):
    monkeypatch.delenv("MOTHERDUCK_TOKEN", raising=False)
    with pytest.raises(SystemExit, match="MOTHERDUCK_TOKEN"):
        export_motherduck.main()


def test_export_writes_one_file_per_query(monkeypatch, tmp_path):
    seen = []

    class FakeMotherDuck:
        def execute(self, sql):
            seen.append(sql)
            target = sql.split("TO '")[-1].split("'")[0]
            duckdb.sql(f"COPY (SELECT 1 AS x) TO '{target}' (FORMAT parquet)")
    monkeypatch.setenv("motherduck_token", "")  # the script sets this one, so let pytest restore it
    monkeypatch.setenv("MOTHERDUCK_TOKEN", "not-a-real-token")
    monkeypatch.setattr(export_motherduck.duckdb, "connect", lambda url: FakeMotherDuck())
    monkeypatch.setattr(export_motherduck, "OUT", tmp_path)
    export_motherduck.main()
    assert {p.stem for p in tmp_path.glob("*.parquet")} == {"part_reject_rates", "suppliers", "vpic_specs", "receipts"}
    assert not any("not-a-real-token" in s for s in seen)


@pytest.mark.parametrize("dive, own", [("finance_quality", "finance"), ("vpic_quality", "vpic"), ("silver_quality", "silver"),
                                       ("gold_layer", "gold")])
def test_built_dives_match_their_sources(dive, own):
    src = ROOT / "dives" / "src"
    read = lambda p: p.read_text(encoding="utf-8").replace("\r\n", "\n")
    parts = [read(src / "head.tsx"), read(src / f"{own}.tsx")]
    if own == "gold":
        if not shutil.which("node"):
            pytest.skip("Node.js is needed to rebuild the gold Dive")
        parts.append(subprocess.run(["node", "src/gold_sql.mjs"], cwd=ROOT / "dives", stdin=subprocess.DEVNULL, capture_output=True, check=True)
                     .stdout.decode("utf-8").replace("\r\n", "\n"))
    parts.append(read(src / "kit.tsx"))
    if own in ("finance", "vpic"):
        parts.append(read(src / "quality.tsx"))
    assert read(ROOT / "dives" / dive / "index.tsx") == "".join(parts)
    json.loads(read(ROOT / "dives" / dive / "dive.metadata.json"))


def test_every_python_file_compiles():
    files = subprocess.run(["git", "ls-files", "-co", "--exclude-standard", "*.py"], cwd=ROOT,
                           stdin=subprocess.DEVNULL, capture_output=True, text=True, check=True)
    for name in files.stdout.split():
        compile((ROOT / name).read_text(encoding="utf-8"), name, "exec")
