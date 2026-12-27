"""Збирає demo/DWH-Lineage-Help-demo.html: довідка з живими прикладами без Power BI."""
import subprocess, pathlib, os
root = pathlib.Path(__file__).resolve().parent.parent
esbuild = os.environ.get("ESBUILD", "npx esbuild")
lessc = os.environ.get("LESSC", "npx lessc")
js = subprocess.check_output(f"{esbuild} demo/demo.ts --bundle --format=iife --target=es2020", shell=True, cwd=root).decode()
css = subprocess.check_output(f"{lessc} style/visual.less", shell=True, cwd=root).decode()
html = f"""<!DOCTYPE html>
<html lang="uk"><head><meta charset="utf-8"><title>DWH Lineage — Довідка (демо)</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>body{{margin:0;padding:16px;background:#F3F2F1}}
.frame{{border:1px solid #E1DFDD;border-radius:6px;overflow:hidden;background:#fff}}
{css}</style></head>
<body><div class="frame"><div id="app"></div></div>
<script>{js}</script></body></html>"""
(root / "demo" / "DWH-Lineage-Help-demo.html").write_text(html, encoding="utf-8")
print("ok", len(html))
