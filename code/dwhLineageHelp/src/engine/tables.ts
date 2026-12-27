// Згенеровано scripts/sync-engine.py з ../dwhLineage — не редагуйте тут.
"use strict";

import { EdgeKind, EdgeRow, edgeKey, Graph, LineageResult, ObjType, OP, opsLabel } from "./graph";

// ---------- список впливу ----------

/**
 * Рядок списку впливу: один зв'язок між двома об'єктами ланцюжка фокуса.
 * «Об'єкт» рядка — кінець, що далі від фокуса (його рівень і групує список), «Зв'язаний об'єкт» — інший кінець.
 * Окремий рядок без зв'язку є лише для фокуса.
 */
export interface ImpactRow {
    /** Унікальний ключ рядка: ключ ребра або id фокуса. */
    key: string;
    id: string;
    type: ObjType;
    name: string;
    schema: string;
    /** Рівень об'єкта: від'ємний — джерело, 0 — фокус, додатний — залежний. */
    level: number;
    /** Інший кінець зв'язку; null — рядок фокуса без зв'язку. */
    other: string | null;
    otherType?: ObjType;
    otherLevel?: number;
    /** Напрямок зв'язку відносно об'єкта рядка: out — об'єкт → інший, in — інший → об'єкт. */
    dir?: "in" | "out";
    /** Тип і операції зв'язку. */
    link: { kind: EdgeKind; ops: number; deleted?: boolean } | null;
    /** Кількість прямих джерел і залежних об'єкта в графі. */
    directUp: number;
    directDown: number;
    /** Розмір об'єкта та дата останньої зміни зв'язку (якщо є в даних). */
    sizeMb?: number;
    deleted?: boolean;
    modified?: number;
    /** Об'єкт рядка — розгорнуте бічне джерело (не належить ланцюжку фокуса). */
    side?: boolean;
}

/** Порівняння назв: той самий порядок, що й localeCompare, але швидше на великих списках. */
const collator = new Intl.Collator();
export const cmpName = (a: string, b: string): number => collator.compare(a, b);

/**
 * Котрий кінець зв'язку — «об'єкт» рядка: той, що далі від фокуса. На одній відстані — залежний
 * (а не джерело), а серед джерел — Source, серед залежних — Target, тобто той, що далі за напрямком потоку даних.
 */
function rowEnd(src: string, ls: number, tgt: string, lt: number, side?: ReadonlyMap<string, string>): string {
    // Бічне джерело — завжди об'єкт свого рядка: інакше в нього не було б власного рядка.
    if (side) {
        const ss = side.has(src), st = side.has(tgt);
        if (ss !== st) return ss ? src : tgt;
    }
    const as = Math.abs(ls), at = Math.abs(lt);
    if (as !== at) return as > at ? src : tgt;
    if ((ls < 0) !== (lt < 0)) return ls > 0 ? src : tgt;
    return ls < 0 ? src : tgt;
}

/**
 * Список впливу: рядок на кожен зв'язок, у якого обидва кінці в ланцюжку (як ребра на графі),
 * зокрема між об'єктами одного рівня чи несусідніх рівнів. Кожен зв'язок — один раз.
 */
export function impactRows(g: Graph, lin: LineageResult): ImpactRow[] {
    const rows: ImpactRow[] = [];
    let focus: string | null = null;
    lin.level.forEach((lv, id) => { if (lv === 0) focus = id; });
    const base = (id: string, level: number): ImpactRow => {
        const n = g.nodes.get(id);
        const row: ImpactRow = {
            key: id, id, type: n.type, name: n.name, schema: n.schema, level, other: null, link: null,
            directUp: n.parents.size, directDown: n.children.size,
        };
        if (n.sizeMb !== undefined) row.sizeMb = n.sizeMb;
        if (n.deleted) row.deleted = true;
        if (lin.side && lin.side.has(id)) row.side = true;
        return row;
    };
    if (focus !== null) rows.push(base(focus, 0));
    lin.level.forEach((ls, src) => {
        g.nodes.get(src).children.forEach(tgt => {
            const lt = lin.level.get(tgt);
            if (lt === undefined) return;
            const e = g.edges.get(edgeKey(src, tgt));
            if (!e) return;
            const id = rowEnd(src, ls, tgt, lt, lin.side);
            const out = id === src;
            const other = out ? tgt : src;
            const row = base(id, out ? ls : lt);
            row.key = edgeKey(src, tgt);
            row.other = other;
            row.otherType = g.nodes.get(other).type;
            row.otherLevel = out ? lt : ls;
            row.dir = out ? "out" : "in";
            row.link = { kind: e.kind, ops: e.ops };
            if (e.deleted) row.link.deleted = true;
            if (e.modified !== undefined) row.modified = e.modified;
            rows.push(row);
        });
    });
    return sortImpact(rows, "level", 1);
}

