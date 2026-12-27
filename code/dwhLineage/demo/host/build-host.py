"""Збирає demo/DWH-Lineage-host.html: справжній src/visual.ts у імітації Power BI (test/fake-host.ts).
Один HTML-файл без зовнішніх запитів. Потрібні esbuild (npx esbuild) і lessc (входить у powerbi-visuals-tools).
Синтетичний набір генерується в браузері (test/synthetic.ts, фіксований seed) і у файл не потрапляє."""
import subprocess, pathlib, os
root = pathlib.Path(__file__).resolve().parent.parent.parent
esbuild = os.environ.get("ESBUILD", "npx esbuild")
lessc = os.environ.get("LESSC", "npx lessc")
# powerbi-visuals-api містить лише типи: значення const enum беремо із заглушки тестів.
# Стилі візуалу (import .less у visual.ts) вбудовуються окремо через lessc, тому для esbuild .less порожній.
js = subprocess.check_output(
    f"{esbuild} demo/host/host.ts --bundle --format=iife --target=es2020 --alias:powerbi-visuals-api=./test/pbi-shim.ts --loader:.less=empty",
    shell=True, cwd=root).decode()
css = subprocess.check_output(f"{lessc} style/visual.less", shell=True, cwd=root).decode()
page_css = (root / "demo" / "host" / "host.css").read_text(encoding="utf-8")
body = (root / "demo" / "host" / "host.html").read_text(encoding="utf-8")
html = f"""<!DOCTYPE html>
<html lang="uk"><head><meta charset="utf-8"><title>DWH Lineage — імітація Power BI</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>{page_css}
{css}</style></head>
<body>{body}
<script>{js}</script></body></html>"""
out = root / "demo" / "DWH-Lineage-host.html"
out.write_text(html, encoding="utf-8")
print("ok", out.name, len(html))
