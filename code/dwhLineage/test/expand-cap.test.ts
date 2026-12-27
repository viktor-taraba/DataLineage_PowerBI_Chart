/**
 * Етап 2.2: об'єкти, додані точковим «+N», не ховаються під «+N ще».
 * Видно все, що було до кліку, плюс розгорнуті понад ліміт колонки (не більше ще одного ліміту);
 * першими — з останнього розгортання; запобіжник: спершу об'єкти, біля яких натиснули «+N»;
 * розгорнуті важливіші за обрані схеми; «−» повертає попередній вигляд.
 */
import { describe, expect, it } from "vitest";
import { computeLineage, Graph, LineageExpansions } from "../src/graph";
import { layoutLineage, LayoutOptions } from "../src/layout";
import { graph } from "./helpers";

const BASE: LayoutOptions = {
    nodeWidth: 190, nodeHeight: 40, columnGap: 70, rowGap: 12, maxPerColumn: 15, maxVisible: 1000, expandedLevels: new Set(),
};

type Rows = [string, string, string, string?][];

/** Розгортання з порядком: кожен наступний пункт — пізніший клік. */
function exp(...steps: [("up" | "down" | "side"), string][]): LineageExpansions {
    const e = { up: new Set<string>(), down: new Set<string>(), side: new Set<string>(), order: new Map<string, number>() };
    steps.forEach(([d, id], i) => { e[d].add(id); e.order.set(d + ":" + id, i + 1); });
    return e;
}

function shown(g: Graph, focus: string, up: number, down: number, e?: LineageExpansions, opt: Partial<LayoutOptions> = {}): {
    ids: Set<string>; byLevel: (lv: number) => string[]; pill: (lv: number) => number | undefined; safety: boolean;
} {
    const lin = computeLineage(g, focus, up, down, e, 10);
    const L = layoutLineage(g, lin, { ...BASE, ...opt });
    const ids = new Set(L.nodes.keys());
    return {
        ids,
        byLevel: lv => Array.from(L.nodes.values()).filter(n => n.level === lv).map(n => n.id).sort(),
        pill: lv => { const p = L.pills.find(x => x.level === lv); return p ? p.hidden : undefined; },
        safety: !!L.safety,
    };
}

const pad = (i: number): string => String(i).padStart(2, "0");
/** F → A, B, C (+1); A має nA залежних, B — nB, C — nC (усі за глибиною 1). */
function fan(nA: number, nB: number, nC = 0): Rows {
    const r: Rows = [["s.F", "s.A", "TT"], ["s.F", "s.B", "TT"], ["s.F", "s.C", "TT"]];
    for (let i = 0; i < nA; i++) r.push(["s.A", `a.x${pad(i)}`, "TT"]);
    for (let i = 0; i < nB; i++) r.push(["s.B", `b.y${pad(i)}`, "TT"]);
    for (let i = 0; i < nC; i++) r.push(["s.C", `c.z${pad(i)}`, "TT"]);
    return r;
}

describe("computeLineage повертає додані розгортанням", () => {
    it("вниз, вгору, бічні — з номером розгортання", () => {
        const g = graph([
            ["s.U2", "s.U1", "TT"], ["s.U1", "s.F", "TT"], ["s.F", "s.D1", "TT"], ["s.D1", "s.D2", "TT"],
            ["s.Side", "s.D1", "TT"],
        ]);
        const lin = computeLineage(g, "s.F", 1, 1, exp(["down", "s.D1"], ["up", "s.U1"], ["side", "s.D1"]), 10);
        expect(Array.from(lin.added.entries()).sort()).toEqual([["s.D2", 1], ["s.Side", 3], ["s.U2", 2]]);
    });

    it("без розгортань — порожньо", () => {
        const g = graph(fan(3, 3));
        expect(computeLineage(g, "s.F", 2, 2, undefined, 10).added.size).toBe(0);
    });
});

