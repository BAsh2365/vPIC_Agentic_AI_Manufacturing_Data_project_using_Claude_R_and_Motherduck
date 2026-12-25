"""Car factory simulation: suppliers (Tier 3 -> 2 -> 1) -> body -> paint -> assembly -> final test.

Double-click Run_Car_Factory.bat, or run:
    python car_factory.py                 menu
    python car_factory.py watch           live animation (also: watch nojidoka, watch outage)
    python car_factory.py analyse         run every experiment and rebuild results/report.html
Needs: pip install -r requirements.txt

It is a discrete-event simulation in Salabim. Time is in working hours (16 a day).
ALL OUTPUT IS SIMULATED. No real plant or supplier data is used. SETTINGS says where each number comes from.
"""
import inspect
import math
import random
import statistics
import sys
import types
from pathlib import Path

import salabim as sim

# Salabim looks up the arguments of the same few functions again for every car. Remembering the answer halves the run time.
_signatures = {}


def _signature(function, **kw):
    key = getattr(function, "__func__", None)  # one entry per method, shared by all cars
    if key is None or kw:
        return inspect.signature(function, **kw)
    if key not in _signatures:
        _signatures[key] = inspect.signature(function)
    return _signatures[key]


_engine = sys.modules[sim.Component.__module__]
_engine.inspect = types.SimpleNamespace(**{**vars(inspect), "signature": _signature})

HERE = Path(__file__).resolve().parent
OUT = HERE / "results"
DAY = 16.0  # working hours in a day: two 8-hour shifts

IGOR = "igorweb.org"
BOISE = "Boise State"
TOYOTA = "Toyota"
EPA = "US EPA"
GUESS = "Assumption"

# name: (value, meaning, where it comes from)
SETTINGS = {
    "body_hours": ((10, 20), "Stamping and body shop, hours per car", IGOR),
    "paint_hours": ((10, 20), "Painting, hours per car", IGOR),
    "assembly_hours": ((15, 20), "Final assembly, hours per car", IGOR),
    "test_hours": ((2, 5), "Quality control and testing, hours per car", IGOR),
    "minutes_per_order": (12, "Minutes between car orders (12 gives 80 cars a day, a small plant)", GUESS),
    "pace": (0.88, "Time a stage needs before it can start the next car, as a share of the time between orders", GUESS),
    "test_pace": (0.70, "The same for the final test, which needs room to test repaired cars twice", GUESS),
    "defect_chance": (0.05, "Chance that body, paint or assembly each adds a defect to a car", GUESS),
    "found_at_source": (0.90, "Jidoka: share of defects noticed at the stage that made them", TOYOTA + " (idea), assumption (number)"),
    "stop_minutes": (10, "Jidoka: average line stop to fix a defect on the spot, minutes", GUESS),
    "found_at_test": (0.90, "Share of remaining defects found at the final test", GUESS),
    "repair_hours": (4, "Average repair after the final test, hours", GUESS),
    "repair_bays": (6, "Cars that can be repaired at once", GUESS),
    "breakdown_gap": (16, "Average working hours between breakdowns, per stage", GUESS),
    "breakdown_minutes": (30, "Average length of a breakdown, minutes", GUESS),
    "fives_cut": (0.30, "5S: share of breakdowns avoided", EPA + " (idea), assumption (number)"),
    "spare_days": (1.0, "Spare stock kept of every part, in days", TOYOTA + " (idea: the minimum needed), assumption (number)"),
    "batch": (20, "Car sets in one supplier order", GUESS),
    "supplier_load": (0.80, "Share of each supplier's time that is busy", GUESS),
    "lead_spread": (0.20, "Supplier lead times vary by up to this share, up or down", GUESS),
}

