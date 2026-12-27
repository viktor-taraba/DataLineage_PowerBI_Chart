import { describe, expect, it } from "vitest";
import { buildGraph, DEFAULT_BUILD, EdgeRow, OP } from "../src/graph";
import {
    basicInFilter, decodeCrossFilter, encodeCrossFilter, filterTarget, hasActiveJsonFilter, normLinkId, planChain, planNodes, valuesSignature,
} from "../src/linkfilter";

function row(source: string, target: string, rowIndex: number, linkId: string | number | null | undefined, extra: Partial<EdgeRow> = {}): EdgeRow {
    return { source, target, lineageType: "TP", ops: OP.S, rowIndex, linkId, ...extra };
}

const CHAIN = new Set(["a", "p", "b"]);

describe("planChain: «Вибрати ланцюжок» — один фільтр за ІД", () => {
    it("ІД рядків, у яких обидва кінці в ланцюжку", () => {
        const rows = [row("a", "p", 0, 10), row("p", "b", 1, 11), row("b", "x", 2, 12)];
        expect(planChain(rows, CHAIN, true)).toEqual({ values: [10, 11], rows: 2, shared: 0, examples: [] });
    });

    it("ІД, що повторюється в кількох рядках ланцюжка, передається один раз", () => {
        const rows = [row("a", "p", 0, "L1"), row("a", "p", 1, "L1", { ops: OP.I }), row("p", "b", 2, "L2")];
        const plan = planChain(rows, CHAIN, true);
        expect(plan.values).toEqual(["L1", "L2"]);
        expect(plan.rows).toBe(3);
    });

    it("ІД, що трапляється і поза ланцюжком, лишається у фільтрі, але рахується як неточний", () => {
        const rows = [row("a", "p", 0, 7), row("p", "b", 1, 8), row("b", "x", 2, 8)];
        expect(planChain(rows, CHAIN, true)).toMatchObject({ values: [7, 8], shared: 1, examples: [8] });
    });

    it("плану без ІД не буває: null у фільтр не потрапляє, окремого лічильника рядків без ІД немає", () => {
        // Рядки без ІД відкидає visual.readRows (тест у visual-data.test.ts); тут — лише захист від null у значеннях.
        const plan = planChain([row("a", "p", 0, 7), row("p", "b", 1, null)], CHAIN, true);
        expect(plan.values).toEqual([7]);
        expect(plan).not.toHaveProperty("nulls");
    });

    it("без видалених: зв'язок з видаленим кінцем не потрапляє у фільтр", () => {
        const rows = [row("a", "p", 0, 1), row("p", "b", 1, 2, { targetDeleted: true })];
        expect(planChain(rows, CHAIN, false).values).toEqual([1]);
        expect(planChain(rows, CHAIN, true).values).toEqual([1, 2]);
        const shared = [row("a", "p", 0, 1), row("p", "b", 1, 1, { targetDeleted: true })];
        expect(planChain(shared, CHAIN, false).shared).toBe(1);
    });

    it("порожній ланцюжок дає порожній список; рядок і число — різні значення", () => {
        expect(planChain([row("x", "y", 0, 1)], CHAIN, true).values).toEqual([]);
        expect(planChain([row("a", "p", 0, 1), row("p", "b", 1, "1")], CHAIN, true).values).toEqual([1, "1"]);
    });
});

describe("planNodes: клік по вузлу — теж один фільтр за ІД", () => {
    const rows = [row("a", "p", 0, 1), row("p", "b", 1, 2), row("b", "x", 2, 3), row("y", "z", 3, 4)];
    it("ІД рядків, де об'єкт є Source або Target", () => {
        expect(planNodes(rows, new Set(["p"])).values).toEqual([1, 2]);
        expect(planNodes(rows, new Set(["b"])).values).toEqual([2, 3]);
    });
    it("кілька об'єктів (Ctrl+клік) — об'єднання без повторів", () => {
        expect(planNodes(rows, new Set(["p", "b"])).values).toEqual([1, 2, 3]);
    });
    it("невідомий об'єкт — порожній фільтр", () => {
        expect(planNodes(rows, new Set(["nope"])).values).toEqual([]);
    });
});

