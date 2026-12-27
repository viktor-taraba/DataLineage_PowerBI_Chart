import { describe, expect, it } from "vitest";
import { buildGraph, computeLineage, DEFAULT_BUILD, EdgeRow, fillChainGraph, OP, searchNodes } from "../src/graph";
import { parseFlag } from "../src/format";
import { impactRows } from "../src/tables";
import { planChain } from "../src/linkfilter";

const K = (a: string, b: string): string => a + "\u0001" + b;

function row(source: string, target: string, lineageType: string, ops: number, rowIndex: number,
    sourceDeleted = false, targetDeleted = false, extra: Partial<EdgeRow> = {}): EdgeRow {
    return { source, target, lineageType, ops, rowIndex, sourceDeleted, targetDeleted, ...extra };
}

/** stg.Old і dw.vw_Legacy видалено; решта об'єктів діючі. */
function rows(): EdgeRow[] {
    return [
        row("stg.Orders", "etl.usp_Load", "TP", OP.S, 0, false, false, { sourceSizeMb: 10 }),
        row("dw.Fact", "etl.usp_Load", "TP", OP.I, 1),
        row("stg.Old", "etl.usp_Load", "TP", OP.S, 2, true, false, { sourceSizeMb: 999 }),
        row("dw.Fact", "dw.vw_Sales", "TV", OP.S, 3),
        row("dw.Fact", "dw.vw_Legacy", "TV", OP.S, 4, false, true),
        // зв'язок двох видалених об'єктів
        row("dw.vw_Legacy", "rpt.vw_Old", "VV", OP.S, 5, true, false),
        // видалена процедура читала діючу таблицю
        row("dw.Fact", "etl.usp_Old", "TP", OP.S, 6, false, true),
    ];
}

describe("поля «Source видалено» і «Target видалено»", () => {
    const g = buildGraph(rows(), DEFAULT_BUILD);

    it("видалені — об'єкти, позначені в полі свого кінця зв'язку", () => {
        expect(g.hasDeleted).toBe(true);
        expect(g.nodes.get("stg.Old").deleted).toBe(true);
        expect(g.nodes.get("dw.vw_Legacy").deleted).toBe(true);
        expect(g.nodes.get("etl.usp_Old").deleted).toBe(true);
        expect(g.nodes.get("dw.Fact").deleted).toBeFalsy();
        // rpt.vw_Old ніде не позначено як видалений: діючий, хоч його єдиний зв'язок зник
        expect(g.nodes.get("rpt.vw_Old").deleted).toBeFalsy();
    });

    it("об'єкт, позначений як видалений хоча б в одному рядку, видалений", () => {
        const mixed = buildGraph([row("a.T", "a.P", "TP", OP.S, 0, true), row("a.T", "a.V", "TV", OP.S, 1, false)], DEFAULT_BUILD);
        expect(mixed.nodes.get("a.T").deleted).toBe(true);
        expect(mixed.withoutDeleted().nodes.has("a.T")).toBe(false);
    });

    it("зв'язок видалено, якщо видалено хоча б один із двох об'єктів", () => {
        expect(g.edges.get(K("stg.Old", "etl.usp_Load")).deleted).toBe(true);
        expect(g.edges.get(K("dw.Fact", "dw.vw_Legacy")).deleted).toBe(true);
        expect(g.edges.get(K("dw.vw_Legacy", "rpt.vw_Old")).deleted).toBe(true);
        expect(g.edges.get(K("dw.Fact", "etl.usp_Old")).deleted).toBe(true);
        expect(g.edges.get(K("dw.Fact", "dw.vw_Sales")).deleted).toBeFalsy();
        expect(g.edges.get(K("etl.usp_Load", "dw.Fact")).deleted).toBeFalsy();
    });

    it("граф без видалених не має видалених об'єктів і їхніх зв'язків", () => {
        const a = g.withoutDeleted();
        ["stg.Old", "dw.vw_Legacy", "etl.usp_Old"].forEach(id => expect(a.nodes.has(id), id).toBe(false));
        // rpt.vw_Old мав лише зв'язок з видаленою view — у графі без видалених його немає
        expect(a.nodes.has("rpt.vw_Old")).toBe(false);
        expect(a.nodes.get("dw.Fact").children.has("dw.vw_Legacy")).toBe(false);
        expect(Array.from(a.nodes.values()).some(n => n.deleted)).toBe(false);
        expect(Array.from(a.edges.values()).some(e => e.deleted)).toBe(false);
        expect(a.hasDeleted).toBe(true); // щоб кнопка «Видалені» лишалася видимою
    });

    it("граф без видалених рахується один раз", () => {
        expect(g.withoutDeleted()).toBe(g.withoutDeleted());
    });

    it("без видалених об'єктів немає ні прапорця, ні похідного графа", () => {
        const plain = buildGraph(rows().map(r => ({ ...r, sourceDeleted: false, targetDeleted: false })), DEFAULT_BUILD);
        expect(plain.hasDeleted).toBeFalsy();
        expect(plain.withoutDeleted).toBeUndefined();
    });

    it("підграф модифікацій зберігає прапорець", () => {
        expect(fillChainGraph(g).hasDeleted).toBe(true);
    });

    it("пошук у графі без видалених не знаходить видалений об'єкт", () => {
        expect(searchNodes(g, "Old", null).total).toBe(3);
        expect(searchNodes(g.withoutDeleted(), "Old", null).total).toBe(0);
    });

    it("список впливу позначає видалені об'єкти й зв'язки до них", () => {
        const lin = computeLineage(g, "dw.Fact", 2, 2);
        const list = impactRows(g, lin);
        const legacy = list.find(r => r.id === "dw.vw_Legacy");
        expect(legacy.deleted).toBe(true);
        expect(legacy.link.deleted).toBe(true);
        expect(list.find(r => r.id === "dw.vw_Sales").deleted).toBeFalsy();
    });

    it("крос-фільтр без видалених пропускає рядки з видаленим Source чи Target", () => {
        const ids = new Set(["stg.Orders", "stg.Old", "etl.usp_Load", "dw.Fact", "dw.vw_Sales", "dw.vw_Legacy", "rpt.vw_Old", "etl.usp_Old"]);
        const withIds = rows().map((r, i) => ({ ...r, linkId: 100 + i }));
        expect(planChain(withIds, ids, true).values).toEqual([100, 101, 102, 103, 104, 105, 106]);
        expect(planChain(withIds, ids, false).values).toEqual([100, 101, 103]);
    });

    it("значення полів — лише 1 / 0 або true / false", () => {
        [1, "1", true, "true", "TRUE", " 1 "].forEach(v => expect(parseFlag(v), String(v)).toBe(true));
        [0, "0", false, "false", "", null, undefined, 2, "yes", "так"].forEach(v => expect(parseFlag(v), String(v)).toBe(false));
    });
});
