// Згенеровано scripts/sync-engine.py з ../dwhLineage — не редагуйте тут.
"use strict";

/** Тип об'єкта DWH: T — таблиця, V — представлення, P — процедура, U — невідомий. */
export type ObjType = "T" | "V" | "P" | "U";

/**
 * Тип ребра для стилізації та обходу:
 * write — процедура змінює таблицю (insert/update/delete/truncate),
 * read — процедура читає об'єкт, dep — залежність view, call — процедура викликає процедуру.
 */
export type EdgeKind = "write" | "read" | "dep" | "call";

/** Бітова маска операцій із прапорців flagselect … flagcall. */
export const OP = { S: 1, I: 2, U: 4, D: 8, TR: 16, C: 32 } as const;
export const WRITE_OPS = OP.I | OP.U | OP.D | OP.TR;


/** Колірна група ребра або літери підпису: усі зміни (I, U, D, TR) — одна група «modify». */
export type ColorKey = "modify" | "read" | "dep" | "call";

export function letterColorKey(letter: string): ColorKey {
    if (letter === "S") return "read";
    if (letter === "C") return "call";
    return "modify";
}

export const OP_ORDER: [number, string, string][] = [
    [OP.S, "S", "select"], [OP.I, "I", "insert"], [OP.U, "U", "update"],
    [OP.D, "D", "delete"], [OP.TR, "TR", "truncate"], [OP.C, "C", "call"],
];

/** Короткий підпис для ребра: "I·D". */
export function opsLabel(ops: number): string {
    return OP_ORDER.filter(([b]) => ops & b).map(([, s]) => s).join("·");
}

/** Повний перелік для підказки: "insert, delete". */
export function opsText(ops: number): string {
    return OP_ORDER.filter(([b]) => ops & b).map(([, , l]) => l).join(", ");
}

export interface EdgeRow {
    source: string;
    target: string;
    lineageType: string;
    /** Маска операцій. undefined — прапорці не підключені, тип ребра визначається за LineageType. */
    ops?: number;
    /** Індекс рядка в dataView — для cross-filter. */
    rowIndex: number;
    /** Необов'язкові метадані: кількість рядків в об'єкті Source / Target. */
    /** Розмір об'єктів Source / Target у мегабайтах (необов'язково). */
    sourceSizeMb?: number;
    targetSizeMb?: number;
    /** ІД зв'язку з поля «ІД зв'язку» (необов'язково; на граф не впливає, лише на «Вибрати ланцюжок»). */
    linkId?: string | number | null;
    /** Об'єкт Source видалено (поле «Source видалено» = 1). */
    sourceDeleted?: boolean;
    /** Об'єкт Target видалено (поле «Target видалено» = 1). */
    targetDeleted?: boolean;
    /** Необов'язкова дата останньої зміни зв'язку, мс від епохи. */
    modified?: number;
}

export interface BuildOptions {
    /** Рядок TP із прапорцем запису означає «процедура пише в таблицю»: ребро розвертається P → T. */
    flipWrites: boolean;
    /** Враховувати виклики процедур (flagcall) у графі та обході. */
    includeCalls: boolean;
    /** Розвернути напрямок ребер виклику (якщо в даних Source — викликана процедура). */
    reverseCalls: boolean;
}

export const DEFAULT_BUILD: BuildOptions = { flipWrites: true, includeCalls: true, reverseCalls: false };

export interface GraphNode {
    id: string;
    type: ObjType;
    schema: string;
    name: string;
    /** id об'єктів, з яких цей об'єкт бере дані (upstream). */
    parents: Set<string>;
    /** id об'єктів, які залежать від цього (downstream). */
    children: Set<string>;
    /** Рядки даних, де об'єкт є Source або Target. */
    rows: number[];
    /** Розмір у МБ — максимум з рядків даних, де трапляється об'єкт. */
    sizeMb?: number;
    /** Об'єкт позначено як видалений (у полі «Source видалено» чи «Target видалено»). */
    deleted?: boolean;
}

