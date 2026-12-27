"""Збирає demo/DWH-Lineage-demo.html: той самий код рендера, що й у візуалі, плюс демо-дані.
Потрібні esbuild (npx esbuild) та lessc (входить у powerbi-visuals-tools)."""
import subprocess, pathlib, os
root = pathlib.Path(__file__).resolve().parent.parent
esbuild = os.environ.get("ESBUILD", "npx esbuild")
lessc = os.environ.get("LESSC", "npx lessc")
js = subprocess.check_output(f"{esbuild} demo/demo.ts --bundle --format=iife --target=es2020", shell=True, cwd=root).decode()
css = subprocess.check_output(f"{lessc} style/visual.less", shell=True, cwd=root).decode()
html = f"""<!DOCTYPE html>
<html lang="uk"><head><meta charset="utf-8"><title>DWH Lineage — демо</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>body{{margin:0;padding:16px;background:#fff;font-family:'Segoe UI',helvetica,arial,sans-serif}}
.frame{{border:1px solid #E1DFDD;border-radius:6px;overflow:hidden}}
html.dl-page-dark body{{background:#111}} html.dl-page-dark .frame{{border-color:#3B3A39}}
{css}</style></head>
<body><div class="frame"><div id="app"></div></div>
<script>{js}</script></body></html>"""
(root / "demo" / "DWH-Lineage-demo.html").write_text(html, encoding="utf-8")
print("ok", len(html))
