// Згенеровано scripts/sync-engine.py з ../dwhLineage — не редагуйте тут.
"use strict";

/**
 * Теми візуалу: світла (за замовчуванням) і темна.
 * HTML-частини (панель інструментів, пошук, підказки, список, матриця…) беруть кольори з CSS-змінних
 * у style/visual.less; тут — палітра для SVG і кольорів, які код задає сам.
 */

export type ThemeName = "light" | "dark";

/** Кольори з панели форматування («Кольори»): назва властивості → колір. */
export type ColorProp =
    | "table" | "view" | "procedure" | "unknown" | "focusColor"
    | "readEdge" | "depEdge" | "callEdge" | "modifyEdge";

export const COLOR_PROPS: ColorProp[] = [
    "table", "view", "procedure", "unknown", "focusColor", "readEdge", "depEdge", "callEdge", "modifyEdge",
];

/** Типові кольори для кожної теми. У темній — світліші, щоб лінії й рамки читалися на темному фоні. */
export const THEME_COLORS: Record<ThemeName, Record<ColorProp, string>> = {
    light: {
        table: "#5C6B7A", view: "#0E8A7E", procedure: "#6E56CF", unknown: "#A19F9D", focusColor: "#D9480F",
        readEdge: "#8A8886", depEdge: "#A19F9D", callEdge: "#E07A10", modifyEdge: "#6E56CF",
    },
    dark: {
        table: "#94A6BA", view: "#2DB5A5", procedure: "#A592F2", unknown: "#9C9A98", focusColor: "#F2763A",
        // У світлій темі залежність світліша (менш помітна) за читання, у темній — темніша.
        readEdge: "#ADABA9", depEdge: "#908E8C", callEdge: "#F09A35", modifyEdge: "#A592F2",
    },
};

/** Кольори, які код малює сам (SVG і умовне форматування). */
export interface ThemePalette {
    /** Фон полотна. У світлій темі прозорий: видно фон візуалу з Power BI. */
    canvas: string;
    /** Непрозорий фон, на якому лежать вузли, підписи й бейджі (для перевірки контрасту). */
    base: string;
    nodeBg: string;
    text: string;
    text2: string;
    muted: string;
    /** Прозорість заливки вузла кольором типу: звичайного і фокуса. */
    nodeTint: number;
    focusTint: number;
    /** Фон і рамка підпису операції на ребрі та бейджів «+N». */
    chipBg: string;
    chipStroke: string;
    /** Матриця: заливка й текст «лише читання», прозорість заливки модифікації. */
    matrixReadBg: string;
    matrixReadText: string;
    writeTint: number;
}

export const THEME_PALETTE: Record<ThemeName, ThemePalette> = {
    light: {
        canvas: "transparent", base: "#FFFFFF", nodeBg: "#FFFFFF", text: "#252423", text2: "#605E5C", muted: "#8A8886",
        nodeTint: 0.1, focusTint: 0.2, chipBg: "#FFFFFF", chipStroke: "#8A8886",
        matrixReadBg: "#F1F0EE", matrixReadText: "#484644", writeTint: 0.14,
    },
    dark: {
        canvas: "#1B1A19", base: "#1B1A19", nodeBg: "#262524", text: "#F3F2F1", text2: "#C8C6C4", muted: "#A19F9D",
        nodeTint: 0.16, focusTint: 0.3, chipBg: "#262524", chipStroke: "#8A8886",
        matrixReadBg: "#363432", matrixReadText: "#E1DFDD", writeTint: 0.3,
    },
};

export function themeOf(value: unknown): ThemeName {
    return value === "dark" ? "dark" : "light";
}

/**
 * Кольори для теми: колір, який користувач задав сам (є в збережених властивостях), лишається;
 * решта — типові для теми.
 */
export function resolveColors(theme: ThemeName, explicit: Partial<Record<ColorProp, string>>): Record<ColorProp, string> {
    const out = { ...THEME_COLORS[theme] };
    for (const p of COLOR_PROPS) {
        const v = explicit[p];
        if (typeof v === "string" && v) out[p] = v;
    }
    return out;
}

// ---------- контраст ----------

function rgb(hex: string): [number, number, number] | null {
    const m = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i.exec((hex || "").trim());
    if (!m) return null;
    let h = m[1];
    if (h.length === 3) h = h.split("").map(c => c + c).join("");
    const n = parseInt(h, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Відносна яскравість за WCAG 2.x. */
export function luminance(hex: string): number {
    const c = rgb(hex);
    if (!c) return 0;
    const [r, g, b] = c.map(v => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Контраст двох кольорів за WCAG (1–21). */
export function contrast(a: string, b: string): number {
    const la = luminance(a), lb = luminance(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Колір fg з прозорістю alpha поверх bg — як його побачить користувач. */
export function blend(fg: string, bg: string, alpha: number): string {
    const f = rgb(fg), b = rgb(bg);
    if (!f || !b) return bg;
    const c = f.map((v, i) => Math.round(v * alpha + b[i] * (1 - alpha)));
    return "#" + c.map(v => v.toString(16).padStart(2, "0")).join("").toUpperCase();
}

const DARK_INK = "#1B1A19";

/** Білий або майже чорний текст — той, що контрастніший на кольоровому фоні (бейдж типу, увімкнена кнопка). */
export function readableOn(bg: string): string {
    return contrast("#FFFFFF", bg) >= contrast(DARK_INK, bg) ? "#FFFFFF" : DARK_INK;
}
