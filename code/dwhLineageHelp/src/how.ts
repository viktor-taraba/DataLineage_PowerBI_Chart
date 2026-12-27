"use strict";

import { h, s } from "./dom";
import { PAL } from "./palette";

/** Схеми розділу «Як це працює». Усі — статичні SVG шириною 760 одиниць. */

const C = PAL;

let uid = 0;

function svgRoot(height: number): { svg: SVGElement; marker: (color: string) => string } {
    const svg = s("svg", { viewBox: `0 0 760 ${height}`, class: "dlh-svg dlh-how", role: "img" });
    const defs = s("defs");
    svg.append(defs);
    const made = new Map<string, string>();
    const marker = (color: string): string => {
        if (made.has(color)) return made.get(color);
        const id = `dlh-m${++uid}`;
        const m = s("marker", { id, viewBox: "0 0 8 8", refX: 7, refY: 4, markerWidth: 7, markerHeight: 7, orient: "auto" });
        m.append(s("path", { d: "M0,0 L8,4 L0,8 z", fill: color }));
        defs.append(m);
        made.set(color, id);
        return id;
    };
    return { svg, marker };
}

function text(x: number, y: number, t: string, cls = "dlh-svg-small", extra: Record<string, string | number> = {}): SVGElement {
    return s("text", { x, y, class: cls, ...extra }, t);
}

function box(x: number, y: number, w: number, hgt: number, opt: { fill?: string; stroke?: string; rx?: number; width?: number; dash?: string } = {}): SVGElement {
    return s("rect", {
        x, y, width: w, height: hgt, rx: opt.rx ?? 5, fill: opt.fill ?? C.surface,
        stroke: opt.stroke ?? C.border, "stroke-width": opt.width ?? 1, "stroke-dasharray": opt.dash ?? "none",
    });
}

/** Вузол як у візуалі: рамка кольору типу, бейдж з літерою, назва. */
function node(x: number, y: number, t: "T" | "V" | "P", name: string, opt: { w?: number; focus?: boolean } = {}): SVGElement {
    const g = s("g");
    const w = opt.w ?? 112;
    g.append(box(x, y, w, 24, { stroke: opt.focus ? C.focus : C[t], width: opt.focus ? 2 : 1, rx: t === "V" ? 8 : 3 }));
    g.append(s("rect", { x: x + 4, y: y + 5, width: 14, height: 14, rx: 2, fill: C[t] }));
    g.append(text(x + 11, y + 16, t, "dlh-svg-badge", { "text-anchor": "middle" }));
    g.append(text(x + 23, y + 16, name));
    return g;
}

function arrow(svg: SVGElement, marker: (c: string) => string, d: string, color: string, opt: { dash?: string; width?: number } = {}): void {
    svg.append(s("path", {
        d, fill: "none", stroke: color, "stroke-width": opt.width ?? 1.5, "stroke-dasharray": opt.dash ?? "none",
        "marker-end": `url(#${marker(color)})`,
    }));
}

const curve = (x1: number, y1: number, x2: number, y2: number): string => {
    const mx = (x1 + x2) / 2;
    return `M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`;
};

function wrap(svg: SVGElement): HTMLElement {
    return h("div", "dlh-schem", svg as unknown as HTMLElement);
}

// ---------- конвеєр ----------

