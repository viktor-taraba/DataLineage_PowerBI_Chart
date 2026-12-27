/**
 * Помічники jsdom-тестів: відкрити візуал у FakeReport і діяти так, як діє користувач
 * (клік по кнопці за текстом, клік і подвійний клік по вузлу, введення в пошук), та читати,
 * що він бачить (повідомлення, плашку, рядки списку, заголовки матриці).
 */
import "../dom-stubs";
import { afterEach, beforeEach, vi } from "vitest";
import { CLICK_DELAY_MS, SEARCH_DELAY_MS } from "../../src/delay";
import { Visual } from "../../src/visual";
import { UI_TEXT } from "../../src/renderer";
import { FakeReport, FakeRow, ReportOptions, rowsFrom, Objects } from "../fake-host";

export { UI_TEXT, rowsFrom, CLICK_DELAY_MS, SEARCH_DELAY_MS };

// Одиночний клік по об'єкту застосовується через CLICK_DELAY_MS, тож у всіх jsdom-тестах час підроблений:
// тест сам вирішує, коли минає затримка (tap / wait).
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

/** Пропустити час (типово — більше за затримку одиночного кліку). */
export function wait(ms = CLICK_DELAY_MS + 10): void {
    vi.advanceTimersByTime(ms);
}

/** Невеликий вигаданий DWH: два шари ETL, view, виклик процедури. */
export const SMALL = rowsFrom([
    "stg.Customers > etl.LoadCustomer : TP s",
    "dw.DimCustomer > etl.LoadCustomer : TP i u",
    "stg.Orders > etl.LoadSales : TP s",
    "dw.DimCustomer > etl.LoadSales : TP s",
    "dw.FactSales > etl.LoadSales : TP i",
    "dw.FactSales > rpt.vSales : TV",
    "dw.DimCustomer > rpt.vSales : TV",
    "etl.LoadSales > etl.Master : PP c",
    "etl.LoadCustomer > etl.Master : PP c",
]);

/** Ланцюжок a0 → a1 → … → aN (таблиці через view): рівно N рівнів вниз від a0. */
export function chainRows(n: number, prefix = "c"): FakeRow[] {
    const lines: string[] = [];
    for (let i = 0; i < n; i++) lines.push(`${prefix}.v${i} > ${prefix}.v${i + 1} : VV`);
    return rowsFrom(lines);
}

/** Відкрити звіт із візуалом і доставити всі відповіді хоста. */
export function openReport(opt: Partial<ReportOptions> & { focus?: string; objects?: Objects } = {}): FakeReport {
    const objects: Objects = JSON.parse(JSON.stringify(opt.objects || {}));
    if (opt.focus) objects.depth = { ...(objects.depth || {}), focus: opt.focus };
    const r = new FakeReport({ rows: SMALL, ...opt, objects });
    r.open(Visual);
    r.flush();
    return r;
}

export function root(r: FakeReport): HTMLElement {
    return r.element as HTMLElement;
}

/** Кнопка панелі за видимим текстом (точний збіг). */
export function button(r: FakeReport, text: string): HTMLButtonElement {
    const all = Array.from(root(r).querySelectorAll<HTMLButtonElement>("button"));
    const b = all.find(x => (x.textContent || "").trim() === text);
    if (!b) throw new Error(`Немає кнопки «${text}». Є: ${all.map(x => x.textContent).join(" | ")}`);
    return b;
}

export function isOn(b: HTMLElement): boolean {
    return b.classList.contains("dl-on");
}

export function visible(e: HTMLElement | null): boolean {
    if (!e) return false;
    for (let x: HTMLElement | null = e; x; x = x.parentElement) if (x.style.display === "none") return false;
    return true;
}

/** Кнопки «Вгору» / «Вниз»: [−, значення, +]. */
export function depthGroup(r: FakeReport, label: string): { minus: HTMLButtonElement; val: HTMLElement; plus: HTMLButtonElement } {
    const grp = Array.from(root(r).querySelectorAll<HTMLElement>(".dl-depth"))
        .find(g => (g.querySelector(".dl-label") || {}).textContent === label);
    if (!grp) throw new Error("Немає групи " + label);
    const [minus, plus] = Array.from(grp.querySelectorAll<HTMLButtonElement>("button"));
    return { minus, val: grp.querySelector(".dl-depth-val") as HTMLElement, plus };
}

/** Назви вузлів на графі в порядку DOM. */
export function nodeIds(r: FakeReport): string[] {
    return Array.from(root(r).querySelectorAll(".dl-node"))
        .map(n => (n.getAttribute("aria-label") || "").replace(/, [^,]+$/, ""));
}

export function node(r: FakeReport, id: string): SVGGElement {
    const n = Array.from(root(r).querySelectorAll<SVGGElement>(".dl-node"))
        .find(x => (x.getAttribute("aria-label") || "").startsWith(id + ", "));
    if (!n) throw new Error(`Немає вузла ${id}. Є: ${nodeIds(r).join(", ")}`);
    return n;
}

export function click(e: Element, init: MouseEventInit = {}): void {
    e.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, ...init }));
}

/** Одиночний клік по об'єкту (вузол, рядок, заголовок) і очікування, доки його застосують. */
export function tap(e: Element, init: MouseEventInit = {}): void {
    click(e, init);
    wait();
}

/** Подвійний клік так, як його надсилає браузер: два click (detail 1 і 2), потім dblclick. */
export function dblclick(e: Element, init: MouseEventInit = {}): void {
    click(e, { ...init, detail: 1 });
    click(e, { ...init, detail: 2 });
    e.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true, detail: 2, ...init }));
}

