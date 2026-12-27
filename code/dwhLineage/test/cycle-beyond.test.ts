import { describe, expect, it } from "vitest";
import { computeLineage } from "../src/graph";
import { layoutLineage } from "../src/layout";
import { graph } from "./helpers";

/**
 * Типовий цикл DWH: dw.T → dw.V1 (view читає таблицю), dw.V1 → etl.P (процедура читає view),
 * etl.P модифікує dw.T. dw.V1 водночас і залежний (1 крок униз), і джерело (2 кроки вгору) фокуса dw.T.
 * Далі вниз від dw.V1 є rpt.V2 → rpt.V3.
 */
const g = graph([
    ["dw.T", "dw.V1", "TV", "s"],
    ["dw.V1", "etl.P", "VP", "s"],
    ["dw.T", "etl.P", "TP", "i"],
    ["dw.V1", "rpt.V2", "VV", "s"],
    ["rpt.V2", "rpt.V3", "VV", "s"],
    ["src.S", "etl.P", "TP", "s"],
]);

describe("«+N» для вузла, що через цикл є і джерелом, і залежним", () => {
    it("відтворення: dw.V1 стоїть ліворуч, але його приховані залежні має показати «+N» униз", () => {
        const lin = computeLineage(g, "dw.T", 2, 1);
        expect(lin.level.get("dw.V1")).toBe(-2); // вузол в обох напрямках лишається вгорі
        expect(lin.level.has("rpt.V2")).toBe(false);
        expect(lin.hiddenDown.get("dw.V1")).toBe(1); // rpt.V2 за межею глибини вниз
        expect(lin.crossLevel.get("dw.V1")).toBe(1); // рівень у напрямку вниз
    });

    it("«+N» униз розгортає саме залежні, на рівень далі від dw.V1 униз", () => {
        const lin = computeLineage(g, "dw.T", 2, 1, { up: new Set(), down: new Set(["dw.V1"]) });
        expect(lin.level.get("rpt.V2")).toBe(2);
        expect(lin.level.size).toBe(computeLineage(g, "dw.T", 2, 1).level.size + 1); // додано лише rpt.V2
        expect(lin.expandedDown.has("dw.V1")).toBe(true);
        expect(lin.expandedUp.has("dw.V1")).toBe(false);
        expect(lin.hiddenDown.has("dw.V1")).toBe(false);
        expect(lin.hiddenDown.get("rpt.V2")).toBe(1); // далі ще rpt.V3
        const two = computeLineage(g, "dw.T", 2, 1, { up: new Set(), down: new Set(["dw.V1", "rpt.V2"]) });
        expect(two.level.get("rpt.V3")).toBe(3);
    });

    it("«+N» угору для того самого вузла розгортає джерела", () => {
        const lin = computeLineage(g, "dw.T", 1, 1);
        // глибина вгору 1: etl.P на межі, src.S за нею; dw.V1 — залежний (1 униз) і джерело (2 вгору)
        expect(lin.level.get("dw.V1")).toBe(1);
        expect(lin.hiddenUp.get("etl.P")).toBe(1);
        const up = computeLineage(g, "dw.T", 1, 1, { up: new Set(["etl.P"]), down: new Set() });
        expect(up.level.get("src.S")).toBe(-2);
    });

    it("вузол праворуч, що через цикл є і джерелом, показує приховані джерела", () => {
        // dw.A → dw.B → dw.F і dw.F → dw.B: dw.B — 1 униз і 1 вгору (лишається вгорі).
        // dw.C → dw.F → dw.D, dw.D → dw.C: dw.D — 1 униз, а вгору лише через 3 кроки.
        const h = graph([
            ["dw.F", "dw.D", "TT", "s"],
            ["dw.D", "dw.C", "TT", "s"],
            ["dw.C", "dw.F", "TT", "s"],
            ["dw.X", "dw.D", "TT", "s"],
        ]);
        const lin = computeLineage(h, "dw.F", 1, 1);
        expect(lin.level.get("dw.D")).toBe(1);
        expect(lin.level.get("dw.C")).toBe(-1);
        // dw.X — джерело dw.D, а отже й фокуса (dw.X → dw.D → dw.C → dw.F), за межею глибини вгору
        expect(lin.hiddenUp.get("dw.D")).toBe(1);
        expect(lin.crossLevel.get("dw.D")).toBe(-2);
        const up = computeLineage(h, "dw.F", 1, 1, { up: new Set(["dw.D"]), down: new Set() });
        expect(up.level.get("dw.X")).toBe(-3);
    });

    it("бічні входи і виходи не рахуються", () => {
        // rpt.V2 праворуч: її джерело dw.Other не належить ланцюжку вгору
        const h = graph([
            ["dw.T", "rpt.V2", "TV", "s"],
            ["dw.Other", "rpt.V2", "TV", "s"],
            ["src.S", "dw.T", "TT", "s"],
            ["src.S", "rpt.Side", "TV", "s"],
        ]);
        const lin = computeLineage(h, "dw.T", 1, 1);
        expect(lin.hiddenUp.has("rpt.V2")).toBe(false);
        expect(lin.hiddenDown.has("src.S")).toBe(false);
    });
});

