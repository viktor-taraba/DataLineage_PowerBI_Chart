// Згенеровано scripts/sync-engine.py з ../dwhLineage — не редагуйте тут.
"use strict";

import { EdgeKind, ObjType, opsLabel, opsText, OP, WRITE_OPS } from "./graph";
import { fmtAgo, fmtDate, fmtInt, fmtSize, plural } from "./format";
import { ThemePalette } from "./theme";
import {
    cellKey, cellLabel, filterImpact, impactCounts, ImpactRow, ImpactSortKey, OpsMatrix, sortImpact, UNKNOWN_WRITE,
} from "./tables";

/** Те, що табличним виглядам потрібно від рендерера. */
export interface TableHost {
    color(key: ObjType | "modify" | "read" | "dep" | "call"): string;
    /** Кольори поточної теми (заливка клітинок матриці). */
    palette(): ThemePalette;
    badge(t: ObjType, cls?: string): HTMLSpanElement;
    bindTip(target: Element, build: () => HTMLElement): void;
    nodeTip(id: string): HTMLElement;
    typeOf(id: string): ObjType;
    isSelected(id: string): boolean;
    select(id: string, multi: boolean): void;
    focus(id: string): void;
    typeFilter(): ReadonlySet<ObjType> | null;
    schemaFilter(): ReadonlySet<string> | null;
    /** Дата останньої зміни зв'язку між двома об'єктами (у будь-якому напрямку). */
    edgeModified(a: string, b: string): number | undefined;
    /** Чи позначено зв'язок між двома об'єктами як видалений (усі ребра між ними). */
    edgeDeleted(a: string, b: string): boolean;
    hasSizes(): boolean;
    hasModified(): boolean;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
}

const objects = (n: number): string => `${fmtInt(n)} ${plural(n, "об'єкт", "об'єкти", "об'єктів")}`;
const links = (n: number): string => `${fmtInt(n)} ${plural(n, "зв'язок", "зв'язки", "зв'язків")}`;
/** Після «з N» — родовий відмінок: «з 21 об'єкта», «з 340 об'єктів». */
function ofTotal(n: number, one: string, many: string): string {
    return `${fmtInt(n)} ${n % 10 === 1 && n % 100 !== 11 ? one : many}`;
}
/** «12 з 340 об'єктів» або «340 об'єктів», якщо показано все. */
const part = (shown: number, total: number, word: (n: number) => string, one: string, many: string): string =>
    shown === total ? word(total) : `${fmtInt(shown)} з ${ofTotal(total, one, many)}`;

export const TABLE_TEXT = {
    filter: "Фільтр за назвою…",
    count: (objShown: number, objTotal: number, linkShown: number, linkTotal: number): string =>
        `${part(objShown, objTotal, objects, "об'єкта", "об'єктів")} · ${part(linkShown, linkTotal, links, "зв'язку", "зв'язків")}`,
    colLevel: "Рівень",
    colObject: "Об'єкт",
    colOther: "Зв'язаний об'єкт",
    colLink: "Зв'язок",
    colDegree: "↑ ↓",
    colSize: "Розмір",
    colModified: "Змінено",
    cellModified: "змінено",
    deleted: "видалено",
    side: "бічне",
    sideTip: "Бічне джерело: дає дані об'єкту ланцюжка, але не пов'язане з фокусом",
    deletedLink: "зв'язку вже немає: видалено Source або Target",
    focus: "фокус",
    levelLabel: (lv: number): string => (lv === 0 ? "фокус" : (lv > 0 ? "+" : "−") + Math.abs(lv)),
    groupLabel: (lv: number, nObj: number, nLinks: number): string =>
        lv === 0 ? "Фокус" : `${lv < 0 ? "Джерела" : "Залежні"} · ${lv > 0 ? "+" : "−"}${Math.abs(lv)} · ${objects(nObj)} · ${links(nLinks)}`,
    dirOut: "→",
    dirIn: "←",
    dirOutTip: "дані йдуть від об'єкта рядка до цього об'єкта",
    dirInTip: "дані йдуть від цього об'єкта до об'єкта рядка",
    otherHint: "Подвійний клік — зробити цей об'єкт фокусом",
    kind: { write: "модифікація", read: "читання", dep: "залежність view", call: "виклик" } as Record<EdgeKind, string>,
    rowHint: "Клік — вибрати · Подвійний клік — зробити фокусом",
    matrixInfo: (p: number, o: number): string =>
        `Процедур: ${p} · таблиць і views: ${o}`,
    matrixLimited: (p: number, tp: number, o: number, to: number): string =>
        `Показано ${p} з ${tp} процедур і ${o} з ${to} таблиць і views, найбільш задіяні. `
        + "Зменшіть глибину або скористайтеся фільтром типів",
    matrixEmpty: "У ланцюжку фокуса немає процедур з операціями над таблицями чи views",
    matrixLegend: "Заливка: кольорова — модифікація, сіра — лише читання · S читання · I insert · U update · D delete · TR truncate · M модифікація без прапорців",
    corner: "Процедура ↓ · об'єкт →",
    cellReads: "читає",
    cellModifies: "модифікує",
};

