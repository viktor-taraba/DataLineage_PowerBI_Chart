"use strict";

import { EdgeRow } from "./graph";

/**
 * Кросфільтрація через поле «ІД зв'язку»: і «Вибрати ланцюжок», і клік по вузлу передають іншим візуалам
 * один базовий фільтр «ІД зв'язку In [...]» — як слайсер.
 *
 * Вибір рядків через selectionManager не підходить: на десятках тисяч рядків Power BI довго перетворює його
 * на фільтр, а коли у capabilities є властивість filter (потрібна для applyJsonFilter), selectionManager.select
 * взагалі не фільтрує інші візуали.
 *
 * «ІД зв'язку» обов'язковий у кожному рядку: рядки без ІД візуал не читає (visual.ts), тож у фільтр потрапляє
 * кожен обраний рядок. Фільтр неточний лише тоді, коли ІД трапляється й поза обраними рядками: він пропускає
 * і ті рядки — про це попереджає підказка кнопки.
 */

export type LinkId = string | number;

/** ІД, придатний для фільтра: число або непорожній рядок. */
export function normLinkId(v: unknown): LinkId | null {
    if (typeof v === "number") return isFinite(v) ? v : null;
    if (typeof v === "string") return v.trim() === "" ? null : v;
    return null;
}

/** Рядки ланцюжка: обидва кінці в наборі об'єктів (і, якщо треба, без видалених кінців). */
function inChain(r: EdgeRow, ids: ReadonlySet<string>, includeDeleted: boolean): boolean {
    if (!includeDeleted && (r.sourceDeleted || r.targetDeleted)) return false;
    return ids.has(r.source) && ids.has(r.target);
}

/**
 * Що передати іншим візуалам: список ІД для одного фільтра «ІД зв'язку In [...]».
 * Інших способів немає: властивість filter у capabilities вимикає вибір рядків через selectionManager.
 * shared — скільки ІД трапляються й у необраних рядках (фільтр покаже й ті рядки).
 */
export interface LinkPlan {
    values: LinkId[];
    rows: number;
    shared: number;
    examples: LinkId[];
}

/** План фільтра для рядків, які обирає pick. */
export function planLinks(rows: EdgeRow[], pick: (r: EdgeRow) => boolean): LinkPlan {
    const mask = new Uint8Array(rows.length);
    const values = new Set<LinkId>();
    let count = 0;
    for (let k = 0; k < rows.length; k++) {
        if (!pick(rows[k])) continue;
        mask[k] = 1;
        count++;
        // Рядків без ІД тут немає: їх відкидає readRows. Перевірка — лише щоб не передати null у фільтр.
        const id = normLinkId(rows[k].linkId);
        if (id !== null) values.add(id);
    }
    const shared = new Set<LinkId>();
    for (let k = 0; k < rows.length; k++) {
        if (mask[k]) continue;
        const id = normLinkId(rows[k].linkId);
        if (id !== null && values.has(id)) shared.add(id);
    }
    return { values: Array.from(values), rows: count, shared: shared.size, examples: Array.from(shared).slice(0, 5) };
}

/** «Вибрати ланцюжок»: рядки, у яких обидва кінці в ланцюжку (і, якщо треба, без видалених кінців). */
export function planChain(rows: EdgeRow[], ids: ReadonlySet<string>, includeDeleted: boolean): LinkPlan {
    return planLinks(rows, r => inChain(r, ids, includeDeleted));
}

/** Клік по вузлах: рядки, де обраний об'єкт є Source або Target. */
export function planNodes(rows: EdgeRow[], ids: ReadonlySet<string>): LinkPlan {
    return planLinks(rows, r => ids.has(r.source) || ids.has(r.target));
}

/** Який фільтр діє — зберігається у звіті поруч із самим фільтром (властивість depth.crossFilter). */
export type CrossFilterKind = { kind: "none" } | { kind: "chain" } | { kind: "nodes"; ids: string[] };

export function encodeCrossFilter(k: CrossFilterKind): string {
    return k.kind === "nodes" ? "nodes:" + JSON.stringify(k.ids) : k.kind === "chain" ? "chain" : "";
}

/** Порожнє чи невідоме значення при діючому фільтрі — фільтр ланцюжка (так було до 1.29). */
export function decodeCrossFilter(v: unknown): CrossFilterKind {
    if (typeof v !== "string" || !v) return { kind: "none" };
    if (v === "chain") return { kind: "chain" };
    if (v.startsWith("nodes:")) {
        try {
            const ids = JSON.parse(v.slice(6));
            if (Array.isArray(ids)) return { kind: "nodes", ids: ids.filter(x => typeof x === "string") };
        } catch {
            // зіпсоване значення — як без нього
        }
    }
    return { kind: "none" };
}

export interface FilterTarget {
    table: string;
    column: string;
}

/** Метадані колонки dataView, з яких беремо таблицю й колонку для фільтра. */
export interface ColumnMeta {
    queryName?: string;
    displayName?: string;
    expr?: unknown;
}

/**
 * Таблиця й колонка моделі для поля «ІД зв'язку». Спершу з виразу колонки (його Power BI передає разом
 * з метаданими), інакше з queryName «Таблиця.Колонка». Перейменування поля у візуалі на це не впливає.
 */
export function filterTarget(col: ColumnMeta | undefined): FilterTarget | null {
    if (!col) return null;
    const expr = col.expr as { source?: { entity?: string }; ref?: string; arg?: { source?: { entity?: string } } } | undefined;
    if (expr && typeof expr.ref === "string") {
        const entity = (expr.source && expr.source.entity) || (expr.arg && expr.arg.source && expr.arg.source.entity);
        if (entity) return { table: entity, column: expr.ref };
    }
    const q = col.queryName || "";
    // Агрегація («Sum(Таблиця.Колонка)») для поля групування не очікується, але знімаємо її про всяк випадок.
    const inner = /^[A-Za-z]+\((.*)\)$/.exec(q);
    const name = inner ? inner[1] : q;
    const dot = name.indexOf(".");
    if (dot <= 0 || dot === name.length - 1) return null;
    return { table: name.slice(0, dot), column: name.slice(dot + 1) };
}

/** Базовий фільтр Power BI (як у слайсера): «колонка In [значення]». */
export function basicInFilter(target: FilterTarget, values: LinkId[]): Record<string, unknown> {
    return {
        // Ідентифікатор схеми базового фільтра Power BI (як у powerbi-models), а не адреса для запиту: візуал нічого не завантажує.
        // eslint-disable-next-line powerbi-visuals/no-http-string
        $schema: "http://powerbi.com/product/schema#basic",
        target: { table: target.table, column: target.column },
        filterType: 1,
        operator: "In",
        values,
        requireSingleSelection: false,
    };
}

/** Короткий підпис набору значень, щоб не передавати той самий фільтр повторно. */
export function valuesSignature(values: LinkId[]): string {
    let h = 0x811c9dc5;
    for (const v of values) {
        const s = (typeof v) + String(v);
        for (let i = 0; i < s.length; i++) {
            h ^= s.charCodeAt(i);
            h = Math.imul(h, 0x01000193);
        }
        h ^= 0x2c;
    }
    return values.length + ":" + (h >>> 0).toString(16);
}

/** Чи містять jsonFilters з update() наш фільтр (непорожній базовий фільтр). */
export function hasActiveJsonFilter(filters: unknown[] | undefined): boolean {
    if (!filters || !filters.length) return false;
    return filters.some(f => {
        const x = f as { values?: unknown[]; operator?: string } | null;
        return !!x && x.operator === "In" && Array.isArray(x.values) && x.values.length > 0;
    });
}