export function pipeline(): HTMLElement {
    const { svg, marker } = svgRoot(186);
    const steps: [string, string, string][] = [
        ["1", "Читання рядків", "visual.ts"],
        ["2", "Побудова графа", "graph.ts"],
        ["3", "Обхід від фокуса", "graph.ts"],
        ["4", "Розкладка", "layout.ts"],
        ["5", "Маршрути ребер", "layout.ts"],
        ["6", "Малювання", "renderer.ts"],
    ];
    const W = 104, G = 22, X0 = 8, Y = 56;
    steps.forEach(([n, title, file], i) => {
        const x = X0 + i * (W + G);
        const early = i < 2;
        svg.append(box(x, Y, W, 56, { fill: early ? C.pSoft : C.surface, stroke: early ? C.P : C.line }));
        svg.append(s("circle", { cx: x + 14, cy: Y + 15, r: 9, fill: C.P }));
        svg.append(text(x + 14, Y + 19, n, "dlh-svg-badge", { "text-anchor": "middle" }));
        svg.append(text(x + 28, Y + 19, title, "dlh-svg-head"));
        svg.append(text(x + 10, Y + 42, file, "dlh-svg-muted"));
        if (i < steps.length - 1) arrow(svg, marker, `M${x + W + 2},${Y + 28} L${x + W + G - 2},${Y + 28}`, C.muted);
    });
    // Дужки: що коли перераховується.
    const brace = (x1: number, x2: number, y: number, label: string, sub: string, color: string): void => {
        svg.append(s("path", { d: `M${x1},${y + 8} L${x1},${y} L${x2},${y} L${x2},${y + 8}`, fill: "none", stroke: color, "stroke-width": 1.5 }));
        svg.append(text((x1 + x2) / 2, y - 18, label, "dlh-svg-head", { "text-anchor": "middle", fill: color }));
        svg.append(text((x1 + x2) / 2, y - 5, sub, "dlh-svg-muted", { "text-anchor": "middle" }));
    };
    brace(X0, X0 + 2 * W + G, 42, "лише при зміні даних", "~140 мс один раз на 95 тис. зв'язків", C.P);
    brace(X0 + 2 * (W + G), X0 + 6 * W + 5 * G, 42, "при зміні фокуса, глибини, фільтрів", "~40 мс для звичайного об'єкта, ±2 рівні", C.focus);
    svg.append(text(X0, 140, "Дані ті самі (перевірка без хешу й без читання рядків) — етапи 1–2 пропускаються, граф не малюється.", "dlh-svg-muted"));
    svg.append(text(X0, 158, "Табличні вигляди (список, матриця) беруть результат етапу 3 і не потребують розкладки.", "dlh-svg-muted"));
    svg.append(text(X0, 176, "Граф без видалених і «Тільки модифікації» — один раз до зміни даних; з «+ джерела» — при зміні фокуса.", "dlh-svg-muted"));
    return wrap(svg);
}

// ---------- 1. читання рядків ----------

export function reading(): HTMLElement {
    const { svg, marker } = svgRoot(200);
    svg.append(text(8, 16, "Рядок з Power BI", "dlh-svg-head"));
    const cols = ["Source", "Target", "LineageType", "S", "I", "U", "D", "TR", "C"];
    const vals = ["dw.FactSales", "etl.usp_Load_FactSales", "TP", "0", "1", "0", "1", "0", "0"];
    const xs = [8, 98, 236, 312, 334, 356, 378, 400, 426];
    svg.append(box(4, 24, 444, 46, { fill: C.soft }));
    cols.forEach((c, i) => svg.append(text(xs[i] + 4, 42, c, "dlh-svg-head")));
    vals.forEach((v, i) => svg.append(text(xs[i] + 4, 62, v, v === "1" ? "dlh-svg-head" : "dlh-svg-small", v === "1" ? { fill: C.modify } : {})));
    // Бітова маска.
    arrow(svg, marker, "M370,72 L370,96", C.muted);
    svg.append(text(8, 112, "Прапорці → одне число (бітова маска)", "dlh-svg-head"));
    const bits: [string, number, boolean][] = [["S", 1, false], ["I", 2, true], ["U", 4, false], ["D", 8, true], ["TR", 16, false], ["C", 32, false]];
    bits.forEach(([name, val, on], i) => {
        const x = 8 + i * 62;
        svg.append(box(x, 122, 56, 40, { fill: on ? C.pSoft2 : C.surface, stroke: on ? C.modify : C.border }));
        svg.append(text(x + 28, 138, name, "dlh-svg-head", { "text-anchor": "middle", fill: on ? C.modify : C.muted }));
        svg.append(text(x + 28, 154, String(val), "dlh-svg-muted", { "text-anchor": "middle" }));
    });
    svg.append(text(8, 186, "I + D = 2 + 8 = 10 → операції «I·D» на ребрі", "dlh-svg-small"));
    // Праворуч — результат і довантаження.
    svg.append(box(476, 24, 280, 138, { fill: C.surface }));
    svg.append(text(488, 44, "Зв'язок у пам'яті візуалу", "dlh-svg-head"));
    [["source", "dw.FactSales"], ["target", "etl.usp_Load_FactSales"], ["lineageType", "TP"], ["ops", "10 (I·D)"],
        ["sizeMb, modified", "якщо поля підключено"], ["deleted", "якщо поля підключено"]].forEach(([k, v], i) => {
        svg.append(text(488, 66 + i * 16, k, "dlh-svg-muted"));
        svg.append(text(598, 66 + i * 16, v));
    });
    svg.append(text(476, 186, "Порції до 30 000 рядків довантажуються самі.", "dlh-svg-muted"));
    return wrap(svg);
}

