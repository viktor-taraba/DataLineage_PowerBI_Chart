"use strict";

import { SchematicId } from "./content";
import { h, s } from "./dom";
import { PAL } from "./palette";
import { readableOn } from "./engine/theme";
import { building, chainflow, devloop, ordering, pbihost, pipeline, reading, routing, traversal } from "./how";

/** Кольори поточної теми (див. palette.ts). */
const C = PAL;

export interface SchematicContext {
    accent: string;
}

export function drawSchematic(id: SchematicId, ctx: SchematicContext): HTMLElement {
    switch (id) {
        case "overview": return overview();
        case "fields": return fields();
        case "crossfilter": return crossfilter(ctx.accent);
        case "format": return formatPane();
        case "pipeline": return pipeline();
        case "reading": return reading();
        case "building": return building();
        case "traversal": return traversal();
        case "ordering": return ordering();
        case "routing": return routing();
        case "pbihost": return pbihost();
        case "chainflow": return chainflow();
        case "devloop": return devloop();
    }
}

// ---------- огляд: типи об'єктів і коди LineageType ----------

function overview(): HTMLElement {
    const badge = (t: "T" | "V" | "P"): HTMLElement => {
        const b = h("span", "dlh-badge", t);
        b.style.background = C[t];
        b.style.color = readableOn(C[t]);
        return b;
    };
    const line = (color: string, dash: string, label: string): HTMLElement => {
        const svg = s("svg", { width: 34, height: 10, class: "dlh-line" });
        svg.append(s("line", { x1: 1, y1: 5, x2: 26, y2: 5, stroke: color, "stroke-width": 2, "stroke-dasharray": dash }));
        svg.append(s("path", { d: "M26,1 L33,5 L26,9 z", fill: color }));
        return h("span", "dlh-kind", svg as unknown as HTMLElement, label);
    };
    const READ = line(C.read, "4 3", "читання");
    const rows: [string, string, HTMLElement[]][] = [
        ["TV", "таблиця → view", [line(C.dep, "none", "залежність view")]],
        ["VV", "view → view", [line(C.dep, "none", "залежність view")]],
        ["TP", "таблиця → процедура", [READ, h("span", "dlh-or", "або з прапорцями I, U, D, TR:"), line(C.modify, "none", "модифікація, процедура → таблиця")]],
        ["VP", "view → процедура", [line(C.read, "4 3", "читання")]],
        ["PT", "процедура → таблиця", [line(C.modify, "none", "модифікація")]],
        ["PP", "процедура → процедура", [line(C.call, "none", "виклик процедури")]],
    ];
    const types = h("div", "dlh-types",
        h("span", "dlh-type", badge("T"), "таблиця"), h("span", "dlh-type", badge("V"), "view"), h("span", "dlh-type", badge("P"), "процедура"));
    const table = h("table", "dlh-table dlh-codes",
        h("thead", undefined, h("tr", undefined, h("th", undefined, "LineageType"), h("th", undefined, "Зв'язок"), h("th", undefined, "Як показано"))),
        h("tbody", undefined, ...rows.map(([code, what, how]) => h("tr", undefined,
            h("td", undefined, h("code", undefined, code)), h("td", undefined, what), h("td", "dlh-how", ...how)))),
    );
    return h("div", "dlh-schem dlh-overview",
        h("div", "dlh-schem-title", "Типи об'єктів"), types,
        h("div", "dlh-schem-title", "Типи lineage"), table);
}

// ---------- поля візуалу ----------

