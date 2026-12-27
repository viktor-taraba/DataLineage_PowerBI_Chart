// @vitest-environment jsdom
/**
 * Етап 3.4: пошук через SEARCH_DELAY_MS після останньої літери. Enter і стрілки до кінця паузи спершу шукають
 * поточний текст; порожнє поле, T / V / P і клік у поле — одразу; Escape, вибір і втрата фокуса скасовують
 * відкладений пошук; нові дані під час паузи — пошук уже в них.
 */
import { afterEach, describe, expect, it } from "vitest";
import {
    button, click, key, listObjects, openReport, root, rowsFrom, SEARCH_DELAY_MS, searchInput, searchItems, SMALL, typeSearch,
    UI_TEXT, wait,
} from "./ui";

afterEach(() => { document.body.replaceChildren(); });

const chip = (r: ReturnType<typeof openReport>, t: string): HTMLButtonElement =>
    Array.from(root(r).querySelectorAll<HTMLButtonElement>(".dl-type-filter button")).find(b => b.textContent === t)!;

describe("пауза пошуку", () => {
    it("пауза — 150 мс", () => {
        expect(SEARCH_DELAY_MS).toBe(150);
    });

    it("швидке введення: список з'являється один раз, через паузу після останньої літери, для повного тексту", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        typeSearch(r, "d", false);
        wait(100);
        typeSearch(r, "di", false);
        wait(100);
        typeSearch(r, "dim", false);
        expect(searchItems(r)).toEqual([]);
        wait(SEARCH_DELAY_MS - 10);
        expect(searchItems(r)).toEqual([]);
        wait(20);
        expect(searchItems(r)).toEqual(["dw.DimCustomer"]);
    });

    it("Enter до кінця паузи обирає об'єкт за поточним текстом, а не зі старого списку", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        typeSearch(r, "etl");
        expect(searchItems(r).length).toBe(3);
        typeSearch(r, "vSales", false);
        key(searchInput(r), "Enter");
        expect(searchInput(r).value).toBe("rpt.vSales");
    });

    it("стрілка до кінця паузи рухає вибір у новому списку", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        typeSearch(r, "etl");
        typeSearch(r, "dim", false);
        key(searchInput(r), "ArrowDown");
        expect(searchItems(r)).toEqual(["dw.DimCustomer"]);
        expect(root(r).querySelector(".dl-search-item.dl-active .dl-search-name")!.textContent).toBe("dw.DimCustomer");
    });

    it("Escape скасовує відкладений пошук: список не відкривається знову", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        typeSearch(r, "dim", false);
        key(searchInput(r), "Escape");
        wait(1000);
        expect(searchItems(r)).toEqual([]);
        expect(searchInput(r).value).toBe("etl.LoadSales");
    });

    it("втрата фокуса скасовує відкладений пошук", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        typeSearch(r, "dim", false);
        searchInput(r).blur();
        wait(1000);
        expect(searchItems(r)).toEqual([]);
    });

    it("вибір об'єкта кліком скасовує відкладений пошук", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        typeSearch(r, "orders");
        typeSearch(r, "orders ", false);
        click(root(r).querySelector(".dl-search-item")!);
        wait(1000);
        expect(searchItems(r)).toEqual([]);
        expect(searchInput(r).value).toBe("stg.Orders");
    });

    it("порожнє поле — одразу, без паузи", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        click(chip(r, "T"));
        typeSearch(r, "dim");
        typeSearch(r, "", false);
        // Порожнє поле з фільтром типів — перелік об'єктів обраних типів одразу.
        expect(searchItems(r).length).toBeGreaterThan(0);
        expect(searchItems(r)).not.toEqual(["dw.DimCustomer"]);
    });

    it("кнопки T / V / P — одразу", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        typeSearch(r, "s");
        const all = searchItems(r).length;
        click(chip(r, "T"));
        expect(searchItems(r).length).toBeLessThan(all);
    });

    it("клік у поле — одразу", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        click(chip(r, "T"));
        click(chip(r, "P"));
        searchInput(r).blur();
        wait(1000);
        expect(searchItems(r)).toEqual([]);
        searchInput(r).focus();
        expect(searchItems(r)).toEqual(["rpt.vSales"]);
    });

    it("нові дані під час паузи: шукає вже в них", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        typeSearch(r, "fresh", false);
        r.setRows([...SMALL, ...rowsFrom(["stg.FreshOne > etl.LoadSales : TP s"], 500)]);
        wait(SEARCH_DELAY_MS + 10);
        expect(searchItems(r)).toEqual(["stg.FreshOne"]);
    });

    it("фільтр у вигляді «Список» — без паузи, як і раніше", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        click(button(r, UI_TEXT.viewList));
        const f = root(r).querySelector<HTMLInputElement>(".dl-list .dl-tbar input")!;
        f.value = "orders";
        f.dispatchEvent(new Event("input", { bubbles: true }));
        expect(listObjects(r)).toContain("stg.Orders");
        expect(listObjects(r)).not.toContain("dw.FactSales");
    });
});