# product: (tier, lead time in days, what it is made from)
# Tier roles follow Boise State. Which part goes into which, and every lead time not marked, is an assumption.
PRODUCTS = {
    "Metals": (3, 3, ()),
    "Plastics": (3, 3, ()),
    "Rubber": (3, 3, ()),
    "Sensors": (2, 2, ("Metals", "Plastics")),
    "Wiring": (2, 2, ("Metals", "Plastics")),
    "Small parts": (2, 2, ("Metals", "Rubber")),
    "Engines": (1, 5, ("Sensors", "Small parts")),         # igorweb.org: several days to weeks
    "Transmissions": (1, 5, ("Sensors", "Small parts")),   # igorweb.org: several days to weeks
    "Electronics": (1, 7, ("Sensors", "Wiring")),          # igorweb.org: days to weeks
    "Safety systems": (1, 3, ("Small parts", "Wiring")),
}
STAGES = ("Body", "Paint", "Assembly", "Final test")
HOURS = dict(zip(STAGES, ("body_hours", "paint_hours", "assembly_hours", "test_hours")))


def defaults(**changes):
    p = {k: v[0] for k, v in SETTINGS.items()}
    p.update(jidoka=True, fives=False, outage_days=0.0, outage_start=25.0, outage_product="Plastics")
    unknown = set(changes) - set(p)
    if unknown:
        raise ValueError(f"Unknown setting: {unknown}")
    p.update(changes)
    return p


# The same plant with chance switched off: every stage takes its middle time, and nothing breaks, varies or goes wrong
FIXED_PLAN = {**{k: (statistics.fmean(SETTINGS[k][0]),) * 2 for k in HOURS.values()},
              "defect_chance": 0.0, "breakdown_gap": 1e12, "lead_spread": 0.0}


def sets_per_car(product):
    """How many sets of a product one car needs, counting every part it goes into."""
    if PRODUCTS[product][0] == 1:
        return 1
    return sum(sets_per_car(q) for q, (_, _, needs) in PRODUCTS.items() if product in needs)


def stream(seed, name):
    """A separate random stream per purpose, so two scenarios face the same luck."""
    return random.Random(f"{seed}-{name}")


# --------------------------------------------------------------------------------- the model

class Stage:
    """A moving line. Cars enter one at a time; a stop holds up every car on it."""

    def __init__(self, f, name):
        self.f, self.name = f, name
        self.gate = sim.Resource(name, monitor=False)
        self.cycle = f.p["test_pace" if name == "Final test" else "pace"] * f.p["minutes_per_order"] / 60
        self.until = self.total = 0.0      # end of the current stop, and all stop time so far
        self.no_parts = False
        self.andon_stops = 0
        self.andon_until = 0.0
        self.waiting = 0

    def stop(self, hours, andon=False):
        now = self.f.env.now()
        end = max(self.until, now + hours)
        self.total += end - max(self.until, now)
        self.until = end
        if andon:
            self.andon_stops += 1
            self.andon_until = max(self.andon_until, now + hours)

    def lost(self):
        return self.total - max(0.0, self.until - self.f.env.now())

    def line_time(self):
        """A clock that pauses while the line is stopped."""
        return self.f.env.now() - self.lost()


class Breakdowns(sim.Component):
    def setup(self, f, stage):
        self.f, self.stage, self.rng = f, stage, stream(f.seed, "breakdown" + stage.name)

    def process(self):
        p = self.f.p
        while True:
            self.hold(self.rng.expovariate(1 / p["breakdown_gap"]))
            hours = self.rng.expovariate(60 / p["breakdown_minutes"])
            avoided = self.rng.random() < p["fives_cut"]
            if not (p["fives"] and avoided):
                self.stage.stop(hours)


