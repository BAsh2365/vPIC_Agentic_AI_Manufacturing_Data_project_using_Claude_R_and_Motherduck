"""Checks on the car factory simulation. They skip if Salabim is not installed.

Run: python -m pytest tests/test_simulation.py
"""
import math
import random
import statistics
import sys
from pathlib import Path

import pytest

sim = pytest.importorskip("salabim")
pytest.importorskip("greenlet")
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "simulation"))
import car_factory as cf  # noqa: E402

PERFECT = dict(defect_chance=0.0, breakdown_gap=1e9, lead_spread=0.0)


@pytest.fixture(scope="module")
def jidoka():
    return cf.Factory(seed=3).run(35)


@pytest.fixture(scope="module")
def no_jidoka():
    return cf.Factory(seed=3, jidoka=False).run(35)


def test_salabim_matches_queue_theory():
    """One server at 50% load: the average time in the system should be 1 / (1 - 0.5) = 2."""
    sim.yieldless(True)
    env = sim.Environment(trace=False)
    desk, r, times = sim.Resource(), random.Random(1), []

    class Customer(sim.Component):
        def process(self):
            t = env.now()
            self.request(desk)
            self.hold(r.expovariate(1))
            self.release()
            times.append(env.now() - t)

    class Door(sim.Component):
        def process(self):
            for _ in range(20000):
                self.hold(r.expovariate(0.5))
                Customer()
    Door()
    env.run()
    assert statistics.fmean(times) == pytest.approx(2, rel=0.06)


def test_perfect_plant_takes_only_the_work_time():
    """With no defects or breakdowns, the average is the middle of the article's ranges: 15 + 15 + 17.5 + 3.5."""
    m = cf.simulate((3, 10, 45, PERFECT))
    work = sum(m[f"{s}|work"] for s in cf.STAGES)
    assert work == pytest.approx(51, abs=0.6)
    assert sum(m[f"{s}|stops"] + m[f"{s}|parts"] for s in cf.STAGES) == pytest.approx(0, abs=1e-6)
    assert m["right_first_time"] == 100 and m["repair_hours_a_day"] == 0
    assert m["cars_a_day"] == pytest.approx(80, rel=0.02)


def test_stage_hours_stay_in_the_published_ranges(jidoka):
    for car in jidoka.finished:
        for s in cf.STAGES:
            low, high = cf.SETTINGS[cf.HOURS[s]][0]
            assert low <= car.hours[s] <= high


def test_build_time_adds_up(jidoka, no_jidoka):
    """Work, stops, missing parts, queues and repairs explain every hour of every car."""
    for f in (jidoka, no_jidoka):
        for car in f.finished:
            assert sum(map(sum, car.log.values())) + car.repair_wait == pytest.approx(car.end - car.start, abs=1e-6)


def test_no_car_or_part_is_lost(jidoka):
    f = jidoka
    numbers = [c.number for c in f.finished]
    assert len(set(numbers)) == len(numbers) and max(numbers) <= f.started
    assert all(c.log[s][0] > 0 for c in f.finished for s in cf.STAGES)  # nobody skipped a stage
    for s in f.stock.values():
        assert 0 <= s.on_hand() <= s.target
        if s.tier == 1:  # every finished car used one set, and nothing appeared from nowhere
            used = s.target + s.received - s.on_hand()
            assert len(f.finished) <= used <= f.started


def test_jidoka_that_notices_nothing_changes_nothing(no_jidoka):
    blind = cf.Factory(seed=3, found_at_source=0.0).run(35)
    assert [c.end for c in blind.finished] == [c.end for c in no_jidoka.finished]


def test_jidoka_catches_defects_early(jidoka, no_jidoka):
    assert jidoka.count["defects"] == pytest.approx(no_jidoka.count["defects"], rel=0.02)  # same luck in both
    assert len(jidoka.repairs) < 0.25 * len(no_jidoka.repairs)
    assert sum(s.andon_stops for s in no_jidoka.stages.values()) == 0


def test_same_seed_gives_same_result(jidoka):
    again = cf.Factory(seed=3).run(35)
    assert [c.end for c in again.finished] == [c.end for c in jidoka.finished]


def test_shutdown_costs_output_and_spare_stock_helps():
    def shipped(**k):
        return len(cf.Factory(seed=3, outage_start=12, outage_days=8, **k).run(35).finished)
    thin, thick = shipped(spare_days=0.5), shipped(spare_days=4.0)
    assert thin < thick


def test_fixed_plan_has_no_chance_in_it():
    """With chance switched off, every car takes the same time and the seed doesn't matter."""
    a, b = (cf.Factory(seed=s, **cf.FIXED_PLAN).run(20) for s in (1, 2))
    times = [c.end - c.start for c in a.finished]
    assert times == pytest.approx([51.0] * len(times))
    assert [c.end for c in a.finished] == [c.end for c in b.finished]


def test_part_counts_and_unknown_settings():
    assert {p: cf.sets_per_car(p) for p in cf.PRODUCTS} == {
        "Metals": 8, "Plastics": 5, "Rubber": 3, "Sensors": 3, "Wiring": 2, "Small parts": 3,
        "Engines": 1, "Transmissions": 1, "Electronics": 1, "Safety systems": 1}
    with pytest.raises(ValueError):
        cf.defaults(typo=1)
    assert all(math.isfinite(v) for v in cf.defaults().values() if isinstance(v, float))
