"""Копіює рушій малювання з основного візуалу (../dwhLineage) у src/engine/ і style/engine.less.
Довідка показує живі приклади тим самим кодом, що й основний візуал, тож після змін в основному
візуалі запустіть `npm run sync` (робиться автоматично в `npm run package`)."""
import pathlib, re, shutil
root = pathlib.Path(__file__).resolve().parent.parent
main = (root.parent / "dwhLineage").resolve()
eng = root / "src" / "engine"
eng.mkdir(parents=True, exist_ok=True)
HEADER = "// Згенеровано scripts/sync-engine.py з ../dwhLineage — не редагуйте тут.\n"
for name in ["graph", "layout", "renderer", "tables", "tableviews", "format", "limits", "theme", "delay"]:
    (eng / f"{name}.ts").write_text(HEADER + (main / "src" / f"{name}.ts").read_text(encoding="utf-8"), encoding="utf-8")
data = (main / "demo" / "data.ts").read_text(encoding="utf-8").replace('from "../src/graph"', 'from "./graph"')
(eng / "demoData.ts").write_text(HEADER + data, encoding="utf-8")
(root / "style" / "engine.less").write_text(HEADER + (main / "style" / "visual.less").read_text(encoding="utf-8"), encoding="utf-8")
print("engine synced from", main)