class Stock:
    """A store of finished parts. Taking a batch sends an order to refill it (Just-in-Time)."""

    def __init__(self, f, name):
        self.f, self.name = f, name
        self.tier, self.lead, self.needs = PRODUCTS[name]
        self.daily = DAY * 60 / f.p["minutes_per_order"] * sets_per_car(name)
        batch = f.p["batch"]
        self.target = batch * math.ceil((self.lead + f.p["spare_days"]) * self.daily / batch)
        self.shelf = sim.Resource(name, capacity=self.target, anonymous=True, monitor=False)
        self.machine = sim.Resource(name + " maker", monitor=False)
        self.make_hours = f.p["supplier_load"] * batch * DAY / self.daily
        self.rng = stream(f.seed, name)
        self.taken = 0
        self.received = 0

    def on_hand(self):
        return self.shelf.available_quantity()

    def picked(self, n):
        self.taken += n
        while self.taken >= self.f.p["batch"]:
            self.taken -= self.f.p["batch"]
            Order(f=self.f, stock=self)


class Order(sim.Component):
    def setup(self, f, stock):
        self.f, self.stock = f, stock

    def process(self):
        f, s, n = self.f, self.stock, self.f.p["batch"]
        spread = s.rng.uniform(1 - f.p["lead_spread"], 1 + f.p["lead_spread"])
        if s.needs:
            self.request(*[(f.stock[m].shelf, n) for m in s.needs])
            for m in s.needs:
                f.stock[m].picked(n)
        self.request(s.machine)
        while f.shut(s.name):
            self.hold(till=f.outage_end)
        self.hold(s.make_hours)
        self.release(s.machine)
        self.hold(max(0.0, s.lead * DAY * spread - s.make_hours))
        s.shelf.release(n)
        s.received += n


class Car(sim.Component):
    def setup(self, f, number):
        self.f, self.number = f, number
        r = stream(f.seed, f"car{number}")
        self.hours = {s: r.uniform(*f.p[HOURS[s]]) for s in STAGES}
        self.luck = {s: (r.random(), r.random(), r.expovariate(1)) for s in STAGES}
        self.repair_draw = r.expovariate(1)
        self.rng = r
        self.defects = 0
        self.log = {s: [0.0, 0.0, 0.0, 0.0] for s in STAGES}  # work, line stops, waiting for parts, queue
        self.repair_wait = 0.0
        self.repaired = False
        self.stage = None
        self.start = f.env.now()

    def work(self, stage, hours):
        end = stage.line_time() + hours
        while True:
            left = end - stage.line_time()
            if left <= 1e-9:
                return
            self.hold(left + max(0.0, stage.until - self.f.env.now()))

    def visit(self, stage, hours):
        """Queue, take parts if needed, then ride the line."""
        f, env, log = self.f, self.f.env, self.log[stage.name]
        t = env.now()
        stage.waiting += 1
        self.request(stage.gate)
        stage.waiting -= 1
        log[3] += env.now() - t
        if stage.name == "Assembly":
            t = env.now()
            tier1 = [s for s in f.stock.values() if s.tier == 1]
            stage.no_parts = any(s.on_hand() < 1 for s in tier1)
            self.request(*[(s.shelf, 1) for s in tier1])  # one missing part and no car is built
            stage.no_parts = False
            for s in tier1:
                s.picked(1)
            log[2] += env.now() - t
        t = env.now()
        self.line_start, self.line_hours, self.stage = stage.line_time(), hours, stage
        cycle = min(hours, stage.cycle)
        self.work(stage, cycle)
        self.release(stage.gate)
        self.work(stage, hours - cycle)
        log[0] += hours
        log[1] += env.now() - t - hours
        self.stage = None

    def process(self):
        f, p, env = self.f, self.f.p, self.f.env
        for name in STAGES[:3]:
            stage = f.stages[name]
            self.visit(stage, self.hours[name])
            made, seen, size = self.luck[name]
            if made < p["defect_chance"]:
                f.count["defects"] += 1
                self.defects += 1
                if p["jidoka"] and seen < p["found_at_source"]:
                    stage.stop(size * p["stop_minutes"] / 60, andon=True)
                    self.defects -= 1
        self.visit(f.stages["Final test"], self.hours["Final test"])
        while self.defects and self.rng.random() < p["found_at_test"]:
            t = env.now()
            self.repaired = True
            f.in_repair += 1
            self.request(f.bays)
            hours = self.repair_draw * p["repair_hours"]
            self.hold(hours)
            self.release(f.bays)
            f.in_repair -= 1
            f.repairs.append((t, hours))
            self.defects = 0
            self.repair_wait += env.now() - t
            self.visit(f.stages["Final test"], self.rng.uniform(*p["test_hours"]))
        f.finished.append(self)
        self.end = env.now()


