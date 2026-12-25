"""Open the knitted dashboard at phone, laptop and wide-screen widths, and check that chart text never overlaps or is cut off.
Needs Edge or Chrome. Skips without one."""
import html
import json
import re
import shutil
import subprocess
from pathlib import Path

import pytest
from conftest import ROOT

PAGE = ROOT / "dashboard" / "Part_Failures_Dashboard.html"
PAGES = ["data-quality", "charts", "summary-statistics", "anova-part-failures", "will-a-part-fail", "which-parts-fail", "can-we-say-why", "what-can-teams-do", "factory-simulation"]
BROWSER = next((b for b in [shutil.which(n) for n in ("msedge", "google-chrome", "chromium", "chrome")] + [
    r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe", r"C:\Program Files\Google\Chrome\Application\chrome.exe",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"] if b and Path(b).exists()), None)

# Runs inside the page: visits every page and tab, then compares the position of every axis name, legend entry and tick label
MEASURE = """<script>window.addEventListener('load', () => setTimeout(async () => {
const out = [], wait = t => new Promise(r => setTimeout(r, t));
const boxes = (g, s) => [...g.querySelectorAll(s)].map(e => { const r = e.getBoundingClientRect(); return {l: r.left, r: r.right, t: r.top, b: r.bottom, s: e.textContent}; }).filter(b => b.r > b.l);
const hit = (a, b) => a.l < b.r + 2 && b.l < a.r + 2 && a.t < b.b + 2 && b.t < a.b + 2;
for (const page of PAGES) {
  document.querySelector('a[href="#' + page + '"]').click(); await wait(1200);
  for (const g of document.querySelectorAll('#' + page + ' .js-plotly-plot')) {
    const tab = g.closest('.tab-pane:not(.active)');
    if (tab) { document.querySelector('a[href="#' + tab.id + '"]').click(); await wait(800); }
    const card = g.getBoundingClientRect(), title = g.closest('.chart-wrapper')?.querySelector('.chart-title')?.textContent.trim() || tab?.id || page;
    const names = boxes(g, '[class^="g-x"][class$="title"] text, [class^="g-y"][class$="title"] text'), legend = boxes(g, '.legendtext');
    const xt = boxes(g, '[class^="x"][class$="tick"] text'), yt = boxes(g, '[class^="y"][class$="tick"] text'), bad = [];
    for (const n of names) {
      for (const o of [...legend, ...xt, ...yt]) if (hit(n, o)) bad.push(n.s + ' overlaps ' + o.s);
      if (n.l < card.left || n.r > card.right || n.t < card.top || n.b > card.bottom) bad.push('cut off: ' + n.s);
    }
    for (const l of legend) for (const o of [...xt, ...yt]) if (hit(l, o)) bad.push('legend ' + l.s + ' overlaps ' + o.s);
    const edge = card.left + g._fullLayout._size.l, gaps = yt.filter(y => y.r <= edge + 1).map(y => edge - y.r);
    if (gaps.length && Math.min(...gaps) < 6) bad.push('labels touch the plot');
    out.push({page, title, names: names.length, bad});
  }
}
const p = document.createElement('pre'); p.id = 'MEASURED'; p.textContent = JSON.stringify(out); document.body.appendChild(p);
}, 1000));</script>"""


@pytest.mark.skipif(BROWSER is None, reason="needs Edge or Chrome")
@pytest.mark.parametrize("width", [500, 1100, 1440, 1920, 2560])
def test_chart_text_does_not_overlap(width, tmp_path):
    page = PAGE.read_text(encoding="utf-8")
    end = page.rindex("</body>")
    copy = tmp_path / "page.html"
    copy.write_text(page[:end] + MEASURE.replace("of PAGES", "of " + json.dumps(PAGES)) + page[end:], encoding="utf-8")
    done = subprocess.run([BROWSER, "--headless=new", "--disable-gpu", f"--user-data-dir={tmp_path / 'profile'}", f"--window-size={width},1000",
                           "--virtual-time-budget=60000", "--dump-dom", copy.as_uri()], stdin=subprocess.DEVNULL, capture_output=True, timeout=180)
    found = re.search(r'<pre id="MEASURED">(.*?)</pre>', done.stdout.decode("utf-8", "replace"), re.S)
    assert found, "the page did not finish loading"
    charts = json.loads(html.unescape(found[1]))
    assert len(charts) > 30 and all(c["names"] >= 2 for c in charts)
    assert [(c["page"], c["title"], c["bad"]) for c in charts if c["bad"]] == []
