"""Checks the repo's writing: short sentences, no filler, working links, a correct test count."""
import re
import subprocess
import sys

import pytest
from conftest import ROOT

SKILLS = ROOT / ".claude" / "skills"
DOCS = [ROOT / "README.md", ROOT / "docs" / "ai-log.md", ROOT / "docs" / "reviews" / "README.md",
        *sorted((SKILLS / "vpic-project").rglob("*.md"))]
BANNED = ("certainly", "here is", "in conclusion", "important to note", "delve", "tapestry", "fast-paced world")


def sentences(path):
    text = path.read_text(encoding="utf-8")
    text = re.sub(r"\A---.*?\n---\n", "", text, flags=re.S)          # skill header
    text = re.sub(r"```.*?```", "", text, flags=re.S)
    text = re.split(r"\n## Sources\n", text)[0]                      # citations keep their full titles
    text = re.sub(r"!\[[^\]]*\]\([^)]*\)", "", text)
    text = re.sub(r"\[([^\]]*)\]\([^)]*\)", r"\1", text)
    text = re.sub(r"`[^`]*`", "CODE", text)
    for line in text.splitlines():
        if line.startswith("#"):
            continue
        for cell in line.strip().strip("|").split("|"):
            cell = re.sub(r"^\s*(?:[-*>]|\d+\.)\s+", "", cell.replace("**", ""))
            yield from (s for s in re.split(r"(?<=[.?!:])\s+", cell.strip()) if s)


@pytest.mark.parametrize("path", DOCS, ids=lambda p: p.relative_to(ROOT).as_posix())
def test_writing_is_concise(path):
    long = [s for s in sentences(path) if len(re.findall(r"[\w’'%$.,+-]*\w[\w’'%$.,+-]*", s)) >= 15]
    assert not long, "Sentences must stay under 15 words:\n" + "\n".join(long)
    text = path.read_text(encoding="utf-8").lower()
    assert not [w for w in BANNED if re.search(rf"\b{w}\b", text)]


@pytest.mark.parametrize("path", DOCS, ids=lambda p: p.relative_to(ROOT).as_posix())
def test_local_links_work(path):
    text = path.read_text(encoding="utf-8")
    heads = {re.sub(r"[^\w\s-]", "", h.lower()).strip().replace(" ", "-") for h in re.findall(r"^#+ (.+)$", text, flags=re.M)}
    for link in re.findall(r"\]\(([^)\s]+)\)", text):
        if link.startswith("#"):
            assert link[1:] in heads, link
        elif "://" not in link:
            assert (path.parent / link.split("#")[0]).exists(), link


def test_readme_states_the_right_number_of_tests():
    out = subprocess.run([sys.executable, "-m", "pytest", str(ROOT / "tests"), "--collect-only", "-q", "-p", "no:cacheprovider"],
                         stdin=subprocess.DEVNULL, capture_output=True, text=True, cwd=ROOT).stdout
    count = int(re.search(r"(\d+) tests collected", out)[1])
    assert f"{count} automated tests" in (ROOT / "README.md").read_text(encoding="utf-8")
