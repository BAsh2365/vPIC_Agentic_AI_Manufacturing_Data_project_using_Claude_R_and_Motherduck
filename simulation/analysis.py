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
DEFECTS = (0.02, 0.08)  # 0.05 is the normal setting
# From the dashboard (penalized logistic model, 2025 data). Update them if the model changes
ML = dict(complaints="311,592", said=75, happened=74, pairs=877)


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


def gaps(hit, calm):
    """Cars behind plan at the end of each day."""
    return [b - a for a, b in zip(hit["shipped_by_day"], calm["shipped_by_day"])]


def plan_chart(res):
    """Build time with chance off and on."""
    fixed, jid = res["Fixed plan"][0], res["Jidoka only"]
    fig, ax = figure(9.5, 2.5)
    avg, low, high = (statistics.fmean(r[k] for r in jid) for k in ("build_hours", "build_low", "build_high"))
    ax.plot(fixed["build_hours"], 0, "D", color=GOLD, ms=11)
    ax.annotate(f"Every car: {fixed['build_hours']:.0f}", (fixed["build_hours"], 0), textcoords="offset points", xytext=(13, 0), va="center")
    ax.plot((low, high), (1, 1), color=RED, lw=9, solid_capstyle="round", alpha=0.55)
    ax.plot(avg, 1, "o", color=RED, ms=12)
    ax.annotate(f"Average {avg:.0f}", (avg, 1), textcoords="offset points", xytext=(0, 13), ha="center")
    ax.annotate(f"{low:.0f}", (low, 1), textcoords="offset points", xytext=(-12, 0), va="center", ha="right")
    ax.annotate(f"{high:.0f}", (high, 1), textcoords="offset points", xytext=(12, 0), va="center")
    ax.set_yticks((0, 1), ("Fixed plan", "Plan with chance"))
    ax.set_ylim(1.6, -0.6)
    ax.margins(x=0.12)
    ax.set_xlabel("Build time, working hours. The bar covers 9 in 10 cars")
    ax.grid(axis="x", color=LINE, lw=0.5, alpha=0.6)
    return png(fig, "Build time is one number in the fixed plan and a range once chance is added"), (fixed["build_hours"], avg, low, high)


def outage_results(res):
    out = {}
    for d in OUTAGES:
        for s in SPARE:
            behind, first = [], []
            for hit, calm in zip(res[(d, s)], res[(0, s)]):
                gap = gaps(hit, calm)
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


STEPS = (("1. Tier 3 suppliers", "Make raw materials: metals, plastics and rubber"),
         ("2. Tier 2 suppliers", "Turn those into smaller parts, such as sensors and wiring"),
         ("3. Tier 1 suppliers", "Build main systems, such as engines, and sell them to the car maker"),
         ("4. Body", "The plant presses and welds the metal shell"),
         ("5. Paint", "The shell is cleaned, painted and baked"),
         ("6. Assembly", "Workers and robots add the Tier 1 systems"),
         ("7. Final test", "Each car is checked. Faulty cars go to repair, then get tested again"))
TERMS = (("Just-in-Time", "Making only what is needed, when it is needed. Shelves stay nearly empty on purpose"),
         ("Spare stock", "Extra parts kept in case a delivery is late, measured in days of use"),
         ("Deterministic", "Chance is switched off. The same settings always give the same answer"),
         ("Probabilistic", "The answer is a chance or a range, not one certain number"),
         ("Machine learning", "A program that learns patterns from past data to predict what comes next"),
         ("Build time", "Working hours from starting the body to passing the final test, waiting included"),
         ("Repair hours", "Time spent fixing defects found at the final test"),
         ("Right first time", "Share of cars that needed no repair and left with no defect"),
         ("Faulty per 1,000", "Cars that reached customers with a defect, out of every 1,000"),
         ("±", "The range chance alone could explain (95% confidence interval)"))