describe("розгорнуте понад ліміт колонки", () => {
    it("вниз: до кліку колонки немає, після — видно всіх, до 15 + 15", () => {
        const g = graph(fan(20, 0));
        const s = shown(g, "s.F", 0, 1, exp(["down", "s.A"]));
        expect(s.byLevel(2).length).toBe(20);
        expect(s.pill(2)).toBeUndefined();
    });

    it("друге розгортання в ту саму колонку не ховає перше й показує нове", () => {
        const g = graph(fan(15, 5));
        const s = shown(g, "s.F", 0, 1, exp(["down", "s.A"], ["down", "s.B"]));
        expect(s.byLevel(2).length).toBe(20);
        for (let i = 0; i < 5; i++) expect(s.ids.has(`b.y${pad(i)}`)).toBe(true);
    });

    it("більше за 15 + 15: першими — з останнього розгортання, решта в «+N ще» з правильним числом", () => {
        const g = graph(fan(25, 10));
        const s = shown(g, "s.F", 0, 1, exp(["down", "s.A"], ["down", "s.B"]));
        expect(s.byLevel(2).length).toBe(30);
        for (let i = 0; i < 10; i++) expect(s.ids.has(`b.y${pad(i)}`)).toBe(true);
        expect(s.byLevel(2).filter(id => id.startsWith("a.")).length).toBe(20);
        expect(s.pill(2)).toBe(5);
    });

    it("кілька розгортань поспіль: порядок кліків, а не порядок у наборах", () => {
        const g = graph(fan(25, 10));
        // Спершу B, потім A: тепер першими — об'єкти A.
        const s = shown(g, "s.F", 0, 1, exp(["down", "s.B"], ["down", "s.A"]));
        expect(s.byLevel(2).filter(id => id.startsWith("a.")).length).toBe(25);
        expect(s.byLevel(2).filter(id => id.startsWith("b.")).length).toBe(5);
        expect(s.pill(2)).toBe(5);
    });

    it("«−» повертає попередній вигляд", () => {
        const g = graph(fan(25, 10, 4));
        const before = shown(g, "s.F", 0, 1, exp(["down", "s.A"]));
        shown(g, "s.F", 0, 1, exp(["down", "s.A"], ["down", "s.B"]));
        const after = shown(g, "s.F", 0, 1, exp(["down", "s.A"]));
        expect(Array.from(after.ids).sort()).toEqual(Array.from(before.ids).sort());
    });

    it("вгору — так само", () => {
        const r: Rows = [["s.A", "s.F", "TT"], ["s.B", "s.F", "TT"]];
        for (let i = 0; i < 25; i++) r.push([`a.x${pad(i)}`, "s.A", "TT"]);
        for (let i = 0; i < 10; i++) r.push([`b.y${pad(i)}`, "s.B", "TT"]);
        const s = shown(graph(r), "s.F", 1, 0, exp(["up", "s.A"], ["up", "s.B"]));
        expect(s.byLevel(-2).length).toBe(30);
        for (let i = 0; i < 10; i++) expect(s.ids.has(`b.y${pad(i)}`)).toBe(true);
        expect(s.pill(-2)).toBe(5);
    });

    it("бічне «+N» у повну колонку: усе, що було, лишається, бічні входи видно", () => {
        // F → P2 і ще 15 таблиць у колонці +1 (разом 16, ліміт 15). P2 має 3 бічні входи.
        const r: Rows = [["s.F", "etl.P2", "PP", "c"]];
        for (let i = 0; i < 15; i++) r.push(["s.F", `t.t${pad(i)}`, "TT"]);
        for (let i = 0; i < 3; i++) r.push([`etl.S${i}`, "etl.P2", "PP", "c"]);
        const g = graph(r);
        const before = shown(g, "s.F", 0, 1);
        expect(before.byLevel(1).length).toBe(15);
        expect(before.ids.has("etl.P2")).toBe(true);
        const after = shown(g, "s.F", 0, 1, exp(["side", "etl.P2"]));
        for (const id of before.ids) expect(after.ids.has(id)).toBe(true);
        for (let i = 0; i < 3; i++) expect(after.ids.has(`etl.S${i}`)).toBe(true);
        expect(after.pill(1)).toBe(1);
    });

    it("повністю розгорнута колонка працює як раніше: видно все, пігулка «згорнути»", () => {
        const g = graph(fan(40, 10));
        const s = shown(g, "s.F", 0, 1, exp(["down", "s.A"], ["down", "s.B"]), { expandedLevels: new Set([2]) });
        expect(s.byLevel(2).length).toBe(50);
        expect(s.pill(2)).toBe(0);
    });

    it("без розгортань розкладка не змінилась: ті самі 15 за вагою", () => {
        const r: Rows = [];
        for (let i = 0; i < 20; i++) r.push(["s.F", `t.t${pad(i)}`, "TT"]);
        for (let i = 0; i < 6; i++) r.push([`t.t${pad(i)}`, `u.u${i}`, "TT"]);
        const s = shown(graph(r), "s.F", 0, 1);
        expect(s.byLevel(1).length).toBe(15);
        for (let i = 0; i < 6; i++) expect(s.ids.has(`t.t${pad(i)}`)).toBe(true);
        expect(s.pill(1)).toBe(5);
    });
});

