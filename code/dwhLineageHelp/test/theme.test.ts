import { readFileSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";
import { blend, contrast, readableOn } from "../src/engine/theme";
import { HELP_PALETTES, PAL, setHelpTheme } from "../src/palette";
import { ACCENTS } from "../src/help";

/** CSS-змінні довідки: світла — блок .dlh, темна — .dlh.dlh-dark. */
function vars(): Record<"light" | "dark", Record<string, string>> {
    const less = readFileSync(join(__dirname, "..", "style", "visual.less"), "utf8");
    const block = (sel: string): Record<string, string> => {
        const i = less.indexOf("\n" + sel + " {");
        const body = less.slice(i, less.indexOf("}", i));
        const out: Record<string, string> = {};
        for (const m of body.matchAll(/--(dlh-[a-z0-9-]+):\s*([^;]+);/g)) out[m[1]] = m[2].trim();
        return out;
    };
    const light = block("// ---------- теми довідки ----------\n.dlh");
    return { light, dark: { ...light, ...block(".dlh.dlh-dark") } };
}
const V = vars();

const PAIRS: [string, string, number][] = [
    ["dlh-text", "dlh-bg", 7], ["dlh-text", "dlh-surface", 7], ["dlh-text-strong", "dlh-bg", 7],
    ["dlh-text-body", "dlh-bg", 4.5], ["dlh-text-nav", "dlh-side-bg", 4.5], ["dlh-text-nav", "dlh-hover", 4.5],
    ["dlh-text-2", "dlh-side-bg", 4.5], ["dlh-text-2", "dlh-panel", 4.5], ["dlh-text-2", "dlh-hover", 4.5],
    ["dlh-muted", "dlh-bg", 3.4], ["dlh-muted", "dlh-side-bg", 3.2],
    ["dlh-code-text", "dlh-code-bg", 7], ["dlh-text", "dlh-tip-bg", 7], ["dlh-warn-text", "dlh-warn-bg", 4.5],
    ["dlh-mod", "dlh-bg", 4.5], ["dlh-call", "dlh-bg", 2.9], ["dlh-req", "dlh-bg", 3],
];

describe("тема довідки", () => {
    it("обидві теми мають однаковий набір змінних", () => {
        expect(Object.keys(V.dark).sort()).toEqual(Object.keys(V.light).sort());
        expect(Object.keys(V.light).length).toBeGreaterThan(25);
    });

    for (const t of ["light", "dark"] as const) {
        it(`${t}: тексти читаються на своїх фонах`, () => {
            const bad = PAIRS.filter(([fg, bg, min]) => contrast(V[t][fg], V[t][bg]) < min)
                .map(([fg, bg, min]) => `${fg} на ${bg}: ${contrast(V[t][fg], V[t][bg]).toFixed(2)} < ${min}`);
            expect(bad).toEqual([]);
        });

        it(`${t}: акцент читається (назви розділів, плитки) і цифри кроків на ньому`, () => {
            expect(contrast(ACCENTS[t], V[t]["dlh-bg"])).toBeGreaterThanOrEqual(4.5);
            expect(contrast(ACCENTS[t], V[t]["dlh-side-bg"])).toBeGreaterThanOrEqual(4.5);
            expect(contrast(readableOn(ACCENTS[t]), ACCENTS[t])).toBeGreaterThanOrEqual(4.5);
        });

        it(`${t}: схеми — лінії, тексти й бейджі`, () => {
            const p = HELP_PALETTES[t];
            for (const c of [p.T, p.V, p.P, p.modify, p.read, p.focus, p.call]) expect(contrast(c, p.surface)).toBeGreaterThanOrEqual(t === "dark" ? 3 : 2.9);
            expect(contrast(p.text, p.surface)).toBeGreaterThanOrEqual(7);
            expect(contrast(p.text, blend(p.soft, p.surface, 0.7))).toBeGreaterThanOrEqual(7);
            expect(contrast(p.text, p.pSoft)).toBeGreaterThanOrEqual(7);
            expect(contrast(p.muted, p.surface)).toBeGreaterThanOrEqual(3.4);
            expect(contrast(p.ok, p.surface)).toBeGreaterThanOrEqual(4.5);
            // текст бейджів типів у схемах — з CSS-змінної --dlh-on-type
            for (const c of [p.T, p.V, p.P]) expect(contrast(V[t]["dlh-on-type"], c)).toBeGreaterThanOrEqual(t === "dark" ? 4.5 : 4);
        });
    }

    it("setHelpTheme підміняє палітру схем", () => {
        setHelpTheme("dark");
        expect(PAL.surface).toBe(HELP_PALETTES.dark.surface);
        expect(PAL.T).toBe(HELP_PALETTES.dark.T);
        setHelpTheme("light");
        expect(PAL).toEqual(HELP_PALETTES.light);
    });

    it("світла тема довідки не змінилась", () => {
        expect(ACCENTS.light).toBe("#6E56CF");
        expect(V.light["dlh-bg"]).toBe("#FFFFFF");
        expect(V.light["dlh-text"]).toBe("#252423");
        expect(HELP_PALETTES.light.T).toBe("#5C6B7A");
    });
});