CSS = """:root{color-scheme:dark}body{margin:0;background:#170D09;color:#F2E3D5;font:16px/1.6 Inter,'Segoe UI',Arial,sans-serif}
main{max-width:1120px;margin:0 auto;padding:32px 20px 64px}h1{font-size:32px;line-height:1.2;margin:0 0 8px}h2{font-size:22px;margin:48px 0 8px}h3{font-size:18px;margin:32px 0 6px}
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
    chart_plan, (fx, avg, low, high) = plan_chart(res)
    fixed_loss = {s: max(gaps(res[("fixed", 10, s)][0], res[("fixed", 0, s)][0])) / 80 for s in (1.0, 4.0)}
    lost = lambda s: f"{o[(10, s)][0] / 80:.1f} days lost (± {o[(10, s)][1] / 80:.1f})"
    versus = [("Who sets the numbers?", "We do", "We do, plus the odds of bad luck", f"The model learns them from {ML['complaints']} owner complaints"),
              ("What comes out?", "One answer", "A range", "A chance from 0 to 100%"),
              ("What does it answer?", "How should the line run?", "How far can bad luck push it?", "Which parts will owners report next?"),
              ("Example", f"Every car takes {fx:.0f} hours", f"{avg:.0f} hours on average. 9 in 10 cars take {low:.0f} to {high:.0f}",
               f"Parts given about a {ML['said']}% chance were reported {ML['happened']}% of the time"),
              ("10-day shutdown, 1 day of spare stock", f"{fixed_loss[1.0]:.1f} days lost", lost(1.0), "Can't answer"),
              ("10-day shutdown, 4 days of spare stock", f"{fixed_loss[4.0]:.1f} days lost", lost(4.0), "Can't answer"),
              ("Checked against real events?", "No", "No", "Yes, 2025 complaints")]
    by_defects = [(f"{100 * x:g}%", *(f"{ci([r[k] for r in runs])[0]:.1f} ± {ci([r[k] for r in runs])[1]:.1f}" for k in ("build_hours", "repair_hours_a_day", "faulty_per_1000")))
                  for x, runs in ((0.02, res[("defects", 0.02)]), (0.05, jid), (0.08, res[("defects", 0.08)]))]
    gif = {k: f'<img alt="{a}" src="{p.name}">' for (k, a), p in zip((("j", "Animation of the plant with jidoka"), ("o", "Animation of a plastics shutdown")), films)}
    ten = o[(10, 1.0)]
    page = f"""<!DOCTYPE html><html lang=en><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>Car factory simulation</title><style>{CSS}</style><main>