const ROW_H = 28;

type Entry = { group: number; objects: number; links: number } | ImpactRow;

// =====================================================================
// Список впливу
// =====================================================================

function setNotice(e: HTMLElement, text: string): void {
    e.textContent = text;
    e.style.display = text ? "block" : "none";
}

export class ListView {
    readonly root: HTMLDivElement;
    private host: TableHost;
    private filterInput: HTMLInputElement;
    private countEl: HTMLSpanElement;
    private noticeEl: HTMLDivElement;
    private head: HTMLDivElement;
    private body: HTMLDivElement;
    private spacer: HTMLDivElement;
    private win: HTMLDivElement;
    private all: ImpactRow[] = [];
    private entries: Entry[] = [];
    private sortKey: ImpactSortKey = "level";
    private sortDir: 1 | -1 = 1;
    private frame = 0;

    constructor(host: TableHost) {
        this.host = host;
        this.root = el("div", "dl-list");
        const bar = el("div", "dl-tbar");
        this.filterInput = el("input");
        this.filterInput.type = "search";
        this.filterInput.placeholder = TABLE_TEXT.filter;
        this.filterInput.setAttribute("aria-label", TABLE_TEXT.filter);
        this.filterInput.addEventListener("input", () => this.refresh());
        this.countEl = el("span", "dl-tbar-info");
        bar.append(this.filterInput, this.countEl);
        this.noticeEl = el("div", "dl-tnotice");

        this.head = el("div", "dl-lrow dl-lhead");

        this.body = el("div", "dl-lbody");
        this.spacer = el("div", "dl-lspacer");
        this.win = el("div", "dl-lwin");
        this.body.append(this.spacer, this.win);
        this.body.addEventListener("scroll", () => {
            cancelAnimationFrame(this.frame);
            this.frame = requestAnimationFrame(() => this.renderWindow());
        });
        this.root.append(bar, this.noticeEl, this.head, this.body);
    }

    /** Плашка окремим рядком між панеллю фільтра й заголовками; порожній текст — сховати. */
    setNotice(text: string): void {
        setNotice(this.noticeEl, text);
    }

    /** Скільки всього об'єктів (без фокуса) і зв'язків у ланцюжку. */
    private totals = { objects: 0, links: 0 };

    setData(rows: ImpactRow[]): void {
        this.all = rows;
        this.totals = impactCounts(rows);
        this.buildHead();
        this.refresh();
    }

    /** Колонки «Рядків» і «Змінено» з'являються, лише якщо відповідні поля підключено. */
    private showSize = false;
    private showModified = false;

