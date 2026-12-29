"""Puts src/core.js, src/app.js and src/sample.json into src/template.html and writes index.html."""
import re
from pathlib import Path

src = Path(__file__).parent / "src"
read = lambda name: (src / name).read_text(encoding="utf-8")
core = re.sub(r"^export ", "", read("core.js"), flags=re.M)
page = read("template.html")
for mark, text in {
    "/*CORE*/": core,
    "/*APP*/": read("app.js"),
    "/*SAMPLE*/": read("sample.json").replace("<", "\\u003c"),
}.items():
    page = page.replace(mark, text)
(src.parent / "index.html").write_text(page, encoding="utf-8")
print("Wrote index.html")
