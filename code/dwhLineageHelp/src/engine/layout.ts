// Згенеровано scripts/sync-engine.py з ../dwhLineage — не редагуйте тут.
"use strict";

import { edgeKey, Graph, LineageResult } from "./graph";

export interface LayoutOptions {
    nodeWidth: number;
    nodeHeight: number;
    columnGap: number;
    rowGap: number;
    /** Максимум вузлів у колонці до згортання в «+N ще». 0 — без обмеження. */
    maxPerColumn: number;
    /** Запобіжник: максимум вузлів на екрані загалом. 0 — вимкнено. */
    maxVisible: number;
    /** Рівні, які користувач розгорнув повністю. */
    expandedLevels: Set<number>;
    /** Об'єкти, які при згортанні колонки лишаються першими (наприклад, обрані схеми). */
    prefer?: (id: string) => boolean;
}

export interface PlacedNode {
    id: string;
    level: number;
    x: number;
    y: number;
}

export interface MorePill {
    level: number;
    hidden: number;
    expanded: boolean;
    x: number;
    y: number;
}

export interface ColumnHeader {
    level: number;
    x: number;
    count: number;
}

/** Що зробив запобіжник, якщо спрацював. */
export interface SafetyInfo {
    /** Ліміт на колонку, який запобіжник застосував до всіх колонок. */
    perColumn: number;
    shown: number;
    total: number;
}

/**
 * Маршрут ребра: ламана з опорних точок. Сегмент i (між точками i та i+1) або прямий
 * (проходить колонку через віртуальну точку), або крива з горизонтальними дотичними.
 */
export interface EdgeRoute {
    key: string;
    source: string;
    target: string;
    /** flow — між різними колонками; same — у межах однієї колонки (дужка праворуч). */
    shape: "flow" | "same";
    points: [number, number][];
    straight: boolean[];
    /** Де ставити підпис операцій. */
    label: [number, number];
}

export interface Layout {
    nodes: Map<string, PlacedNode>;
    routes: EdgeRoute[];
    pills: MorePill[];
    headers: ColumnHeader[];
    safety: SafetyInfo | null;
    width: number;
    height: number;
}

const HEADER_H = 28;
const PILL_H = 26;
/** Відступи довкола віртуальних точок: між двома точками й між точкою та вузлом. */
const LANE_GAP = 10;
const LANE_NODE_GAP = 16;
/** Вище цієї кількості елементів пропускаємо дорожчий крок перестановок (transpose). */
const TRANSPOSE_LIMIT = 3000;
/** Проходи впорядкування: на великих графах (коли вже спрацьовує запобіжник) менше, щоб не гальмувати. */
const SWEEPS = 12;
const SWEEPS_LARGE = 4;
const LARGE_ITEMS = 1500;

/** Елемент колонки: справжній вузол або віртуальна точка довгого ребра. */
interface Item {
    id: string;
    col: number;
    dummy: boolean;
}

/**
 * Шаровий layout (за схемою Sugiyama): колонка = відстань від фокуса.
 *  1. Ліміт колонки та запобіжник.
 *  2. Довгі ребра (через кілька колонок) отримують віртуальні точки в кожній проміжній
 *     колонці, тож проходять у проміжках між вузлами, а не крізь них. Ребра з одного
 *     джерела в одному напрямку ділять спільні точки («стовбур»).
 *  3. Порядок у колонках: початкове розміщення від фокуса назовні, потім проходи
 *     медіанним методом у обидва боки з підрахунком перетинів (лишається найкращий
 *     порядок) і локальні перестановки сусідніх елементів (transpose).
 *  4. Координати й порти: кожне ребро має власну точку на стороні вузла, впорядковану
 *     за положенням іншого кінця, тож ребра не сходяться в одну точку.
 */