    private buildHead(): void {
        this.showModified = this.host.hasModified();
        this.showSize = this.host.hasSizes();
        if (!this.showSize && this.sortKey === "size") this.sortKey = "level";
        if (!this.showModified && this.sortKey === "modified") this.sortKey = "level";
        // «Зв'язаний об'єкт» трохи ширший: у ньому ще стрілка й рівень.
        const tpl = ["64px", "minmax(0, 1fr)", "minmax(0, 1.2fr)", "170px"];
        if (this.showSize) tpl.push("90px");
        if (this.showModified) tpl.push("150px");
        tpl.push("76px");
        this.root.style.setProperty("--dl-cols", tpl.join(" "));
        while (this.head.firstChild) this.head.removeChild(this.head.firstChild);
        const cols: [ImpactSortKey | null, string][] = [
            ["level", TABLE_TEXT.colLevel], ["name", TABLE_TEXT.colObject], ["other", TABLE_TEXT.colOther],
            ["link", TABLE_TEXT.colLink],
        ];
        if (this.showSize) cols.push(["size", TABLE_TEXT.colSize]);
        if (this.showModified) cols.push(["modified", TABLE_TEXT.colModified]);
        cols.push([null, TABLE_TEXT.colDegree]);
        cols.forEach(([key, label]) => {
            const c = el("div", "dl-lcell", label);
            if (key === "size") c.classList.add("dl-lnum");
            if (key) {
                c.classList.add("dl-sortable");
                c.setAttribute("data-key", key);
                c.addEventListener("click", () => {
                    if (this.sortKey === key) this.sortDir = this.sortDir === 1 ? -1 : 1;
                    // нові колонки чисел і дат — спершу найбільші / найсвіжіші
                    else { this.sortKey = key; this.sortDir = key === "size" || key === "modified" ? -1 : 1; }
                    this.refresh();
                });
            }
            this.head.appendChild(c);
        });
    }

    /** Повторно застосовує фільтр і сортування (наприклад, після зміни фільтра типів). */
    refresh(): void {
        const filtered = filterImpact(this.all, this.host.typeFilter(), this.filterInput.value, this.host.schemaFilter());
        const sorted = sortImpact(filtered, this.sortKey, this.sortDir);
        this.entries = [];
        if (this.sortKey === "level") {
            // Групи за рівнем об'єкта рядка: скільки в групі різних об'єктів і зв'язків.
            const groups = new Map<number, { ids: Set<string>; links: number }>();
            for (const r of sorted) {
                let gr = groups.get(r.level);
                if (!gr) { gr = { ids: new Set(), links: 0 }; groups.set(r.level, gr); }
                gr.ids.add(r.id);
                if (r.other !== null) gr.links++;
            }
            let prev: number | null = null;
            for (const r of sorted) {
                if (r.level !== prev) {
                    const gr = groups.get(r.level);
                    this.entries.push({ group: r.level, objects: gr.ids.size, links: gr.links });
                    prev = r.level;
                }
                this.entries.push(r);
            }
        } else {
            this.entries = sorted;
        }
        const total = this.totals;
        const shown = filtered.length === this.all.length ? total : impactCounts(filtered);
        this.countEl.textContent = TABLE_TEXT.count(shown.objects, total.objects, shown.links, total.links);
        this.head.querySelectorAll<HTMLElement>(".dl-sortable").forEach(c => {
            const on = c.getAttribute("data-key") === this.sortKey;
            c.classList.toggle("dl-sorted", on);
            c.setAttribute("data-dir", on ? (this.sortDir === 1 ? "▲" : "▼") : "");
        });
        this.spacer.style.height = this.entries.length * ROW_H + "px";
        this.renderWindow();
    }

    /** Віртуальне прокручування: малюємо лише видимі рядки (плюс запас). */
    /** Оновити виділення рядків після застосованого кліку. */
    updateSelection(): void {
        this.renderWindow();
    }

    renderWindow(): void {
        while (this.win.firstChild) this.win.removeChild(this.win.firstChild);
        const top = this.body.scrollTop;
        const h = this.body.clientHeight || 600;
        const first = Math.max(0, Math.floor(top / ROW_H) - 10);
        const last = Math.min(this.entries.length, Math.ceil((top + h) / ROW_H) + 10);
        for (let i = first; i < last; i++) {
            const prev = i > 0 ? this.entries[i - 1] : null;
            const e = this.entries[i];
            // Той самий об'єкт, що й у рядку вище: назву приглушуємо, щоб було видно, де починається наступний.
            const repeat = !!prev && !("group" in prev) && !("group" in e) && prev.id === e.id;
            const row = this.renderEntry(e, repeat);
            row.style.transform = `translateY(${i * ROW_H}px)`;
            this.win.appendChild(row);
        }
    }