<h1>How long does a car take to build, and what slows it down?</h1>
<p class=soft>A computer simulation of a car plant and its suppliers.</p>
<h2>1. Introduction</h2>
<p>A car needs about 30,000 parts, and one missing part can stop the line. This report tests what delays a car and what protects its quality.</p>
<ul><li><b>The method:</b> a program follows every car and part order, hour by hour. This is called discrete-event simulation.</li>
<li><b>The plant:</b> an invented one that builds 80 cars a day, in two 8-hour shifts.</li>
<li><b>The tests:</b> two ways of working (jidoka and 5S), slower repairs, and a supplier shutdown.</li>
<li><b>The comparison:</b> a fixed plan, the same plan with chance, and a machine learning model.</li></ul>
<h3>How a car gets built</h3>{table(("Step", "What happens"), STEPS)}
<h2>2. Abstract</h2><p>This report simulates a car plant 20 times for each way of working. All scenarios share the same cars and defects.</p><ul>
<li><b>A car takes {b:.0f} working hours to build</b> with jidoka (± {be:.1f}), or {b / cf.DAY:.1f} days. {work:.0f} hours are work, and the rest is waiting.</li>
<li><b>Jidoka cuts repair work by {rep:.0f}%.</b> Faulty cars reaching customers fall from {val(neither, 'faulty_per_1000')[0]:.1f} to {val(jid, 'faulty_per_1000')[0]:.1f} per 1,000.</li>
<li><b>Jidoka does not make the average car faster here.</b> Build time changes by {d:+.1f} hours (± {de:.1f}). Each stop holds up the whole line.</li>
<li><b>A supplier shutdown reaches the plant late.</b> A 10-day plastics shutdown costs {ten[0] / 80:.1f} days of output. The loss starts about {ten[2]:.0f} days in.</li>
<li><b>Chance matters.</b> A fixed plan says {fx:.0f} hours per car. Adding chance makes it {avg:.0f}.</li></ul>
<p><b>Conclusion:</b> jidoka buys quality, not speed. Spare stock protects output when a supplier stops. Machine learning can show which parts to check first.</p>
<p class=note><b>All results are simulated.</b> The stage hours come from one online article. The defect, repair, stop and stock numbers are assumptions, listed in section 6. They do not measure a real plant.</p>
<h2>3. Terminology</h2>
<h3>Jidoka</h3><p><b>Jidoka</b> means "stop and fix it now". Toyota describes it as automation with a human touch.</p>
<ul><li>A machine or worker notices a problem and stops the line.</li>
<li>A signal light, called an andon, calls for help.</li>
<li>The team fixes the problem before the car moves on.</li>
<li><b>Example:</b> a worker sees a bad weld and pulls a cord. Without jidoka, the weld gets painted over and found later.</li></ul>
<h3>5S</h3><p><b>5S</b> means "keep the workplace in order". It is a five-step routine:</p>
<ol><li><b>Sort:</b> remove what you don't need.</li><li><b>Set in order:</b> give every tool a labelled place.</li><li><b>Shine:</b> clean the area.</li>
<li><b>Standardize:</b> do it the same way every time.</li><li><b>Sustain:</b> keep the habit.</li></ol>
<p><b>Example:</b> a clean machine shows an oil leak early, before it breaks down.</p>
<p><b>The difference:</b> jidoka deals with a problem when it happens. 5S tries to prevent it.</p>
<h3>Other terms</h3>{table(("Term", "Meaning"), TERMS)}
<h2>4. Results</h2><h3>4.1 Watch the plant</h3><p>Each block is a car. Red blocks carry a hidden defect. A stage lamp turns red when its line stops.</p>{gif['j']}
<h3>4.2 Where the hours go</h3><p>These are averages for a car built with jidoka.</p>{chart1}{table(("Stage", "Work", "Line stops", "Missing parts", "Queue", "Total hours"), rows1)}
<h3>4.3 Does jidoka or 5S help?</h3><p>With jidoka, a stage that spots a defect stops its line and fixes it. Without it, defects wait for the final test. 5S is modelled as {cf.SETTINGS['fives_cut'][0]:.0%} fewer breakdowns. That number is an assumption. The US EPA says 5S cuts unplanned downtime, but gives no figure.</p>{scenario_chart(res)}
{table(("Plant", "Build time (h)", "Cars a day", "Right first time (%)", "Repair hours a day", "Faulty per 1,000"), rows2)}
<h3>4.4 How quick must a fix be?</h3><p>Short stops cost little. From about 25 minutes, queues keep growing and output falls. The spare time on each line is an assumption.</p>{stop_chart(res, b0)}{table(("Average stop", "Build time (h)", "Cars a day"), rows3)}
<h3>4.5 What if a supplier shuts down?</h3><p>The plastics maker (Tier 3) stops. Boise State gives a real case: Hurricane Harvey hit petrochemical plants in 2017.</p>{gif['o']}{outage_chart(o)}
<p>Spare stock softens the loss, but Just-in-Time keeps stock low. The table shows the most cars behind plan. Days count from the shutdown until the gap passed half a day.</p>{table(("Shutdown", *(f"{s:g} days spare" for s in SPARE)), rows4)}
<h3>4.6 Fixed plan, chance and machine learning</h3>
<p><b>A fixed plan gives one answer. Real plants and real failures don't.</b> This project looks at cars in three ways:</p>
<ul><li><b>Fixed plan (deterministic):</b> chance is switched off. The same settings always give the same answer.</li>
<li><b>Plan with chance:</b> the same settings, plus random breakdowns, defects and late parts. Every other result in this report works this way.</li>
<li><b>Machine learning (probabilistic):</b> a separate model in this project's dashboard. It learns from real complaints and gives a chance.</li></ul>
{chart_plan}{table(("", "Fixed plan", "Plan with chance", "Machine learning"), versus)}
<p><b>What the difference shows:</b></p>
<ul><li>Chance adds {avg - fx:.1f} hours to the average car. A fixed plan hides that.</li>
<li>The fixed plan says four days of stock fully cover the shutdown. With chance, a small loss remains.</li>
<li>The simulation tests choices, such as more stock. The ML model points to parts worth checking.</li></ul>
<h3>4.7 How the two work together</h3>
<ol><li><b>Machine learning picks the part.</b> It ranks which parts owners will report.</li>
<li><b>The plant measures that part.</b> It counts how often its own line gets it wrong.</li>
<li><b>The simulation prices the problem.</b> The measured rate replaces the {cf.SETTINGS['defect_chance'][0]:.0%} assumption.</li></ol>
<p>This table shows step 3 for three possible defect rates, with jidoka:</p>
{table(("Chance of a defect at each stage", "Build time (h)", "Repair hours a day", "Faulty per 1,000"), by_defects)}
<p class=note><b>Step 2 can't be skipped.</b> A complaint rate is not a factory defect rate. Parts also fail from age and wear, so ML scores never feed this simulation directly.</p>
<h2>5. How the model works</h2><ul>
<li>One car is ordered every {cf.SETTINGS['minutes_per_order'][0]} minutes. Cars move through body, paint, assembly and final test.</li>
<li>Assembly needs all four Tier 1 systems. If one is missing, the line waits.</li>
<li>Taking parts from a shelf sends an order to refill it, as in Toyota's description of Just-in-Time.</li>
<li>Every scenario faces the same cars, defects and breakdowns.</li>
<li>Each scenario ran 20 times for {DAYS} days. Results skip the first {WARM}.</li>
<li>Stop lengths ran 10 times. Shutdowns ran 5 times, over 60 days. Other defect rates ran 10 times.</li>
<li>The fixed plan uses the middle of each stage's hours. It needs one run, because every run is identical.</li>
<li>The ± figures are 95% confidence intervals. They cover chance, not wrong assumptions.</li></ul>
<h2>6. Settings</h2>{table(("Setting", "Value", "Source"), settings)}<p>Boise State's article describes the tiers. The links between parts are assumptions. igorweb.org gives lead times of days to weeks. The exact days are assumptions.</p>{table(("Part", "Tier", "Lead time", "Made from"), parts)}
<h2>7. Limits</h2><ul>
<li><b>The stage hours come from a weak source.</b> igorweb.org cites nothing. Its stages add up to {lo} to {hi} hours, but its total is 20 to 35.</li>
<li>Toyota's page does not mention 5S. It covers jidoka, Just-in-Time and kaizen.</li>
<li>Costs, wages, car models and night or weekend work are left out.</li>
<li>Jidoka should also stop problems coming back. The model leaves that out.</li></ul>
<h2>8. Sources</h2><ul>
<li><a href="https://global.toyota/en/company/vision-and-philosophy/production-system/">Toyota: Toyota Production System</a> (primary)</li>
<li><a href="https://www.epa.gov/sustainability/lean-thinking-and-methods-5s">US EPA: Lean Thinking and Methods - 5S</a> (government)</li>
<li><a href="https://www.boisestate.edu/cobe/blog/2025/02/the-u-s-automotive-industry-supply-chain-challenges-and-transformations/">Boise State University: The U.S. Automotive Industry Supply Chain</a>, 2025 (university blog)</li>
<li><a href="https://igorweb.org/home/how-long-does-it-take-to-manufacture-a-car/">igorweb.org: How Long Does It Take to Manufacture a Car?</a>, 2025 (blog with no references)</li></ul></main></html>"""
    (OUT / "report.html").write_text(page, encoding="utf-8")
    with open(OUT / "runs.csv", "w", newline="", encoding="utf-8") as fh:
        w = csv.writer(fh)
        keys = [k for k in jid[0] if k != "shipped_by_day"]
        w.writerow(["experiment", "run", *keys, "cars_behind"])
        named = {"defects": lambda x: f"defects {x:.0%}", "fixed": lambda d, s: f"fixed plan, shutdown {d} d, spare {s:g} d"}
        for name, runs in res.items():
            label = name if isinstance(name, str) else named[name[0]](*name[1:]) if isinstance(name, tuple) and name[0] in named else f"stop {name} min" if isinstance(name, int) else f"shutdown {name[0]} d, spare {name[1]:g} d"
            calm = res[(*name[:-2], 0, name[-1])] if isinstance(name, tuple) and name[0] != "defects" else None
            for i, r in enumerate(runs, 1):
                w.writerow([label, i, *(round(r[k], 3) for k in keys), max(gaps(r, calm[i - 1])) if calm else ""])


def main(quick=False):
    OUT.mkdir(exist_ok=True)
    n, m, k = (3, 3, 3) if quick else (20, 10, 5)
    jobs = {name: [(s, WARM, DAYS, c) for s in range(1, n + 1)] for name, c in SCENARIOS.items()}
    jobs |= {x: [(s, WARM, DAYS, dict(stop_minutes=x)) for s in range(1, m + 1)] for x in STOPS}
    jobs |= {(d, sp): [(s, WARM, 60, dict(outage_days=d, spare_days=sp)) for s in range(1, k + 1)] for d in (0, *OUTAGES) for sp in SPARE}
    jobs |= {("defects", x): [(s, WARM, DAYS, dict(defect_chance=x)) for s in range(1, m + 1)] for x in DEFECTS}
    # Without chance every run is the same, so one is enough
    jobs["Fixed plan"] = [(1, WARM, DAYS, cf.FIXED_PLAN)]
    jobs |= {("fixed", d, sp): [(1, WARM, 60, {**cf.FIXED_PLAN, "outage_days": d, "spare_days": sp})] for d in (0, 10) for sp in (1.0, 4.0)}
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