function fields(): HTMLElement {
    const wells: [string, string, boolean][] = [
        ["Source", "Source", true],
        ["Target", "Target", true],
        ["LineageType", "LineageType", true],
        ["ІД зв'язку", "LinkId", true],
        ["flagselect … flagcall", "Sum of flagselect … flagcall", false],
        ["Розмір Source / Target, МБ", "Max of SourceSizeMb · TargetSizeMb", false],
        ["Дата зміни зв'язку", "Latest LastModified", false],
        ["Source / Target видалено", "source_deleted · target_deleted", false],
    ];
    const pane = h("div", "dlh-pane",
        h("div", "dlh-pane-head", "Поля візуалу DWH Lineage"),
        ...wells.map(([label, chip, req]) => h("div", "dlh-well",
            h("div", "dlh-well-label", label, req ? h("span", "dlh-req", " *") : null),
            h("div", "dlh-well-chip", chip),
        )),
        h("div", "dlh-pane-foot", h("span", "dlh-req", "*"), " обов'язкові поля"),
    );
    const head = ["LinkId", "Source", "Target", "LineageType", "S", "I", "U", "D", "TR", "C"];
    const rows: string[][] = [
        ["101", "stg.Orders", "etl.usp_Load_FactSales", "TP", "1", "0", "0", "0", "0", "0"],
        ["102", "dw.FactSales", "etl.usp_Load_FactSales", "TP", "0", "1", "0", "1", "0", "0"],
        ["103", "etl.usp_Load_All", "etl.usp_Load_FactSales", "PP", "0", "0", "0", "0", "0", "1"],
    ];
    const table = h("table", "dlh-table",
        h("thead", undefined, h("tr", undefined, ...head.map(x => h("th", undefined, x)))),
        h("tbody", undefined, ...rows.map(r => h("tr", undefined, ...r.map((x, i) => {
            const td = h("td", i >= 4 ? "dlh-num" : undefined, x);
            if (i >= 4 && x === "1") td.classList.add(i === 4 ? "dlh-read" : i === 9 ? "dlh-call" : "dlh-mod");
            return td;
        })))),
    );
    const notes = h("ul", "dlh-notes",
        h("li", undefined, "Рядок 2: процедура видаляє й вставляє дані в dw.FactSales — стрілка від процедури до таблиці, підпис I·D."),
        h("li", undefined, "Рядок 3: виклик процедури — помаранчева стрілка. S, I, U, D, TR, C — прапорці flagselect … flagcall."),
        h("li", undefined, "LinkId — унікальний ІД рядка зв'язку (поле «ІД зв'язку»): за ним «Вибрати ланцюжок» фільтрує інші візуали."),
    );
    return h("div", "dlh-schem dlh-fields", pane, h("div", "dlh-fields-right", h("div", "dlh-schem-title", "Приклад рядків (ілюстративний)"), table, notes));
}

// ---------- cross-filter ----------

function crossfilter(accent: string): HTMLElement {
    const W = 760, H = 250;
    const svg = s("svg", { viewBox: `0 0 ${W} ${H}`, class: "dlh-svg", role: "img" });
    const panel = (x: number, w: number, title: string): void => {
        svg.append(s("rect", { x, y: 8, width: w, height: H - 16, rx: 6, fill: C.surface, stroke: C.border }));
        svg.append(s("text", { x: x + 12, y: 30, class: "dlh-svg-title" }, title));
    };
    panel(8, 360, "DWH Lineage");
    panel(420, 332, "Таблиця на тій самій сторінці");
    // кнопка
    svg.append(s("rect", { x: 230, y: 18, width: 128, height: 22, rx: 4, fill: accent, opacity: 0.12, stroke: accent }));
    svg.append(s("text", { x: 294, y: 33, "text-anchor": "middle", class: "dlh-svg-small", fill: accent }, "Вибрати ланцюжок"));
    // міні-граф
    const node = (x: number, y: number, t: "T" | "V" | "P", name: string, focus = false): void => {
        svg.append(s("rect", { x, y, width: 104, height: 26, rx: 4, fill: C.surface, stroke: focus ? C.focus : C[t], "stroke-width": focus ? 2 : 1 }));
        svg.append(s("rect", { x: x + 5, y: y + 6, width: 14, height: 14, rx: 2, fill: C[t] }));
        svg.append(s("text", { x: x + 12, y: y + 17, "text-anchor": "middle", class: "dlh-svg-badge" }, t));
        svg.append(s("text", { x: x + 24, y: y + 17, class: "dlh-svg-small" }, name));
    };
    const arrow = (x1: number, y1: number, x2: number, y2: number, color: string, dash = false): void => {
        svg.append(s("path", {
            d: `M${x1},${y1} C${(x1 + x2) / 2},${y1} ${(x1 + x2) / 2},${y2} ${x2},${y2}`, fill: "none", stroke: color,
            "stroke-width": 1.5, "stroke-dasharray": dash ? "4 3" : "none", "marker-end": "url(#dlh-arrow)",
        }));
    };
    const defs = s("defs");
    const m = s("marker", { id: "dlh-arrow", viewBox: "0 0 8 8", refX: 7, refY: 4, markerWidth: 7, markerHeight: 7, orient: "auto" });
    m.append(s("path", { d: "M0,0 L8,4 L0,8 z", fill: C.read }));
    defs.append(m);
    svg.append(defs);
    node(20, 70, "T", "stg.Orders");
    node(20, 150, "T", "dw.DimStore");
    node(140, 110, "P", "usp_Load_Fact");
    node(252, 110, "T", "dw.FactSales", true);
    arrow(124, 83, 140, 118, C.read, true);
    arrow(124, 163, 140, 128, C.read, true);
    arrow(244, 123, 252, 123, C.modify);
    svg.append(s("text", { x: 20, y: 214, class: "dlh-svg-muted" }, "Ланцюжок: фокус dw.FactSales, глибина вгору 2"));
    // стрілка між панелями
    svg.append(s("path", { d: "M372,123 L414,123", stroke: accent, "stroke-width": 2, "marker-end": "url(#dlh-arrow)" }));
    svg.append(s("text", { x: 393, y: 112, "text-anchor": "middle", class: "dlh-svg-small", fill: accent }, "фільтр"));
    // таблиця
    const rows: [string, string, boolean][] = [
        ["stg.Orders", "etl.usp_Load_Fact", true],
        ["dw.DimStore", "etl.usp_Load_Fact", true],
        ["dw.FactSales", "etl.usp_Load_Fact", true],
        ["dw.FactSales", "rpt.vw_Sales", false],
        ["stg.Returns", "etl.usp_Load_Ret", false],
    ];
    svg.append(s("text", { x: 434, y: 56, class: "dlh-svg-head" }, "Source"));
    svg.append(s("text", { x: 574, y: 56, class: "dlh-svg-head" }, "Target"));
    svg.append(s("line", { x1: 432, y1: 62, x2: 740, y2: 62, stroke: C.border }));
    rows.forEach(([a, b, on], i) => {
        const y = 84 + i * 26;
        svg.append(s("text", { x: 434, y, class: on ? "dlh-svg-small" : "dlh-svg-off" }, a));
        svg.append(s("text", { x: 574, y, class: on ? "dlh-svg-small" : "dlh-svg-off" }, b));
        if (!on) svg.append(s("line", { x1: 432, y1: y - 4, x2: 720, y2: y - 4, stroke: C.line }));
    });
    svg.append(s("text", { x: 434, y: 222, class: "dlh-svg-muted" }, "Лишаються рядки, де обидва кінці в ланцюжку → Export data"));
    return h("div", "dlh-schem", svg as unknown as HTMLElement);
}