/** Скільки різних об'єктів (без фокуса) і зв'язків у рядках списку. */
export function impactCounts(rows: readonly ImpactRow[]): { objects: number; links: number } {
    const ids = new Set<string>();
    let links = 0;
    for (const r of rows) {
        if (r.other !== null) {
            links++;
            if (r.level !== 0) ids.add(r.id);
            if (r.otherLevel !== 0) ids.add(r.other);
        } else if (r.level !== 0) ids.add(r.id);
    }
    return { objects: ids.size, links };
}

export type ImpactSortKey = "level" | "name" | "type" | "other" | "link" | "size" | "modified";

const TYPE_ORDER: Record<ObjType, number> = { T: 0, V: 1, P: 2, U: 3 };
const KIND_ORDER: Record<EdgeKind, number> = { write: 0, read: 1, call: 2, dep: 3 };

function cmpOptional(a: number | undefined, b: number | undefined, dir: 1 | -1): number {
    if (a === undefined && b === undefined) return 0;
    if (a === undefined) return dir; // після множення на dir опиниться в кінці
    if (b === undefined) return -dir;
    return a - b;
}

/**
 * Сортування; за рівності — за рівнем, назвою об'єкта, потім зв'язаного об'єкта.
 * Рядок фокуса без зв'язку стоїть першим серед рядків фокуса. Повертає новий масив.
 */
export function sortImpact(rows: ImpactRow[], key: ImpactSortKey, dir: 1 | -1): ImpactRow[] {
    const cmpKey = (a: ImpactRow, b: ImpactRow): number => {
        switch (key) {
            case "level": return a.level - b.level;
            case "name": return cmpName(a.id, b.id);
            case "type": return TYPE_ORDER[a.type] - TYPE_ORDER[b.type];
            case "other": return cmpName(a.other || "", b.other || "");
            case "link": return (a.link ? KIND_ORDER[a.link.kind] : 9) - (b.link ? KIND_ORDER[b.link.kind] : 9);
            // без значення — завжди в кінці, незалежно від напрямку
            case "size": return cmpOptional(a.sizeMb, b.sizeMb, dir);
            case "modified": return cmpOptional(a.modified, b.modified, dir);
        }
    };
    return rows.slice().sort((a, b) => dir * cmpKey(a, b) || a.level - b.level || cmpName(a.id, b.id)
        || (a.other === null ? -1 : b.other === null ? 1 : cmpName(a.other, b.other)) || (a.dir === b.dir ? 0 : a.dir === "in" ? -1 : 1));
}

/**
 * Фільтр за типами й схемами об'єкта рядка (null — усі) і частиною назви будь-якого з кінців зв'язку.
 * Рядок фокуса лишається завжди.
 */
export function filterImpact(
    rows: ImpactRow[], types: ReadonlySet<ObjType> | null, text: string, schemas: ReadonlySet<string> | null = null,
): ImpactRow[] {
    const q = text.trim().toLowerCase();
    return rows.filter(r => (r.level === 0 && r.other === null) || (
        (!types || types.has(r.type)) && (!schemas || schemas.has(r.schema))
        && (!q || r.id.toLowerCase().indexOf(q) >= 0 || (r.other !== null && r.other.toLowerCase().indexOf(q) >= 0))
    ));
}

// ---------- матриця операцій ----------