export interface GraphEdge {
    source: string;
    target: string;
    kind: EdgeKind;
    /** Операції з прапорців (0, якщо прапорців немає). */
    ops: number;
    lineageType: string;
    /** Дата останньої зміни зв'язку (найпізніша з рядків даних), мс від епохи. */
    modified?: number;
    /** Зв'язок видалено: видалено його Source або Target. */
    deleted?: boolean;
}

export interface Graph {
    nodes: Map<string, GraphNode>;
    edges: Map<string, GraphEdge>;
    /** Чи були в даних прапорці операцій. */
    hasOps: boolean;
    hasSizes?: boolean;
    /** Виклики процедур побудовано у зворотному напрямку (налаштування «Розвернути напрямок викликів»). */
    callsReversed?: boolean;
    /** Чи є в даних видалені об'єкти. */
    hasDeleted?: boolean;
    /** Той самий граф без видалених рядків (лише якщо hasDeleted). Рахується один раз, при першому зверненні. */
    withoutDeleted?: () => Graph;
    hasModified?: boolean;
}

const TYPE_LETTERS: Record<string, ObjType> = { T: "T", V: "V", P: "P" };

function letterType(ch: string | undefined): ObjType {
    return (ch && TYPE_LETTERS[ch.toUpperCase()]) || "U";
}

/** Розбиває "db.schema.object" на схему й коротку назву (за останньою крапкою, з урахуванням [дужок]). */
export function splitName(id: string): { schema: string; name: string } {
    const clean = id.replace(/[[\]]/g, "");
    const i = clean.lastIndexOf(".");
    return i > 0 ? { schema: clean.slice(0, i), name: clean.slice(i + 1) } : { schema: "", name: clean };
}

/** Тип ребра лише за літерами LineageType — коли прапорців немає. */
export function edgeKind(srcType: ObjType, tgtType: ObjType): EdgeKind {
    if (srcType === "P" && tgtType === "P") return "call";
    if (srcType === "P" && (tgtType === "T" || tgtType === "U")) return "write";
    if (tgtType === "P") return "read";
    return "dep";
}

const KIND_PRIORITY: Record<EdgeKind, number> = { write: 3, call: 2, read: 1, dep: 0 };

export function edgeKey(s: string, t: string): string {
    return s + "\u0001" + t;
}

/**
 * Будує граф зі списку рядків lineage. Тип вузла виводиться з LineageType:
 * перша літера — тип Source, друга — тип Target (VV, PP, VP, TV, TP, PT ...).
 *
 * Якщо підключені прапорці операцій, напрямок і тип ребра беруться з них:
 *  - flagselect → читання (Source → Target, як у даних);
 *  - flaginsert/update/delete/truncate у рядку TP → запис, ребро розвертається P → T,
 *    бо дані течуть із процедури в таблицю. Рядок і з select, і із записом спершу дає два зустрічні
 *    ребра, а mergeReadIntoWrite зливає їх в одне ребро запису P → T з S в операціях — циклу немає;
 *  - flagcall → виклик процедури.
 */
