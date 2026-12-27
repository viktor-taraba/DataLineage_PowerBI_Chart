import { describe, expect, it } from "vitest";
import { computeLineage, fillChainGraph, OP } from "../src/graph";
import {
    cellKey, cellLabel, filterImpact, impactCounts, ImpactRow, impactRows, opsMatrix, sortImpact, UNKNOWN_WRITE,
} from "../src/tables";
import { DEMO, graph, rows } from "./helpers";

const g = graph(DEMO);
const linAll = computeLineage(g, "dw.FactSales", Infinity, Infinity);

describe("impactRows — список впливу: рядок на кожен зв'язок", () => {
    const list = impactRows(g, linAll);
    const links = list.filter(r => r.other !== null);
    const edgesInChain = (lin: typeof linAll): string[] => {
        const out: string[] = [];
        lin.level.forEach((_, s) => g.nodes.get(s).children.forEach(t => { if (lin.level.has(t)) out.push(s + ">" + t); }));
        return out.sort();
    };
    const linkOf = (r: ImpactRow): string => (r.dir === "out" ? r.id + ">" + r.other : r.other + ">" + r.id);
    const find = (a: string, b: string) => links.find(r => linkOf(r) === a + ">" + b);

    it("кожен зв'язок між об'єктами ланцюжка — рівно один рядок, як ребра на графі", () => {
        expect(links.map(linkOf).sort()).toEqual(edgesInChain(linAll));
        expect(new Set(list.map(r => r.key)).size).toBe(list.length);
    });

    it("окремий рядок без зв'язку — лише для фокуса", () => {
        const plain = list.filter(r => r.other === null);
        expect(plain).toHaveLength(1);
        expect(plain[0].id).toBe("dw.FactSales");
        expect(plain[0].level).toBe(0);
    });

    it("кожен об'єкт ланцюжка є об'єктом хоча б одного рядка", () => {
        const ids = new Set(list.map(r => r.id));
        linAll.level.forEach((_, id) => expect(ids.has(id)).toBe(true));
        expect(impactCounts(list)).toEqual({ objects: linAll.level.size - 1, links: links.length });
    });

    it("об'єкт рядка — кінець, далі від фокуса; стрілка — напрямок даних", () => {
        const r = find("dw.FactSales", "dw.vw_FactSales_Enriched");
        expect(r.id).toBe("dw.vw_FactSales_Enriched");
        expect(r.level).toBe(1);
        expect(r.other).toBe("dw.FactSales");
        expect(r.otherLevel).toBe(0);
        expect(r.dir).toBe("in");
        expect(r.link).toEqual({ kind: "dep", ops: OP.S });
        const load = find("etl.usp_Load_FactSales", "dw.FactSales");
        expect(load.id).toBe("etl.usp_Load_FactSales");
        expect(load.dir).toBe("out");
        expect(load.link).toEqual({ kind: "write", ops: OP.I | OP.D });
        expect(find("stg.Orders", "etl.usp_Load_FactSales").link.kind).toBe("read");
    });

    it("зв'язки між об'єктами одного рівня й несусідніх рівнів теж є", () => {
        // Процедуру etl.P1 викликає etl.P2 того ж рівня; etl.P2 читає stg.A і пише в rpt.C,
        // який лежить на +2 від фокуса (зв'язок −1 → +2).
        const h = graph([
            ["stg.A", "etl.P1", "TP", "s"],
            ["dw.F", "etl.P1", "TP", "i"],
            ["dw.F", "etl.P2", "TP", "i"],
            ["etl.P2", "etl.P1", "PP", "c"],
            ["stg.A", "etl.P2", "TP", "s"],
            ["dw.F", "dw.V", "TV", "s"],
            ["dw.V", "rpt.C", "VT", "s"],
            ["rpt.C", "etl.P2", "TP", "i"],
        ]);
        const lin = computeLineage(h, "dw.F", Infinity, Infinity);
        const rows = impactRows(h, lin).filter(r => r.other !== null);
        const keyOf = (r: ImpactRow): string => (r.dir === "out" ? r.id + ">" + r.other : r.other + ">" + r.id);
        expect(rows.map(keyOf).sort()).toEqual([
            "dw.F>dw.V", "dw.V>rpt.C", "etl.P1>dw.F", "etl.P2>dw.F", "etl.P2>etl.P1", "etl.P2>rpt.C", "stg.A>etl.P1", "stg.A>etl.P2",
        ]);
        const call = rows.find(r => keyOf(r) === "etl.P2>etl.P1");
        expect(call.link.kind).toBe("call");
        expect(call.level).toBe(-1); // обидва на рівні −1: об'єкт рядка — Source (далі за потоком)
        expect(call.id).toBe("etl.P2");
        const cross = rows.find(r => keyOf(r) === "etl.P2>rpt.C"); // −1 → +2
        expect(cross.id).toBe("rpt.C");
        expect(cross.level).toBe(2);
        expect(cross.otherLevel).toBe(-1);
        expect(cross.dir).toBe("in");
        expect(cross.link.kind).toBe("write");
    });

    it("фільтр за назвою знаходить рядок і за зв'язаним об'єктом", () => {
        const h = graph([["dw.F", "etl.usp_Kpi", "TP", "s"], ["etl.usp_Kpi", "etl.usp_Other", "PP", "c"]]);
        const rows = impactRows(h, computeLineage(h, "dw.F", Infinity, Infinity));
        const hit = filterImpact(rows, null, "kpi");
        expect(hit.some(r => r.id === "etl.usp_Other" && r.other === "etl.usp_Kpi")).toBe(true);
    });

    it("зв'язок «джерело → залежний» через цикл: об'єкт рядка — залежний", () => {
        const h = graph([
            ["dw.F", "dw.V", "TV", "s"],
            ["dw.S", "dw.F", "TT", "s"],
            ["dw.S", "dw.V", "TV", "s"],
        ]);
        const lin = computeLineage(h, "dw.F", Infinity, Infinity);
        const r = impactRows(h, lin).find(x => x.other !== null && x.id === "dw.V" && x.other === "dw.S");
        expect(r.level).toBe(1);
        expect(r.otherLevel).toBe(-1);
        expect(r.dir).toBe("in");
    });

    it("за замовчуванням упорядковано за рівнем, рядки одного об'єкта поруч", () => {
        const levels = list.map(r => r.level);
        expect(levels).toEqual(levels.slice().sort((a, b) => a - b));
        const seen = new Set<string>();
        let prev = "";
        for (const r of list) {
            if (r.id !== prev) { expect(seen.has(r.id)).toBe(false); seen.add(r.id); prev = r.id; }
        }
    });

    it("кількість прямих зв'язків об'єкта", () => {
        expect(list[0].directDown).toBe(g.nodes.get(list[0].id).children.size);
    });

    it("сортування за назвою, зв'язаним об'єктом і типом, у зворотному напрямку", () => {
        const byName = sortImpact(list, "name", 1).map(r => r.id);
        expect(byName).toEqual(list.map(r => r.id).sort((a, b) => a.localeCompare(b)));
        const byOther = sortImpact(links, "other", 1).map(r => r.other);
        expect(byOther).toEqual(links.map(r => r.other).sort((a, b) => a.localeCompare(b)));
        const byTypeDesc = sortImpact(list, "type", -1);
        expect(byTypeDesc[0].type).toBe("P");
        expect(byTypeDesc[byTypeDesc.length - 1].type).toBe("T");
    });

    it("фільтр: типи — за об'єктом рядка, назва — за будь-яким кінцем, фокус лишається", () => {
        const views = filterImpact(list, new Set(["V"]), "");
        expect(views.every(r => r.type === "V" || (r.level === 0 && r.other === null))).toBe(true);
        expect(views.some(r => r.id === "dw.FactSales")).toBe(true);
        const kpi = filterImpact(list, null, "kpi");
        expect(kpi.every(r => r.other === null || r.id.toLowerCase().includes("kpi") || r.other.toLowerCase().includes("kpi"))).toBe(true);
        // процедура експорту видна і в рядку свого зв'язку з rpt.KpiSnapshot, і там, де її читає
        expect(kpi.some(r => r.id === "rpt.KpiSnapshot" && r.other === "rpt.usp_Export_Kpi")).toBe(true);
    });

    it("поважає обмеження глибини", () => {
        const lin1 = computeLineage(g, "dw.FactSales", 1, 1);
        const rows1 = impactRows(g, lin1);
        expect(rows1.every(r => Math.abs(r.level) <= 1 && (r.otherLevel === undefined || Math.abs(r.otherLevel) <= 1))).toBe(true);
        expect(rows1.filter(r => r.other !== null).map(linkOf).sort()).toEqual(edgesInChain(lin1));
    });
});