// ---------- 2. побудова графа ----------

export function building(): HTMLElement {
    const { svg, marker } = svgRoot(200);
    svg.append(text(8, 16, "Рядки", "dlh-svg-head"));
    const rows: [string, string, string, string, string][] = [
        ["stg.Orders", "usp_Load", "TP", "S", C.read],
        ["dw.FactSales", "usp_Load", "TP", "S", C.read],
        ["dw.FactSales", "usp_Load", "TP", "I·D", C.modify],
        ["dw.FactSales", "dw.vw_Sales", "TV", "S", C.dep],
    ];
    rows.forEach(([a, b, code, ops, col], i) => {
        const y = 26 + i * 30;
        svg.append(box(4, y, 290, 24, { fill: C.soft }));
        svg.append(text(12, y + 16, a));
        svg.append(text(104, y + 16, "→", "dlh-svg-muted"));
        svg.append(text(118, y + 16, b));
        svg.append(text(196, y + 16, code, "dlh-svg-muted"));
        svg.append(text(228, y + 16, ops, "dlh-svg-head", { fill: col }));
    });
    // Позначки, які рядки злилися.
    svg.append(s("path", { d: "M298,68 L310,68 L310,104 L298,104", fill: "none", stroke: C.modify, "stroke-width": 1.2 }));
    svg.append(text(316, 82, "одна пара —", "dlh-svg-muted"));
    svg.append(text(316, 96, "одне ребро", "dlh-svg-muted"));
    svg.append(text(8, 160, "Тип об'єкта — з літер LineageType: T таблиця, V view, P процедура.", "dlh-svg-muted"));
    svg.append(text(8, 178, "Схема — частина назви до останньої крапки: dw, etl, stg…", "dlh-svg-muted"));
    // Граф.
    svg.append(text(410, 16, "Граф", "dlh-svg-head"));
    svg.append(node(410, 40, "T", "stg.Orders", { w: 96 }));
    svg.append(node(536, 84, "P", "usp_Load", { w: 92 }));
    svg.append(node(654, 40, "T", "dw.FactSales", { w: 100 }));
    svg.append(node(654, 128, "V", "dw.vw_Sales", { w: 100 }));
    arrow(svg, marker, curve(506, 52, 536, 96), C.read, { dash: "4 3" });
    arrow(svg, marker, curve(628, 96, 654, 52), C.modify, { width: 2.2 });
    svg.append(box(612, 64, 46, 14, { rx: 7, stroke: C.modify }));
    svg.append(text(635, 75, "S·I·D", "dlh-svg-small", { "text-anchor": "middle", fill: C.modify }));
    arrow(svg, marker, "M704,64 L704,128", C.dep);
    svg.append(text(410, 176, "розворот: процедура → таблиця", "dlh-svg-small", { fill: C.modify }));
    svg.append(text(410, 192, "злиття: читання + модифікація = S·I·D", "dlh-svg-small", { fill: C.modify }));
    return wrap(svg);
}

// ---------- 3. обхід від фокуса ----------

