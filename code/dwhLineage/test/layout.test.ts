import { describe, expect, it } from "vitest";
import { computeLineage, Graph } from "../src/graph";
import { EdgeRoute, Layout, layoutLineage, LayoutOptions } from "../src/layout";
import { DEMO, graph } from "./helpers";

const BASE: LayoutOptions = {
    nodeWidth: 100, nodeHeight: 30, columnGap: 50, rowGap: 10,
    maxPerColumn: 0, maxVisible: 0, expandedLevels: new Set(),
};

function lay(g: Graph, focus: string, opt: Partial<LayoutOptions> = {}, up = Infinity, down = Infinity) {
    const lin = computeLineage(g, focus, up, down);
    return { lin, L: layoutLineage(g, lin, { ...BASE, ...opt }) };
}

/** Зірка: фокус-таблиця, яку читають n view. */
function star(n: number): Graph {
    const list: [string, string, string, string][] = [];
    for (let i = 0; i < n; i++) list.push(["dw.Hub", `rpt.vw_${String(i).padStart(3, "0")}`, "TV", "s"]);
    return graph(list);
}

describe("колонки й координати", () => {
    const g = graph([
        ["stg.A", "etl.P", "TP", "s"],
        ["dw.T", "etl.P", "TP", "i"],
        ["dw.T", "dw.V", "TV", "s"],
    ]);
    const { L } = lay(g, "dw.T");

    it("колонки впорядковані за рівнем, x = індекс × (ширина + проміжок)", () => {
        expect(L.nodes.get("stg.A").x).toBe(0);
        expect(L.nodes.get("etl.P").x).toBe(150);
        expect(L.nodes.get("dw.T").x).toBe(300);
        expect(L.nodes.get("dw.V").x).toBe(450);
        expect(L.width).toBe(4 * 100 + 3 * 50);
    });

    it("заголовки колонок з кількістю об'єктів", () => {
        expect(L.headers.map(h => [h.level, h.count])).toEqual([[-2, 1], [-1, 1], [0, 1], [1, 1]]);
    });

    it("без обмежень немає пігулок і запобіжника", () => {
        expect(L.pills).toHaveLength(0);
        expect(L.safety).toBeNull();
    });
});

describe("розміщення в колонці", () => {
    it("вузли однієї колонки не перекриваються, а колонки центровані по вертикалі", () => {
        const { L } = lay(star(5), "dw.Hub");
        const ys = Array.from(L.nodes.values()).filter(n => n.level === 1).map(n => n.y).sort((a, b) => a - b);
        expect(ys).toHaveLength(5);
        for (let i = 1; i < ys.length; i++) expect(ys[i] - ys[i - 1]).toBe(BASE.nodeHeight + BASE.rowGap);
        // фокус (один вузол) — посередині колонки з п'ятьох
        const focusCenter = L.nodes.get("dw.Hub").y + BASE.nodeHeight / 2;
        const colCenter = (ys[0] + ys[4] + BASE.nodeHeight) / 2;
        expect(focusCenter).toBe(colCenter);
    });

    it("barycenter прибирає перетин ребер між сусідніми колонками", () => {
        // +1: M1, M2 (за алфавітом); +2: Za читає M2, Zb читає M1.
        // За алфавітом Za стояв би навпроти M1 і ребра перетинались би.
        const g = graph([
            ["dw.F", "dw.M1", "TV", "s"], ["dw.F", "dw.M2", "TV", "s"],
            ["dw.M2", "rpt.Za", "VV", "s"], ["dw.M1", "rpt.Zb", "VV", "s"],
        ]);
        const { L } = lay(g, "dw.F");
        const above = (p: string, q: string): boolean => L.nodes.get(p).y < L.nodes.get(q).y;
        expect(above("dw.M1", "dw.M2")).toBe(above("rpt.Zb", "rpt.Za"));
    });

    it("довгі ребра теж впливають на порядок (через віртуальні точки)", () => {
        // Ребра B → X і A → Y перестрибують колонку фокуса. Без віртуальних точок порядок
        // лишився б за алфавітом (A над B, X над Y) і ці ребра перетнулися б.
        const g = graph([
            ["dw.A", "dw.F", "TV", "s"], ["dw.B", "dw.F", "TV", "s"],
            ["dw.F", "rpt.X", "VV", "s"], ["dw.F", "rpt.Y", "VV", "s"],
            ["dw.B", "rpt.X", "TV", "s"], ["dw.A", "rpt.Y", "TV", "s"],
        ]);
        const { L } = lay(g, "dw.F");
        const above = (p: string, q: string): boolean => L.nodes.get(p).y < L.nodes.get(q).y;
        expect(above("dw.A", "dw.B")).toBe(above("rpt.Y", "rpt.X"));
    });

    it("розкладка детермінована", () => {
        const { L: a } = lay(graph(DEMO), "dw.FactSales");
        const { L: b } = lay(graph(DEMO), "dw.FactSales");
        expect(JSON.stringify(Array.from(a.nodes.values()))).toBe(JSON.stringify(Array.from(b.nodes.values())));
        expect(JSON.stringify(a.routes)).toBe(JSON.stringify(b.routes));
    });
});