export function buildGraph(rows: EdgeRow[], opt: BuildOptions = DEFAULT_BUILD): Graph {
    const nodes = new Map<string, GraphNode>();
    const edges = new Map<string, GraphEdge>();
    let hasOps = false;
    let hasSizes = false;
    let hasModified = false;
    // Видалені об'єкти: позначені як видалені хоча б в одному рядку (як Source або як Target).
    const deletedIds = new Set<string>();
    for (const r of rows) {
        if (!r.source || !r.target) continue;
        if (r.sourceDeleted) deletedIds.add(r.source);
        if (r.targetDeleted) deletedIds.add(r.target);
    }
    const hasDeleted = deletedIds.size > 0;
    // Зв'язок видалено, якщо видалено хоча б один з двох об'єктів.
    let deletedNow = false;

    const ensure = (id: string, t: ObjType): GraphNode => {
        let n = nodes.get(id);
        if (!n) {
            const { schema, name } = splitName(id);
            n = { id, type: t, schema, name, parents: new Set(), children: new Set(), rows: [] };
            nodes.set(id, n);
        } else if (n.type === "U" && t !== "U") {
            n.type = t;
        }
        return n;
    };

    let modifiedNow: number | undefined;
    const addEdge = (from: GraphNode, to: GraphNode, kind: EdgeKind, ops: number, code: string): void => {
        if (from.id === to.id) return;
        const mod = modifiedNow;
        from.children.add(to.id);
        to.parents.add(from.id);
        const key = edgeKey(from.id, to.id);
        const e = edges.get(key);
        if (!e) {
            const ne: GraphEdge = { source: from.id, target: to.id, kind, ops, lineageType: code };
            if (mod !== undefined) ne.modified = mod;
            if (deletedNow) ne.deleted = true;
            edges.set(key, ne);
        } else {
            e.ops |= ops;
            if (mod !== undefined && (e.modified === undefined || mod > e.modified)) e.modified = mod;
            if (KIND_PRIORITY[kind] > KIND_PRIORITY[e.kind]) e.kind = kind;
            if (e.lineageType.indexOf(code) < 0) e.lineageType += "," + code;
        }
    };

    for (const r of rows) {
        if (!r.source || !r.target) continue;
        const code = (r.lineageType || "").trim().toUpperCase();
        const sT = letterType(code[0]);
        const tT = letterType(code[1]);
        const s = ensure(r.source, sT);
        const t = ensure(r.target, tT);
        const setSize = (n: GraphNode, v: number | undefined): void => {
            if (v === undefined || !isFinite(v)) return;
            hasSizes = true;
            if (n.sizeMb === undefined || v > n.sizeMb) n.sizeMb = v;
        };
        setSize(s, r.sourceSizeMb);
        setSize(t, r.targetSizeMb);
        deletedNow = deletedIds.has(s.id) || deletedIds.has(t.id);
        modifiedNow = r.modified !== undefined && isFinite(r.modified) ? r.modified : undefined;
        if (modifiedNow !== undefined) hasModified = true;
        s.rows.push(r.rowIndex);
        if (r.source !== r.target) t.rows.push(r.rowIndex);

        const ops = r.ops || 0;
        if (r.ops !== undefined) hasOps = true;
        if (!ops) {
            const k = edgeKind(sT, tT);
            if (k !== "call" || opt.includeCalls) addEdge(s, t, k, 0, code);
            continue;
        }
        if (ops & OP.C && opt.includeCalls) {
            if (opt.reverseCalls) addEdge(t, s, "call", OP.C, code);
            else addEdge(s, t, "call", OP.C, code);
        }
        const w = ops & WRITE_OPS;
        if (w) {
            if (opt.flipWrites && tT === "P" && sT !== "P") addEdge(t, s, "write", w, code);
            else addEdge(s, t, "write", w, code);
        }
        if (ops & OP.S) {
            addEdge(s, t, tT === "P" ? "read" : "dep", OP.S, code);
        }
    }
    mergeReadIntoWrite(nodes, edges);
    const g: Graph = { nodes, edges, hasOps, hasSizes, hasModified };
    if (opt.reverseCalls) g.callsReversed = true;
    if (hasDeleted) {
        g.hasDeleted = true;
        nodes.forEach(n => { if (deletedIds.has(n.id)) n.deleted = true; });
        // Граф без видалених будується з рядків, де обидва об'єкти діючі: так злиття читання із записом,
        // розмір і дати рахуються лише з діючих зв'язків.
        let alive: Graph | null = null;
        g.withoutDeleted = (): Graph => {
            if (!alive) {
                alive = buildGraph(rows
                    .filter(r => !deletedIds.has(r.source) && !deletedIds.has(r.target))
                    .map(r => ({ ...r, sourceDeleted: false, targetDeleted: false })), opt);
                alive.hasDeleted = true;
            }
            return alive;
        };
    }
    return g;
}