export function traversal(): HTMLElement {
    const { svg, marker } = svgRoot(214);
    const levels = [-2, -1, 0, 1, 2];
    const cx = (lv: number): number => 80 + (lv + 2) * 150;
    levels.forEach(lv => {
        svg.append(s("rect", { x: cx(lv) - 62, y: 22, width: 124, height: 150, rx: 6, fill: lv === 0 ? C.focusSoft : C.soft, opacity: 0.7 }));
        svg.append(text(cx(lv), 16, lv === 0 ? "фокус" : (lv > 0 ? "+" : "−") + Math.abs(lv), "dlh-svg-head", { "text-anchor": "middle" }));
    });
    const dot = (lv: number, y: number, label: string, wave: number): void => {
        const x = cx(lv);
        svg.append(s("circle", { cx: x, cy: y, r: 13, fill: C.surface, stroke: lv === 0 ? C.focus : C.P, "stroke-width": lv === 0 ? 2 : 1.3 }));
        svg.append(text(x, y + 4, String(wave), "dlh-svg-head", { "text-anchor": "middle", fill: lv === 0 ? C.focus : C.P }));
        if (label) svg.append(text(x, y + 26, label, "dlh-svg-muted", { "text-anchor": "middle" }));
    };
    dot(0, 96, "", 0);
    dot(-1, 64, "джерело", 1); dot(-1, 124, "джерело", 1);
    dot(1, 50, "", 1); dot(1, 100, "", 1); dot(1, 146, "залежні", 1);
    dot(-2, 70, "", 2); dot(2, 72, "", 2); dot(2, 130, "", 2);
    const link = (a: number, ay: number, b: number, by: number, color = C.muted): void =>
        arrow(svg, marker, curve(cx(a) + 13, ay, cx(b) - 14, by), color);
    link(-2, 70, -1, 64); link(-1, 64, 0, 96); link(-1, 124, 0, 96);
    link(0, 96, 1, 50); link(0, 96, 1, 100); link(0, 96, 1, 146);
    link(1, 50, 2, 72); link(1, 100, 2, 130);
    // Цикл: ребро назад до вже відвіданого.
    svg.append(s("path", { d: `M${cx(2)},${143} C${cx(2)},192 ${cx(0)},192 ${cx(0)},${109}`, fill: "none", stroke: C.focus, "stroke-width": 1.2, "stroke-dasharray": "3 3" }));
    svg.append(text(330, 206, "цикл: об'єкт уже відвідано — обхід не повторюється", "dlh-svg-small", { fill: C.focus }));
    // «+N» за межею глибини.
    svg.append(s("circle", { cx: cx(2) + 44, cy: 72, r: 9, fill: C.surface, stroke: C.muted, "stroke-dasharray": "2 2" }));
    svg.append(text(cx(2) + 44, 76, "+3", "dlh-svg-muted", { "text-anchor": "middle" }));
    svg.append(text(8, 206, "цифри в кружечках — номер хвилі", "dlh-svg-muted"));
    return wrap(svg);
}

// ---------- 4. порядок вузлів ----------

export function ordering(): HTMLElement {
    const { svg, marker } = svgRoot(170);
    const panel = (x0: number, title: string, order: string[], crossings: number): void => {
        svg.append(box(x0, 4, 366, 162, { fill: C.surface }));
        svg.append(text(x0 + 12, 22, title, "dlh-svg-head"));
        svg.append(text(x0 + 354, 22, `перетинів: ${crossings}`, "dlh-svg-head", { "text-anchor": "end", fill: crossings ? C.focus : C.ok }));
        const left = ["A", "B", "C"];
        const ly = (i: number): number => 54 + i * 44;
        left.forEach((n, i) => svg.append(node(x0 + 14, ly(i) - 12, "T", n, { w: 70 })));
        order.forEach((n, i) => svg.append(node(x0 + 270, ly(i) - 12, "P", n, { w: 80 })));
        const pairs: [string, string][] = [["A", "p1"], ["B", "p2"], ["C", "p3"], ["A", "p2"]];
        pairs.forEach(([a, b]) => {
            const ay = ly(left.indexOf(a)), by = ly(order.indexOf(b));
            arrow(svg, marker, curve(x0 + 84, ay, x0 + 270, by), C.read);
        });
    };
    panel(4, "До впорядкування", ["p3", "p2", "p1"], 4);
    panel(390, "Після: медіана сусідів + перестановки", ["p1", "p2", "p3"], 0);
    return wrap(svg);
}

// ---------- 5. маршрути ребер ----------