describe("ліміт колонки", () => {
    it("зайві вузли згортаються в «+N ще»", () => {
        const { L } = lay(star(20), "dw.Hub", { maxPerColumn: 5 });
        expect(Array.from(L.nodes.values()).filter(n => n.level === 1)).toHaveLength(5);
        expect(L.pills).toEqual([expect.objectContaining({ level: 1, hidden: 15, expanded: false })]);
        expect(L.headers.find(h => h.level === 1).count).toBe(20);
    });

    it("лишаються найбільш зв'язані з сусідньою колонкою ближче до фокуса", () => {
        const list: [string, string, string, string][] = [];
        for (let i = 0; i < 6; i++) list.push(["dw.Hub", `rpt.v${i}`, "TV", "s"]);
        // rpt.v5 зв'язаний ще з двома об'єктами — він має лишитися
        list.push(["rpt.v5", "rpt.extra1", "VV", "s"], ["rpt.v5", "rpt.extra2", "VV", "s"]);
        const { L } = lay(graph(list), "dw.Hub", { maxPerColumn: 2 }, 0, 1);
        expect(L.nodes.has("rpt.v5")).toBe(true);
    });

    it("розгорнута колонка показує все і пігулку «згорнути»", () => {
        const { L } = lay(star(20), "dw.Hub", { maxPerColumn: 5, expandedLevels: new Set([1]) });
        expect(Array.from(L.nodes.values()).filter(n => n.level === 1)).toHaveLength(20);
        expect(L.pills).toEqual([expect.objectContaining({ level: 1, hidden: 0, expanded: true })]);
    });

    it("колонка в межах ліміту не має пігулки", () => {
        const { L } = lay(star(5), "dw.Hub", { maxPerColumn: 5 });
        expect(L.pills).toHaveLength(0);
    });
});

describe("запобіжник", () => {
    it("не вмикається, поки вузлів менше за ліміт", () => {
        const { L } = lay(star(50), "dw.Hub", { maxVisible: 100 });
        expect(L.safety).toBeNull();
        expect(L.nodes.size).toBe(51);
    });

    it("обрізає до maxVisible і повідомляє спільний ліміт на колонку", () => {
        const { L } = lay(star(500), "dw.Hub", { maxVisible: 100 });
        expect(L.nodes.size).toBeLessThanOrEqual(100);
        expect(L.safety).toEqual({ perColumn: 99, shown: 100, total: 501 });
        expect(L.pills[0]).toMatchObject({ level: 1, hidden: 401 });
    });

    it("підбирає найбільший спільний ліміт для кількох колонок", () => {
        // рівень +1: 300 views, рівень +2: кожен view читає свій view → 300
        const list: [string, string, string, string][] = [];
        for (let i = 0; i < 300; i++) {
            list.push(["dw.Hub", `rpt.a${i}`, "TV", "s"], [`rpt.a${i}`, `rpt.b${i}`, "VV", "s"]);
        }
        const { L } = lay(graph(list), "dw.Hub", { maxVisible: 201 });
        // 1 (фокус) + c + c ≤ 201 → c = 100
        expect(L.safety.perColumn).toBe(100);
        expect(L.safety.shown).toBe(201);
        expect(L.nodes.size).toBe(201);
    });

    it("враховує ліміт користувача: запобіжник рахує вже згорнуті колонки", () => {
        const { L } = lay(star(500), "dw.Hub", { maxPerColumn: 15, maxVisible: 100 });
        expect(L.safety).toBeNull();
        expect(L.nodes.size).toBe(16);
    });

    it("обрізає й розгорнуту колонку, позначаючи це в пігулці", () => {
        const { L } = lay(star(500), "dw.Hub", { maxPerColumn: 15, maxVisible: 100, expandedLevels: new Set([1]) });
        expect(L.safety).not.toBeNull();
        expect(L.pills[0]).toMatchObject({ level: 1, expanded: true, hidden: 401 });
    });

    it("maxVisible = 0 вимикає запобіжник", () => {
        const { L } = lay(star(500), "dw.Hub", { maxVisible: 0 });
        expect(L.safety).toBeNull();
        expect(L.nodes.size).toBe(501);
    });
});

