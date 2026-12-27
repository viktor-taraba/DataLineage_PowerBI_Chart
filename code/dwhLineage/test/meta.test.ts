import { describe, expect, it } from "vitest";
import { buildGraph, computeLineage, DEFAULT_BUILD, EdgeRow, fillChainGraph, schemaCounts, searchNodes } from "../src/graph";
import { fmtAgo, fmtDate, fmtInt, fmtSize, parseDate, parseNumber, plural } from "../src/format";
import { layoutLineage } from "../src/layout";
import { filterImpact, impactRows, opsMatrix, sortImpact } from "../src/tables";
import { DEMO, graph } from "./helpers";

const NB = "\u202F";

describe("format — числа", () => {
    it("fmtInt групує тисячі вузьким пробілом", () => {
        expect(fmtInt(0)).toBe("0");
        expect(fmtInt(999)).toBe("999");
        expect(fmtInt(1234567)).toBe(`1${NB}234${NB}567`);
        expect(fmtInt(-1500)).toBe(`−1${NB}500`);
    });


});

describe("format — розмір", () => {
    it("fmtSize переходить на ГБ і ТБ за основою 1 024", () => {
        expect(fmtSize(0)).toBe("0 МБ");
        expect(fmtSize(0.04)).toBe("< 0,1 МБ");
        expect(fmtSize(3.44)).toBe("3,4 МБ");
        expect(fmtSize(850)).toBe("850 МБ");
        expect(fmtSize(1024)).toBe("1 ГБ");
        expect(fmtSize(12595)).toBe("12,3 ГБ");
        expect(fmtSize(1024 * 1024 * 1.2)).toBe("1,2 ТБ");
        expect(fmtSize(250 * 1024)).toBe("250 ГБ");
    });
});

describe("format — дати", () => {
    const at = (y: number, m: number, d: number, h = 0, mi = 0) => new Date(y, m - 1, d, h, mi).getTime();

    it("fmtDate показує час, лише якщо він не північ", () => {
        expect(fmtDate(at(2026, 12, 5))).toBe("05.12.2026");
        expect(fmtDate(at(2026, 1, 9, 14, 5))).toBe("09.01.2026 14:05");
    });

    it("fmtAgo рахує календарні дні", () => {
        const now = at(2026, 12, 23, 9);
        expect(fmtAgo(at(2026, 12, 23, 1), now)).toBe("сьогодні");
        expect(fmtAgo(at(2026, 12, 22, 23), now)).toBe("вчора");
        expect(fmtAgo(at(2026, 12, 18), now)).toBe("5 днів тому");
        expect(fmtAgo(at(2026, 12, 21), now)).toBe("2 дні тому");
        expect(fmtAgo(at(2026, 9, 1), now)).toBe("3 міс. тому");
        expect(fmtAgo(at(2024, 6, 1), now)).toBe("2 р. тому");
        expect(fmtAgo(at(2027, 1, 1), now)).toBe("у майбутньому");
    });

    it("parseDate та parseNumber приймають значення Power BI і відкидають сміття", () => {
        const d = new Date(2026, 0, 2);
        expect(parseDate(d)).toBe(d.getTime());
        expect(parseDate(d.getTime())).toBe(d.getTime());
        expect(parseDate("2026-01-02T00:00:00Z")).toBe(Date.UTC(2026, 0, 2));
        expect(parseDate("не дата")).toBeUndefined();
        expect(parseDate(null)).toBeUndefined();
        expect(parseDate("")).toBeUndefined();
        expect(parseNumber("42")).toBe(42);
        expect(parseNumber(7)).toBe(7);
        expect(parseNumber("abc")).toBeUndefined();
        expect(parseNumber(null)).toBeUndefined();
    });
});

