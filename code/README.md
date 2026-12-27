# Код візуалів

| Папка | Візуал | Версія |
|---|---|---|
| `dwhLineage/` | DWH Lineage (основний) | 1.35 |
| `dwhLineageHelp/` | DWH Lineage — Довідка | 1.19 |

Файли ті самі, що в архівах `DWH-Lineage-source.zip` і `DWH-Lineage-Help-source.zip`. Тут не повторюються:

- README, CHANGELOG і `docs/` — вони в корені репозиторію й у папці довідки;
- зібрані демо-сторінки — їх створюють `npm run demo` і `npm run demo:host`.

Папки мають лежати поруч: довідка копіює спільний код із `../dwhLineage` командою `npm run sync`. Файли в
`dwhLineageHelp/src/engine/` і `dwhLineageHelp/style/engine.less` — ці копії, їх не редагують.

## Збірка

У папці візуалу:

```
npm install
npm test
npm run package   # пакет .pbiviz у dist/
```

Потрібні Node.js 20.19+, Python 3 і `powerbi-visuals-tools` (`npm i -g powerbi-visuals-tools`).
`dwhLineage/scripts/check-docs.py` перевіряє README і CHANGELOG поруч із кодом, тому працює лише в повній папці з архіву.
