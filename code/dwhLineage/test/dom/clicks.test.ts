// @vitest-environment jsdom
/**
 * Клік і подвійний клік (етап 2.1): одиночний клік чекає CLICK_DELAY_MS, подвійний лише змінює фокус.
 * Правило одне для графа, списку й матриці. Рахуємо виклики onSelect / onSelectLineage (рендер без Power BI)
 * і applyJsonFilter (візуал з імітацією хоста: кожен виклик onSelect чи onSelectLineage — один applyJsonFilter).
 */
import { afterEach, describe, expect, it } from "vitest";
import type { FakeReport } from "../fake-host";
import {
    button, click, clickCanvas, CLICK_DELAY_MS, dblclick, filterIds, idsTouching, isOn, key, listRow, node, openReport,
    root, saved, searchInput, SMALL, tap, typeSearch, UI_TEXT, wait,
} from "./ui";
import { openRenderer, RendererProbe } from "./renderer-harness";

afterEach(() => { document.body.replaceChildren(); });

type View = "graph" | "list" | "matrix";
const VIEWS: View[] = ["graph", "list", "matrix"];

/** Елемент об'єкта у вигляді: вузол графа, рядок списку або заголовок колонки матриці. */
function target(r: { element: HTMLElement | null }, view: View, id: string): Element {
    const R = r as unknown as FakeReport;
    if (view === "graph") return node(R, id);
    if (view === "list") return listRow(R, id);
    const short = id.slice(id.indexOf(".") + 1);
    const th = Array.from(root(R).querySelectorAll(".dl-matrix th.dl-mcol, .dl-matrix th.dl-mrow"))
        .find(x => (x.querySelector(".dl-mcol-name, .dl-ltext") || x).textContent === short || (x.querySelector(".dl-ltext") || {}).textContent === id);
    if (!th) throw new Error("Немає заголовка " + id);
    return th;
}

const selectedIds = (r: { element: HTMLElement | null }, view: View): string[] => {
    const R = r as unknown as FakeReport;
    if (view === "graph") return Array.from(root(R).querySelectorAll(".dl-node.dl-selected")).map(n => n.getAttribute("data-id")!);
    if (view === "list") return Array.from(root(R).querySelectorAll(".dl-list .dl-lrow.dl-lselected .dl-lobj .dl-ltext")).map(x => x.textContent!);
    return Array.from(root(R).querySelectorAll(".dl-matrix [data-id].dl-lselected")).map(x => x.getAttribute("data-id")!);
};

const openIn = (view: View, focus = "etl.LoadSales"): FakeReport =>
    openReport({ focus, objects: { depth: { view, upstream: 3, downstream: 3 } } });
const probeIn = (view: View, focus = "etl.LoadSales"): RendererProbe =>
    openRenderer(SMALL, { focus, view, up: 3, down: 3 });
const P = (p: RendererProbe): { element: HTMLElement } => ({ element: p.root });

describe("одиночний клік", () => {
    for (const view of VIEWS) {
        it(`${view}: застосовується через ${CLICK_DELAY_MS} мс — один onSelect, один фільтр`, () => {
            const p = probeIn(view);
            click(target(P(p), view, "dw.FactSales"));
            wait(CLICK_DELAY_MS - 10);
            expect(p.select).toEqual([]);
            expect(selectedIds(P(p), view)).toEqual([]);
            wait(20);
            expect(p.select).toEqual([["dw.FactSales"]]);
            expect(selectedIds(P(p), view)).toEqual(["dw.FactSales"]);

            const r = openIn(view);
            r.clearLog();
            tap(target(r, view, "dw.FactSales"));
            r.flush();
            expect(r.calls("applyJsonFilter").length).toBe(1);
            expect(filterIds(r)).toEqual(idsTouching(r, ["dw.FactSales"]));
        });
    }

    it("повторний клік по тому самому вузлу після затримки знімає вибір, як і раніше", () => {
        const p = probeIn("graph");
        tap(node(P(p) as unknown as FakeReport, "dw.FactSales"));
        tap(node(P(p) as unknown as FakeReport, "dw.FactSales"));
        expect(p.select).toEqual([["dw.FactSales"], []]);
    });
});

