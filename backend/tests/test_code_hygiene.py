"""Code hygiene guards for live backend modules (no utcnow, no debug print, clean CSS)."""
import re
from pathlib import Path

BACKEND_ROOT = Path(__file__).resolve().parents[1]
REPO_ROOT = BACKEND_ROOT.parent
APP_DIR = BACKEND_ROOT / "app"


def _live_backend_files():
    for path in sorted(APP_DIR.rglob("*.py")):
        parts = set(path.relative_to(APP_DIR).parts)
        if "scraper" in parts or "scripts" in parts or "tests" in parts or "__pycache__" in parts:
            continue
        yield path


def _strip_comments(line: str) -> str:
    return line.split("#", 1)[0]


def test_no_deprecated_utcnow_in_live_backend():
    """Live backend modules must use utc_now() or datetime.now(timezone.utc) instead of utcnow()."""
    offenders = []
    for path in _live_backend_files():
        for lineno, line in enumerate(path.read_text(encoding="utf-8").splitlines(), start=1):
            if "datetime.utcnow" in _strip_comments(line):
                offenders.append(f"{path.relative_to(BACKEND_ROOT)}:{lineno}: {line.strip()}")
    assert offenders == [], f"Deprecated datetime.utcnow found:\n" + "\n".join(offenders)


def test_no_debug_print_in_live_backend():
    """Live backend modules must use structured logging instead of print()."""
    offenders = []
    pattern = re.compile(r"\bprint\(")
    for path in _live_backend_files():
        for lineno, line in enumerate(path.read_text(encoding="utf-8").splitlines(), start=1):
            if pattern.search(_strip_comments(line)):
                offenders.append(f"{path.relative_to(BACKEND_ROOT)}:{lineno}: {line.strip()}")
    assert offenders == [], f"print() calls found:\n" + "\n".join(offenders)


def test_sponsor_editor_css_has_balanced_quotes():
    """Guard against stray quote in SponsorEditor.css that breaks Vite CSS bundling."""
    css_path = REPO_ROOT / "frontend" / "src" / "components" / "maintenance" / "SponsorEditor.css"
    if not css_path.exists():
        return
    content = css_path.read_text(encoding="utf-8")
    assert not content.rstrip().endswith('"')
    assert content.count('"') % 2 == 0