/** Точки маршруту з кроком ~4 px: прямі сегменти — лінійно, криві — кубічна Безьє з горизонтальними дотичними. */
function sample(r: EdgeRoute): [number, number][] {
    const out: [number, number][] = [];
    const p = r.points;
    for (let i = 1; i < p.length; i++) {
        const [x0, y0] = p[i - 1], [x1, y1] = p[i];
        const n = Math.max(4, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 4));
        const mx = (x0 + x1) / 2;
        for (let k = 0; k <= n; k++) {
            const t = k / n;
            if (r.straight[i - 1]) {
                out.push([x0 + (x1 - x0) * t, y0 + (y1 - y0) * t]);
            } else {
                const u = 1 - t;
                const x = u * u * u * x0 + 3 * u * u * t * mx + 3 * u * t * t * mx + t * t * t * x1;
                const y = u * u * u * y0 + 3 * u * u * t * y0 + 3 * u * t * t * y1 + t * t * t * y1;
                out.push([x, y]);
            }
        }
    }
    return out;
}

/** Ребра, що проходять крізь чужі вузли (з відступом 2 px від країв). */
function throughNodes(L: Layout): string[] {
    const bad: string[] = [];
    for (const r of L.routes) {
        if (r.shape !== "flow") continue;
        const pts = sample(r);
        L.nodes.forEach(n => {
            if (n.id === r.source || n.id === r.target) return;
            if (pts.some(([x, y]) => x > n.x + 2 && x < n.x + BASE.nodeWidth - 2 && y > n.y + 2 && y < n.y + BASE.nodeHeight - 2)) {
                bad.push(`${r.key.replace("\u0001", " → ")} крізь ${n.id}`);
            }
        });
    }
    return bad;
}

