"""Inline src/js/*.js into a single playable HTML.

  src/index.html  ->  tidelands.html   (no external files, no network)
  tidelands.html  ->  index.html       (github pages entry, meta-refresh redirect)

Usage: python tools/build.py
"""
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "src", "index.html")
OUT = os.path.join(ROOT, "tidelands.html")
INDEX = os.path.join(ROOT, "index.html")


def read(path):
    with open(path, "r", encoding="utf-8") as f:
        return f.read()


def inline(html):
    pattern = re.compile(r'<script src="([^"]+)\.js"></script>')

    def repl(m):
        path = os.path.join(ROOT, "src", m.group(1) + ".js")
        code = read(path)
        return "<script>\n" + code + "\n</script>"

    out, n = pattern.subn(repl, html)
    if not n:
        raise SystemExit("no <script src> tags found in src/index.html")
    return out


def main():
    html = inline(read(SRC))
    for path in (OUT, INDEX):
        with open(path, "w", encoding="utf-8", newline="\n") as f:
            f.write(html)
    print("tidelands.html  %.1f KB" % (os.path.getsize(OUT) / 1024))
    print("index.html      %.1f KB" % (os.path.getsize(INDEX) / 1024))
    return 0


if __name__ == "__main__":
    sys.exit(main())
