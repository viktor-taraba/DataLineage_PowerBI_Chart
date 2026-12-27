// @vitest-environment jsdom
/**
 * visual.ts + renderer.ts: фільтр для інших візуалів.
 * Клік по вузлу, Ctrl+клік, зняття, «Вибрати ланцюжок», перемикання між ними, зняття ззовні,
 * повторне відкриття звіту, прихована кнопка, allowInteractions = false, контекстне меню.
 * Одиночний клік тут — один click без dblclick (саме так його бачить браузер).
 */
import { afterEach, describe, expect, it } from "vitest";
import {
    button, click, clickCanvas, filterIds, idsTouching, isOn, node, openReport, root, saved, UI_TEXT, visible, tap,
} from "./ui";

afterEach(() => { document.body.replaceChildren(); });

const sel = (r: ReturnType<typeof openReport>, id: string): boolean => node(r, id).classList.contains("dl-selected");

/** ІД зв'язків, обидва кінці яких — у видимому ланцюжку. */
function chainIds(r: ReturnType<typeof openReport>): number[] {
    const shown = new Set(Array.from(root(r).querySelectorAll(".dl-node")).map(n => (n.getAttribute("aria-label") || "").replace(/, [^,]+$/, "")));
    return r.rows.filter(x => shown.has(x.source as string) && shown.has(x.target as string)).map(x => Number(x.linkId)).sort((a, b) => a - b);
}

describe("клік по вузлу", () => {
    it("фільтрує зв'язки, де об'єкт — Source або Target, за колонкою «ІД зв'язку»", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        tap(node(r, "dw.FactSales"));
        r.flush();
        const f = r.lastFilter();
        expect(f.target).toEqual({ table: "lineage", column: "LinkId" });
        expect(f.operator).toBe("In");
        expect(filterIds(r)).toEqual(idsTouching(r, ["dw.FactSales"]));
        expect(sel(r, "dw.FactSales")).toBe(true);
        expect(saved(r, "depth").crossFilter).toBe('nodes:["dw.FactSales"]');
    });

    it("Ctrl+клік додає об'єкт, повторний Ctrl+клік прибирає", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        tap(node(r, "dw.FactSales"));
        tap(node(r, "stg.Orders"), { ctrlKey: true });
        r.flush();
        expect(filterIds(r)).toEqual(idsTouching(r, ["dw.FactSales", "stg.Orders"]));
        tap(node(r, "dw.FactSales"), { ctrlKey: true });
        r.flush();
        expect(filterIds(r)).toEqual(idsTouching(r, ["stg.Orders"]));
    });

    it("повторний клік по тому самому вузлу знімає вибір і фільтр", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        tap(node(r, "dw.FactSales"));
        r.flush();
        tap(node(r, "dw.FactSales"));
        r.flush();
        expect(r.lastFilter()).toBeNull();
        expect(filterIds(r)).toBeNull();
        expect(sel(r, "dw.FactSales")).toBe(false);
    });

    it("клік по порожньому місцю знімає вибір", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        tap(node(r, "dw.FactSales"));
        r.flush();
        clickCanvas(r);
        r.flush();
        expect(filterIds(r)).toBeNull();
    });

    it("клік по іншому вузлу замінює вибір", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        tap(node(r, "dw.FactSales"));
        tap(node(r, "stg.Orders"));
        r.flush();
        expect(filterIds(r)).toEqual(idsTouching(r, ["stg.Orders"]));
        expect(sel(r, "dw.FactSales")).toBe(false);
    });
});

describe("«Вибрати ланцюжок»", () => {
    it("передає ІД зв'язків усередині показаного ланцюжка й зберігає вид фільтра", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        click(button(r, UI_TEXT.selectLineage));
        r.flush();
        expect(isOn(button(r, UI_TEXT.selectLineage))).toBe(true);
        expect(filterIds(r)).toEqual(chainIds(r));
        expect(saved(r, "depth").crossFilter).toBe("chain");
    });

    it("фільтр іде за ланцюжком: зміна глибини його перераховує", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        click(button(r, UI_TEXT.selectLineage));
        r.flush();
        const before = filterIds(r);
        // Зміна глибини теж перераховує ланцюжок.
        click(Array.from(root(r).querySelectorAll<HTMLButtonElement>(".dl-depth button")).find(b => b.textContent === "+" && !b.disabled)!);
        r.flush();
        expect(isOn(button(r, UI_TEXT.selectLineage))).toBe(true);
        expect(filterIds(r)).toEqual(chainIds(r));
        expect(filterIds(r)).not.toEqual(before);
    });

    it("повторне натискання знімає фільтр", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        click(button(r, UI_TEXT.selectLineage));
        r.flush();
        click(button(r, UI_TEXT.selectLineage));
        r.flush();
        expect(isOn(button(r, UI_TEXT.selectLineage))).toBe(false);
        expect(filterIds(r)).toBeNull();
        expect(saved(r, "depth").crossFilter).toBe("");
    });

    it("одиночний клік по вузлу вимикає кнопку й фільтрує вузол", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        click(button(r, UI_TEXT.selectLineage));
        r.flush();
        tap(node(r, "dw.FactSales"));
        r.flush();
        expect(isOn(button(r, UI_TEXT.selectLineage))).toBe(false);
        expect(filterIds(r)).toEqual(idsTouching(r, ["dw.FactSales"]));
        expect(saved(r, "depth").crossFilter).toBe('nodes:["dw.FactSales"]');
    });

    it("після вибору вузлів кнопка знімає виділення й фільтрує ланцюжок", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        tap(node(r, "dw.FactSales"));
        r.flush();
        click(button(r, UI_TEXT.selectLineage));
        r.flush();
        expect(sel(r, "dw.FactSales")).toBe(false);
        expect(filterIds(r)).toEqual(chainIds(r));
    });
});

