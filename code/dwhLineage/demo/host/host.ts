/**
 * Сторінка з імітацією Power BI: справжній src/visual.ts у FakeReport (test/fake-host.ts),
 * поруч — таблиця, яку візуал фільтрує, кнопки дій звіту й журнал викликів хоста.
 * Мережевих запитів немає: дані вбудовані (демо) або генеруються в браузері (синтетичний набір).
 */
import { Visual } from "../../src/visual";
import { OP } from "../../src/graph";
import { demoRows } from "../data";
import { ALL_ROLES, DEFAULT_ROLES, FakeReport, FakeRow, HostCall, Role } from "../../test/fake-host";
import { syntheticRows, SYNTHETIC_HUB } from "../../test/synthetic";

type DataKind = "demo" | "big" | "limits";

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const h = <K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, cls?: string): HTMLElementTagNameMap[K] => {
    const e = document.createElement(tag);
    if (text !== undefined) e.textContent = text;
    if (cls) e.className = cls;
    return e;
};

/** Демо-рядки візуалу (EdgeRow) → рядки «моделі» з усіма полями. */
function demoFakeRows(): FakeRow[] {
    return demoRows.map((r, i) => ({
        source: r.source, target: r.target, type: r.lineageType, linkId: i + 1,
        s: r.ops & OP.S ? 1 : 0, i: r.ops & OP.I ? 1 : 0, u: r.ops & OP.U ? 1 : 0,
        d: r.ops & OP.D ? 1 : 0, tr: r.ops & OP.TR ? 1 : 0, c: r.ops & OP.C ? 1 : 0,
        srcMb: r.sourceSizeMb ?? null, tgtMb: r.targetSizeMb ?? null,
        modified: r.modified ?? null,
        srcDel: r.sourceDeleted ? 1 : 0, tgtDel: r.targetDeleted ? 1 : 0,
    }));
}

const DEMO_ROLES: Role[] = ALL_ROLES.slice();

/**
 * Набір для меж: ланцюжок на 16 рівнів через процедури (c.t0 → c.p1 → c.t2 → …) — для плашки межі 10 рівнів;
 * і віяло s.F → s.A (25 залежних), s.B (10 залежних) — для «+N» у колонку понад ліміт.
 */
function limitRows(): FakeRow[] {
    const rows: FakeRow[] = [];
    const add = (source: string, target: string, type: string, flags: Partial<FakeRow> = {}): void => {
        rows.push({ source, target, type, linkId: rows.length + 1, s: 0, i: 0, u: 0, d: 0, tr: 0, c: 0, ...flags });
    };
    for (let i = 0; i < 16; i++) {
        if (i % 2 === 0) add(`c.t${i}`, `c.p${i + 1}`, "TP", { s: 1 });
        else add(`c.t${i + 1}`, `c.p${i}`, "TP", { i: 1 });
    }
    add("s.F", "s.A", "TT");
    add("s.F", "s.B", "TT");
    for (let i = 0; i < 25; i++) add("s.A", `a.x${String(i).padStart(2, "0")}`, "TT");
    for (let i = 0; i < 10; i++) add("s.B", `b.y${String(i).padStart(2, "0")}`, "TT");
    return rows;
}
let bigCache: FakeRow[] | null = null;

// ---------- стан сторінки ----------
let kind: DataKind = "demo";
/** Рядки до змін кнопками «ІД» / «прибрати об'єкт». */
let baseRows: FakeRow[] = demoFakeRows();
let idOffset = 0;
/** Прибраний об'єкт і його рядки (щоб повернути). */
let removed: { id: string } | null = null;
const t0 = performance.now();

const report = new FakeReport({
    rows: baseRows, roles: DEMO_ROLES, manual: false, delayMs: 0, width: 900, height: 620,
    objects: { depth: { focus: "dw.FactSales" } },
});

function currentRows(): FakeRow[] {
    let rows = baseRows;
    if (idOffset) rows = rows.map(r => ({ ...r, linkId: typeof r.linkId === "number" ? r.linkId + idOffset : r.linkId }));
    if (removed) rows = rows.filter(r => r.source !== removed!.id && r.target !== removed!.id);
    return rows;
}