    private renderEntry(e: Entry, repeat = false): HTMLDivElement {
        if ("group" in e) {
            const g = el("div", "dl-lrow dl-lgroup", TABLE_TEXT.groupLabel(e.group, e.objects, e.links));
            return g;
        }
        const r = e;
        const row = el("div", "dl-lrow");
        if (r.level === 0) row.classList.add("dl-lfocus");
        if (this.host.isSelected(r.id)) row.classList.add("dl-lselected");
        if (r.deleted) row.classList.add("dl-ldeleted");
        if (repeat) row.classList.add("dl-lrepeat");

        row.appendChild(el("div", "dl-lcell dl-lmuted", TABLE_TEXT.levelLabel(r.level)));

        const obj = el("div", "dl-lcell dl-lobj");
        obj.append(this.host.badge(r.type, "dl-type-badge dl-badge-sm"), el("span", "dl-ltext", r.id));
        if (r.deleted) obj.appendChild(el("span", "dl-del-pill", TABLE_TEXT.deleted));
        if (r.side) {
            const pill = el("span", "dl-side-pill", TABLE_TEXT.side);
            pill.title = TABLE_TEXT.sideTip;
            obj.appendChild(pill);
        }
        this.host.bindTip(obj, () => this.host.nodeTip(r.id));
        row.appendChild(obj);

        // Зв'язаний об'єкт: стрілка показує напрямок потоку даних між об'єктом рядка й ним.
        const other = el("div", "dl-lcell dl-lvia");
        if (r.other !== null) {
            const out = r.dir === "out";
            const arrow = el("span", "dl-ldir", out ? TABLE_TEXT.dirOut : TABLE_TEXT.dirIn);
            arrow.title = out ? TABLE_TEXT.dirOutTip : TABLE_TEXT.dirInTip;
            other.append(arrow, this.host.badge(r.otherType, "dl-type-badge dl-badge-sm"), el("span", "dl-ltext", r.other));
            if (r.otherLevel !== undefined) other.appendChild(el("span", "dl-lmuted dl-llevel", TABLE_TEXT.levelLabel(r.otherLevel)));
            this.host.bindTip(other, () => this.host.nodeTip(r.other));
            other.addEventListener("dblclick", ev => { ev.stopPropagation(); this.host.focus(r.other); });
        }
        row.appendChild(other);

        const link = el("div", "dl-lcell dl-llink");
        if (r.link) {
            const key = r.link.kind === "write" ? "modify" : r.link.kind;
            const k = el("span", "dl-lkind", TABLE_TEXT.kind[r.link.kind]);
            k.style.color = this.host.color(key);
            link.appendChild(k);
            if (r.link.deleted && !r.deleted) {
                link.classList.add("dl-llink-deleted");
                k.title = TABLE_TEXT.deletedLink;
            }
            const w = r.link.ops & WRITE_OPS;
            if (w || (r.link.kind === "write" && r.link.ops & OP.S)) {
                const pill = el("span", "dl-tip-ops", opsLabel(r.link.ops & ~OP.C));
                pill.style.borderColor = this.host.color("modify");
                pill.style.color = this.host.color("modify");
                link.appendChild(pill);
            }
        }
        row.appendChild(link);

        if (this.showSize) {
            const c = el("div", "dl-lcell dl-lnum", r.sizeMb !== undefined ? fmtSize(r.sizeMb) : "");
            if (r.sizeMb !== undefined) c.title = `${fmtInt(r.sizeMb)} МБ`;
            row.appendChild(c);
        }
        if (this.showModified) {
            const c = el("div", "dl-lcell dl-lmuted", r.modified !== undefined ? fmtDate(r.modified) : "");
            if (r.modified !== undefined) c.title = fmtAgo(r.modified);
            row.appendChild(c);
        }
        row.appendChild(el("div", "dl-lcell dl-lmuted dl-ldeg", `↑${r.directUp} ↓${r.directDown}`));

        row.title = TABLE_TEXT.rowHint;
        // Виділення оновлюється, коли клік застосовано (updateSelection), а не тут: клік чекає, чи не буде подвійного.
        row.addEventListener("click", ev => this.host.select(r.id, ev.ctrlKey || ev.metaKey));
        row.addEventListener("dblclick", () => this.host.focus(r.id));
        return row;
    }
}