describe("пріоритети", () => {
    it("розгорнуті важливіші за об'єкти обраних схем", () => {
        const r: Rows = [["s.F", "s.A", "TT"]];
        for (let i = 0; i < 20; i++) r.push(["s.F", `pref.p${pad(i)}`, "TT"]);
        for (let i = 0; i < 20; i++) r.push([`pref.p${pad(i)}`, `pref.q${pad(i)}`, "TT"]);
        for (let i = 0; i < 25; i++) r.push(["s.A", `a.x${pad(i)}`, "TT"]);
        // Глибина 1 вниз; A розгорнуто: у колонці +2 лише розгорнуті a.*, а pref.* у колонці +1 — обрана схема.
        const g = graph(r);
        const s = shown(g, "s.F", 0, 1, exp(["down", "s.A"]), { prefer: id => id.startsWith("pref.") });
        expect(s.byLevel(2).length).toBe(25);
        // Колонка +1: A лишається видимим (біля нього натиснули «+N»), обрані схеми заповнюють решту.
        expect(s.ids.has("s.A")).toBe(true);
        expect(s.byLevel(1).filter(id => id.startsWith("pref.")).length).toBe(14);
    });

    it("бічні входи в колонці з обраною схемою: розгорнуті понад ліміт, обрані серед решти", () => {
        const r: Rows = [["s.F", "etl.P2", "PP", "c"]];
        for (let i = 0; i < 20; i++) r.push(["s.F", `pref.t${pad(i)}`, "TT"]);
        for (let i = 0; i < 3; i++) r.push([`x.S${i}`, "etl.P2", "PP", "c"]);
        const g = graph(r);
        const s = shown(g, "s.F", 0, 1, exp(["side", "etl.P2"]), { prefer: id => id.startsWith("pref.") });
        for (let i = 0; i < 3; i++) expect(s.ids.has(`x.S${i}`)).toBe(true);
    });

    it("запобіжник: спершу об'єкти, біля яких натиснули «+N», потім розгорнуті, потім решта", () => {
        // Колонка +1: 40 таблиць і A; A розгорнуто вниз (+2: 40). Ліміт колонки 50, запобіжник 40.
        const r: Rows = [["s.F", "s.A", "TT"]];
        for (let i = 0; i < 40; i++) r.push(["s.F", `t.t${pad(i)}`, "TT"]);
        for (let i = 0; i < 40; i++) r.push(["s.A", `a.x${pad(i)}`, "TT"]);
        // Друга колонка теж має «рідних» об'єктів: зв'язки таблиць колонки +1 далі (за глибиною 1 вони приховані).
        const g = graph(r);
        const s = shown(g, "s.F", 0, 1, exp(["down", "s.A"]), { maxPerColumn: 50, maxVisible: 40 });
        expect(s.safety).toBe(true);
        expect(s.ids.has("s.A")).toBe(true);
        expect(s.byLevel(2).length).toBeGreaterThan(0);
        expect(s.byLevel(2).every(id => id.startsWith("a."))).toBe(true);
    });

    it("запобіжник у колонці з бічними входами: хост, потім бічні входи, потім решта", () => {
        const r: Rows = [["s.F", "etl.P2", "PP", "c"]];
        for (let i = 0; i < 60; i++) r.push(["s.F", `t.t${pad(i)}`, "TT"]);
        for (let i = 0; i < 5; i++) r.push([`x.S${i}`, "etl.P2", "PP", "c"]);
        const g = graph(r);
        const s = shown(g, "s.F", 0, 1, exp(["side", "etl.P2"]), { maxPerColumn: 100, maxVisible: 8 });
        expect(s.safety).toBe(true);
        const col = s.byLevel(1);
        expect(col).toContain("etl.P2");
        for (let i = 0; i < 5; i++) expect(col).toContain(`x.S${i}`);
    });
});