export function routing(): HTMLElement {
    const { svg, marker } = svgRoot(200);
    // Ліва частина: смуга крізь проміжну колонку.
    svg.append(text(8, 16, "Смуга між вузлами", "dlh-svg-head"));
    svg.append(node(8, 80, "T", "source", { w: 84 }));
    svg.append(node(150, 40, "P", "a", { w: 70 }));
    svg.append(node(150, 120, "P", "b", { w: 70 }));
    svg.append(node(282, 80, "T", "target", { w: 84 }));
    svg.append(s("rect", { x: 150, y: 68, width: 70, height: 48, fill: C.pSoft, opacity: 0.8 }));
    arrow(svg, marker, `M92,92 C120,92 120,92 150,92 L220,92 C250,92 250,92 282,92`, C.modify, { width: 2 });
    svg.append(text(185, 110, "смуга", "dlh-svg-muted", { "text-anchor": "middle" }));
    svg.append(text(8, 176, "Ребро через колонку не перекриває вузли a і b.", "dlh-svg-muted"));
    // Права частина: спільний стовбур і порти.
    svg.append(text(400, 16, "Стовбур і порти", "dlh-svg-head"));
    svg.append(node(400, 86, "P", "usp_Load", { w: 96 }));
    const targets = [36, 86, 136];
    targets.forEach((y, i) => svg.append(node(640, y, "T", `table_${i + 1}`, { w: 100 })));
    // Стовбур: спільний відрізок, далі розгалуження.
    svg.append(s("path", { d: "M496,98 L560,98", stroke: C.modify, "stroke-width": 2.4, fill: "none" }));
    targets.forEach(y => arrow(svg, marker, curve(560, 98, 640, y + 12), C.modify, { width: 1.8 }));
    svg.append(text(528, 90, "стовбур", "dlh-svg-muted", { "text-anchor": "middle" }));
    // Порти на вузлі зліва від цілі.
    svg.append(node(400, 150, "T", "dw.Fact", { w: 96 }));
    [156, 162, 168].forEach(py => svg.append(s("circle", { cx: 496, cy: py, r: 2.4, fill: C.P })));
    svg.append(text(504, 186, "порти: своя точка для кожної групи ребер", "dlh-svg-muted"));
    return wrap(svg);
}

// ---------- як влаштовані кастомні візуали ----------

export function pbihost(): HTMLElement {
    const { svg, marker } = svgRoot(212);
    // Power BI.
    svg.append(box(4, 8, 250, 196, { fill: C.soft }));
    svg.append(text(16, 28, "Power BI (Desktop / Service)", "dlh-svg-head"));
    svg.append(box(16, 40, 226, 34, { fill: C.surface }));
    svg.append(text(26, 61, "Модель даних звіту"));
    svg.append(box(16, 84, 226, 34, { fill: C.surface }));
    svg.append(text(26, 105, "Панель форматування"));
    svg.append(box(16, 128, 226, 34, { fill: C.surface }));
    svg.append(text(26, 149, "Інші візуали сторінки"));
    svg.append(text(16, 186, "capabilities.json: поля, властивості,", "dlh-svg-muted"));
    svg.append(text(16, 199, "privileges: [] — без мережі", "dlh-svg-muted"));
    // Ізольований фрейм.
    svg.append(box(440, 8, 316, 196, { fill: C.surface, stroke: C.P, dash: "5 4" }));
    svg.append(text(452, 28, "Ізольований фрейм візуалу (.pbiviz)", "dlh-svg-head", { fill: C.P }));
    const inner: [number, string, string][] = [[40, "visual.ts", "update(): читання dataView"], [84, "graph.ts, layout.ts", "граф і розкладка"], [128, "renderer.ts", "SVG, підказки, взаємодія"]];
    inner.forEach(([y, a, b]) => {
        svg.append(box(452, y, 292, 34, { fill: C.pSoft, stroke: C.pBorder }));
        svg.append(text(462, y + 15, a, "dlh-svg-head"));
        svg.append(text(462, y + 28, b, "dlh-svg-muted"));
    });
    svg.append(text(452, 186, "TypeScript + DOM/SVG, без зовнішніх бібліотек", "dlh-svg-muted"));
    // Потоки.
    const flow = (y: number, toRight: boolean, label: string, color: string): void => {
        const d = toRight ? `M248,${y} L438,${y}` : `M438,${y} L248,${y}`;
        arrow(svg, marker, d, color, { width: 1.6 });
        svg.append(text(343, y - 5, label, "dlh-svg-small", { "text-anchor": "middle", fill: color }));
    };
    flow(54, true, "dataView → update()", C.P);
    flow(98, true, "налаштування форматування", C.P);
    flow(122, false, "formatting model, persistProperties", C.focus);
    flow(150, false, "selectionManager, applyJsonFilter: cross-filter", C.focus);
    return wrap(svg);
}