describe("фільтр ззовні й відновлення", () => {
    it("фільтр ланцюжка зняли в панелі фільтрів — кнопка вимикається", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        click(button(r, UI_TEXT.selectLineage));
        r.flush();
        r.clearFilterExternally();
        r.flush();
        expect(isOn(button(r, UI_TEXT.selectLineage))).toBe(false);
    });

    it("фільтр вузлів зняли ззовні — виділення знімається", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        tap(node(r, "dw.FactSales"));
        r.flush();
        r.clearFilterExternally();
        r.flush();
        expect(sel(r, "dw.FactSales")).toBe(false);
    });

    it("поки хост не повернув фільтр, його не вважають знятим", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        click(button(r, UI_TEXT.selectLineage));
        // Інший update (зміна розміру) приходить раніше за відповідь на applyJsonFilter.
        const pending = r.jsonFilters;
        r.jsonFilters = [];
        r.resize(1000, 650);
        r.jsonFilters = pending;
        r.flush();
        expect(isOn(button(r, UI_TEXT.selectLineage))).toBe(true);
    });

    it("повторне відкриття звіту з фільтром ланцюжка вмикає кнопку", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        click(button(r, UI_TEXT.selectLineage));
        r.flush();
        const ids = filterIds(r);
        r.clearLog();
        r.reopen();
        r.flush();
        expect(isOn(button(r, UI_TEXT.selectLineage))).toBe(true);
        expect(filterIds(r)).toEqual(ids);
    });

    it("повторне відкриття з фільтром вузлів відновлює виділення", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        tap(node(r, "dw.FactSales"));
        r.flush();
        r.reopen();
        r.flush();
        expect(sel(r, "dw.FactSales")).toBe(true);
        expect(isOn(button(r, UI_TEXT.selectLineage))).toBe(false);
    });

    it("закладка без фільтра знімає фільтр і кнопку", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        r.saveBookmark("clean");
        click(button(r, UI_TEXT.selectLineage));
        r.flush();
        r.applyBookmark("clean");
        r.flush();
        expect(isOn(button(r, UI_TEXT.selectLineage))).toBe(false);
        expect(filterIds(r)).toBeNull();
    });

    it("закладка з фільтром ланцюжка вмикає кнопку", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        click(button(r, UI_TEXT.selectLineage));
        r.flush();
        r.saveBookmark("chain");
        click(button(r, UI_TEXT.selectLineage));
        r.flush();
        r.applyBookmark("chain");
        r.flush();
        expect(isOn(button(r, UI_TEXT.selectLineage))).toBe(true);
    });
});

describe("прихована кнопка й режими без взаємодії", () => {
    it("кнопку сховано в панелі — її не видно, фільтр ланцюжка знімається", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        click(button(r, UI_TEXT.selectLineage));
        r.flush();
        r.format("layout", { showSelectLineage: false });
        r.flush();
        expect(visible(button(r, UI_TEXT.selectLineage))).toBe(false);
        expect(filterIds(r)).toBeNull();
    });

    it("кнопку сховано — фільтр вузлів лишається", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        tap(node(r, "dw.FactSales"));
        r.flush();
        r.format("layout", { showSelectLineage: false });
        r.flush();
        expect(filterIds(r)).toEqual(idsTouching(r, ["dw.FactSales"]));
    });

    it("allowInteractions = false: клік і кнопка не передають фільтр", () => {
        const r = openReport({ focus: "etl.LoadSales", allowInteractions: false });
        tap(node(r, "dw.FactSales"));
        click(button(r, UI_TEXT.selectLineage));
        r.flush();
        expect(r.calls("applyJsonFilter")).toEqual([]);
    });

    it("контекстне меню передається хосту з координатами", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        node(r, "dw.FactSales").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 40, clientY: 50 }));
        const c = r.calls("showContextMenu");
        expect(c.length).toBe(1);
        expect(c[0].args[1]).toEqual({ x: 40, y: 50 });
    });
});