/**
 * Якщо процедура і читає, і змінює ту саму таблицю (T → P читання та P → T запис),
 * лишаємо одне ребро запису: зміни мають пріоритет, а select додається в його підпис (S·I·U).
 */
function mergeReadIntoWrite(nodes: Map<string, GraphNode>, edges: Map<string, GraphEdge>): void {
    edges.forEach(w => {
        if (w.kind !== "write") return;
        const backKey = edgeKey(w.target, w.source);
        const r = edges.get(backKey);
        if (!r || r.kind !== "read") return;
        w.ops |= r.ops | OP.S;
        if (r.modified !== undefined && (w.modified === undefined || r.modified > w.modified)) w.modified = r.modified;
        edges.delete(backKey);
        nodes.get(r.source).children.delete(r.target);
        nodes.get(r.target).parents.delete(r.source);
    });
}

export type LineageDir = "up" | "down";

/**
 * Точкові розгортання «+N» окремо для кожного напрямку.
 * side — об'єкти праворуч від фокуса, для яких показано бічні входи: джерела, що не належать ланцюжку.
 */
export interface LineageExpansions {
    up: ReadonlySet<string>;
    down: ReadonlySet<string>;
    side?: ReadonlySet<string>;
    /**
     * Порядок розгортань: ключ "up:id", "down:id" або "side:id" → порядковий номер (більший — пізніший).
     * Без нього пізнішим вважається те, що далі в наборах up, down, side.
     */
    order?: ReadonlyMap<string, number>;
}

export interface LineageResult {
    /** Рівень кожного видимого вузла: від'ємний — upstream, 0 — фокус, додатний — downstream. */
    level: Map<string, number>;
    /**
     * Скільки джерел (hiddenUp) і залежних (hiddenDown) об'єкта лишилось за межею глибини — для бейджа «+N».
     * Рахуються лише справжні джерела й залежні фокуса, без бічних входів і виходів.
     * Вузол, що через цикл є і джерелом, і залежним, може мати обидва бейджі.
     */
    hiddenUp: Map<string, number>;
    hiddenDown: Map<string, number>;
    /** Бейдж з боку, де стоїть вузол (ліворуч — джерела, праворуч — залежні); без фокуса. Як до 1.24, для сумісності. */
    hiddenBeyond: Map<string, number>;
    /**
     * Рівень у протилежному напрямку для вузлів, що через цикл є і джерелом, і залежним:
     * вузол стоїть ліворуч (рівень < 0), а тут — його рівень униз (> 0), і навпаки.
     */
    crossLevel: Map<string, number>;
    /** Точково розгорнуті об'єкти, присутні в ланцюжку, за напрямком (для бейджа «згорнути»). */
    expandedUp: Set<string>;
    expandedDown: Set<string>;
    /** Об'єднання expandedUp і expandedDown. */
    expandedShown: Set<string>;
    /**
     * Бічні входи: для об'єктів праворуч від фокуса — скільки їхніх джерел не належать ланцюжку
     * (наприклад, інша процедура викликає ту саму процедуру). Без справжніх джерел фокуса: їх рахує hiddenUp.
     */
    hiddenSide: Map<string, number>;
    /** Об'єкти, для яких бічні входи розгорнуто. */
    expandedSide: Set<string>;
    /**
     * Об'єкти, додані точковим розгортанням (вгору, вниз, бічні) → порядковий номер розгортання,
     * що їх додало (більший — пізніше). Розкладка показує їх понад ліміт колонки.
     */
    added: Map<string, number>;
    /** Розгорнуті бічні джерела: id → об'єкт, якому воно дає дані. Стоять у тій самій колонці, що й він. */
    side: Map<string, string>;
    /** Загальна кількість об'єктів upstream/downstream без обмеження глибини. */
    totalUp: number;
    totalDown: number;
    /** Фактична максимальна глибина графа від фокуса. */
    maxUp: number;
    maxDown: number;
}