// ---------- панель форматування ----------

function formatPane(): HTMLElement {
    const cards: [string, [string, string][]][] = [
        ["Глибина та фокус", [
            ["Вигляд", "Граф ▾"], ["Рівнів вгору", "2"], ["Рівнів вниз", "2"], ["Усі рівні", "вимк."],
            ["Макс. об'єктів у колонці", "15"], ["Макс. вузлів на екрані", "500"], ["Схеми", "dw, mart"], ["Об'єкт у фокусі", "dw.FactSales"],
        ]],
        ["Операції", [
            ["Тільки модифікації", "вимк."], ["… враховувати джерела фокуса", "вимк."], ["Показувати видалені об'єкти", "вимк."], ["Підписи операцій", "увімк."], ["Запис у рядку TP: процедура → таблиця", "увімк."],
            ["Враховувати виклики процедур", "увімк."], ["Розвернути напрямок викликів", "вимк."],
        ]],
        ["Кольори", [
            ["Тема", "світла ▾"], ["Таблиця · View · Процедура", "■ ■ ■"], ["Рамка фокуса", "■"], ["Модифікація · Читання", "■ ■"], ["Залежність · Виклик", "■ ■"],
        ]],
        ["Розкладка", [
            ["Ширина × висота вузла", "190 × 40"], ["Відстані", "70 / 12"], ["Розмір шрифту", "12"], ["Показувати схему", "увімк."],
            ["Розмір на вузлах", "увімк."], ["Легенда", "увімк."], ["Кнопка «Вибрати ланцюжок»", "увімк."], ["Швидкість масштабування", "звичайно ▾"],
        ]],
    ];
    const colorFor = (label: string): string[] => {
        if (label.startsWith("Таблиця")) return [C.T, C.V, C.P];
        if (label.startsWith("Рамка")) return [C.focus];
        if (label.startsWith("Модифікація")) return [C.modify, C.read];
        if (label.startsWith("Залежність")) return [C.dep, C.call];
        return [];
    };
    const tile = (value: string, label: string): HTMLElement => h("div", "dlh-tile", h("div", "dlh-tile-val", value), h("div", "dlh-tile-label", label));
    const limits = h("div", "dlh-limits",
        h("div", "dlh-schem-title", "Межі візуалу"),
        h("div", "dlh-tiles",
            tile("10", "рівнів у кожен бік"),
            tile("100–1 000", "вузлів на екрані (запобіжник)"),
            tile("1–50", "об'єктів у колонці до «+N ще»"),
            tile("100 × 50", "процедур × об'єктів у матриці"),
        ));
    const grid = h("div", "dlh-format",
        ...cards.map(([title, props]) => h("div", "dlh-fcard",
            h("div", "dlh-fcard-head", "▾ " + title),
            ...props.map(([k, v]) => {
                const colors = colorFor(k);
                const val = colors.length
                    ? h("span", "dlh-fval", ...colors.map(c => { const sw = h("span", "dlh-swatch"); sw.style.background = c; return sw; }))
                    : h("span", "dlh-fval", v);
                return h("div", "dlh-frow", h("span", "dlh-fkey", k), val);
            }),
        )),
    );
    return h("div", "dlh-schem", grid, limits);
}