/** Модифікація без прапорців (тип ребра з літер LineageType): операція невідома. */
export const UNKNOWN_WRITE = 64;

/** Підпис клітинки: "S", "I·D", "S·I·U"; модифікація без прапорців — "M". */
export function cellLabel(bits: number): string {
    const parts: string[] = [];
    const known = opsLabel(bits & ~OP.C);
    if (known) parts.push(...known.split("·"));
    if (bits & UNKNOWN_WRITE) parts.push("M");
    return parts.join("·");
}

export interface OpsMatrix {
    /** Процедури (рядки) та таблиці / views (колонки) — у порядку рівнів, потім назв. */
    procs: string[];
    objects: string[];
    /** Ключ procId + "\u0001" + objectId → бітова маска операцій. */
    cells: Map<string, number>;
    /** Скільки процедур і об'єктів мали операції до обмеження розміру. */
    totalProcs: number;
    totalObjects: number;
}

export interface MatrixOptions {
    /** Фільтр типів для колонок (T, V, U). null — усі. */
    types: ReadonlySet<ObjType> | null;
    /** Фільтр схем для колонок. null або не задано — усі. */
    schemas?: ReadonlySet<string> | null;
    maxProcs: number;
    maxObjects: number;
}

export function cellKey(proc: string, obj: string): string {
    return proc + "\u0001" + obj;
}

/**
 * Матриця «процедури × таблиці та views» для ланцюжка фокуса.
 * Клітинка — операції процедури з об'єктом: читання (S) та модифікації (I, U, D, TR).
 * Якщо рядків чи колонок забагато, лишаються найбільш задіяні (з найбільшою кількістю клітинок).
 */
export function opsMatrix(g: Graph, lin: LineageResult, opt: MatrixOptions): OpsMatrix {
    const cells = new Map<string, number>();
    const procCount = new Map<string, number>();
    const objCount = new Map<string, number>();
    const isObject = (id: string): boolean => {
        const n = g.nodes.get(id);
        return n.type !== "P" && (!opt.types || opt.types.has(n.type)) && (!opt.schemas || opt.schemas.has(n.schema));
    };
    const add = (p: string, o: string, bits: number): void => {
        const k = cellKey(p, o);
        if (!cells.has(k)) {
            procCount.set(p, (procCount.get(p) || 0) + 1);
            objCount.set(o, (objCount.get(o) || 0) + 1);
        }
        cells.set(k, (cells.get(k) || 0) | bits);
    };
    lin.level.forEach((_, p) => {
        const n = g.nodes.get(p);
        if (n.type !== "P") return;
        n.parents.forEach(o => {
            if (!lin.level.has(o) || !isObject(o)) return;
            const e = g.edges.get(edgeKey(o, p));
            if (e && (e.kind === "read" || e.kind === "dep")) add(p, o, e.ops || OP.S);
            else if (e && e.kind === "write") add(p, o, e.ops || UNKNOWN_WRITE); // flipWrites = false
        });
        n.children.forEach(o => {
            if (!lin.level.has(o) || !isObject(o)) return;
            const e = g.edges.get(edgeKey(p, o));
            if (e && e.kind === "write") add(p, o, e.ops || UNKNOWN_WRITE);
        });
    });

    const pick = (counts: Map<string, number>, max: number): string[] => {
        let ids = Array.from(counts.keys());
        if (ids.length > max) {
            ids.sort((a, b) => counts.get(b) - counts.get(a) || a.localeCompare(b));
            ids = ids.slice(0, max);
        }
        return ids.sort((a, b) => lin.level.get(a) - lin.level.get(b) || a.localeCompare(b));
    };
    const procs = pick(procCount, opt.maxProcs);
    const objects = pick(objCount, opt.maxObjects);
    // Прибираємо клітинки поза обрізаними рядками / колонками.
    const ps = new Set(procs), os = new Set(objects);
    cells.forEach((_, k) => {
        const [p, o] = k.split("\u0001");
        if (!ps.has(p) || !os.has(o)) cells.delete(k);
    });
    return { procs, objects, cells, totalProcs: procCount.size, totalObjects: objCount.size };
}
