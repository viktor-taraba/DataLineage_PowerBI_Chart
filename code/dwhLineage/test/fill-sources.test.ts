import { describe, expect, it } from "vitest";
import { buildGraph, computeLineage, DEFAULT_BUILD, EdgeRow, fillChainGraph, inFillChain, OP } from "../src/graph";
import { opsMatrix } from "../src/tables";

const R = (s: string, t: string, ty: string, ops: number, i: number): EdgeRow => ({ source: s, target: t, lineageType: ty, ops, rowIndex: i });

/**
 * src.S → etl.X (X читає S) → dw.T (X наповнює T) → etl.P (P лише читає T, нічого не модифікує);
 * etl.P викликає etl.R, яка теж лише читає; rpt.V читає T (звітний view).
 */
const rows = [
    R("src.S", "etl.X", "TP", OP.S, 0),
    R("dw.T", "etl.X", "TP", OP.I, 1),
    R("dw.T", "etl.P", "TP", OP.S, 2),
    R("etl.P", "etl.R", "PP", OP.C, 3),
    R("dw.T", "etl.R", "TP", OP.S, 4),
    R("dw.T", "rpt.V", "TV", OP.S, 5),
];
const g = buildGraph(rows, DEFAULT_BUILD);

describe("«Тільки модифікації»", () => {
    it("процедура, що лише читає, поза ланцюжками наповнення", () => {
        const fill = fillChainGraph(g);
        expect(inFillChain(fill, "etl.P")).toBe(false);
        expect(inFillChain(fill, "etl.X")).toBe(true);
        expect(fill.edges.has("dw.T\u0001etl.P") || fill.nodes.get("etl.P").parents.size).toBeFalsy();
    });
});

describe("«Тільки модифікації + джерела»", () => {
    const fill = fillChainGraph(g, ["etl.P"]);
    it("фокус, що нічого не модифікує, бачить свої джерела й те, як вони наповнюються", () => {
        expect(inFillChain(fill, "etl.P")).toBe(true);
        const lin = computeLineage(fill, "etl.P", 10, 10);
        expect(lin.level.get("dw.T")).toBe(-1);
        expect(lin.level.get("etl.X")).toBe(-2); // хто наповнює джерело
        expect(lin.level.get("src.S")).toBe(-3); // звідки бере дані завантажувач
    });

    it("праворуч — як у звичайному режимі: виклик процедури, що лише читає, прихований", () => {
        const lin = computeLineage(fill, "etl.P", 10, 10);
        expect(lin.level.has("etl.R")).toBe(false);
        expect(lin.level.has("rpt.V")).toBe(false); // звітний view — не джерело фокуса
    });

    it("матриця показує процедуру, що наповнює джерело фокуса, і читання самого фокуса", () => {
        const lin = computeLineage(fill, "etl.P", 10, 10);
        const m = opsMatrix(fill, lin, { maxProcs: 100, maxObjects: 50, types: null, schemas: null });
        expect(m.procs.sort()).toEqual(["etl.P", "etl.X"]);
        expect(m.objects).toContain("dw.T");
    });

    it("для фокуса, що сам модифікує, нічого не змінюється", () => {
        const a = fillChainGraph(g), b = fillChainGraph(g, ["etl.X"]);
        expect(Array.from(b.edges.keys()).sort()).toEqual(Array.from(a.edges.keys()).sort());
    });

    it("невідомий фокус ігнорується", () => {
        expect(fillChainGraph(g, ["nope"]).edges.size).toBe(fillChainGraph(g).edges.size);
    });
});

describe("розвернуті виклики в «Тільки модифікації»", () => {
    // etl.O лише викликає etl.W, а etl.W наповнює dw.T1
    const calls = [R("etl.O", "etl.W", "PP", OP.C, 0), R("dw.T1", "etl.W", "TP", OP.I, 1), R("src.A", "etl.O", "TP", OP.S, 2)];
    for (const reverseCalls of [false, true]) {
        it(`процедура, що викликає завантажувач, — учасник наповнення (${reverseCalls ? "виклики розвернуто" : "виклики як є"})`, () => {
            const fill = fillChainGraph(buildGraph(calls, { ...DEFAULT_BUILD, reverseCalls }));
            expect(inFillChain(fill, "etl.O")).toBe(true);
            expect(fill.nodes.get("etl.O").parents.has("src.A")).toBe(true); // і її джерела теж лишились
        });
    }
});