/** Рівень об'єкта для розгортання в заданому напрямку: його місце або, для вузла з циклу, crossLevel. */
export function dirLevel(lin: Pick<LineageResult, "level" | "crossLevel">, id: string, dir: LineageDir): number | undefined {
    const lv = lin.level.get(id);
    if (lv === undefined) return undefined;
    if (lv === 0) return 0;
    if (dir === "up" ? lv < 0 : lv > 0) return lv;
    return lin.crossLevel.get(id);
}

/** BFS у одному напрямку. Visited-set захищає від циклів (PP, процедура ↔ таблиця). */
function bfs(graph: Graph, focus: string, dir: "up" | "down", limit: number): Map<string, number> {
    const dist = new Map<string, number>([[focus, 0]]);
    let frontier = [focus];
    let d = 0;
    while (frontier.length && d < limit) {
        d++;
        const next: string[] = [];
        for (const id of frontier) {
            const n = graph.nodes.get(id);
            const nb = dir === "up" ? n.parents : n.children;
            nb.forEach(m => {
                if (!dist.has(m)) {
                    dist.set(m, d);
                    next.push(m);
                }
            });
        }
        frontier = next;
    }
    dist.delete(focus);
    return dist;
}

/**
 * Ланцюжок фокуса з обмеженням глибини.
 * expanded — об'єкти, розгорнуті точково (кнопкою «+N» біля об'єкта): для кожного з них додаються
 * його джерела (expanded.up) або залежні (expanded.down) на рівень далі — лише для нього, а не для всього рівня.
 * Додані об'єкти теж можна розгорнути. Простий Set означає напрямок за місцем вузла (ліворуч — джерела).
 * maxLevel — жорстка межа рівнів для розгортань (об'єкти на ній не розгортаються).
 */