describe("«+N» біля фокуса за глибини 0", () => {
    const h = graph([
        ["src.S", "dw.F", "TT", "s"],
        ["dw.F", "rpt.V", "TV", "s"],
    ]);
    it("показує приховані джерела й залежні фокуса", () => {
        const lin = computeLineage(h, "dw.F", 0, 0);
        expect(lin.hiddenUp.get("dw.F")).toBe(1);
        expect(lin.hiddenDown.get("dw.F")).toBe(1);
        expect(lin.hiddenBeyond.has("dw.F")).toBe(false); // старий бейдж фокус не мав
    });
    it("розгортає лише обраний напрямок", () => {
        const lin = computeLineage(h, "dw.F", 0, 0, { up: new Set(), down: new Set(["dw.F"]) });
        expect(lin.level.get("rpt.V")).toBe(1);
        expect(lin.level.has("src.S")).toBe(false);
    });
});

describe("межа рівнів для розгортання вниз через цикл", () => {
    it("рівень вниз береться з напрямку вниз, а не з місця вузла", () => {
        const lin = computeLineage(g, "dw.T", 2, 1, { up: new Set(), down: new Set(["dw.V1"]) }, 1);
        // dw.V1 униз на рівні 1 = межа: далі не розгортається, але бейдж лишається
        expect(lin.level.has("rpt.V2")).toBe(false);
        expect(lin.hiddenDown.get("dw.V1")).toBe(1);
    });
});

describe("розгортання вниз від вузла з циклу, що далі за глибину", () => {
    // dw.F → dw.A → dw.X, dw.X → dw.F (цикл), dw.X → rpt.Q. Глибина 1: dw.X ліворуч (−1), униз він на рівні 2.
    const h = graph([
        ["dw.F", "dw.A", "TT", "s"],
        ["dw.A", "dw.X", "TT", "s"],
        ["dw.X", "dw.F", "TT", "s"],
        ["dw.X", "rpt.Q", "TV", "s"],
    ]);
    it("бейдж униз є, розгортання ставить rpt.Q на справжній рівень 3, макет будується", () => {
        const lin = computeLineage(h, "dw.F", 1, 1);
        expect(lin.level.get("dw.X")).toBe(-1);
        expect(lin.hiddenDown.get("dw.X")).toBe(1);
        expect(lin.hiddenDown.has("dw.A")).toBe(false); // dw.X видно, хоч і ліворуч
        const ex = computeLineage(h, "dw.F", 1, 1, { up: new Set(), down: new Set(["dw.X"]) });
        expect(ex.level.get("rpt.Q")).toBe(3);
        const L = layoutLineage(h, ex, {
            nodeWidth: 100, nodeHeight: 30, columnGap: 50, rowGap: 10, maxPerColumn: 0, maxVisible: 0, expandedLevels: new Set(),
        });
        expect(L.nodes.get("rpt.Q").x).toBeGreaterThan(L.nodes.get("dw.A").x);
    });
});