export function layoutLineage(graph: Graph, lin: LineageResult, opt: LayoutOptions): Layout {
    const byLevel = new Map<number, string[]>();
    lin.level.forEach((lv, id) => {
        if (!byLevel.has(lv)) byLevel.set(lv, []);
        byLevel.get(lv).push(id);
    });
    const levels = Array.from(byLevel.keys()).sort((a, b) => a - b);

    // 1. Обмеження кількості вузлів у колонці.
    //    Спершу — ліміт користувача (крім розгорнутих колонок). Об'єкти, додані точковим «+N»
    //    (lin.added), показуються понад ліміт — не більше ще одного ліміту колонки, — а те, що
    //    було видно до розгортання, лишається: вага решти рахується без урахування доданих.
    //    Потім запобіжник: якщо разом виходить більше за maxVisible, шукаємо найбільший спільний
    //    ліміт c, за якого сума min(кількість, c) по колонках вміщається в maxVisible (двійковий пошук).
    const added: ReadonlyMap<string, number> = lin.added || new Map<string, number>();
    // Об'єкти, біля яких натиснули «+N» (вгору, вниз чи бічне): під запобіжником вони лишаються першими.
    const sources = new Set<string>();
    for (const set of [lin.expandedUp, lin.expandedDown, lin.expandedSide]) if (set) set.forEach(id => sources.add(id));
    const capped = (lv: number): boolean => opt.maxPerColumn > 0 && !opt.expandedLevels.has(lv);
    /** Скільки показати в колонці за лімітом користувача: base — з тих, що не додані розгортанням. */
    const userEff = (lv: number): { total: number; base: number } => {
        const ids = byLevel.get(lv);
        if (!capped(lv)) return { total: ids.length, base: ids.length };
        let nAdded = 0;
        for (const id of ids) if (added.has(id)) nAdded++;
        const base = Math.min(ids.length - nAdded, opt.maxPerColumn);
        const extra = Math.min(nAdded, 2 * opt.maxPerColumn - base);
        return { total: base + extra, base };
    };
    const eff = new Map<number, number>();
    const baseEff = new Map<number, number>();
    let total = 0;
    let lineageTotal = 0;
    levels.forEach(lv => {
        const n = byLevel.get(lv).length;
        const e = userEff(lv);
        eff.set(lv, e.total);
        baseEff.set(lv, e.base);
        total += e.total;
        lineageTotal += n;
    });
    let safety: SafetyInfo | null = null;
    if (opt.maxVisible > 0 && total > opt.maxVisible) {
        const fits = (c: number): boolean => {
            let sum = 0;
            eff.forEach(e => { sum += Math.min(e, c); });
            return sum <= opt.maxVisible;
        };
        let lo = 1;
        let hi = Math.max(...Array.from(eff.values()));
        while (lo < hi) {
            const mid = (lo + hi + 1) >> 1;
            if (fits(mid)) lo = mid; else hi = mid - 1;
        }
        let shown = 0;
        eff.forEach((e, lv) => { const v = Math.min(e, lo); eff.set(lv, v); shown += v; });
        safety = { perColumn: lo, shown, total: lineageTotal };
    }

    const hiddenCount = new Map<number, number>();
    const visible = new Set<string>();
    for (const lv of levels) {
        const ids = byLevel.get(lv);
        const cap = eff.get(lv);
        if (ids.length > cap) {
            // Лишаємо найбільш зв'язані з сусідньою внутрішньою колонкою. Додані розгортанням сусіди
            // вагу не збільшують: інакше після «+N» інші об'єкти колонки могли б зникнути.
            const inner = lv < 0 ? lv + 1 : lv - 1;
            const score = (id: string): number => {
                const n = graph.nodes.get(id);
                let sc = 0;
                const nb = lv < 0 ? n.children : n.parents;
                nb.forEach(m => { if (lin.level.get(m) === inner && !added.has(m)) sc += 10; });
                if (opt.prefer && opt.prefer(id)) sc += 1e9;
                return sc + n.parents.size + n.children.size;
            };
            // Вага кожного вузла — один раз до сортування, а не при кожному порівнянні:
            // на хабі в колонці тисячі об'єктів, і порівнянь у log n разів більше, ніж вузлів.
            const weight = new Map<string, number>();
            for (const id of ids) weight.set(id, score(id));
            const byScore = (a: string, b: string): number => weight.get(b) - weight.get(a) || a.localeCompare(b);
            // Пізніше розгортання — першим; далі за вагою.
            const byRecency = (a: string, b: string): number => added.get(b) - added.get(a) || byScore(a, b);
            let keep: string[];
            if (!added.size) {
                ids.sort(byScore);
                keep = ids.slice(0, cap);
            } else if (safety) {
                // Запобіжник: спершу об'єкти, біля яких натиснули «+N», потім розгорнуті, потім решта
                // (обрані схеми — серед решти).
                const tier = (id: string): number => (sources.has(id) ? 2 : added.has(id) ? 1 : 0);
                ids.sort((a, b) => tier(b) - tier(a) || (added.has(a) && added.has(b) ? byRecency(a, b) : byScore(a, b)));
                keep = ids.slice(0, cap);
            } else {
                // Об'єкт, біля якого натиснули «+N», лишається видимим (навіть якщо потім обрали схеми).
                const src = (id: string): number => (sources.has(id) ? 1 : 0);
                const baseIds = ids.filter(id => !added.has(id)).sort((x, y) => src(y) - src(x) || byScore(x, y));
                const addedIds = ids.filter(id => added.has(id)).sort(byRecency);
                const nBase = Math.min(baseEff.get(lv), cap);
                keep = baseIds.slice(0, nBase).concat(addedIds.slice(0, cap - nBase));
            }
            hiddenCount.set(lv, ids.length - keep.length);
            byLevel.set(lv, keep);
        } else if (opt.expandedLevels.has(lv) && opt.maxPerColumn > 0 && ids.length > opt.maxPerColumn) {
            hiddenCount.set(lv, 0); // колонка розгорнута повністю — пігулка «згорнути»
        }
        byLevel.get(lv).forEach(id => visible.add(id));
    }

    // 2. Видимі ребра та віртуальні точки.
    // Індекс колонки — за фактично наявними рівнями: у циклі рівень може спорожніти
    // (усі його об'єкти вже стоять ліворуч), і тоді колонки не повинні мати «діри».
    const colIndex = new Map<number, number>();
    levels.forEach((lv, i) => colIndex.set(lv, i));
    const colOf = (id: string): number => colIndex.get(lin.level.get(id));
    const items = new Map<string, Item>();
    const columns: string[][] = levels.map(() => []);
    visible.forEach(id => {
        items.set(id, { id, col: colOf(id), dummy: false });
        columns[colOf(id)].push(id);
    });
    const ensureDummy = (key: string, col: number): string => {
        if (!items.has(key)) {
            items.set(key, { id: key, col, dummy: true });
            columns[col].push(key);
        }
        return key;
    };
    interface VEdge { key: string; source: string; target: string; path: string[]; dir: 1 | -1 | 0 }
    const vedges: VEdge[] = [];
    visible.forEach(u => {
        graph.nodes.get(u).children.forEach(v => {
            if (!visible.has(v) || v === u) return;
            const cu = colOf(u), cv = colOf(v);
            const dir: 1 | -1 | 0 = cv > cu ? 1 : cv < cu ? -1 : 0;
            const path = [u];
            if (dir !== 0) {
                for (let c = cu + dir; c !== cv; c += dir) path.push(ensureDummy(`\u0002${dir > 0 ? "F" : "B"}\u0001${u}\u0001${c}`, c));
            }
            path.push(v);
            vedges.push({ key: edgeKey(u, v), source: u, target: v, path, dir });
        });
    });
    // Сусіди для впорядкування: лише в сусідніх колонках (ребра всередині колонки не враховуються).
    const nbLeft = new Map<string, Set<string>>();
    const nbRight = new Map<string, Set<string>>();
    items.forEach((_, id) => { nbLeft.set(id, new Set()); nbRight.set(id, new Set()); });
    for (const e of vedges) {
        if (e.dir === 0) continue;
        for (let i = 1; i < e.path.length; i++) {
            const a = e.path[i - 1], b = e.path[i];
            const [l, r] = items.get(a).col < items.get(b).col ? [a, b] : [b, a];
            nbRight.get(l).add(r);
            nbLeft.get(r).add(l);
        }
    }

    // 3. Порядок у колонках.
    const pos = new Map<string, number>();
    const setOrder = (c: number): void => columns[c].forEach((id, i) => pos.set(id, i));
    const focusCol = colIndex.get(0) ?? 0;
    columns.forEach(col => col.sort((a, b) => a.localeCompare(b)));
    columns.forEach((_, c) => setOrder(c));
    const median = (id: string, side: Map<string, Set<string>>): number => {
        const ps = Array.from(side.get(id), m => pos.get(m)).sort((a, b) => a - b);
        if (!ps.length) return -1;
        const m = ps.length >> 1;
        if (ps.length % 2) return ps[m];
        if (ps.length === 2) return (ps[0] + ps[1]) / 2;
        // зважена медіана (Gansner et al.)
        const left = ps[m - 1] - ps[0], right = ps[ps.length - 1] - ps[m];
        return left + right === 0 ? (ps[m - 1] + ps[m]) / 2 : (ps[m - 1] * right + ps[m] * left) / (left + right);
    };
    const orderColumn = (c: number, side: Map<string, Set<string>>): void => {
        const col = columns[c];
        const key = new Map<string, number>();
        col.forEach(id => {
            const m = median(id, side);
            key.set(id, m < 0 ? pos.get(id) : m); // без сусідів — лишається на місці
        });
        col.sort((a, b) => key.get(a) - key.get(b) || pos.get(a) - pos.get(b));
        setOrder(c);
    };
    // Перетини між колонками c і c+1: інверсії, пораховані деревом Фенвіка, O(E log V).
    const crossBetween = (c: number): number => {
        const pairs: [number, number][] = [];
        columns[c].forEach(a => nbRight.get(a).forEach(b => pairs.push([pos.get(a), pos.get(b)])));
        if (pairs.length < 2) return 0;
        pairs.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
        const n = columns[c + 1].length;
        const tree = new Array<number>(n + 1).fill(0);
        let inv = 0, seen = 0;
        for (const [, b] of pairs) {
            let s = 0;
            for (let i = b + 1; i > 0; i -= i & -i) s += tree[i];
            inv += seen - s;
            for (let i = b + 1; i <= n; i += i & -i) tree[i]++;
            seen++;
        }
        return inv;
    };
    const totalCross = (): number => {
        let t = 0;
        for (let c = 0; c + 1 < columns.length; c++) t += crossBetween(c);
        return t;
    };
    // Початкове розміщення: від фокуса назовні, кожна колонка — за медіаною внутрішньої сусідки.
    for (let c = focusCol + 1; c < columns.length; c++) orderColumn(c, nbLeft);
    for (let c = focusCol - 1; c >= 0; c--) orderColumn(c, nbRight);
    const snapshot = (): string[][] => columns.map(col => col.slice());
    let best = snapshot();
    let bestCross = totalCross();
    let stale = 0;
    const sweeps = items.size > LARGE_ITEMS ? SWEEPS_LARGE : SWEEPS;
    for (let iter = 0; iter < sweeps && bestCross > 0 && stale < 3; iter++) {
        if (iter % 2 === 0) for (let c = 1; c < columns.length; c++) orderColumn(c, nbLeft);
        else for (let c = columns.length - 2; c >= 0; c--) orderColumn(c, nbRight);
        const cr = totalCross();
        if (cr < bestCross) { best = snapshot(); bestCross = cr; stale = 0; } else stale++;
    }
    best.forEach((col, c) => { columns[c] = col; setOrder(c); });
    // Transpose: міняємо сусідні елементи місцями, якщо це зменшує перетини з обома сусідніми колонками.
    if (items.size <= TRANSPOSE_LIMIT && bestCross > 0) {
        const pairCross = (u: string, v: string): number => {
            let k = 0;
            for (const side of [nbLeft, nbRight]) {
                const pu = Array.from(side.get(u), m => pos.get(m));
                const pv = Array.from(side.get(v), m => pos.get(m));
                for (const a of pu) for (const b of pv) if (a > b) k++;
            }
            return k;
        };
        let improved = true;
        for (let round = 0; round < 6 && improved; round++) {
            improved = false;
            columns.forEach((col, c) => {
                for (let i = 0; i + 1 < col.length; i++) {
                    const u = col[i], v = col[i + 1];
                    if (pairCross(v, u) < pairCross(u, v)) {
                        col[i] = v; col[i + 1] = u;
                        pos.set(v, i); pos.set(u, i + 1);
                        improved = true;
                    }
                }
                setOrder(c);
            });
        }
    }

    // 4. Координати: колонки по горизонталі, кожна колонка центрована по вертикалі.
    const itemH = (id: string): number => (items.get(id).dummy ? 0 : opt.nodeHeight);
    const gapBetween = (a: string, b: string): number => {
        const da = items.get(a).dummy, db = items.get(b).dummy;
        if (da && db) return LANE_GAP;
        if (da || db) return LANE_NODE_GAP;
        return opt.rowGap;
    };
    const colH = (c: number): number => {
        const col = columns[c];
        let h = 0;
        col.forEach((id, i) => { h += itemH(id) + (i ? gapBetween(col[i - 1], id) : 0); });
        if (hiddenCount.has(levels[c])) h += PILL_H + opt.rowGap;
        return h;
    };
    const maxH = Math.max(opt.nodeHeight, ...columns.map((_, c) => colH(c)));
    const nodes = new Map<string, PlacedNode>();
    const dummyY = new Map<string, number>();
    const pills: MorePill[] = [];
    const headers: ColumnHeader[] = [];
    const colX = (c: number): number => c * (opt.nodeWidth + opt.columnGap);
    columns.forEach((col, c) => {
        const lv = levels[c];
        const x = colX(c);
        let y = HEADER_H + (maxH - colH(c)) / 2;
        col.forEach((id, i) => {
            if (i) y += gapBetween(col[i - 1], id);
            if (items.get(id).dummy) dummyY.set(id, y);
            else nodes.set(id, { id, level: lv, x, y });
            y += itemH(id);
        });
        if (hiddenCount.has(lv)) {
            const hidden = hiddenCount.get(lv);
            pills.push({ level: lv, hidden, expanded: opt.expandedLevels.has(lv), x: x + opt.nodeWidth / 2, y: y + opt.rowGap + PILL_H / 2 });
        }
        let total = 0;
        lin.level.forEach(l => { if (l === lv) total++; });
        headers.push({ level: lv, x: x + opt.nodeWidth / 2, count: total });
    });

    // 5. Порти: точки на сторонах вузлів, по одній на кожну групу ребер (стовбур — одна точка).
    const yOf = (id: string): number => (items.get(id).dummy ? dummyY.get(id) : nodes.get(id).y + opt.nodeHeight / 2);
    interface Attach { node: string; side: "L" | "R"; group: string; otherY: number; port?: number }
    const attaches: Attach[] = [];
    const startAt = new Map<string, Attach>();
    const endAt = new Map<string, Attach>();
    for (const e of vedges) {
        const p = e.path;
        const first = p[1], last = p[p.length - 2];
        const sSide: "L" | "R" = e.dir < 0 ? "L" : "R";
        const tSide: "L" | "R" = e.dir > 0 ? "L" : "R";
        const a1: Attach = { node: e.source, side: sSide, group: items.get(first).dummy ? first : "e:" + e.key, otherY: yOf(first) };
        const a2: Attach = { node: e.target, side: tSide, group: items.get(last).dummy ? last : "e:" + e.key, otherY: yOf(last) };
        attaches.push(a1, a2);
        startAt.set(e.key, a1);
        endAt.set(e.key, a2);
    }
    const bySide = new Map<string, Attach[]>();
    attaches.forEach(a => {
        const k = a.node + "\u0001" + a.side;
        if (!bySide.has(k)) bySide.set(k, []);
        bySide.get(k).push(a);
    });
    const margin = Math.min(8, opt.nodeHeight / 4);
    bySide.forEach(list => {
        const groups = new Map<string, number>();
        list.forEach(a => { if (!groups.has(a.group)) groups.set(a.group, a.otherY); });
        const ordered = Array.from(groups.entries()).sort((p, q) => p[1] - q[1] || (p[0] < q[0] ? -1 : 1));
        const top = nodes.get(list[0].node).y;
        const span = opt.nodeHeight - 2 * margin;
        const portY = new Map<string, number>();
        ordered.forEach(([g], i) => portY.set(g, top + margin + span * (i + 0.5) / ordered.length));
        list.forEach(a => { a.port = portY.get(a.group); });
    });

    // 6. Маршрути.
    const routes: EdgeRoute[] = vedges.map(e => {
        const u = nodes.get(e.source), v = nodes.get(e.target);
        const s = startAt.get(e.key), t = endAt.get(e.key);
        if (e.dir === 0) {
            const p0: [number, number] = [u.x + opt.nodeWidth, s.port];
            const p1: [number, number] = [v.x + opt.nodeWidth + 2, t.port];
            const bulge = 22 + Math.min(40, Math.abs(p1[1] - p0[1]) * 0.15);
            return { key: e.key, source: e.source, target: e.target, shape: "same", points: [p0, p1], straight: [false], label: [p0[0] + bulge * 0.75, (p0[1] + p1[1]) / 2] };
        }
        const pts: [number, number][] = [];
        const straight: boolean[] = [];
        pts.push([e.dir > 0 ? u.x + opt.nodeWidth : u.x, s.port]);
        for (let i = 1; i < e.path.length - 1; i++) {
            const d = e.path[i];
            const c = items.get(d).col;
            const y = dummyY.get(d);
            const enter = e.dir > 0 ? colX(c) : colX(c) + opt.nodeWidth;
            const exit = e.dir > 0 ? colX(c) + opt.nodeWidth : colX(c);
            straight.push(false);
            pts.push([enter, y]);
            straight.push(true);
            pts.push([exit, y]);
        }
        straight.push(false);
        pts.push([e.dir > 0 ? v.x - 2 : v.x + opt.nodeWidth + 2, t.port]);
        // Підпис — на останньому кривому сегменті, тобто біля цілі: для модифікації це біля таблиці.
        const curves = straight.map((st, i) => (st ? -1 : i)).filter(i => i >= 0);
        const li = curves[curves.length - 1];
        const label: [number, number] = [(pts[li][0] + pts[li + 1][0]) / 2, (pts[li][1] + pts[li + 1][1]) / 2];
        return { key: e.key, source: e.source, target: e.target, shape: "flow", points: pts, straight, label };
    });

    return {
        nodes,
        routes,
        pills,
        headers,
        safety,
        width: levels.length * opt.nodeWidth + Math.max(0, levels.length - 1) * opt.columnGap,
        height: HEADER_H + maxH,
    };
}