/** Рядки з метаданими: кількість рядків Source/Target і дата зміни зв'язку. */
function metaRows(): EdgeRow[] {
    const r = (source: string, target: string, lineageType: string, ops: number, extra: Partial<EdgeRow>, rowIndex: number): EdgeRow =>
        ({ source, target, lineageType, ops, rowIndex, ...extra });
    return [
        r("stg.Orders", "etl.usp_Load", "TP", 1, { modified: 100, sourceSizeMb: 12 }, 0),
        r("dw.Fact", "etl.usp_Load", "TP", 2, { modified: 300, sourceSizeMb: 900 }, 1),
        r("dw.Fact", "etl.usp_Load", "TP", 1, { modified: 200, sourceSizeMb: 850 }, 2), // читання того ж об'єкта
        r("dw.Fact", "rpt.vw_Sales", "TV", 1, {}, 3),
    ];
}

describe("метадані в графі", () => {
    const g = buildGraph(metaRows(), DEFAULT_BUILD);

    it("прапорці метаданих: є розмір і дати", () => {
        expect(g.hasSizes).toBe(true);
        expect(g.hasModified).toBe(true);
    });

    it("розмір — теж максимум; без поля розміру прапорець вимкнений", () => {
        expect(g.nodes.get("dw.Fact").sizeMb).toBe(900);
        expect(g.nodes.get("stg.Orders").sizeMb).toBe(12);
        expect(g.nodes.get("rpt.vw_Sales").sizeMb).toBeUndefined();
        expect(g.hasSizes).toBe(true);
        expect(graph(DEMO).hasSizes).toBeFalsy();
        expect(fillChainGraph(g).hasSizes).toBe(true);
    });

    it("читання й запис між тією ж парою зливаються, дата — найсвіжіша", () => {
        const writes = Array.from(g.edges.values()).filter(e => e.kind === "write");
        expect(writes).toHaveLength(1);
        expect(writes[0].modified).toBe(300);
    });

    it("ребро без дати не має modified", () => {
        const e = Array.from(g.edges.values()).find(x => x.target === "rpt.vw_Sales");
        expect(e.modified).toBeUndefined();
    });

    it("без полів метаданих прапорці вимкнені", () => {
        const plain = graph(DEMO);
        expect(plain.hasSizes).toBeFalsy();
        expect(plain.hasModified).toBeFalsy();
    });

    it("підграф модифікацій зберігає метадані", () => {
        const f = fillChainGraph(g);
        expect(f.hasSizes).toBe(true);
        expect(f.hasModified).toBe(true);
        expect(f.nodes.get("dw.Fact").sizeMb).toBe(900);
    });

    it("список впливу несе розмір і дату зв'язку, сортує їх з порожніми в кінці", () => {
        const lin = computeLineage(g, "etl.usp_Load", Infinity, Infinity);
        const list = impactRows(g, lin);
        const fact = list.find(r => r.id === "dw.Fact");
        expect(fact.modified).toBe(300);
        expect(fact.sizeMb).toBe(900);
        const bySize = sortImpact(list, "size", -1).map(r => r.id);
        expect(bySize.slice(0, 2)).toEqual(["dw.Fact", "stg.Orders"]);
        expect(sortImpact(list, "size", 1).slice(-1)[0].sizeMb).toBeUndefined();
        const byMod = sortImpact(list, "modified", -1).map(r => r.id);
        expect(byMod[0]).toBe("dw.Fact");
    });
});

