/**
 * Чи змінилися дані з минулого update() — без створення EdgeRow і без хешування рядків.
 * Power BI надсилає прапорець Data і тоді, коли рядки ті самі (після persistProperties, applyJsonFilter),
 * а повне перечитування 94 тис. рядків займає десятки мілісекунд.
 *
 * Порівнюються лише поля, які читає візуал: колонки ролей Source, Target, LineageType, прапорці, метадані,
 * видалення («ядро» — від них залежить граф) і «ІД зв'язку» окремо (від нього залежить лише фільтр).
 */

import { normLinkId } from "./linkfilter";

export type DataChange = "none" | "ids" | "all";

export interface RowsSnapshot {
    /** Набір, порядок і ролі колонок, таблиця й колонка «ІД зв'язку». */
    columns: string;
    /** Рядки dataView, які читали востаннє (посилання; Power BI їх не змінює на місці). */
    rows: readonly (readonly unknown[])[];
    /** Індекси колонок, від яких залежить граф. */
    core: number[];
    /** Індекс колонки «ІД зв'язку» або -1. */
    id: number;
}

function same(a: unknown, b: unknown): boolean {
    if (a === b) return true;
    // Дати Power BI приходять об'єктами Date: порівнюємо значення.
    return a instanceof Date && b instanceof Date && a.getTime() === b.getTime();
}

/**
 * none — нічого з того, що читає візуал, не змінилося; ids — змінилися лише значення «ІД зв'язку» (граф той самий,
 * треба оновити рядки й фільтр); all — треба перечитати все й перебудувати граф (зокрема коли в рядку ІД
 * з'явився чи зник: рядки без ІД візуал не читає).
 */
export function detectChange(prev: RowsSnapshot | null, next: RowsSnapshot): DataChange {
    if (!prev || prev.columns !== next.columns || prev.id !== next.id
        || prev.core.length !== next.core.length || prev.core.some((c, i) => c !== next.core[i])) return "all";
    // Те саме посилання на рядки — дешева перевірка без проходу.
    if (prev.rows === next.rows) return "none";
    const a = prev.rows, b = next.rows;
    if (a.length !== b.length) return "all";
    const core = next.core, id = next.id;
    let ids = false;
    for (let i = 0; i < b.length; i++) {
        const ra = a[i], rb = b[i];
        if (ra === rb) continue;
        for (let k = 0; k < core.length; k++) if (!same(ra[core[k]], rb[core[k]])) return "all";
        if (id >= 0 && !same(ra[id], rb[id])) {
            // Рядок без ІД візуал не читає: ІД з'явився чи зник — змінився набір рядків, а отже й граф.
            if ((normLinkId(ra[id]) === null) !== (normLinkId(rb[id]) === null)) return "all";
            ids = true;
        }
    }
    return ids ? "ids" : "none";
}