describe("opsMatrix — матриця операцій", () => {
    const m = opsMatrix(g, linAll, { types: null, maxProcs: 100, maxObjects: 100 });

    it("рядки — процедури ланцюжка, колонки — таблиці та views з операціями", () => {
        expect(m.procs).toContain("etl.usp_Load_FactSales");
        expect(m.procs).toContain("mart.usp_Build_SalesAgg");
        expect(m.objects).toContain("dw.FactSales");
        expect(m.objects).toContain("dw.vw_FactSales_Enriched");
        expect(m.objects.some(o => g.nodes.get(o).type === "P")).toBe(false);
    });

    it("клітинки: читання — S, модифікація — її операції, злиті — разом", () => {
        expect(m.cells.get(cellKey("etl.usp_Load_FactSales", "stg.Orders"))).toBe(OP.S);
        expect(m.cells.get(cellKey("etl.usp_Load_FactSales", "dw.FactSales"))).toBe(OP.I | OP.D);
        expect(m.cells.get(cellKey("etl.usp_Update_DimCustomer_Scd", "dw.DimCustomer"))).toBe(OP.S | OP.I | OP.U);
        expect(m.cells.get(cellKey("mart.usp_Build_SalesAgg", "dw.vw_FactSales_Enriched"))).toBe(OP.S);
    });

    it("порядок за рівнем, потім за назвою", () => {
        const lv = m.procs.map(p => linAll.level.get(p));
        expect(lv).toEqual(lv.slice().sort((a, b) => a - b));
    });

    it("фільтр типів обмежує колонки", () => {
        const onlyViews = opsMatrix(g, linAll, { types: new Set(["V"]), maxProcs: 100, maxObjects: 100 });
        expect(onlyViews.objects.every(o => g.nodes.get(o).type === "V")).toBe(true);
        expect(onlyViews.objects.length).toBeGreaterThan(0);
    });

    it("обмеження розміру лишає найбільш задіяні й повідомляє загальну кількість", () => {
        const small = opsMatrix(g, linAll, { types: null, maxProcs: 2, maxObjects: 3 });
        expect(small.procs).toHaveLength(2);
        expect(small.objects).toHaveLength(3);
        expect(small.totalProcs).toBe(m.procs.length);
        expect(small.totalObjects).toBe(m.objects.length);
        small.cells.forEach((_, k) => {
            const [p, o] = k.split("\u0001");
            expect(small.procs).toContain(p);
            expect(small.objects).toContain(o);
        });
    });

    it("у режимі «Тільки модифікації» матриця будується з підграфа", () => {
        const fill = fillChainGraph(g);
        const fm = opsMatrix(fill, computeLineage(fill, "dw.FactSales", Infinity, Infinity), { types: null, maxProcs: 100, maxObjects: 100 });
        expect(fm.objects).not.toContain("rpt.vw_Region_01");
    });

    it("модифікація без прапорців позначається M", () => {
        const g2 = graph([["etl.P", "dw.T", "PT"], ["stg.S", "etl.P", "TP"]]);
        const m2 = opsMatrix(g2, computeLineage(g2, "dw.T", Infinity, Infinity), { types: null, maxProcs: 9, maxObjects: 9 });
        expect(m2.cells.get(cellKey("etl.P", "dw.T"))).toBe(UNKNOWN_WRITE);
        expect(m2.cells.get(cellKey("etl.P", "stg.S"))).toBe(OP.S);
        expect(cellLabel(UNKNOWN_WRITE)).toBe("M");
    });

    it("cellLabel", () => {
        expect(cellLabel(OP.S)).toBe("S");
        expect(cellLabel(OP.S | OP.I | OP.U)).toBe("S·I·U");
        expect(cellLabel(OP.I | OP.TR)).toBe("I·TR");
    });
});

describe("лічильник списку", () => {
    it("окремо об'єкти й зв'язки, з правильними відмінками", async () => {
        const { TABLE_TEXT } = await import("../src/tableviews");
        expect(TABLE_TEXT.count(16, 16, 21, 21)).toBe("16 об'єктів · 21 зв'язок");
        expect(TABLE_TEXT.count(8, 16, 8, 21)).toBe("8 з 16 об'єктів · 8 з 21 зв'язку");
        expect(TABLE_TEXT.count(1, 1, 2, 2)).toBe("1 об'єкт · 2 зв'язки");
        expect(TABLE_TEXT.count(3, 11, 5, 111)).toBe("3 з 11 об'єктів · 5 з 111 зв'язків");
    });
});