function focusNow(): string {
    const d = report.objects.depth || {};
    return String(d.focus || "");
}

// ---------- журнал ----------
const logTimes = new Map<number, number>();
function describeCall(c: HostCall): string {
    const a = c.args;
    switch (c.method) {
        case "update": {
            const t = a[0] as number;
            const flags = [[2, "Data"], [4, "Resize"], [8, "ViewMode"], [16, "Style"], [32, "ResizeEnd"]]
                .filter(([b]) => t & (b as number)).map(([, n]) => n).join("+");
            return `update(type ${t}: ${flags})`;
        }
        case "applyJsonFilter": {
            const f = a[0];
            return f ? `applyJsonFilter(In ${f.values.length} ІД: ${f.values.slice(0, 6).join(", ")}${f.values.length > 6 ? "…" : ""})` : "applyJsonFilter(null) — фільтр знято";
        }
        case "persistProperties": {
            const parts = (a[0].merge || []).map((m: { objectName: string; properties: Record<string, unknown> }) =>
                `${m.objectName}: ${JSON.stringify(m.properties)}`);
            return "persistProperties(" + parts.join("; ").slice(0, 220) + ")";
        }
        case "fetchMoreData": return `fetchMoreData → ${a[1]}`;
        case "showContextMenu": return `showContextMenu(${JSON.stringify(a[1])})`;
        case "renderingFailed": return `renderingFailed(${String(a[0]).slice(0, 160)})`;
        default: return c.method + "()";
    }
}

let drawQueued = false;
function queueDraw(): void {
    if (drawQueued) return;
    drawQueued = true;
    requestAnimationFrame(() => { drawQueued = false; drawSide(); });
}
report.onChange = queueDraw;

function drawLog(): void {
    const box = $("log");
    const hide = ($("log-quiet") as HTMLInputElement).checked;
    const items = report.log.filter(c => !hide || !c.method.startsWith("rendering")).slice(-300).reverse();
    box.replaceChildren(...items.map(c => {
        if (!logTimes.has(c.n)) logTimes.set(c.n, performance.now() - t0);
        const row = h("div", undefined, "log-row log-" + c.method);
        row.append(h("span", (logTimes.get(c.n)! / 1000).toFixed(2) + " с", "log-t"), h("span", describeCall(c)));
        return row;
    }));
    $("log-count").textContent = String(report.log.length);
}

// ---------- таблиця, яку фільтрує візуал ----------
function drawTable(): void {
    const all = report.rows;
    const rows = report.filteredRows();
    const vals = report.filterValues();
    $("tbl-count").textContent = vals
        ? `Рядків: ${rows.length.toLocaleString("uk-UA")} з ${all.length.toLocaleString("uk-UA")} (фільтр: ${vals.length} ІД)`
        : `Рядків: ${all.length.toLocaleString("uk-UA")} (без фільтра)`;
    const body = $("tbl-body");
    const shown = rows.slice(0, 300);
    body.replaceChildren(...shown.map(r => {
        const tr = h("tr");
        tr.append(h("td", String(r.linkId)), h("td", String(r.source)), h("td", String(r.target)), h("td", String(r.type || "")));
        return tr;
    }));
    $("tbl-more").textContent = rows.length > shown.length ? `… і ще ${(rows.length - shown.length).toLocaleString("uk-UA")}` : "";
}

function drawState(): void {
    $("st-focus").textContent = focusNow() || "—";
    $("st-filter").textContent = report.filterValues() ? `${report.filterValues()!.length} ІД` : "немає";
    $("st-kind").textContent = String((report.objects.depth || {}).crossFilter || "—");
    $("st-pending").textContent = report.hasPending ? "чекає відповіді хоста…" : "";
    const err = report.lastError ? String(report.lastError) : "";
    $("st-error").textContent = err;
    ($("btn-restore") as HTMLButtonElement).disabled = !removed;
    ($("btn-remove") as HTMLButtonElement).disabled = !!removed || !focusNow();
    ($("btn-goto") as HTMLButtonElement).disabled = report.bookmarks.size === 0;
    const dark = (report.objects.colors || {}).theme === "dark";
    document.documentElement.classList.toggle("page-dark", dark);
}