// =====================================================================
// Матриця операцій
// =====================================================================

export class MatrixView {
    readonly root: HTMLDivElement;
    private host: TableHost;
    private info: HTMLSpanElement;
    private noticeEl: HTMLDivElement;
    private scroll: HTMLDivElement;
    private legend: HTMLDivElement;

    constructor(host: TableHost) {
        this.host = host;
        this.root = el("div", "dl-matrix");
        const bar = el("div", "dl-tbar");
        this.info = el("span", "dl-tbar-info");
        bar.appendChild(this.info);
        this.noticeEl = el("div", "dl-tnotice");
        this.scroll = el("div", "dl-mscroll");
        this.legend = el("div", "dl-mlegend", TABLE_TEXT.matrixLegend);
        this.root.append(bar, this.noticeEl, this.scroll, this.legend);
    }

    /** Плашка окремим рядком між панеллю й таблицею; порожній текст — сховати. */
    setNotice(text: string): void {
        setNotice(this.noticeEl, text);
    }

    setData(m: OpsMatrix): void {
        while (this.scroll.firstChild) this.scroll.removeChild(this.scroll.firstChild);
        const limited = m.procs.length < m.totalProcs || m.objects.length < m.totalObjects;
        this.info.textContent = !m.procs.length ? TABLE_TEXT.matrixEmpty
            : limited ? TABLE_TEXT.matrixLimited(m.procs.length, m.totalProcs, m.objects.length, m.totalObjects)
                : TABLE_TEXT.matrixInfo(m.procs.length, m.objects.length);
        this.info.classList.toggle("dl-warn", limited);
        if (!m.procs.length) return;

        const table = el("table", "dl-mtable");
        const thead = el("thead");
        const hr = el("tr");
        hr.appendChild(el("th", "dl-mcorner", TABLE_TEXT.corner));
        const colHeads: HTMLTableCellElement[] = [];
        m.objects.forEach((o, i) => {
            const th = el("th", "dl-mcol");
            // Підписи під кутом 45°: кожен наступний заголовок лежить нижче за попередній,
            // щоб навскісний підпис не перекривався фоном сусідньої колонки.
            th.style.zIndex = String(1000 - i);
            const lab = el("div", "dl-mcol-label");
            const dot = o.lastIndexOf(".");
            lab.append(this.host.badge(this.host.typeOf(o), "dl-type-badge dl-badge-sm"), el("span", "dl-mcol-name", shortName(o)));
            if (dot > 0) lab.appendChild(el("span", "dl-mcol-schema", o.slice(0, dot).replace(/[[\]]/g, "")));
            th.appendChild(lab);
            this.bindObject(th, o);
            colHeads.push(th);
            hr.appendChild(th);
        });
        // Місце праворуч для навскісних підписів останніх колонок.
        hr.appendChild(el("th", "dl-mpad"));
        thead.appendChild(hr);
        table.appendChild(thead);

        const tbody = el("tbody");
        m.procs.forEach(p => {
            const tr = el("tr");
            const th = el("th", "dl-mrow");
            th.append(this.host.badge("P", "dl-type-badge dl-badge-sm"), el("span", "dl-ltext", p));
            if (this.host.isSelected(p)) th.classList.add("dl-lselected");
            this.bindObject(th, p);
            tr.appendChild(th);
            m.objects.forEach((o, ci) => {
                const td = el("td", "dl-mcell");
                const bits = m.cells.get(cellKey(p, o));
                if (bits && this.host.edgeDeleted(p, o)) td.classList.add("dl-mdeleted");
                if (bits) {
                    // Легка заливка: модифікація — відтінок кольору модифікації, лише читання — світло-сірий.
                    const writes = (bits & ~OP.S) !== 0;
                    td.classList.add("dl-mfill", writes ? "dl-mwrite" : "dl-mread");
                    const pal = this.host.palette();
                    td.style.setProperty("--dl-cell-bg", writes ? tint(this.host.color("modify"), pal.writeTint) : pal.matrixReadBg);
                    cellLabel(bits).split("·").forEach((part, i) => {
                        if (i) td.appendChild(document.createTextNode("·"));
                        const s = el("span", undefined, part);
                        // У матриці S темніший, ніж колір читання на графі, щоб виділявся на заливці.
                        s.style.color = part === "S" ? this.host.palette().matrixReadText : this.host.color("modify");
                        td.appendChild(s);
                    });
                    this.host.bindTip(td, () => this.cellTip(p, o, bits));
                }
                td.addEventListener("mouseenter", () => { tr.classList.add("dl-mhover"); colHeads[ci].classList.add("dl-mhover"); });
                td.addEventListener("mouseleave", () => { tr.classList.remove("dl-mhover"); colHeads[ci].classList.remove("dl-mhover"); });
                tr.appendChild(td);
            });
            tbody.appendChild(tr);
        });
        table.appendChild(tbody);
        this.scroll.appendChild(table);
    }