// ---------- кросфільтрація і «Вибрати ланцюжок» ----------

export function chainflow(): HTMLElement {
    const { svg, marker } = svgRoot(236);
    // 1. Ланцюжок на графі: фокус і об'єкти в межах глибини; один об'єкт поза ланцюжком.
    svg.append(text(8, 16, "1. Ланцюжок на графі", "dlh-svg-head"));
    svg.append(node(8, 30, "T", "stg.Orders", { w: 104 }));
    svg.append(node(8, 74, "P", "usp_Load", { w: 104 }));
    svg.append(node(132, 52, "T", "FactSales", { w: 104, focus: true }));
    svg.append(node(132, 112, "V", "vw_Other", { w: 104 }));
    arrow(svg, marker, curve(112, 42, 130, 60), C.read, { dash: "4 3" });
    arrow(svg, marker, curve(112, 86, 130, 68), C.modify);
    svg.append(s("rect", { x: 2, y: 24, width: 240, height: 80, rx: 8, fill: "none", stroke: C.focus, "stroke-dasharray": "4 3" }));
    svg.append(text(8, 152, "у ланцюжку — об'єкти до обраної", "dlh-svg-muted"));
    svg.append(text(8, 165, "глибини; vw_Other — поза ним", "dlh-svg-muted"));

    // 2. Рядки даних: обидва кінці в ланцюжку.
    svg.append(text(268, 16, "2. Рядки, де обидва кінці в ланцюжку", "dlh-svg-head"));
    const rows: [string, string, string, boolean][] = [
        ["101", "stg.Orders", "usp_Load", true],
        ["102", "usp_Load", "FactSales", true],
        ["102", "usp_Load", "FactSales", true],
        ["107", "FactSales", "vw_Other", false],
    ];
    svg.append(text(276, 40, "ІД", "dlh-svg-head"));
    svg.append(text(312, 40, "Source → Target", "dlh-svg-head"));
    rows.forEach(([id, a, b, on], i) => {
        const y = 48 + i * 24;
        svg.append(box(268, y, 210, 20, { fill: on ? C.pSoft : C.surface, stroke: on ? C.pBorder : C.border, rx: 3 }));
        svg.append(text(276, y + 14, id, on ? "dlh-svg-small" : "dlh-svg-off"));
        svg.append(text(312, y + 14, `${a} → ${b}`, on ? "dlh-svg-small" : "dlh-svg-off"));
    });
    svg.append(text(268, 164, "ІД 102 у двох рядках — у фільтрі один раз", "dlh-svg-muted"));

    // 3. Один фільтр для інших візуалів.
    svg.append(text(512, 16, "3. Один фільтр — іншим візуалам", "dlh-svg-head"));
    svg.append(box(512, 30, 240, 44, { fill: C.pSoft, stroke: C.P }));
    svg.append(text(524, 48, "ІД зв'язку In [101, 102]", "dlh-svg-title"));
    svg.append(text(524, 66, "applyJsonFilter — як у слайсера", "dlh-svg-muted"));
    arrow(svg, marker, "M632,76 L632,96", C.P);
    svg.append(box(512, 100, 116, 30, { fill: C.surface }));
    svg.append(text(570, 119, "Таблиця", "dlh-svg-small", { "text-anchor": "middle" }));
    svg.append(box(636, 100, 116, 30, { fill: C.surface }));
    svg.append(text(694, 119, "Картка, графік", "dlh-svg-small", { "text-anchor": "middle" }));
    svg.append(text(512, 152, "повторний клік — фільтр знято;", "dlh-svg-muted"));
    svg.append(text(512, 165, "фокус чи глибина змінились — оновлено", "dlh-svg-muted"));
    arrow(svg, marker, "M244,64 L264,64", C.muted);
    arrow(svg, marker, "M480,52 L508,52", C.muted);

    // Чому один фільтр, а не вибір рядків.
    svg.append(s("line", { x1: 8, y1: 182, x2: 752, y2: 182, stroke: C.border }));
    svg.append(text(8, 202, "Хаб, усі рівні, 32 232 рядки:", "dlh-svg-head"));
    svg.append(text(200, 202, "вибір кожного рядка — ~38 МБ ідентифікаторів, Power BI перетворює їх на фільтр довго", "dlh-svg-muted"));
    svg.append(text(200, 220, "один фільтр за ІД — ~220 КБ; так само й клік по вузлу; неоднозначні ІД — крапка на кнопці", "dlh-svg-muted"));
    return wrap(svg);
}

