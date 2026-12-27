// Згенеровано scripts/sync-engine.py з ../dwhLineage — не редагуйте тут.
"use strict";

/** Форматування чисел і дат для підказок, вузлів і таблиць (українською). */

/** Українська множина: 1 рівень, 2 рівні, 5 рівнів; 11–14 — «рівнів». Єдина копія — для всіх модулів. */
export function plural(n: number, one: string, few: string, many: string): string {
    const m10 = n % 10, m100 = n % 100;
    if (m10 === 1 && m100 !== 11) return one;
    if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
    return many;
}

/** Повне число з вузьким пробілом між тисячами: 1 234 567. */
export function fmtInt(n: number): string {
    const s = String(Math.round(Math.abs(n)));
    const parts: string[] = [];
    for (let i = s.length; i > 0; i -= 3) parts.unshift(s.slice(Math.max(0, i - 3), i));
    return (n < 0 ? "−" : "") + parts.join("\u202F");
}

/**
 * Розмір з мегабайтів: «850 МБ», «3,4 МБ», «12,3 ГБ», «1,2 ТБ» (1 ГБ = 1 024 МБ).
 * Менше 0,1 МБ — «< 0,1 МБ».
 */
export function fmtSize(mb: number): string {
    const one = (v: number): string => (v >= 100 ? fmtInt(v) : v.toFixed(1).replace(".", ",").replace(/,0$/, ""));
    const a = Math.abs(mb);
    if (a >= 1024 * 1024) return one(mb / (1024 * 1024)) + " ТБ";
    if (a >= 1024) return one(mb / 1024) + " ГБ";
    if (a > 0 && a < 0.1) return "< 0,1 МБ";
    return one(mb) + " МБ";
}

const pad = (v: number): string => (v < 10 ? "0" + v : String(v));

/** 20.12.2026 або 20.12.2026 14:05, якщо час не північ. */
export function fmtDate(ms: number): string {
    const d = new Date(ms);
    const date = `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}`;
    const hasTime = d.getHours() !== 0 || d.getMinutes() !== 0;
    return hasTime ? `${date} ${pad(d.getHours())}:${pad(d.getMinutes())}` : date;
}

/** «сьогодні», «вчора», «5 днів тому», «3 міс. тому», «2 р. тому». now — для тестів. */
export function fmtAgo(ms: number, now = Date.now()): string {
    const startOf = (t: number): number => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
    const days = Math.round((startOf(now) - startOf(ms)) / 86400000);
    if (days < 0) return "у майбутньому";
    if (days === 0) return "сьогодні";
    if (days === 1) return "вчора";
    if (days < 31) return `${days} ${plural(days, "день", "дні", "днів")} тому`;
    if (days < 365) { const m = Math.floor(days / 30.4); return `${m} міс. тому`; }
    const y = Math.floor(days / 365.25);
    return `${y} р. тому`;
}

/** Значення дати з Power BI: Date, число (мс) або рядок. Невалідне — undefined. */
export function parseDate(v: unknown): number | undefined {
    if (v === null || v === undefined || v === "") return undefined;
    if (v instanceof Date) return isNaN(v.getTime()) ? undefined : v.getTime();
    if (typeof v === "number") return isFinite(v) ? v : undefined;
    const t = Date.parse(String(v));
    return isNaN(t) ? undefined : t;
}

/** Число з Power BI. Невалідне — undefined. */
export function parseNumber(v: unknown): number | undefined {
    if (v === null || v === undefined || v === "") return undefined;
    const n = Number(v);
    return isFinite(n) ? n : undefined;
}

/** Значення полів «видалено»: лише 1 / 0 або true / false. Будь-що інше (зокрема порожнє) — не видалено. */
export function parseFlag(v: unknown): boolean {
    if (v === true || v === 1) return true;
    if (typeof v === "string") {
        const s = v.trim().toLowerCase();
        return s === "1" || s === "true";
    }
    return false;
}