describe("фільтр схем", () => {
    const g = graph(DEMO);

    it("schemaCounts рахує об'єкти за схемою, упорядковано за назвою", () => {
        const counts = schemaCounts(g);
        const names = counts.map(c => c[0]);
        expect(names).toEqual(names.slice().sort((a, b) => a.localeCompare(b)));
        const total = counts.reduce((s, c) => s + c[1], 0);
        expect(total).toBe(g.nodes.size);
        expect(counts.find(c => c[0] === "etl")[1]).toBeGreaterThan(0);
    });

    it("об'єкт без крапки в назві має порожню схему", () => {
        const counts = schemaCounts(graph([["Orders", "dw.vw_O", "TV", "s"]]));
        expect(counts).toEqual([["", 1], ["dw", 1]]);
    });

    it("пошук враховує обрані схеми", () => {
        const all = searchNodes(g, "", null, 1000);
        const dw = searchNodes(g, "", null, 1000, new Set(["dw"]));
        expect(dw.total).toBeGreaterThan(0);
        expect(dw.total).toBeLessThan(all.total);
        expect(dw.hits.every(h => h.id.startsWith("dw."))).toBe(true);
        const two = searchNodes(g, "", null, 1000, new Set(["dw", "etl"]));
        expect(two.total).toBe(dw.total + searchNodes(g, "", null, 1000, new Set(["etl"])).total);
    });

    it("список впливу фільтрується за схемами разом з типами", () => {
        const lin = computeLineage(g, "dw.FactSales", Infinity, Infinity);
        const list = impactRows(g, lin);
        const etl = filterImpact(list, null, "", new Set(["etl"]));
        expect(etl.length).toBeGreaterThan(0);
        expect(etl.every(r => r.schema === "etl" || r.level === 0)).toBe(true); // фокус лишається завжди
        expect(filterImpact(list, new Set(["T"]), "", new Set(["etl"])).map(r => r.id)).toEqual(["dw.FactSales"]);
        expect(filterImpact(list, null, "", null)).toHaveLength(list.length);
    });

    it("матриця лишає колонки лише з обраних схем", () => {
        const lin = computeLineage(g, "dw.FactSales", Infinity, Infinity);
        const all = opsMatrix(g, lin, { types: null, maxProcs: 100, maxObjects: 100 });
        const dw = opsMatrix(g, lin, { types: null, schemas: new Set(["dw"]), maxProcs: 100, maxObjects: 100 });
        expect(dw.objects.length).toBeGreaterThan(0);
        expect(dw.objects.length).toBeLessThanOrEqual(all.objects.length);
        expect(dw.objects.every(o => o.startsWith("dw."))).toBe(true);
    });

    it("при обрізанні колонки макет лишає об'єкти обраних схем", () => {
        const list: [string, string, string, string][] = [];
        for (let i = 0; i < 6; i++) list.push(["dw.Hub", `rpt.vw_${i}`, "TV", "s"]);
        for (let i = 0; i < 3; i++) list.push(["dw.Hub", `zz.vw_${i}`, "TV", "s"]);
        const hub = graph(list);
        const lin = computeLineage(hub, "dw.Hub", 0, 1);
        const base = { nodeWidth: 100, nodeHeight: 30, columnGap: 50, rowGap: 10, maxPerColumn: 3, maxVisible: 0, expandedLevels: new Set<number>() };
        const plain = Array.from(layoutLineage(hub, lin, base).nodes.keys()).filter(id => id !== "dw.Hub");
        expect(plain.every(id => id.startsWith("rpt."))).toBe(true); // без переваги — за назвою
        const pref = Array.from(layoutLineage(hub, lin, { ...base, prefer: id => id.startsWith("zz.") }).nodes.keys()).filter(id => id !== "dw.Hub");
        expect(pref.sort()).toEqual(["zz.vw_0", "zz.vw_1", "zz.vw_2"]);
    });
});

describe("plural — українська множина (єдина копія у format.ts)", () => {
    const f = (n: number): string => plural(n, "рівень", "рівні", "рівнів");
    it("0, 1, 2, 4, 5, 11, 12, 14, 21, 22, 25, 101, 111, 112", () => {
        const got = [0, 1, 2, 4, 5, 11, 12, 14, 21, 22, 25, 101, 111, 112].map(n => `${n} ${f(n)}`);
        expect(got).toEqual([
            "0 рівнів", "1 рівень", "2 рівні", "4 рівні", "5 рівнів", "11 рівнів", "12 рівнів", "14 рівнів",
            "21 рівень", "22 рівні", "25 рівнів", "101 рівень", "111 рівнів", "112 рівнів",
        ]);
    });
});