class Orders(sim.Component):
    def setup(self, f):
        self.f = f

    def process(self):
        while True:
            self.f.started += 1
            car = Car(f=self.f, number=self.f.started)
            if self.f.on_new_car:
                self.f.on_new_car(car)
            self.hold(self.f.p["minutes_per_order"] / 60)


class Factory:
    def __init__(self, seed=1, on_new_car=None, **changes):
        self.p, self.seed, self.on_new_car = defaults(**changes), seed, on_new_car
        sim.yieldless(True)
        self.env = sim.Environment(trace=False, random_seed=seed, time_unit="hours")
        self.outage_start = self.p["outage_start"] * DAY
        self.outage_end = self.outage_start + self.p["outage_days"] * DAY
        self.stages = {s: Stage(self, s) for s in STAGES}
        self.stock = {name: Stock(self, name) for name in PRODUCTS}
        self.bays = sim.Resource("Repair bays", capacity=self.p["repair_bays"], monitor=False)
        self.finished, self.repairs = [], []
        self.count = {"defects": 0}
        self.started = self.in_repair = 0
        for s in self.stages.values():
            Breakdowns(f=self, stage=s)
        Orders(f=self)

    def shut(self, product):
        return product == self.p["outage_product"] and self.outage_start <= self.env.now() < self.outage_end

    def run(self, days):
        self.env.run(till=days * DAY)
        return self


def measure(f, warm, days):
    """Results for the days after the warm-up."""
    a, b = warm * DAY, days * DAY
    shipped = [c for c in f.finished if c.end >= a]
    # Build time: only cars that started late enough, and early enough to have had time to finish
    timed = [c for c in f.finished if a <= c.start <= b - 8 * DAY]
    twentieths = statistics.quantiles((c.end - c.start for c in timed), n=20)
    out = {
        "build_hours": statistics.fmean(c.end - c.start for c in timed),
        "build_low": twentieths[0],    # nine in ten cars fall between these two
        "build_high": twentieths[-1],
        "cars_a_day": len(shipped) / (days - warm),
        "right_first_time": 100 * sum(not c.repaired and not c.defects for c in shipped) / len(shipped),
        "faulty_per_1000": 1000 * sum(c.defects > 0 for c in shipped) / len(shipped),
        "repair_hours_a_day": sum(h for t, h in f.repairs if t >= a) / (days - warm),
        "cars_in_plant": f.started - len(f.finished),
        "repair_wait": statistics.fmean(c.repair_wait for c in timed),
    }
    for s in STAGES:
        for i, k in enumerate(("work", "stops", "parts", "queue")):
            out[f"{s}|{k}"] = statistics.fmean(c.log[s][i] for c in timed)
    return out


