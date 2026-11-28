"""Package the html/js/css into a single file."""
import argparse
from pathlib import Path
import re

parser = argparse.ArgumentParser(description="Bundle HTML, CSS, and JS into a standalone file.")
parser.add_argument(
    "-o", "--output",
    default="hockey-shifts.html",
    help="Output HTML filename (default: hockey-shifts.html)"
)
args = parser.parse_args()

html = Path("index.html").read_text(encoding="utf-8")
css = Path("style.css").read_text(encoding="utf-8")
js = Path("app.js").read_text(encoding="utf-8")

# Inline CSS and JS
html = html.replace('<link rel="stylesheet" href="style.css">', f"<style>\n{css}\n</style>")
html = html.replace('<script src="app.js"></script>', f"<script>\n{js}\n</script>")

# Strip PWA manifest and service worker tags so local file:// mode runs cleanly
html = re.sub(r'\s*<link rel="manifest"[^>]*>', "", html)
html = re.sub(r'\s*<script>\s*if\s*\(\'serviceWorker\'[\s\S]*?</script>', "", html)

out_path = Path(args.output)
out_path.write_text(html, encoding="utf-8")
print(f"Built {out_path} successfully.")