// ---------- як розроблявся ----------

export function devloop(): HTMLElement {
    const { svg, marker } = svgRoot(200);
    svg.append(text(8, 16, "Цикл кожної зміни", "dlh-svg-head"));
    const steps = ["Код (TypeScript)", "Автотести (vitest)", "Демо й імітація PBI", "Скріншоти й заміри", "Пакет .pbiviz", "Перевірка пакета"];
    const W = 116, G = 12;
    steps.forEach((t, i) => {
        const x = 4 + i * (W + G);
        svg.append(box(x, 26, W, 30, { fill: i === 5 ? C.okSoft : C.surface, stroke: i === 5 ? C.ok : C.line }));
        svg.append(text(x + W / 2, 45, t, "dlh-svg-small", { "text-anchor": "middle" }));
        if (i < steps.length - 1) arrow(svg, marker, `M${x + W + 1},41 L${x + W + G - 1},41`, C.muted);
    });
    svg.append(s("path", { d: `M${4 + 5 * (W + G) + W / 2},58 L${4 + 5 * (W + G) + W / 2},70 L62,70 L62,58`, fill: "none", stroke: C.muted, "stroke-dasharray": "3 3", "marker-end": `url(#${marker(C.muted)})` }));
    svg.append(text(380, 82, "наступна ітерація — за відгуками з реальних сценаріїв", "dlh-svg-muted", { "text-anchor": "middle" }));
    // Віхи версій.
    svg.append(text(8, 110, "Віхи", "dlh-svg-head"));
    const marks: [string, string][] = [
        ["1.0", "граф, глибина"], ["1.1", "операції"], ["1.7", "модифікації"], ["1.11", "маршрути"],
        ["1.12", "список, матриця"], ["1.14", "масштаб"], ["1.16", "межі"], ["1.17", "схеми"],
        ["1.20", "видалені"], ["1.22", "підказки"], ["1.23", "фільтр за ІД"], ["1.24", "«+N» і цикли"],
        ["1.25", "усі зв'язки"], ["1.26", "темна тема"], ["1.27", "кнопка теми"], ["1.28", "бічні входи"], ["1.29", "клік-фільтр"], ["1.31", "+ джерела"], ["1.32", "клік і +N"], ["1.33", "швидкість"], ["1.34", "README"], ["1.35", "ІД у рядку"],
    ];
    const step = (724 - 40) / (marks.length - 1);
    svg.append(s("line", { x1: 40, y1: 136, x2: 724, y2: 136, stroke: C.line, "stroke-width": 2 }));
    marks.forEach(([v, t], i) => {
        const x = 40 + i * step;
        svg.append(s("circle", { cx: x, cy: 136, r: 5, fill: i === marks.length - 1 ? C.P : C.surface, stroke: C.P, "stroke-width": 1.5 }));
        svg.append(text(x, 124, v, "dlh-svg-head", { "text-anchor": "middle" }));
        // Три ряди підписів: віх багато, і сусідні підписи в одному ряду не повинні налазити.
        svg.append(text(x, [152, 166, 180][i % 3], t, "dlh-svg-muted", { "text-anchor": "middle" }));
    });
    svg.append(text(8, 194, "Заміри — на синтетичному DWH: 95 тис. зв'язків, 34 тис. об'єктів, хаб з 5 351 залежним.", "dlh-svg-muted"));
    return wrap(svg);
}