def simulate(job):
    """One run, in its own process."""
    seed, warm, days, changes = job
    f = Factory(seed=seed, **changes).run(days)
    m = measure(f, warm, days)
    shipped = [0] * (int(days) + 1)
    for c in f.finished:
        shipped[min(int(c.end // DAY) + 1, int(days))] += 1
    total = 0
    m["shipped_by_day"] = [total := total + n for n in shipped]
    return m


# --------------------------------------------------------------------------------- live animation

BG, PANEL, LINE, TEXT, SOFT = "#170D09", "#2E1C15", "#6B4A3A", "#F2E3D5", "#C2AC9C"
GOLD, RED, OLIVE = "#D5AE06", "#FE2A02", "#8C9A3A"
W, H = 1280, 720


def draw(f, title):
    env = f.env

    def text(value, x, y, size=16, color=TEXT, anchor="sw"):
        sim.AnimateText(text=value, x=x, y=y, fontsize=size, textcolor=color, text_anchor=anchor, font="calibri")

    def box(x, y, w, h, color=PANEL, border=LINE):
        sim.AnimateRectangle((0, 0, w, h), x=x, y=y, fillcolor=color, linecolor=border, linewidth=1)

    text(title, 30, 684, 24)
    text(lambda t: f"Day {int(t // DAY) + 1}, hour {int(t % DAY) + 1} of 16", 1250, 684, 20, GOLD, "se")

    # Suppliers
    spot = {}
    for tier, x, name in ((3, 30, "Tier 3: raw materials"), (2, 330, "Tier 2: smaller parts"), (1, 630, "Tier 1: main systems")):
        items = [s for s in f.stock.values() if s.tier == tier]
        text(name, x, 640, 17, SOFT)
        for i, s in enumerate(items):
            spot[s.name] = (x, 582 - i * 62 - (0 if tier == 1 else 30))
    for s in f.stock.values():
        for m in s.needs:
            (x0, y0), (x1, y1) = spot[m], spot[s.name]
            sim.AnimateLine((x0 + 220, y0 + 24, x1, y1 + 24), linecolor=LINE, linewidth=1)
    for s in f.stock.values():
        x, y = spot[s.name]
        box(x, y, 220, 48)
        text(s.name, x + 10, y + 23, 16)
        text(lambda t, s=s: "SHUT" if f.shut(s.name) else f"{s.on_hand() / s.daily:.1f} days", x + 210, y + 23, 15, SOFT, "se")
        full = max(f.p["spare_days"] * 2, 1)
        sim.AnimateRectangle((0, 0, 200, 7), x=x + 10, y=y + 9, fillcolor=BG, linewidth=0)
        sim.AnimateRectangle(lambda t, s=s, full=full: (0, 0, 200 * min(1, s.on_hand() / s.daily / full) + 0.01, 7),
                             x=x + 10, y=y + 9, linewidth=0,
                             fillcolor=lambda t, s=s: RED if s.on_hand() / s.daily < 0.25 else GOLD)
    text("Bars show days of stock on the shelf. Red means under a quarter of a day.", 30, 352, 15, SOFT)

    # Numbers
    box(910, 396, 340, 262)
    rows = (("Cars finished", lambda t: f"{len(f.finished):,}"),
            ("Cars in the plant", lambda t: f"{f.started - len(f.finished):,}"),
            ("Average build time", lambda t: f"{statistics.fmean(c.end - c.start for c in f.finished[-200:]):.0f} h" if f.finished else "-"),
            ("Line stops to fix a defect", lambda t: f"{sum(s.andon_stops for s in f.stages.values()):,}"),
            ("Cars in repair", lambda t: f"{f.in_repair}"),
            ("Faulty cars sent to customers", lambda t: f"{sum(c.defects > 0 for c in f.finished):,}"))
    for i, (label, value) in enumerate(rows):
        text(label, 926, 622 - i * 41, 17, SOFT)
        text(value, 1234, 620 - i * 41, 23, TEXT, "se")

    # Plant
    lane = {}
    text("Assembly plant", 30, 312, 17, SOFT)
    for i, s in enumerate(STAGES):
        x, w = 30 + i * 310, 290
        lane[s] = (x, 90)
        st = f.stages[s]
        box(x, 90, w, 210)
        lo, hi = f.p[HOURS[s]]
        text(s, x + 12, 270, 19)
        text(f"{lo}-{hi} hours", x + 12, 251, 14, SOFT)

        def state(t, st=st):
            if st.until > t:
                return ("STOPPED: fixing a defect", RED) if st.andon_until > t else ("STOPPED: breakdown", RED)
            return ("WAITING FOR PARTS", GOLD) if st.no_parts else ("Running", OLIVE)
        sim.AnimateCircle(7, x=x + w - 18, y=281, fillcolor=lambda t, fn=state: fn(t)[1], linewidth=0)
        text(lambda t, fn=state: fn(t)[0], x + w - 32, 273, 14, TEXT, "se")
        text(lambda t, st=st: f"Queue: {max(0, st.waiting)}", x + w - 12, 251, 14, SOFT, "se")
        if i < 3:
            sim.AnimateLine((x + w, 190, x + 310, 190), linecolor=GOLD, linewidth=2)

    def place(car):
        s = car.stage
        x, y = lane[s.name]
        share = min(0.999, max(0.0, (s.line_time() - car.line_start) / car.line_hours))
        row = int(share * 6)
        along = share * 6 - row
        along = along if row % 2 == 0 else 1 - along
        return x + 14 + along * 252, y + 130 - row * 23

    def dot(car):
        sim.AnimateRectangle((-5, -4, 5, 4), x=lambda t: place(car)[0] if car.stage else -50,
                             y=lambda t: place(car)[1] if car.stage else -50, linewidth=0,
                             fillcolor=lambda t: RED if car.defects else TEXT,
                             visible=lambda t: car.stage is not None, parent=car)
    f.on_new_car = dot
    sim.AnimateRectangle((0, 0, 10, 8), x=30, y=55, fillcolor=TEXT, linewidth=0)
    text("Good car", 48, 51, 15, SOFT)
    sim.AnimateRectangle((0, 0, 10, 8), x=130, y=55, fillcolor=RED, linewidth=0)
    text("Car with a hidden defect", 148, 51, 15, SOFT)
    text("Simulated data. Not a real plant.", 1250, 51, 15, SOFT, "se")
    return dot


VIEWS = {
    "": ("With jidoka: stop and fix defects at once", dict(jidoka=True)),
    "nojidoka": ("Without jidoka: defects are found at the final test", dict(jidoka=False)),
    "outage": ("The plastics supplier shuts for 10 days", dict(jidoka=True, outage_days=10, outage_start=13)),
}


def animated(view, start=12):
    title, changes = VIEWS[view]
    f = Factory(seed=7, **changes)
    dots = []
    f.on_new_car = dots.append
    f.run(start)
    dot = draw(f, title)
    for car in dots:
        if car not in f.finished:
            dot(car)
    f.env.animation_parameters(width=W, height=H, x0=0, y0=0, x1=W, background_color=BG, foreground_color=TEXT, title="Car factory",
                               speed=4, fps=20, show_fps=False, show_time=False)
    return f, start


def watch(view=""):
    f, start = animated(view)
    print("Close the window to stop. Its menu changes the speed.")
    f.env.animate(True)
    f.run(start + 40)


def main():
    args = [a.lower() for a in sys.argv[1:]]
    if not args:
        print(__doc__.split("\n")[0], "\nAll output is simulated.\n")
        print("  1  Watch the factory (with jidoka)\n  2  Watch it without jidoka\n  3  Watch a plastics shortage"
              "\n  4  Open the finished report\n  5  Run every experiment again (several minutes)\n")
        args = {"1": ["watch"], "2": ["watch", "nojidoka"], "3": ["watch", "outage"], "4": ["report"],
                "5": ["analyse"]}.get(input("Type a number and press Enter: ").strip(), [])
    if args[:1] == ["watch"] and (args[1:] or [""])[0] in VIEWS:
        watch(*args[1:2])
    elif args[:1] == ["report"]:
        import webbrowser
        webbrowser.open((OUT / "report.html").as_uri())
    elif args[:1] == ["analyse"]:
        import analysis
        analysis.main(quick="quick" in args)
    else:
        print("Nothing chosen.")


if __name__ == "__main__":
    main()
