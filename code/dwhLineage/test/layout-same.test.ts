/**
 * Етап 3.1: вага вузлів рахується один раз до сортування. Розкладка має лишитися точно такою самою,
 * зокрема за однакової ваги: порівнюємо з копією layout.ts з 1.32 (test/fixtures) на випадкових графах.
 */
import { describe, expect, it } from "vitest";
import { buildGraph, computeLineage, EdgeRow, Graph, LineageExpansions } from "../src/graph";
import { layoutLineage, LayoutOptions } from "../src/layout";
import { layoutLineage as layoutRef } from "./fixtures/layout-1.32";
import { syntheticRows, SYNTHETIC_HUB } from "./synthetic";

/** Псевдовипадковий граф: шари, багато однакових ваг (щоб перевірити порядок за рівності). */
function randomGraph(seed: number, nodes: number, edges: number): Graph {
    let s = seed;
    const rnd = (): number => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; };
    const types = ["T", "V", "P"];
    const name = (i: number): string => `s${i % 4}.${["t", "v", "p"][i % 3]}${i}`;
    const rows: EdgeRow[] = [];
    for (let k = 0; k < edges; k++) {
        const a = Math.floor(rnd() * nodes), b = Math.floor(rnd() * nodes);
        if (a === b) continue;
        rows.push({ source: name(a), target: name(b), lineageType: types[a % 3] + types[b % 3], rowIndex: k, ops: rnd() < 0.3 ? 2 : 1 });
    }
    return buildGraph(rows);
}

const BASE: LayoutOptions = { nodeWidth: 190, nodeHeight: 40, columnGap: 70, rowGap: 12, maxPerColumn: 15, maxVisible: 500, expandedLevels: new Set() };

/** Усе, що бачить користувач: позиції вузлів, пігулки, заголовки, маршрути ребер, запобіжник. */
function snapshot(L: ReturnType<typeof layoutLineage>): string {
    return JSON.stringify(L, (_k, v) => (v instanceof Map ? Array.from(v.entries()) : v instanceof Set ? Array.from(v) : v));
}

function pickExpansions(g: Graph, focus: string, seed: number): LineageExpansions {
    const lin = computeLineage(g, focus, 1, 1, undefined, 10);
    const ids = Array.from(lin.level.keys()).filter(id => id !== focus);
    const e = { up: new Set<string>(), down: new Set<string>(), side: new Set<string>(), order: new Map<string, number>() };
    ids.forEach((id, i) => {
        if ((i + seed) % 4 === 0) { const d = lin.level.get(id)! < 0 ? "up" : "down"; e[d].add(id); e.order.set(d + ":" + id, i); }
        if ((i + seed) % 7 === 0 && lin.level.get(id)! > 0) { e.side.add(id); e.order.set("side:" + id, i + 1000); }
    });
    return e;
}

describe("розкладка однакова до і після оптимізації ваги", () => {
    it("200 випадкових графів: різні глибини, ліміти, запобіжник, розгортання, обрані схеми", () => {
        let checked = 0;
        for (let seed = 1; seed <= 200; seed++) {
            const g = randomGraph(seed, 40 + (seed % 5) * 30, 120 + (seed % 7) * 60);
            const focus = Array.from(g.nodes.keys())[seed % g.nodes.size];
            const exp = seed % 3 === 0 ? pickExpansions(g, focus, seed) : undefined;
            const lin = computeLineage(g, focus, 1 + (seed % 4), 1 + (seed % 3), exp, 10);
            const opt: LayoutOptions = {
                ...BASE,
                maxPerColumn: [3, 5, 15, 0][seed % 4],
                maxVisible: [0, 20, 60, 500][(seed >> 2) % 4],
                expandedLevels: seed % 5 === 0 ? new Set([1, -1]) : new Set(),
                prefer: seed % 6 === 0 ? (id: string) => id.startsWith("s1.") : undefined,
            };
            expect(snapshot(layoutLineage(g, lin, opt))).toBe(snapshot(layoutRef(g, lin, opt)));
            checked++;
        }
        expect(checked).toBe(200);
    });

    it("хаб великого синтетичного набору", () => {
        const g = buildGraph(syntheticRows().map((r, i) => ({ source: String(r.source), target: String(r.target), lineageType: String(r.type), rowIndex: i, ops: r.i ? 2 : 1 })));
        for (const [up, down, cap, vis] of [[2, 2, 15, 500], [10, 10, 15, 500], [10, 10, 50, 1000]]) {
            const lin = computeLineage(g, SYNTHETIC_HUB, up, down, undefined, 10);
            const opt = { ...BASE, maxPerColumn: cap, maxVisible: vis };
            expect(snapshot(layoutLineage(g, lin, opt))).toBe(snapshot(layoutRef(g, lin, opt)));
        }
    }, 60000);
});