describe("подвійний клік", () => {
    for (const view of VIEWS) {
        it(`${view}: з увімкненою кнопкою — фокус змінюється, кнопка лишається, фільтр перераховано один раз`, () => {
            const p = probeIn(view);
            click(button(P(p) as unknown as FakeReport, UI_TEXT.selectLineage));
            expect(p.lineage.length).toBe(1);
            dblclick(target(P(p), view, "dw.FactSales"));
            wait(1000);
            expect(p.select).toEqual([]);
            expect(p.lineage.length).toBe(2);
            expect(p.lineage[1]).toContain("dw.FactSales");
            expect(isOn(button(P(p) as unknown as FakeReport, UI_TEXT.selectLineage))).toBe(true);

            const r = openIn(view);
            click(button(r, UI_TEXT.selectLineage));
            r.flush();
            r.clearLog();
            dblclick(target(r, view, "dw.FactSales"));
            wait(1000);
            r.flush();
            expect(saved(r, "depth").focus).toBe("dw.FactSales");
            expect(isOn(button(r, UI_TEXT.selectLineage))).toBe(true);
            expect(r.calls("applyJsonFilter").length).toBe(1);
            expect(r.lastFilter()).not.toBeNull();
            expect(saved(r, "depth").crossFilter).toBe("chain");
        });

        it(`${view}: кнопку вимкнено, вузли вибрані — вибір і фільтр знімаються один раз`, () => {
            const p = probeIn(view);
            tap(target(P(p), view, "stg.Orders"));
            dblclick(target(P(p), view, "dw.FactSales"));
            wait(1000);
            expect(p.select).toEqual([["stg.Orders"], []]);
            expect(p.lineage).toEqual([]);
            expect(selectedIds(P(p), view)).toEqual([]);
        });

        it(`${view}: нічого не вибрано — фільтр не чіпаємо`, () => {
            const r = openIn(view);
            r.clearLog();
            dblclick(target(r, view, "dw.FactSales"));
            wait(1000);
            r.flush();
            expect(r.calls("applyJsonFilter")).toEqual([]);
            expect(saved(r, "depth").focus).toBe("dw.FactSales");
        });
    }

    it("по об'єкту у фокусі — нічого не змінює", () => {
        const p = probeIn("graph");
        tap(node(P(p) as unknown as FakeReport, "stg.Orders"));
        const states = p.states.length;
        dblclick(node(P(p) as unknown as FakeReport, "etl.LoadSales"));
        wait(1000);
        expect(p.select).toEqual([["stg.Orders"]]);
        expect(p.states.length).toBe(states);
        expect(selectedIds(P(p), "graph")).toEqual(["stg.Orders"]);
    });

    it("подвійний клік по «Зв'язаний об'єкт» у списку робить фокусом той об'єкт, без вибору рядка", () => {
        const p = probeIn("list");
        // Рядок rpt.vSales: зв'язаний об'єкт — одна з таблиць dw, не фокус.
        const row = listRow(P(p) as unknown as FakeReport, "rpt.vSales");
        const other = row.querySelector(".dl-lvia .dl-ltext")!.textContent!;
        expect(other.startsWith("dw.")).toBe(true);
        dblclick(row.querySelector(".dl-lvia")!);
        wait(1000);
        expect(p.select).toEqual([]);
        expect(p.states[p.states.length - 1].focus).toBe(other);
    });
});

describe("швидкі кліки", () => {
    for (const view of VIEWS) {
        it(`${view}: швидкі Ctrl+кліки нічого не гублять`, () => {
            const p = probeIn(view);
            click(target(P(p), view, "stg.Orders"));
            click(target(P(p), view, "dw.FactSales"), { ctrlKey: true });
            click(target(P(p), view, "dw.DimCustomer"), { ctrlKey: true });
            wait();
            expect(p.select).toEqual([
                ["stg.Orders"],
                ["stg.Orders", "dw.FactSales"],
                ["stg.Orders", "dw.FactSales", "dw.DimCustomer"],
            ]);
            expect(selectedIds(P(p), view).sort()).toEqual(["dw.DimCustomer", "dw.FactSales", "stg.Orders"]);
        });
    }

    it("звичайний клік по іншому об'єкту до кінця затримки замінює попередній", () => {
        const r = openIn("graph");
        r.clearLog();
        click(node(r, "stg.Orders"));
        click(node(r, "dw.FactSales"));
        wait();
        r.flush();
        expect(r.calls("applyJsonFilter").length).toBe(1);
        expect(filterIds(r)).toEqual(idsTouching(r, ["dw.FactSales"]));
    });
});

describe("що скасовує клік, що чекає", () => {
    it("кнопка «Вибрати ланцюжок»", () => {
        const p = probeIn("graph");
        click(node(P(p) as unknown as FakeReport, "stg.Orders"));
        click(button(P(p) as unknown as FakeReport, UI_TEXT.selectLineage));
        wait(1000);
        expect(p.select).toEqual([]);
        expect(isOn(button(P(p) as unknown as FakeReport, UI_TEXT.selectLineage))).toBe(true);
    });

    it("порожнє місце", () => {
        const p = probeIn("graph");
        click(node(P(p) as unknown as FakeReport, "stg.Orders"));
        clickCanvas(P(p) as unknown as FakeReport);
        wait(1000);
        expect(p.select).toEqual([]);
    });

    it("зміна фокуса (пошук)", () => {
        const p = probeIn("graph");
        click(node(P(p) as unknown as FakeReport, "stg.Orders"));
        typeSearch(P(p) as unknown as FakeReport, "vSales");
        key(searchInput(P(p) as unknown as FakeReport), "Enter");
        wait(1000);
        expect(p.select).toEqual([]);
    });

    it("зміна вигляду", () => {
        const p = probeIn("graph");
        click(node(P(p) as unknown as FakeReport, "stg.Orders"));
        click(button(P(p) as unknown as FakeReport, UI_TEXT.viewList));
        wait(1000);
        expect(p.select).toEqual([]);
    });

    it("нові дані", () => {
        const r = openIn("graph");
        r.clearLog();
        click(node(r, "stg.Orders"));
        r.setRows([...SMALL, { source: "stg.New", target: "etl.LoadSales", type: "TP", linkId: 500, s: 1 }]);
        wait(1000);
        r.flush();
        expect(r.calls("applyJsonFilter")).toEqual([]);
    });
});
