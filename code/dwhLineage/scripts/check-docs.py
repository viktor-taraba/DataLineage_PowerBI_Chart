"""Перевірка документації: внутрішні посилання (#якір, файл, файл#якір) у README.md, CHANGELOG.md,
docs/*.md ведуть на наявні файли й заголовки; з --old README.old.md — кожен непорожній рядок старого README
є в одному з нових файлів (рядки таблиці історії версій звіряються за текстом запису).
Запуск: python3 scripts/check-docs.py [--old шлях-до-старого-README]"""
import re, sys, pathlib
root = pathlib.Path(__file__).resolve().parent.parent
files = [root / "README.md", root / "CHANGELOG.md"] + sorted((root / "docs").glob("*.md"))

def slug(h: str) -> str:
    # Якір як у GitHub: нижній регістр, без розділових знаків, пробіли → «-».
    s = h.strip().lower()
    s = re.sub(r"[^\w\- ]", "", s, flags=re.UNICODE)
    return s.replace(" ", "-")

def anchors(p: pathlib.Path) -> set:
    out, seen = set(), {}
    in_code = False
    for line in p.read_text(encoding="utf-8").split("\n"):
        if line.startswith("```"): in_code = not in_code
        if in_code: continue
        m = re.match(r"^(#{1,6}) (.+)$", line)
        if m:
            a = slug(m.group(2))
            n = seen.get(a, 0); seen[a] = n + 1
            out.add(a if n == 0 else f"{a}-{n}")
    return out

bad = 0
for f in files:
    text = f.read_text(encoding="utf-8")
    for m in re.finditer(r"\]\(([^)\s]+)\)", text):
        link = m.group(1)
        if re.match(r"^[a-z]+:", link): continue  # http(s), mailto
        path, _, anchor = link.partition("#")
        target = (f.parent / path).resolve() if path else f
        if not target.exists():
            print(f"НЕМАЄ ФАЙЛУ: {f.name}: {link}"); bad += 1; continue
        if anchor and target.suffix == ".md" and anchor not in anchors(target):
            print(f"НЕМАЄ ЗАГОЛОВКА: {f.name}: {link}"); bad += 1
print(f"посилання: {'OK' if not bad else str(bad) + ' помилок'}")

if "--old" in sys.argv:
    old = pathlib.Path(sys.argv[sys.argv.index("--old") + 1]).read_text(encoding="utf-8").split("\n")
    new_text = "\n".join(p.read_text(encoding="utf-8") for p in files)
    new_lines = set(l.strip() for l in new_text.split("\n"))
    missing = []
    for l in old:
        s = l.strip()
        if not s or s in ("---", "|---|---|") or s in new_lines: continue
        m = re.match(r"^\| ([0-9.]+) \| (.*) \|$", s)  # рядок таблиці історії → розділ CHANGELOG
        if m and m.group(2) in new_lines: continue
        missing.append(s)
    print(f"рядків старого README, яких немає в нових файлах: {len(missing)}")
    for s in missing: print("  −", s[:160])
sys.exit(1 if bad else 0)