export function computeLineage(
    graph: Graph, focus: string, upDepth: number, downDepth: number,
    expanded?: ReadonlySet<string> | LineageExpansions, maxLevel = Infinity,
): LineageResult {
    const level = new Map<string, number>([[focus, 0]]);

    const allUp = bfs(graph, focus, "up", Infinity);
    const allDown = bfs(graph, focus, "down", Infinity);
    let maxUp = 0;
    let maxDown = 0;
    allUp.forEach(d => { if (d > maxUp) maxUp = d; });
    allDown.forEach(d => { if (d > maxDown) maxDown = d; });

    allUp.forEach((d, id) => { if (d <= upDepth) level.set(id, -d); });
    // Вузол, що потрапив і вгору, і вниз (цикл), лишається upstream — так фокус не дублюється.
    allDown.forEach((d, id) => { if (d <= downDepth && !level.has(id)) level.set(id, d); });

    // Рівень у протилежному напрямку для вузлів з циклу (вузол один, а напрямків два).
    const crossLevel = new Map<string, number>();
    const setCross = (id: string): void => {
        const lv = level.get(id);
        if (lv === undefined || lv === 0 || crossLevel.has(id)) return;
        if (lv < 0 && allDown.has(id)) crossLevel.set(id, allDown.get(id));
        else if (lv > 0 && allUp.has(id)) crossLevel.set(id, -allUp.get(id));
    };
    level.forEach((_, id) => setCross(id));

    // Точкові розгортання: до нерухомої точки, бо додані об'єкти теж можуть бути розгорнуті.
    const expandedUp = new Set<string>();
    const expandedDown = new Set<string>();
    const expandedSide = new Set<string>();
    const side = new Map<string, string>();
    const added = new Map<string, number>();
    const lin = { level, crossLevel };
    if (expanded) {
        const legacy = expanded instanceof Set;
        const sets = legacy ? null : expanded as LineageExpansions;
        const pending: [string, LineageDir | "side" | null][] = [];
        if (legacy) (expanded as ReadonlySet<string>).forEach(id => pending.push([id, null]));
        else {
            sets.up.forEach(id => pending.push([id, "up"]));
            sets.down.forEach(id => pending.push([id, "down"]));
            if (sets.side) sets.side.forEach(id => pending.push([id, "side"]));
        }
        const order = sets && sets.order;
        const seqOf = (id: string, d: LineageDir | "side" | null, i: number): number => {
            const k = order && d ? order.get(d + ":" + id) : undefined;
            return k !== undefined ? k : i;
        };
        let changed = pending.length > 0;
        while (changed) {
            changed = false;
            for (let pi = 0; pi < pending.length; pi++) {
                const [id, d] = pending[pi];
                const placed = level.get(id);
                if (placed === undefined) continue;
                if (d === "side") {
                    // Бічні входи — лише для об'єктів праворуч, які не є справжніми джерелами фокуса.
                    if (placed <= 0 || allUp.has(id) || expandedSide.has(id)) continue;
                    const n = graph.nodes.get(id);
                    if (!n) continue;
                    expandedSide.add(id);
                    n.parents.forEach(m => {
                        if (!level.has(m)) {
                            level.set(m, placed);
                            side.set(m, id);
                            added.set(m, seqOf(id, "side", pi));
                            changed = true;
                        }
                    });
                    continue;
                }
                // Простий Set: напрямок за місцем вузла; фокус так не розгортається (як раніше).
                const dir: LineageDir | null = d || (placed < 0 ? "up" : placed > 0 ? "down" : null);
                if (!dir) continue;
                const done = dir === "up" ? expandedUp : expandedDown;
                if (done.has(id)) continue;
                const lv = dirLevel(lin, id, dir);
                // Розгортання не виходить за жорстку межу рівнів (maxLevel).
                if (lv === undefined || Math.abs(lv) >= maxLevel) continue;
                // Розгортати вгору можна лише справжнє джерело фокуса, униз — справжній залежний.
                if (id !== focus && !(dir === "up" ? allUp.has(id) : allDown.has(id))) continue;
                const n = graph.nodes.get(id);
                if (!n) continue;
                done.add(id);
                (dir === "up" ? n.parents : n.children).forEach(m => {
                    if (!level.has(m)) {
                        level.set(m, dir === "up" ? lv - 1 : lv + 1);
                        added.set(m, seqOf(id, d, pi));
                        setCross(m);
                        changed = true;
                    }
                });
            }
        }
    }

    // «+N»: приховані джерела справжніх джерел фокуса і приховані залежні справжніх залежних.
    const hiddenUp = new Map<string, number>();
    const hiddenDown = new Map<string, number>();
    const hiddenBeyond = new Map<string, number>();
    const hiddenSide = new Map<string, number>();
    level.forEach((lv, id) => {
        const n = graph.nodes.get(id);
        let up = 0;
        let down = 0;
        if (id === focus || allUp.has(id)) n.parents.forEach(p => { if (!level.has(p)) up++; });
        if (id === focus || allDown.has(id)) n.children.forEach(c => { if (!level.has(c)) down++; });
        if (up) hiddenUp.set(id, up);
        if (down) hiddenDown.set(id, down);
        // Бічні входи об'єкта праворуч: його джерела поза ланцюжком (справжні джерела фокуса тут не рахуються).
        if (lv > 0 && !allUp.has(id)) {
            let sideIn = 0;
            n.parents.forEach(p => { if (!level.has(p)) sideIn++; });
            if (sideIn) hiddenSide.set(id, sideIn);
        }
        const side = lv < 0 ? up : lv > 0 ? down : 0;
        if (side) hiddenBeyond.set(id, side);
    });

    const expandedShown = new Set<string>([...expandedUp, ...expandedDown]);
    return {
        level, hiddenUp, hiddenDown, hiddenBeyond, crossLevel, expandedUp, expandedDown, expandedShown,
        hiddenSide, expandedSide, side, added,
        totalUp: allUp.size, totalDown: allDown.size, maxUp, maxDown,
    };
}

