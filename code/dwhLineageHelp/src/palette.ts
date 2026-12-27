"use strict";

import { THEME_COLORS, ThemeName } from "./engine/theme";

/**
 * Кольори схем довідки (SVG). Об'єкт один на всю довідку: setHelpTheme підміняє його вміст,
 * а схеми малюються заново, тож беруть кольори поточної теми.
 */
export interface HelpPalette {
    T: string; V: string; P: string; U: string; modify: string; read: string; dep: string; call: string; focus: string;
    /** Фон і рамка блоків схеми, сіра лінія, м'який фон. */
    surface: string; border: string; line: string; soft: string;
    text: string; muted: string;
    /** Фіолетові відтінки (процедура, модифікація), м'який фон фокуса, «успіх». */
    pSoft: string; pSoft2: string; pBorder: string; focusSoft: string; ok: string; okSoft: string;
}

function typeColors(t: ThemeName): Pick<HelpPalette, "T" | "V" | "P" | "U" | "modify" | "read" | "dep" | "call" | "focus"> {
    const c = THEME_COLORS[t];
    return {
        T: c.table, V: c.view, P: c.procedure, U: c.unknown, modify: c.modifyEdge,
        read: c.readEdge, dep: c.depEdge, call: c.callEdge, focus: c.focusColor,
    };
}

export const HELP_PALETTES: Record<ThemeName, HelpPalette> = {
    light: {
        ...typeColors("light"),
        surface: "#FFFFFF", border: "#E1DFDD", line: "#C8C6C4", soft: "#F3F2F1", text: "#323130", muted: "#8A8886",
        pSoft: "#F5F3FD", pSoft2: "#F1EEFB", pBorder: "#D9D2F5", focusSoft: "#FCEDE6", ok: "#107C10", okSoft: "#F1FAF1",
    },
    dark: {
        ...typeColors("dark"),
        surface: "#262524", border: "#3B3A39", line: "#5F5D5B", soft: "#2E2D2C", text: "#E1DFDD", muted: "#A19F9D",
        pSoft: "#2B2638", pSoft2: "#332C4C", pBorder: "#4B4080", focusSoft: "#4A2B1D", ok: "#5DBB5D", okSoft: "#1E2E1E",
    },
};

/** Поточна палітра схем. */
export const PAL: HelpPalette = { ...HELP_PALETTES.light };

export function setHelpTheme(t: ThemeName): void {
    Object.assign(PAL, HELP_PALETTES[t]);
}
