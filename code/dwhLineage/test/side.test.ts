import { describe, expect, it } from "vitest";
import { buildGraph, computeLineage, DEFAULT_BUILD, EdgeRow, OP } from "../src/graph";
import { impactCounts, impactRows } from "../src/tables";

const R = (s: string, t: string, ty: string, ops: number, i: number): EdgeRow => ({ source: s, target: t, lineageType: ty, ops, rowIndex: i });
/** P1 викликає P2, P2 заповнює T1, P3 викликає P2 і P4, сама нічого не заповнює. */
const g = buildGraph([
    R("etl.P1", "etl.P2", "PP", OP.C, 0),
    R("dw.T1", "etl.P2", "TP", OP.I, 1),
    R("etl.P3", "etl.P2", "PP", OP.C, 2),
    R("etl.P3", "etl.P4", "PP", OP.C, 3),
    R("etl.P0", "etl.P3", "PP", OP.C, 4),
], DEFAULT_BUILD);
const none = { up: new Set<string>(), down: new Set<string>() };

describe("бічні входи об'єктів праворуч від фокуса", () => {
    it("без розгортання P3 не видно, але P2 має бейдж «ще 1 джерело»", () => {
        const lin = computeLineage(g, "etl.P1", 10, 10);
        expect(lin.level.has("etl.P3")).toBe(false);
        expect(lin.hiddenSide.get("etl.P2")).toBe(1);
        expect(lin.hiddenSide.has("dw.T1")).toBe(false); // T1 заповнює лише P2
        expect(lin.hiddenUp.has("etl.P2")).toBe(false); // це не джерела фокуса
    });

    it("розгортання ставить P3 у колонку P2 і позначає як бічне", () => {
        const lin = computeLineage(g, "etl.P1", 10, 10, { ...none, side: new Set(["etl.P2"]) });
        expect(lin.level.get("etl.P3")).toBe(lin.level.get("etl.P2"));
        expect(lin.side.get("etl.P3")).toBe("etl.P2");
        expect(lin.expandedSide.has("etl.P2")).toBe(true);
        expect(lin.hiddenSide.has("etl.P2")).toBe(false);
        expect(lin.level.has("etl.P4")).toBe(false); // інші виклики P3 — не джерела ланцюжка
        // P3 теж має бічні входи: її викликає P0; розгортати можна далі
        expect(lin.hiddenSide.get("etl.P3")).toBe(1);
        const deeper = computeLineage(g, "etl.P1", 10, 10, { ...none, side: new Set(["etl.P2", "etl.P3"]) });
        expect(deeper.side.get("etl.P0")).toBe("etl.P3");
    });

    it("об'єкти ліворуч і справжні джерела фокуса бічних входів не мають", () => {
        const lin = computeLineage(g, "dw.T1", 10, 10);
        // P1 і P3 — справжні джерела T1: вони вже ліворуч
        expect(lin.level.get("etl.P1")).toBe(-2);
        expect(lin.level.get("etl.P3")).toBe(-2);
        expect(lin.hiddenSide.size).toBe(0);
        const tried = computeLineage(g, "dw.T1", 10, 10, { ...none, side: new Set(["etl.P2"]) });
        expect(tried.side.size).toBe(0);
    });

    it("у списку бічне джерело має свій рядок, а лічильник його враховує", () => {
        const lin = computeLineage(g, "etl.P1", 10, 10, { ...none, side: new Set(["etl.P2"]) });
        const rows = impactRows(g, lin);
        const own = rows.find(r => r.id === "etl.P3");
        expect(own && own.other).toBe("etl.P2");
        expect(own.side).toBe(true);
        expect(impactCounts(rows).objects).toBe(lin.level.size - 1);
    });
});