/** Початковий фокус, якщо користувач ще нічого не обрав: вузол з найбільшою кількістю зв'язків. */
export function defaultFocus(graph: Graph): string | null {
    let best: string | null = null;
    let bestScore = -1;
    graph.nodes.forEach(n => {
        const score = n.parents.size + n.children.size;
        if (score > bestScore) { bestScore = score; best = n.id; }
    });
    return best;
}

/**
 * Режим «тільки модифікації»: підграф ланцюжків наповнення таблиць.
 *
 * Лишаються:
 *  - усі ребра модифікації (процедура → таблиця);
 *  - читання, залежності views і виклики, що ведуть до процедури, яка щось модифікує
 *    (прямо або через інші об'єкти) — тобто вхідні дані завантажувачів і оркестрація.
 * Ховаються чисті читачі, звітні views і все, що ні в що не пише.
 *
 * seeds — додаткові об'єкти, які вважаються частиною ланцюжків, навіть якщо самі нічого не модифікують.
 * Режим «Тільки модифікації + джерела» передає сюди фокус: тоді видно, звідки він бере дані і як ці
 * джерела наповнюються.
 *
 * Виклики рахуються в будь-якому напрямку стрілки: процедура, що викликає процедуру-завантажувач, —
 * учасник наповнення і тоді, коли ввімкнено «Розвернути напрямок викликів».
 *
 * Усі вузли зберігаються (з відфільтрованими зв'язками), щоб пошук і фокус
 * працювали для будь-якого об'єкта; об'єкт поза ланцюжками просто лишиться без зв'язків.
 */
export function fillChainGraph(g: Graph, seeds: Iterable<string> = []): Graph {
    // R — вузли, з яких досяжна хоча б одна процедура, що модифікує таблицю (включно з нею), або seed.
    const reach = new Set<string>();
    const stack: string[] = [];
    const seed = (id: string): void => {
        if (!reach.has(id) && g.nodes.has(id)) {
            reach.add(id);
            stack.push(id);
        }
    };
    g.edges.forEach(e => { if (e.kind === "write") seed(e.source); });
    for (const id of seeds) seed(id);
    while (stack.length) {
        const cur = stack.pop();
        const n = g.nodes.get(cur);
        n.parents.forEach(p => seed(p));
        // Розвернуті виклики: стрілка йде від викликаної процедури до тієї, що викликає.
        if (g.callsReversed) {
            n.children.forEach(c => {
                const e = g.edges.get(edgeKey(cur, c));
                if (e && e.kind === "call") seed(c);
            });
        }
    }

    const nodes = new Map<string, GraphNode>();
    g.nodes.forEach(n => {
        nodes.set(n.id, { ...n, parents: new Set(), children: new Set() });
    });
    const edges = new Map<string, GraphEdge>();
    g.edges.forEach((e, key) => {
        if (e.kind !== "write" && !reach.has(e.target)) return;
        edges.set(key, e);
        nodes.get(e.source).children.add(e.target);
        nodes.get(e.target).parents.add(e.source);
    });
    return {
        nodes, edges, hasOps: g.hasOps, hasSizes: g.hasSizes,
        hasModified: g.hasModified, hasDeleted: g.hasDeleted, callsReversed: g.callsReversed,
    };
}

/** Чи бере об'єкт участь у ланцюжках наповнення (має хоч один зв'язок у підграфі). */
export function inFillChain(fill: Graph, id: string): boolean {
    const n = fill.nodes.get(id);
    return !!n && (n.parents.size > 0 || n.children.size > 0);
}