    /** Оновити виділення заголовків після застосованого кліку. */
    updateSelection(): void {
        this.root.querySelectorAll<HTMLElement>("[data-id]").forEach(c =>
            c.classList.toggle("dl-lselected", this.host.isSelected(c.getAttribute("data-id"))));
    }

    private bindObject(cell: HTMLElement, id: string): void {
        this.host.bindTip(cell, () => this.host.nodeTip(id));
        cell.setAttribute("data-id", id);
        // Виділення оновлюється, коли клік застосовано (updateSelection), а не тут.
        cell.addEventListener("click", ev => this.host.select(id, ev.ctrlKey || ev.metaKey));
        cell.addEventListener("dblclick", () => this.host.focus(id));
    }

    private cellTip(p: string, o: string, bits: number): HTMLElement {
        const box = el("div");
        const line = (id: string): HTMLDivElement => {
            const it = el("div", "dl-tip-item");
            it.append(this.host.badge(this.host.typeOf(id), "dl-type-badge dl-badge-sm"), el("span", "dl-tip-itemname dl-strong", id));
            return it;
        };
        box.append(line(p));
        const parts: string[] = [];
        if (bits & OP.S) parts.push(TABLE_TEXT.cellReads);
        const w = bits & WRITE_OPS;
        if (w) parts.push(`${TABLE_TEXT.cellModifies}: ${opsText(w)}`);
        if (bits & UNKNOWN_WRITE) parts.push(TABLE_TEXT.cellModifies);
        box.appendChild(el("div", "dl-tip-arrow", parts.join(" · ")));
        box.append(line(o));
        const mod = this.host.edgeModified(p, o);
        if (mod !== undefined) box.appendChild(el("div", "dl-tip-muted", `${TABLE_TEXT.cellModified}: ${fmtDate(mod)} · ${fmtAgo(mod)}`));
        if (this.host.edgeDeleted(p, o)) box.appendChild(el("div", "dl-tip-deleted", TABLE_TEXT.deletedLink));
        return box;
    }
}

/** Прозорий відтінок кольору #RRGGBB для заливки клітинки. */
export function tint(hex: string, alpha: number): string {
    const m = /^#?([0-9a-f]{6})$/i.exec((hex || "").trim());
    if (!m) return `rgba(110, 86, 207, ${alpha})`;
    const n = parseInt(m[1], 16);
    return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

function shortName(id: string): string {
    const clean = id.replace(/[[\]]/g, "");
    const i = clean.lastIndexOf(".");
    return i > 0 ? clean.slice(i + 1) : clean;
}