function drawSide(): void {
    drawTable();
    drawLog();
    drawState();
}

// ---------- дії ----------
function setData(k: DataKind): void {
    kind = k;
    idOffset = 0;
    removed = null;
    if (k === "limits") {
        baseRows = limitRows();
        report.roles = DEFAULT_ROLES.slice();
        report.objects.depth = { ...(report.objects.depth || {}), focus: "c.t0" };
    } else if (k === "big") {
        if (!bigCache) bigCache = syntheticRows();
        baseRows = bigCache;
        report.roles = DEFAULT_ROLES.slice();
        report.objects.depth = { ...(report.objects.depth || {}), focus: SYNTHETIC_HUB };
    } else {
        baseRows = demoFakeRows();
        report.roles = DEMO_ROLES;
        report.objects.depth = { ...(report.objects.depth || {}), focus: "dw.FactSales" };
    }
    // Нові дані — як оновлення набору даних: фільтр звіту на старі ІД знімаємо.
    report.jsonFilters = [];
    report.bookmarks.clear();
    refreshBookmarks();
    const t = performance.now();
    report.setRows(currentRows());
    $("st-time").textContent = `перший update: ${Math.round(performance.now() - t)} мс, далі порції`;
}

function refreshBookmarks(): void {
    const sel = $("bm-list") as HTMLSelectElement;
    sel.replaceChildren(...Array.from(report.bookmarks.keys()).map(n => { const o = h("option", n); o.value = n; return o; }));
}

function bind(): void {
    ($("data-kind") as HTMLSelectElement).addEventListener("change", e => setData((e.target as HTMLSelectElement).value as DataKind));
    $("btn-ids").addEventListener("click", () => { idOffset += 100000; report.setRows(currentRows()); });
    $("btn-remove").addEventListener("click", () => {
        const f = focusNow();
        if (!f) return;
        removed = { id: f };
        report.setRows(currentRows());
    });
    $("btn-restore").addEventListener("click", () => { removed = null; report.setRows(currentRows()); });
    $("btn-clear").addEventListener("click", () => report.clearFilterExternally());
    $("btn-save").addEventListener("click", () => {
        const name = "Закладка " + (report.bookmarks.size + 1);
        report.saveBookmark(name);
        refreshBookmarks();
        ($("bm-list") as HTMLSelectElement).value = name;
        drawState();
    });
    $("btn-goto").addEventListener("click", () => report.applyBookmark(($("bm-list") as HTMLSelectElement).value));
    $("bm-objects").addEventListener("change", e => { report.bookmarksRestoreObjects = (e.target as HTMLInputElement).checked; });
    $("btn-reopen").addEventListener("click", () => report.reopen());
    $("btn-theme").addEventListener("click", () => {
        const dark = (report.objects.colors || {}).theme === "dark";
        report.format("colors", { theme: dark ? "light" : "dark" });
    });
    ($("size") as HTMLSelectElement).addEventListener("change", e => {
        const [w, hgt] = (e.target as HTMLSelectElement).value.split("x").map(Number);
        report.resize(w, hgt);
        ($("visual") as HTMLElement).style.width = w + "px";
    });
    ($("delay") as HTMLInputElement).addEventListener("change", e => {
        report.delayMs = Math.max(0, Number((e.target as HTMLInputElement).value) || 0);
    });
    ($("allow") as HTMLInputElement).addEventListener("change", e => {
        report.allowInteractions = (e.target as HTMLInputElement).checked;
        report.update(2);
    });
    $("log-clear").addEventListener("click", () => { report.clearLog(); logTimes.clear(); drawSide(); });
    $("log-quiet").addEventListener("change", drawLog);
}

bind();
report.open(Visual, $("visual"));
drawSide();
