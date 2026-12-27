import { describe, expect, it } from "vitest";
import { computeLineage } from "../src/graph";
import { clampLimit, depthCut, LIMITS } from "../src/limits";
import { graph } from "./helpers";

describe("clampLimit — обрізання збережених значень", () => {
    it("значення в межах лишається", () => {
        expect(clampLimit(300, 100, 1000, 500)).toBe(300);
    });
    it("за межами — обрізається", () => {
        expect(clampLimit(50000, 100, 1000, 500)).toBe(1000);
        expect(clampLimit(5, 100, 1000, 500)).toBe(100);
        expect(clampLimit(100, 0, LIMITS.maxDepth, 2)).toBe(LIMITS.maxDepth);
    });
    it("0 зі старих версій («без обмеження») стає верхньою межею", () => {
        expect(clampLimit(0, LIMITS.visible.min, LIMITS.visible.max, LIMITS.visible.def, true)).toBe(LIMITS.visible.max);
        expect(clampLimit(0, LIMITS.perColumn.min, LIMITS.perColumn.max, LIMITS.perColumn.def, true)).toBe(LIMITS.perColumn.max);
    });
    it("0 там, де він допустимий (глибина), лишається нулем", () => {
        expect(clampLimit(0, 0, LIMITS.maxDepth, 2)).toBe(0);
    });
    it("нечислове — значення за замовчуванням", () => {
        expect(clampLimit(undefined, 1, 50, 15)).toBe(15);
        expect(clampLimit("abc", 1, 50, 15)).toBe(15);
    });
    it("межі узгоджені між собою", () => {
        expect(LIMITS.visible.def).toBeLessThanOrEqual(LIMITS.visible.max);
        expect(LIMITS.perColumn.def).toBeLessThanOrEqual(LIMITS.perColumn.max);
        expect(LIMITS.maxDepth).toBeGreaterThan(0);
    });
});

describe("computeLineage — жорстка межа рівнів для розгортань", () => {
    // ланцюжок вгору: src.L5 → … → src.L1 → dw.F
    const list: [string, string, string, string][] = [];
    for (let i = 1; i <= 5; i++) list.push([`src.L${i}`, i === 1 ? "dw.F" : `src.L${i - 1}`, "TV", "s"]);
    const g = graph(list);

    it("розгортання не виходить за maxLevel", () => {
        const all = new Set(["src.L1", "src.L2", "src.L3", "src.L4"]);
        const lin = computeLineage(g, "dw.F", 1, 1, all, 3);
        expect(lin.level.get("src.L3")).toBe(-3);
        expect(lin.level.has("src.L4")).toBe(false); // src.L3 на межі — далі не розгортається
        expect(lin.hiddenBeyond.get("src.L3")).toBe(1); // але бейдж «ще далі» є
        expect(lin.expandedShown.has("src.L3")).toBe(false);
    });

    it("без межі розгортання йдуть далі", () => {
        const all = new Set(["src.L1", "src.L2", "src.L3", "src.L4"]);
        expect(computeLineage(g, "dw.F", 1, 1, all).level.get("src.L5")).toBe(-5);
    });

    it("глибина в межах maxLevel працює як раніше", () => {
        const lin = computeLineage(g, "dw.F", 3, 0, undefined, 3);
        expect(lin.level.size).toBe(4);
        expect(lin.maxUp).toBe(5); // фактична глибина не обрізається — для підказки «x / 5»
    });
});

describe("depthCut — одна умова обрізання межею рівнів", () => {
    const req = (allLevels: boolean, up: number, down: number): { allLevels: boolean; up: number; down: number } => ({ allLevels, up, down });
    it("10 рівнів — не обрізано, 11 — обрізано (у бік, де їх 11)", () => {
        expect(depthCut(10, 10, req(true, 2, 2)).any).toBe(false);
        expect(depthCut(0, 11, req(true, 2, 2))).toEqual({ up: false, down: true, any: true });
        expect(depthCut(11, 0, req(true, 2, 2))).toEqual({ up: true, down: false, any: true });
    });
    it("без «Усі рівні» — лише коли глибина дорівнює межі", () => {
        expect(depthCut(15, 15, req(false, 10, 3))).toEqual({ up: true, down: false, any: true });
        expect(depthCut(15, 15, req(false, 9, 3)).any).toBe(false);
    });
    it("глибину обмежив користувач (3) — не обрізано", () => {
        expect(depthCut(15, 15, req(false, 3, 3)).any).toBe(false);
    });
});