/** Клік по порожньому місцю полотна (pointerdown + pointerup без руху). */
export function clickCanvas(r: FakeReport): void {
    const s = root(r).querySelector('svg[width="100%"]') as SVGSVGElement;
    const opt = { bubbles: true, clientX: 5, clientY: 5, pointerId: 1 };
    s.dispatchEvent(new (window.PointerEvent || MouseEvent)("pointerdown", opt));
    s.dispatchEvent(new (window.PointerEvent || MouseEvent)("pointerup", opt));
}

/** Бейдж «+N» / «−» біля вузла: dir up | down | side. */
export function badge(r: FakeReport, id: string, dir: "up" | "down" | "side"): SVGGElement | null {
    const n = node(r, id);
    const tr = n.getAttribute("transform") || "";
    const m = /translate\(([-\d.]+),([-\d.]+)\)/.exec(tr);
    if (!m) return null;
    const x = +m[1], y = +m[2];
    const w = +((n.querySelector("rect") as SVGRectElement).getAttribute("width") || 0);
    const h = +((n.querySelector("rect") as SVGRectElement).getAttribute("height") || 0);
    const want = dir === "up" ? [x - 14, y + h / 2] : dir === "down" ? [x + w + 14, y + h / 2] : [x - 14, y + 9];
    const cand = Array.from(root(r).querySelectorAll<SVGGElement>(`.dl-beyond[data-dir="${dir}"]`));
    return cand.find(b => {
        const bm = /translate\(([-\d.]+),([-\d.]+)\)/.exec(b.getAttribute("transform") || "");
        return !!bm && Math.abs(+bm[1] - want[0]) < 0.5 && Math.abs(+bm[2] - want[1]) < 0.5;
    }) || null;
}

export function text(e: Element | null): string {
    return e ? (e.textContent || "").trim() : "";
}

/** Заголовок повідомлення посередині (порожньо — повідомлення немає). */
export function messageTitle(r: FakeReport): string {
    const m = root(r).querySelector<HTMLElement>(".dl-message");
    return visible(m) ? text(m!.querySelector(".dl-message-title")) : "";
}

/** Плашка над графом (межа рівнів, запобіжник, режим модифікацій). */
export function notice(r: FakeReport): string {
    // На графі — плашка над полотном, у списку й матриці — окремий рядок над заголовками.
    for (const n of Array.from(root(r).querySelectorAll<HTMLElement>(".dl-notice, .dl-tnotice"))) {
        if (visible(n)) return text(n);
    }
    return "";
}

export function searchInput(r: FakeReport): HTMLInputElement {
    return root(r).querySelector(".dl-search input") as HTMLInputElement;
}

/**
 * Ввести текст у пошук (подія input). settle — дочекатися паузи пошуку (SEARCH_DELAY_MS), як користувач,
 * що перестав друкувати; false — одразу після літери (для перевірок поведінки до кінця паузи).
 */
export function typeSearch(r: FakeReport, value: string, settle = true): void {
    const i = searchInput(r);
    if (document.activeElement !== i) i.focus();
    i.value = value;
    i.dispatchEvent(new Event("input", { bubbles: true }));
    if (settle) wait(SEARCH_DELAY_MS + 10);
}

export function key(e: Element, k: string, init: KeyboardEventInit = {}): void {
    e.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...init }));
}

export function searchItems(r: FakeReport): string[] {
    const list = root(r).querySelector<HTMLElement>(".dl-search-list");
    if (!visible(list)) return [];
    return Array.from(list!.querySelectorAll(".dl-search-name")).map(text);
}

/** Об'єкти рядків списку (колонка «Об'єкт»), групи не враховуються. */
export function listObjects(r: FakeReport): string[] {
    return Array.from(root(r).querySelectorAll(".dl-list .dl-lbody .dl-lrow:not(.dl-lgroup) .dl-lobj .dl-ltext")).map(text);
}

export function listRow(r: FakeReport, id: string): HTMLElement {
    const row = Array.from(root(r).querySelectorAll<HTMLElement>(".dl-list .dl-lbody .dl-lrow:not(.dl-lgroup)"))
        .find(x => text(x.querySelector(".dl-lobj .dl-ltext")) === id);
    if (!row) throw new Error(`Немає рядка ${id}. Є: ${listObjects(r).join(", ")}`);
    return row;
}

export function matrixRows(r: FakeReport): string[] {
    return Array.from(root(r).querySelectorAll(".dl-matrix th.dl-mrow .dl-ltext")).map(text);
}

export function matrixCols(r: FakeReport): string[] {
    return Array.from(root(r).querySelectorAll(".dl-matrix th.dl-mcol")).map(th => {
        const sch = text(th.querySelector(".dl-mcol-schema"));
        return (sch ? sch + "." : "") + text(th.querySelector(".dl-mcol-name"));
    });
}

export function zoomLabel(r: FakeReport): string {
    return text(root(r).querySelector(".dl-zoom-val"));
}

/** Значення останнього фільтра візуалу (відсортовані) або null, якщо фільтр знято. */
export function filterIds(r: FakeReport): (string | number)[] | null {
    const v = r.filterValues();
    return v ? v.slice().sort((a, b) => Number(a) - Number(b)) : null;
}

/** ІД зв'язків, у яких Source або Target — один з об'єктів (як фільтр кліку по вузлах). */
export function idsTouching(r: FakeReport, ids: string[]): number[] {
    const s = new Set(ids);
    return r.rows.filter(x => s.has(x.source as string) || s.has(x.target as string)).map(x => Number(x.linkId)).sort((a, b) => a - b);
}

/** Збережені властивості depth / operations / colors. */
export function saved(r: FakeReport, obj: string): Record<string, unknown> {
    return r.objects[obj] || {};
}
