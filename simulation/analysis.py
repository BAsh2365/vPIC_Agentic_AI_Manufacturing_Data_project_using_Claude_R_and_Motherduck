"""Runs the experiments behind results/report.html. Start it with: python car_factory.py analyse"""
import base64
import csv
import html
import io
import os
import statistics
from multiprocessing import Pool

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt

import car_factory as cf
from car_factory import GOLD, LINE, OUT, RED, SOFT, STAGES, TEXT

WARM, DAYS = 15, 45
FPS = 8
T95 = {3: 4.303, 5: 2.776, 6: 2.571, 10: 2.262, 20: 2.093}  # Student's t, two-sided 95%, by number of runs
SCENARIOS = {"Neither": dict(jidoka=False), "5S only": dict(jidoka=False, fives=True),
             "Jidoka only": dict(jidoka=True), "Jidoka and 5S": dict(jidoka=True, fives=True)}
STOPS = (5, 10, 15, 20, 25, 30)
OUTAGES, SPARE = (2, 5, 10), (0.5, 1.0, 2.0, 4.0)


def ci(values):
    n = len(values)
    return statistics.fmean(values), T95[n] * statistics.stdev(values) / n ** 0.5


def film(job):
    """Records a short clip of the animation from snapshots. Needs no window."""
    from PIL import Image
    view, start, hours, speed = job
    f, _ = cf.animated(view, start=start)
    frames, shot = [], OUT / f"frame_{view}.png"
    for i in range(int(hours / speed * FPS)):
        f.env.run(till=start * cf.DAY + i * speed / FPS)
        f.env.snapshot(str(shot))
        with Image.open(shot) as im:
            im = im.convert("RGB").resize((1120, 630), Image.LANCZOS)
        if not frames:  # one shared set of colors, with every status color in it
            guide = im.copy()
            for n, color in enumerate((RED, cf.OLIVE, GOLD, TEXT)):
                guide.paste(color, (n * 200, 0, n * 200 + 200, 150))
            guide = guide.quantize(64)
        frames.append(im.quantize(palette=guide, dither=Image.Dither.NONE))
    shot.unlink()
    path = OUT / f"{view or 'jidoka'}.gif"
    frames[0].save(path, save_all=True, append_images=frames[1:], duration=1000 // FPS, loop=0, optimize=True)
    return path


def figure(w, h):
    plt.rcParams.update({"font.family": ["Segoe UI", "DejaVu Sans"], "font.size": 12, "text.color": TEXT,
                         "axes.labelcolor": SOFT, "xtick.color": SOFT, "ytick.color": TEXT, "axes.edgecolor": LINE,
                         "figure.facecolor": cf.PANEL, "axes.facecolor": cf.PANEL})
    fig, ax = plt.subplots(figsize=(w, h), dpi=130)
    for s in ("top", "right", "left"):
        ax.spines[s].set_visible(False)
    ax.tick_params(length=0)
    return fig, ax


def png(fig, alt):
    b = io.BytesIO()
    fig.savefig(b, bbox_inches="tight", pad_inches=0.15)
    plt.close(fig)
    return f'<img alt="{html.escape(alt)}" src="data:image/png;base64,{base64.b64encode(b.getvalue()).decode()}">'


def table(head, rows):
    cells = lambda r, t: "".join(f"<{t}>{c}</{t}>" for c in r)
    return f"<div class=scroll><table><tr>{cells(head, 'th')}</tr>" + "".join(f"<tr>{cells(r, 'td')}</tr>" for r in rows) + "</table></div>"


def build_chart(runs):
    """Where the hours go, stage by stage, with jidoka."""
    fig, ax = figure(9.5, 3.6)
    rows = []
    for i, s in enumerate(STAGES):
        work = statistics.fmean(r[f"{s}|work"] for r in runs)
        stops, parts, queue = (statistics.fmean(r[f"{s}|{k}"] for r in runs) for k in ("stops", "parts", "queue"))
        delay = stops + parts + queue
        ax.barh(i, work, color=GOLD, height=0.55)
        ax.barh(i, delay, left=work + 0.08, color=RED, height=0.55)
        ax.text(work + delay + 0.35, i, f"{work + delay:.1f} h", va="center")
        rows.append((s, *(f"{v:.1f}" for v in (work, stops, parts, queue, work + delay))))
    ax.set_yticks(range(4), STAGES)
    ax.invert_yaxis()
    ax.set_xlabel("Average working hours per car")
    ax.barh(0, 0, color=GOLD, label="Being worked on")
    ax.barh(0, 0, color=RED, label="Held up: line stops, missing parts, queues")
    ax.legend(loc="lower left", bbox_to_anchor=(0, 1.0), ncols=2, frameon=False)
    ax.set_xlim(0, 25)
    return png(fig, "Average hours per car at each stage"), rows


def scenario_chart(res):
    panels = (("repair_hours_a_day", "Repair hours a day"), ("faulty_per_1000", "Faulty cars reaching customers, per 1,000"),
              ("build_hours", "Average build time, hours"))
    figure(1, 1)
    plt.close("all")
    fig, axes = plt.subplots(1, 3, figsize=(12, 3), dpi=130, sharey=True)
    for ax, (key, title) in zip(axes, panels):
        for i, name in enumerate(SCENARIOS):
            m, e = ci([r[key] for r in res[name]])
            ax.errorbar(m, i, xerr=e, fmt="o", color=GOLD, ms=8, capsize=3, lw=1.5)
            ax.annotate(f"{m:.1f}", (m, i), textcoords="offset points", xytext=(0, 9), ha="center")
        ax.set_title(title, loc="left", fontsize=12, color=TEXT)
        for s in ("top", "right", "left"):
            ax.spines[s].set_visible(False)
        ax.tick_params(length=0)
        ax.margins(x=0.18, y=0.2)
        ax.grid(axis="x", color=LINE, lw=0.5, alpha=0.6)
        if key != "build_hours":
            ax.set_xlim(left=min(0, ax.get_xlim()[0]))
    axes[0].set_yticks(range(4), list(SCENARIOS))
    axes[0].invert_yaxis()
    fig.tight_layout(w_pad=3)
    return png(fig, "Four ways of running the plant compared on repairs, faulty cars and build time")


def stop_chart(res, base):
    fig, ax = figure(9.5, 3.6)
    pts = [ci([r["build_hours"] for r in res[m]]) for m in STOPS]
    ax.errorbar(STOPS, [p[0] for p in pts], yerr=[p[1] for p in pts], color=GOLD, marker="o", ms=8, lw=2, capsize=3)
    for m, p in zip(STOPS, pts):
        ax.annotate(f"{p[0]:.0f}", (m, p[0] + p[1]), textcoords="offset points", xytext=(0, 7), ha="center")
    ax.axhline(base, color=SOFT, lw=1.5, ls="--")
    ax.annotate(f"No jidoka: {base:.0f}", (STOPS[-1], base), textcoords="offset points", xytext=(0, -6), va="top", ha="right", color=SOFT)
    ax.set_xlabel("Average line stop to fix a defect, minutes")
    ax.set_ylabel("Build time, hours")
    ax.tick_params(axis="y", labelcolor=SOFT)
    ax.grid(axis="y", color=LINE, lw=0.5, alpha=0.6)
    ax.margins(y=0.2)
    return png(fig, "Build time rises as line stops get longer")


def outage_results(res):
    out = {}
    for d in OUTAGES:
        for s in SPARE:
            behind, first = [], []
            for hit, calm in zip(res[(d, s)], res[(0, s)]):
                gap = [b - a for a, b in zip(hit["shipped_by_day"], calm["shipped_by_day"])]
                behind.append(max(gap))
                late = [i for i, g in enumerate(gap) if g >= 40]
                if late:
                    first.append(late[0] - 25)
            out[(d, s)] = (*ci(behind), statistics.fmean(first) if len(first) == len(behind) else None)
    return out


def outage_chart(o):
    fig, ax = figure(9.5, 3.8)
    for d, color, mark in zip(OUTAGES, (TEXT, GOLD, RED), ("s", "o", "D")):
        y = [o[(d, s)][0] / 80 for s in SPARE]
        ax.errorbar(SPARE, y, yerr=[o[(d, s)][1] / 80 for s in SPARE], color=color, marker=mark, ms=8, lw=2, capsize=3)
        ax.annotate(f"{d}-day shutdown", (SPARE[0], y[0]), textcoords="offset points", xytext=(-14, 0), va="center", ha="right")
    ax.set_xticks(SPARE, ["½", "1", "2", "4"])
    ax.set_xlim(-0.45, 4.2)
    ax.set_ylim(bottom=0)
    ax.set_xlabel("Spare stock of every part, in days")
    ax.set_ylabel("Most days of output behind")
    ax.tick_params(axis="y", labelcolor=SOFT)
    ax.grid(axis="y", color=LINE, lw=0.5, alpha=0.6)
    return png(fig, "Days of output lost for three shutdown lengths and four stock levels")


CSS = """:root{color-scheme:dark}body{margin:0;background:#170D09;color:#F2E3D5;font:16px/1.6 Inter,'Segoe UI',Arial,sans-serif}
main{max-width:1120px;margin:0 auto;padding:32px 20px 64px}h1{font-size:32px;line-height:1.2;margin:0 0 8px}h2{font-size:22px;margin:48px 0 8px}
p,li{max-width:75ch}img{max-width:100%;border-radius:8px;display:block;margin:12px 0}.note{border:1px solid #6B4A3A;background:#2E1C15;border-radius:8px;padding:12px 16px}
table{border-collapse:collapse;font-size:15px;min-width:60%}th,td{text-align:left;padding:7px 16px 7px 0;border-bottom:1px solid #6B4A3A;vertical-align:top}th{color:#C2AC9C;font-weight:600}
.scroll{overflow-x:auto}a{color:#D5AE06}.soft{color:#C2AC9C}"""


def report(res, films):
    neither, jid, both = res["Neither"], res["Jidoka only"], res["Jidoka and 5S"]
    val = lambda runs, k: ci([r[k] for r in runs])
    diff = lambda runs, k: ci([a[k] - b[k] for a, b in zip(runs, neither)])
    chart1, rows1 = build_chart(jid)
    o = outage_results(res)
    b, be = val(jid, "build_hours")
    b0, _ = val(neither, "build_hours")
    d, de = diff(jid, "build_hours")
    work = sum(statistics.fmean(r[f"{s}|work"] for r in jid) for s in STAGES)
    lo, hi = (sum(cf.SETTINGS[k][0][i] for k in cf.HOURS.values()) for i in (0, 1))
    rep = 100 * (1 - val(jid, "repair_hours_a_day")[0] / val(neither, "repair_hours_a_day")[0])
    rows2 = [(n, *(f"{val(r, k)[0]:.1f} ± {val(r, k)[1]:.1f}" for k in ("build_hours", "cars_a_day", "right_first_time", "repair_hours_a_day", "faulty_per_1000")))
             for n, r in res.items() if n in SCENARIOS]
    rows3 = [(f"{m} min", *(f"{ci([r[k] for r in res[m]])[0]:.1f} ± {ci([r[k] for r in res[m]])[1]:.1f}" for k in ("build_hours", "cars_a_day"))) for m in STOPS]
    rows4 = [(f"{x} days", *(f"{o[(x, s)][0]:.0f} ± {o[(x, s)][1]:.0f} cars" + (f", from day {o[(x, s)][2]:.0f}" if o[(x, s)][2] is not None else "") for s in SPARE)) for x in OUTAGES]
    show = lambda v: f"{v[0]} to {v[1]}" if isinstance(v, tuple) else f"{v:g}"
    settings = [(m, show(v), src) for v, m, src in cf.SETTINGS.values()]
    parts = [(n, t, f"{l} days", ", ".join(x) or "-") for n, (t, l, x) in cf.PRODUCTS.items()]
    gif = {k: f'<img alt="{a}" src="{p.name}">' for (k, a), p in zip((("j", "Animation of the plant with jidoka"), ("o", "Animation of a plastics shutdown")), films)}
    ten = o[(10, 1.0)]
    page = f"""<!DOCTYPE html><html lang=en><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>Car factory simulation</title><style>{CSS}</style><main>
<h1>How long does a car take to build, and what slows it down?</h1>
<p class=soft>A simulation of three supplier tiers and a four-stage car plant.</p>
<p class=note><b>All results are simulated.</b> The stage hours come from one online article. The defect, repair, stop and stock numbers are assumptions, listed below. They do not measure a real plant.</p>
<h2>Main results</h2><ul>
<li><b>A car takes {b:.0f} working hours to build</b> with jidoka (± {be:.1f}), or {b / cf.DAY:.1f} days. {work:.0f} hours are work, and the rest is waiting.</li>
<li><b>Jidoka cuts repair work by {rep:.0f}%.</b> Faulty cars reaching customers fall from {val(neither, 'faulty_per_1000')[0]:.1f} to {val(jid, 'faulty_per_1000')[0]:.1f} per 1,000.</li>
<li><b>Jidoka does not make the average car faster here.</b> Build time changes by {d:+.1f} hours (± {de:.1f}). Each stop holds up the whole line.</li>
<li><b>A supplier shutdown reaches the plant late.</b> A 10-day plastics shutdown costs {ten[0] / 80:.1f} days of output. The loss starts about {ten[2]:.0f} days in.</li></ul>
<h2>Watch the plant</h2><p>Each block is a car. Red blocks carry a hidden defect. A stage lamp turns red when its line stops.</p>{gif['j']}
<h2>Where the hours go</h2><p>These are averages for a car built with jidoka.</p>{chart1}{table(("Stage", "Work", "Line stops", "Missing parts", "Queue", "Total hours"), rows1)}
<h2>Does jidoka or 5S help?</h2><p>With jidoka, a stage that spots a defect stops its line and fixes it. Without it, defects wait for the final test. 5S is modelled as {cf.SETTINGS['fives_cut'][0]:.0%} fewer breakdowns. That number is an assumption. The US EPA says 5S cuts unplanned downtime, but gives no figure.</p>{scenario_chart(res)}
{table(("Plant", "Build time (h)", "Cars a day", "Right first time (%)", "Repair hours a day", "Faulty per 1,000"), rows2)}
<h2>How quick must a fix be?</h2><p>Short stops cost little. From about 25 minutes, queues keep growing and output falls. The spare time on each line is an assumption.</p>{stop_chart(res, b0)}{table(("Average stop", "Build time (h)", "Cars a day"), rows3)}
<h2>What if a supplier shuts down?</h2><p>The plastics maker (Tier 3) stops. Boise State gives a real case: Hurricane Harvey hit petrochemical plants in 2017.</p>{gif['o']}{outage_chart(o)}
<p>Spare stock softens the loss, but Just-in-Time keeps stock low. The table shows the most cars behind plan. Days count from the shutdown until the gap passed half a day.</p>{table(("Shutdown", *(f"{s:g} days spare" for s in SPARE)), rows4)}
<h2>How the model works</h2><ul>
<li>One car is ordered every {cf.SETTINGS['minutes_per_order'][0]} minutes. Cars move through body, paint, assembly and final test.</li>
<li>Assembly needs all four Tier 1 systems. If one is missing, the line waits.</li>
<li>Taking parts from a shelf sends an order to refill it, as in Toyota's description of Just-in-Time.</li>
<li>Every scenario faces the same cars, defects and breakdowns.</li>
<li>Each scenario ran 20 times for {DAYS} days. Results skip the first {WARM}.</li>
<li>Stop lengths ran 10 times. Shutdowns ran 5 times, over 60 days.</li>
<li>The ± figures are 95% confidence intervals. They cover chance, not wrong assumptions.</li></ul>
<h2>Settings</h2>{table(("Setting", "Value", "Source"), settings)}<p>Boise State's article describes the tiers. The links between parts are assumptions. igorweb.org gives lead times of days to weeks. The exact days are assumptions.</p>{table(("Part", "Tier", "Lead time", "Made from"), parts)}
<h2>Limits</h2><ul>
<li><b>The stage hours come from a weak source.</b> igorweb.org cites nothing. Its stages add up to {lo} to {hi} hours, but its total is 20 to 35.</li>
<li>Toyota's page does not mention 5S. It covers jidoka, Just-in-Time and kaizen.</li>
<li>Costs, wages, car models and night or weekend work are left out.</li>
<li>Jidoka should also stop problems coming back. The model leaves that out.</li></ul>
<h2>Sources</h2><ul>
<li><a href="https://global.toyota/en/company/vision-and-philosophy/production-system/">Toyota: Toyota Production System</a> (primary)</li>
<li><a href="https://www.epa.gov/sustainability/lean-thinking-and-methods-5s">US EPA: Lean Thinking and Methods - 5S</a> (government)</li>
<li><a href="https://www.boisestate.edu/cobe/blog/2025/02/the-u-s-automotive-industry-supply-chain-challenges-and-transformations/">Boise State University: The U.S. Automotive Industry Supply Chain</a>, 2025 (university blog)</li>
<li><a href="https://igorweb.org/home/how-long-does-it-take-to-manufacture-a-car/">igorweb.org: How Long Does It Take to Manufacture a Car?</a>, 2025 (blog with no references)</li></ul></main></html>"""
    (OUT / "report.html").write_text(page, encoding="utf-8")
    with open(OUT / "runs.csv", "w", newline="", encoding="utf-8") as fh:
        w = csv.writer(fh)
        keys = [k for k in jid[0] if k != "shipped_by_day"]
        w.writerow(["experiment", "run", *keys])
        for name, runs in res.items():
            label = name if isinstance(name, str) else f"stop {name} min" if isinstance(name, int) else f"shutdown {name[0]} d, spare {name[1]:g} d"
            for i, r in enumerate(runs, 1):
                w.writerow([label, i, *(round(r[k], 3) for k in keys)])


def main(quick=False):
    OUT.mkdir(exist_ok=True)
    n, m, k = (3, 3, 3) if quick else (20, 10, 5)
    jobs = {name: [(s, WARM, DAYS, c) for s in range(1, n + 1)] for name, c in SCENARIOS.items()}
    jobs |= {x: [(s, WARM, DAYS, dict(stop_minutes=x)) for s in range(1, m + 1)] for x in STOPS}
    jobs |= {(d, sp): [(s, WARM, 60, dict(outage_days=d, spare_days=sp)) for s in range(1, k + 1)] for d in (0, *OUTAGES) for sp in SPARE}
    flat = [(name, j) for name, js in jobs.items() for j in js]
    workers = max(1, min(6, (os.cpu_count() or 2) - 2))
    print(f"{len(flat)} runs on {workers} processors...")
    res = {name: [] for name in jobs}
    # Finished runs leave memory behind, so each worker is replaced after a few runs
    with Pool(workers, maxtasksperchild=5) as pool:
        clips = [pool.apply_async(film, (j,)) for j in (("", 12, 40, 2.5), ("outage", 12, 18 * cf.DAY, 16))]
        for i, ((name, _), r) in enumerate(zip(flat, pool.imap(cf.simulate, [j for _, j in flat])), 1):
            res[name].append(r)
            if i % 20 == 0:
                print(f"  {i} of {len(flat)}", flush=True)
        films = [c.get() for c in clips]
    report(res, films)
    print("Done:", OUT / "report.html")
