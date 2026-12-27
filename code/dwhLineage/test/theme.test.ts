import { readFileSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";
import { blend, COLOR_PROPS, contrast, readableOn, resolveColors, THEME_COLORS, THEME_PALETTE, ThemeName, themeOf } from "../src/theme";

/** CSS-змінні теми з style/visual.less: світла — з блоку .dwh-lineage, темна — з .dwh-lineage.dl-dark. */
function cssVars(): Record<ThemeName, Record<string, string>> {
    const less = readFileSync(join(__dirname, "..", "style", "visual.less"), "utf8");
    const block = (sel: string): Record<string, string> => {
        const i = less.indexOf(sel + " {");
        const body = less.slice(i, less.indexOf("}", i));
        const out: Record<string, string> = {};
        for (const m of body.matchAll(/--(dl-[a-z0-9-]+):\s*([^;]+);/g)) out[m[1]] = m[2].trim();
        return out;
    };
    const light = block("// Кольори типів і ребер (панель «Кольори») задає код: у темній темі — свої типові, якщо користувач їх не змінював.\n.dwh-lineage");
    return { light, dark: { ...light, ...block(".dwh-lineage.dl-dark") } };
}

const V = cssVars();
const THEMES: ThemeName[] = ["light", "dark"];

/** Пари «текст на фоні» інтерфейсу та мінімальний контраст (4.5 — звичайний текст, 3 — лінії й великі елементи). */
const TEXT_PAIRS: [string, string, number][] = [
    ["dl-text", "dl-surface", 7], ["dl-text", "dl-hover", 4.5], ["dl-text", "dl-selected", 4.5],
    ["dl-text-2", "dl-surface", 4.5], ["dl-text-2", "dl-group-bg", 4.5],
    ["dl-muted", "dl-surface", 3.3], ["dl-muted", "dl-surface-2", 3.3], // світла — як і раніше
    ["dl-on-text", "dl-on-bg", 7],
    ["dl-focus-text", "dl-focus-bg", 4.5], ["dl-text", "dl-focus-bg", 4.5],
    ["dl-warn-text", "dl-warn-bg", 4.5], ["dl-text-2", "dl-warn-card-bg", 4.5], ["dl-warn-info", "dl-surface", 4.5],
    ["dl-del", "dl-del-bg", 4.5], ["dl-del", "dl-surface", 4.5],
    ["dl-accent", "dl-surface", 3],
    ["dl-border-strong", "dl-surface", 1.5],
];

describe("тема: CSS-змінні", () => {
    it("обидві теми мають однаковий набір змінних", () => {
        expect(Object.keys(V.dark).sort()).toEqual(Object.keys(V.light).sort());
        expect(Object.keys(V.light).length).toBeGreaterThan(30);
    });

    for (const t of THEMES) {
        it(`${t}: тексти читаються на своїх фонах`, () => {
            const bad: string[] = [];
            for (const [fg, bg, min] of TEXT_PAIRS) {
                const c = contrast(V[t][fg], V[t][bg]);
                if (c < min) bad.push(`${fg} на ${bg}: ${c.toFixed(2)} < ${min}`);
            }
            expect(bad).toEqual([]);
        });
    }

    it("у темній темі білий текст кнопки «Видалені» читається", () => {
        expect(contrast("#FFFFFF", V.dark["dl-del-btn"])).toBeGreaterThanOrEqual(4.5);
    });
});

describe("тема: кольори типів і ребер", () => {
    for (const t of THEMES) {
        const pal = THEME_PALETTE[t];
        const c = THEME_COLORS[t];
        const surface = V[t]["dl-surface"];
        it(`${t}: лінії, рамки й підписи кольорами помітні на полотні`, () => {
            const bad: string[] = [];
            for (const p of COLOR_PROPS) {
                // Лінії й рамки на полотні — від 3 (у світлій темі для світло-сірих залежностей — від 2.4, як і раніше).
                const minLine = t === "dark" ? 3 : 2.4;
                const line = contrast(c[p], pal.base);
                if (line < minLine) bad.push(`${p} на полотні: ${line.toFixed(2)}`);
                // Кольорові підписи (тип зв'язку в списку, операції в підказці) у темній темі — як текст.
                if (t === "dark" && contrast(c[p], surface) < 4.5) bad.push(`${p} як текст: ${contrast(c[p], surface).toFixed(2)}`);
            }
            expect(bad).toEqual([]);
        });

        it(`${t}: назва вузла читається на заливці типу, бейдж — на своєму кольорі`, () => {
            for (const p of ["table", "view", "procedure", "unknown"] as const) {
                expect(contrast(pal.text, blend(c[p], pal.nodeBg, pal.nodeTint))).toBeGreaterThanOrEqual(7);
                expect(contrast(pal.text2, blend(c[p], pal.nodeBg, pal.nodeTint))).toBeGreaterThanOrEqual(4.5);
                expect(contrast(readableOn(c[p]), c[p])).toBeGreaterThanOrEqual(t === "dark" ? 4.5 : 2.5);
            }
            expect(contrast(pal.text, blend(c.focusColor, pal.nodeBg, pal.focusTint))).toBeGreaterThanOrEqual(4.5);
        });

        it(`${t}: підписи на ребрах, бейджі «+N», заголовки колонок`, () => {
            expect(contrast(pal.text2, pal.chipBg)).toBeGreaterThanOrEqual(4.5);
            expect(contrast(pal.text2, pal.base)).toBeGreaterThanOrEqual(4.5);
            expect(contrast(pal.chipStroke, pal.chipBg)).toBeGreaterThanOrEqual(t === "dark" ? 3 : 3);
        });

        it(`${t}: матриця — S на сірій заливці, операції модифікації на кольоровій`, () => {
            expect(contrast(pal.matrixReadText, pal.matrixReadBg)).toBeGreaterThanOrEqual(7);
            const writeBg = blend(c.modifyEdge, surface, pal.writeTint);
            expect(contrast(c.modifyEdge, writeBg)).toBeGreaterThanOrEqual(t === "dark" ? 3 : 3);
            expect(contrast(writeBg, surface)).toBeGreaterThanOrEqual(1.15); // заливку видно
        });
    }
});

describe("тема: вибір кольорів", () => {
    it("типові кольори залежать від теми, змінені користувачем — ні", () => {
        expect(resolveColors("light", {})).toEqual(THEME_COLORS.light);
        expect(resolveColors("dark", {})).toEqual(THEME_COLORS.dark);
        const mine = resolveColors("dark", { table: "#123456", callEdge: "#FF0000" });
        expect(mine.table).toBe("#123456");
        expect(mine.callEdge).toBe("#FF0000");
        expect(mine.view).toBe(THEME_COLORS.dark.view);
        expect(resolveColors("light", { table: "#123456" }).table).toBe("#123456");
    });

    it("невідоме значення теми — світла", () => {
        expect(themeOf("dark")).toBe("dark");
        expect(themeOf("light")).toBe("light");
        expect(themeOf(undefined)).toBe("light");
        expect(themeOf("x")).toBe("light");
    });

    it("текст на кольоровому фоні: білий на темному, темний на світлому", () => {
        expect(readableOn("#252423")).toBe("#FFFFFF");
        expect(readableOn("#F3F2F1")).toBe("#1B1A19");
        expect(readableOn("#FFD700")).toBe("#1B1A19");
    });

    it("світлі типові кольори не змінились", () => {
        expect(THEME_COLORS.light).toEqual({
            table: "#5C6B7A", view: "#0E8A7E", procedure: "#6E56CF", unknown: "#A19F9D", focusColor: "#D9480F",
            readEdge: "#8A8886", depEdge: "#A19F9D", callEdge: "#E07A10", modifyEdge: "#6E56CF",
        });
    });
});