export interface SearchResult {
    /** Перші limit результатів у порядку показу. */
    hits: GraphNode[];
    /** Скільки всього об'єктів підходить під пошук і фільтр типів. */
    total: number;
}

/**
 * Пошук об'єктів за частиною назви і типом.
 *  - types = null — усі типи (включно з невідомим U); інакше лише перелічені.
 *  - schemas = null — усі схеми; інакше лише перелічені (об'єкт без схеми — схема "").
 *  - Порожній запит — перегляд за типом: спершу об'єкти з найбільшою кількістю зв'язків.
 *  - З запитом: точний збіг назви, далі назва, що починається з запиту, далі повна назва,
 *    що починається з запиту, далі решта; за рівності — коротша назва, потім за алфавітом.
 */
export function searchNodes(
    g: Graph, query: string, types: ReadonlySet<ObjType> | null, limit = 25, schemas: ReadonlySet<string> | null = null,
): SearchResult {
    const q = query.trim().toLowerCase();
    const all: GraphNode[] = [];
    g.nodes.forEach(n => {
        if (types && !types.has(n.type)) return;
        if (schemas && !schemas.has(n.schema)) return;
        if (q && n.id.toLowerCase().indexOf(q) < 0) return;
        all.push(n);
    });
    if (q) {
        const rank = (n: GraphNode): number => {
            const name = n.name.toLowerCase();
            if (name === q || n.id.toLowerCase() === q) return 0;
            if (name.startsWith(q)) return 1;
            if (n.id.toLowerCase().startsWith(q)) return 2;
            return 3;
        };
        all.sort((a, b) => rank(a) - rank(b) || a.id.length - b.id.length || a.id.localeCompare(b.id));
    } else {
        const deg = (n: GraphNode): number => n.parents.size + n.children.size;
        all.sort((a, b) => deg(b) - deg(a) || a.id.localeCompare(b.id));
    }
    return { hits: all.slice(0, limit), total: all.length };
}

/** Кількість об'єктів за типами. */
export type TypeCounts = Record<ObjType, number> & { total: number };

export function countByType(g: Graph, ids: Iterable<string>): TypeCounts {
    const c: TypeCounts = { T: 0, V: 0, P: 0, U: 0, total: 0 };
    for (const id of ids) {
        const n = g.nodes.get(id);
        if (!n) continue;
        c[n.type]++;
        c.total++;
    }
    return c;
}

/** Статистика об'єкта для підказки: прямі зв'язки та весь ланцюжок, з розбивкою за типами. */
export interface NodeStats {
    directUp: TypeCounts;
    directDown: TypeCounts;
    allUp: TypeCounts;
    allDown: TypeCounts;
    /** Скільки рівнів у ланцюжку вгору / вниз. */
    depthUp: number;
    depthDown: number;
}

export function nodeStats(g: Graph, id: string): NodeStats {
    const n = g.nodes.get(id);
    const up = bfs(g, id, "up", Infinity);
    const down = bfs(g, id, "down", Infinity);
    let depthUp = 0;
    let depthDown = 0;
    up.forEach(d => { if (d > depthUp) depthUp = d; });
    down.forEach(d => { if (d > depthDown) depthDown = d; });
    return {
        directUp: countByType(g, n.parents),
        directDown: countByType(g, n.children),
        allUp: countByType(g, up.keys()),
        allDown: countByType(g, down.keys()),
        depthUp,
        depthDown,
    };
}

/** Схеми з кількістю об'єктів, за алфавітом. Об'єкти без схеми — схема "". */
export function schemaCounts(g: Graph): [string, number][] {
    const m = new Map<string, number>();
    g.nodes.forEach(n => m.set(n.schema, (m.get(n.schema) || 0) + 1));
    return Array.from(m.entries()).sort((a, b) => a[0].localeCompare(b[0]));
}