describe("маршрути ребер", () => {
    // stg.A (−2) читається і процедурою на −1, і view на +2 — довге ребро через 4 колонки.
    const g = graph([
        ["stg.A", "etl.P", "TP", "s"],
        ["stg.B", "etl.P", "TP", "s"],
        ["dw.F", "etl.P", "TP", "i"],
        ["dw.F", "dw.V1", "TV", "s"],
        ["dw.V1", "rpt.V2", "VV", "s"],
        ["stg.A", "rpt.V2", "TV", "s"],
        ["stg.A", "dw.V1", "TV", "s"],
    ]);
    const { L } = lay(g, "dw.F");
    const route = (s: string, t: string): EdgeRoute => L.routes.find(r => r.source === s && r.target === t);

    it("кожне видиме ребро має маршрут", () => {
        expect(L.routes).toHaveLength(g.edges.size);
    });

    it("ребро між сусідніми колонками — одна крива від правого боку до лівого", () => {
        const r = route("etl.P", "dw.F");
        const u = L.nodes.get("etl.P"), v = L.nodes.get("dw.F");
        expect(r.points).toHaveLength(2);
        expect(r.points[0][0]).toBe(u.x + BASE.nodeWidth);
        expect(r.points[1][0]).toBe(v.x - 2);
        expect(r.straight).toEqual([false]);
    });

    it("довге ребро проходить кожну проміжну колонку прямим відрізком", () => {
        const r = route("stg.A", "rpt.V2"); // −2 → +2: проміжні колонки −1, 0, +1
        expect(r.points).toHaveLength(2 + 2 * 3);
        expect(r.straight).toEqual([false, true, false, true, false, true, false]);
        for (let i = 0; i < r.straight.length; i++) {
            if (r.straight[i]) {
                expect(r.points[i][1]).toBe(r.points[i + 1][1]); // горизонтальний
                expect(r.points[i + 1][0] - r.points[i][0]).toBe(BASE.nodeWidth); // на всю ширину колонки
            }
        }
    });

    it("ребра з одного джерела в одному напрямку ділять стовбур і порт", () => {
        const a = route("stg.A", "rpt.V2"), b = route("stg.A", "dw.V1"); // обидва йдуть через колонки −1 і 0
        expect(a.points[0]).toEqual(b.points[0]);
        expect(a.points[1]).toEqual(b.points[1]);
        expect(a.points[2]).toEqual(b.points[2]);
    });

    it("жодне ребро не проходить крізь чужий вузол", () => {
        expect(throughNodes(L)).toEqual([]);
        expect(throughNodes(lay(graph(DEMO), "dw.FactSales").L)).toEqual([]);
        expect(throughNodes(lay(graph(DEMO), "dw.DimCustomer").L)).toEqual([]);
    });

    it("ребра одного вузла виходять з різних портів, упорядкованих за іншим кінцем", () => {
        const starts = L.routes.filter(r => r.source === "stg.A").map(r => r.points[0][1]);
        const distinctPorts = new Set(starts);
        expect(distinctPorts.size).toBeGreaterThan(1); // до процедури — окремо від стовбура до views
        const n = L.nodes.get("stg.A");
        starts.forEach(y => {
            expect(y).toBeGreaterThan(n.y);
            expect(y).toBeLessThan(n.y + BASE.nodeHeight);
        });
        // порти входу в процедуру: від stg.A і stg.B — у порядку їхнього розміщення
        const ya = route("stg.A", "etl.P").points.slice(-1)[0][1];
        const yb = route("stg.B", "etl.P").points.slice(-1)[0][1];
        expect(ya < yb).toBe(L.nodes.get("stg.A").y < L.nodes.get("stg.B").y);
    });

    it("довге ребро справа наліво йде через проміжні колонки, а не під графом", () => {
        // Цикл SCD: процедура досяжна і вгору, і вниз від FactSales, тож стоїть ліворуч,
        // а читання FactSales → процедура стає довгим ребром справа наліво.
        const { L: D } = lay(graph(DEMO), "dw.FactSales");
        const r = D.routes.find(x => x.source === "dw.FactSales" && x.target === "etl.usp_Update_DimCustomer_Scd");
        expect(r.shape).toBe("flow");
        expect(r.points[0][0]).toBeGreaterThan(r.points[r.points.length - 1][0]);
        expect(r.straight.some(Boolean)).toBe(true);
        expect(Math.max(...r.points.map(p => p[1]))).toBeLessThanOrEqual(D.height);
    });

    it("порожній рівень у циклі не ламає розкладку", () => {
        // A ↔ B: B досяжний і вгору, і вниз від A, лишається вгорі; рівень +1 порожній, +2 — ні
        const g3 = graph([
            ["dw.A", "etl.P", "TP", "s"], ["dw.B", "etl.P", "TP", "u"],
            ["dw.B", "etl.Q", "TP", "s"], ["dw.A", "etl.Q", "TP", "i"],
        ]);
        const lin = computeLineage(g3, "dw.A", Infinity, Infinity);
        const { L: C } = lay(g3, "dw.A");
        expect(C.nodes.size).toBe(lin.level.size);
        const xs = Array.from(new Set(Array.from(C.nodes.values()).map(n => n.x))).sort((a, b) => a - b);
        xs.forEach((x, i) => expect(x).toBe(i * (BASE.nodeWidth + BASE.columnGap))); // колонки без «дір»
    });

    it("ребро в межах колонки — дужка", () => {
        const g2 = graph([["dw.F", "dw.T1", "TV", "s"], ["dw.F", "dw.T2", "TV", "s"], ["dw.T1", "dw.T2", "VV", "s"]]);
        const { L: S } = lay(g2, "dw.F");
        const r = S.routes.find(x => x.source === "dw.T1" && x.target === "dw.T2");
        expect(r.shape).toBe("same");
    });
});
