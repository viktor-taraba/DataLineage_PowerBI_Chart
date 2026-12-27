// @vitest-environment jsdom
/** renderer.ts + tableviews.ts: список і матриця — вибір, фокус, фільтр, сортування. */
import { afterEach, describe, expect, it } from "vitest";
import {
    button, click, dblclick, filterIds, idsTouching, listObjects, listRow, matrixCols, matrixRows, openReport, root,
    saved, searchInput, UI_TEXT, tap,
} from "./ui";

afterEach(() => { document.body.replaceChildren(); });

const openList = (focus = "etl.LoadSales"): ReturnType<typeof openReport> =>
    openReport({ focus, objects: { depth: { view: "list" } } });
const openMatrix = (focus = "etl.LoadSales"): ReturnType<typeof openReport> =>
    openReport({ focus, objects: { depth: { view: "matrix", upstream: 3, downstream: 3 } } });

const listFilter = (r: ReturnType<typeof openReport>): HTMLInputElement => root(r).querySelector(".dl-list .dl-tbar input") as HTMLInputElement;
const sortBy = (r: ReturnType<typeof openReport>, key: string): void => click(root(r).querySelector(`.dl-list .dl-sortable[data-key="${key}"]`)!);
const matrixHead = (r: ReturnType<typeof openReport>, sel: string, id: string): HTMLElement =>
    Array.from(root(r).querySelectorAll<HTMLElement>(sel)).find(th => th.textContent!.includes(id.slice(id.lastIndexOf(".") + 1)))!;

describe("список", () => {
    it("показує фокус і зв'язані об'єкти", () => {
        const r = openList();
        const objs = listObjects(r);
        expect(objs).toContain("etl.LoadSales");
        expect(objs).toContain("dw.FactSales");
        expect(objs).toContain("stg.Orders");
    });

    it("клік по рядку виділяє об'єкт і фільтрує інші візуали", () => {
        const r = openList();
        tap(listRow(r, "stg.Orders"));
        r.flush();
        expect(listRow(r, "stg.Orders").classList.contains("dl-lselected")).toBe(true);
        expect(filterIds(r)).toEqual(idsTouching(r, ["stg.Orders"]));
        tap(listRow(r, "dw.FactSales"), { ctrlKey: true });
        r.flush();
        expect(filterIds(r)).toEqual(idsTouching(r, ["stg.Orders", "dw.FactSales"]));
    });

    it("подвійний клік по рядку робить об'єкт фокусом", () => {
        const r = openList();
        dblclick(listRow(r, "dw.FactSales"));
        r.flush();
        expect(searchInput(r).value).toBe("dw.FactSales");
        expect(saved(r, "depth").focus).toBe("dw.FactSales");
    });

    it("фільтр за назвою звужує рядки", () => {
        const r = openList();
        const f = listFilter(r);
        f.value = "orders";
        f.dispatchEvent(new Event("input", { bubbles: true }));
        // Фільтр шукає і в колонці «Зв'язаний об'єкт»: рядок фокуса зі зв'язком на stg.Orders теж лишається.
        expect(listObjects(r)).toContain("stg.Orders");
        expect(listObjects(r)).not.toContain("dw.FactSales");
        f.value = "";
        f.dispatchEvent(new Event("input", { bubbles: true }));
        expect(listObjects(r).length).toBeGreaterThan(1);
    });

    it("сортування за назвою, повторний клік — у зворотному порядку", () => {
        const r = openList();
        sortBy(r, "name");
        const asc = listObjects(r);
        expect(asc).toEqual(asc.slice().sort((a, b) => a.localeCompare(b)));
        sortBy(r, "name");
        const desc = listObjects(r);
        expect(desc).toEqual(asc.slice().reverse());
    });

    it("за рівнем рядки згруповано", () => {
        const r = openList();
        expect(root(r).querySelectorAll(".dl-list .dl-lgroup").length).toBeGreaterThan(1);
        sortBy(r, "name");
        expect(root(r).querySelectorAll(".dl-list .dl-lgroup").length).toBe(0);
    });
});

describe("матриця", () => {
    it("рядки — процедури, колонки — таблиці й view", () => {
        const r = openMatrix();
        expect(matrixRows(r)).toEqual(expect.arrayContaining(["etl.LoadSales", "etl.LoadCustomer"]));
        expect(matrixCols(r)).toEqual(expect.arrayContaining(["dw.FactSales", "dw.DimCustomer"]));
    });

    it("клік по заголовку рядка виділяє процедуру й фільтрує", () => {
        const r = openMatrix();
        const th = matrixHead(r, ".dl-matrix th.dl-mrow", "etl.LoadCustomer");
        tap(th);
        r.flush();
        expect(th.classList.contains("dl-lselected")).toBe(true);
        expect(filterIds(r)).toEqual(idsTouching(r, ["etl.LoadCustomer"]));
    });

    it("клік по заголовку колонки виділяє таблицю", () => {
        const r = openMatrix();
        tap(matrixHead(r, ".dl-matrix th.dl-mcol", "dw.FactSales"));
        r.flush();
        expect(filterIds(r)).toEqual(idsTouching(r, ["dw.FactSales"]));
    });

    it("подвійний клік по заголовку робить об'єкт фокусом", () => {
        const r = openMatrix();
        dblclick(matrixHead(r, ".dl-matrix th.dl-mcol", "dw.FactSales"));
        expect(searchInput(r).value).toBe("dw.FactSales");
    });

    it("перемикання вигляду зберігає вибір фокуса", () => {
        const r = openMatrix();
        click(button(r, UI_TEXT.viewList));
        expect(searchInput(r).value).toBe("etl.LoadSales");
        expect(listObjects(r)).toContain("etl.LoadSales");
    });
});