describe("який фільтр діє — збережене значення", () => {
    it("кодується й розкодовується", () => {
        expect(decodeCrossFilter(encodeCrossFilter({ kind: "chain" }))).toEqual({ kind: "chain" });
        expect(decodeCrossFilter(encodeCrossFilter({ kind: "nodes", ids: ["dw.T", "etl.P"] }))).toEqual({ kind: "nodes", ids: ["dw.T", "etl.P"] });
        expect(encodeCrossFilter({ kind: "none" })).toBe("");
    });
    it("порожнє, невідоме чи зіпсоване значення — немає", () => {
        expect(decodeCrossFilter(undefined)).toEqual({ kind: "none" });
        expect(decodeCrossFilter("")).toEqual({ kind: "none" });
        expect(decodeCrossFilter("nodes:{bad")).toEqual({ kind: "none" });
        expect(decodeCrossFilter(42)).toEqual({ kind: "none" });
    });
});

describe("ІД зв'язку і граф", () => {
    it("кілька рядків з різними ІД для тієї самої пари дають одне ребро", () => {
        const g = buildGraph([row("a", "p", 0, 1), row("a", "p", 1, 2, { ops: OP.I })], DEFAULT_BUILD);
        expect(g.edges.size).toBe(1);
    });
});

describe("normLinkId", () => {
    it("приймає числа й непорожні рядки", () => {
        expect(normLinkId(5)).toBe(5);
        expect(normLinkId(0)).toBe(0);
        expect(normLinkId("x")).toBe("x");
        expect(normLinkId("")).toBeNull();
        expect(normLinkId(null)).toBeNull();
        expect(normLinkId(undefined)).toBeNull();
        expect(normLinkId(NaN)).toBeNull();
        expect(normLinkId(true)).toBeNull();
    });
});

describe("filterTarget", () => {
    it("бере таблицю й колонку з виразу", () => {
        expect(filterTarget({ queryName: "x.y", expr: { source: { entity: "Lineage Edges" }, ref: "Link ID" } }))
            .toEqual({ table: "Lineage Edges", column: "Link ID" });
    });
    it("або з queryName", () => {
        expect(filterTarget({ queryName: "lineage.link_id" })).toEqual({ table: "lineage", column: "link_id" });
        expect(filterTarget({ queryName: "Sum(lineage.link_id)" })).toEqual({ table: "lineage", column: "link_id" });
        expect(filterTarget({ queryName: "lineage.col.with.dots" })).toEqual({ table: "lineage", column: "col.with.dots" });
        expect(filterTarget({ queryName: "nodot" })).toBeNull();
        expect(filterTarget(undefined)).toBeNull();
    });
});

describe("basicInFilter і підписи", () => {
    it("будує базовий фільтр In", () => {
        const f = basicInFilter({ table: "t", column: "c" }, [1, 2]);
        expect(f).toMatchObject({ target: { table: "t", column: "c" }, filterType: 1, operator: "In", values: [1, 2] });
    });
    it("підпис залежить від набору й порядку", () => {
        expect(valuesSignature([1, 2])).toBe(valuesSignature([1, 2]));
        expect(valuesSignature([1, 2])).not.toBe(valuesSignature([1, 3]));
        expect(valuesSignature([1])).not.toBe(valuesSignature(["1"]));
    });
    it("розпізнає збережений фільтр", () => {
        expect(hasActiveJsonFilter(undefined)).toBe(false);
        expect(hasActiveJsonFilter([])).toBe(false);
        expect(hasActiveJsonFilter([{ operator: "In", values: [] }])).toBe(false);
        expect(hasActiveJsonFilter([{ operator: "In", values: [1] }])).toBe(true);
    });
});
