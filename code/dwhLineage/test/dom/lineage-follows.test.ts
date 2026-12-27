// @vitest-environment jsdom
/**
 * Етап 4.3: перевірка твердження README — поки ввімкнено «Вибрати ланцюжок», фільтр іде за фокусом
 * при пошуку, подвійному кліку, «Назад» і кліку по сірому «+N» на межі 10 рівнів.
 */
import { afterEach, describe, expect, it } from "vitest";
import { badge, button, chainRows, click, dblclick, filterIds, isOn, key, node, openReport, root, searchInput, typeSearch, UI_TEXT } from "./ui";

afterEach(() => { document.body.replaceChildren(); });

/** ІД зв'язків, обидва кінці яких — на графі. */
function chainIds(r: ReturnType<typeof openReport>): number[] {
    const shown = new Set(Array.from(root(r).querySelectorAll(".dl-node")).map(n => n.getAttribute("data-id")));
    return r.rows.filter(x => shown.has(x.source as string) && shown.has(x.target as string)).map(x => Number(x.linkId)).sort((a, b) => a - b);
}

function on(r: ReturnType<typeof openReport>): void {
    click(button(r, UI_TEXT.selectLineage));
    r.flush();
}

function expectFollows(r: ReturnType<typeof openReport>, before: (string | number)[] | null): void {
    r.flush();
    expect(isOn(button(r, UI_TEXT.selectLineage))).toBe(true);
    expect(filterIds(r)).toEqual(chainIds(r));
    expect(filterIds(r)).not.toEqual(before);
}

describe("«Вибрати ланцюжок» іде за фокусом", () => {
    it("пошук", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        on(r);
        const before = filterIds(r);
        typeSearch(r, "vSales");
        key(searchInput(r), "Enter");
        expectFollows(r, before);
    });

    it("подвійний клік", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        on(r);
        const before = filterIds(r);
        dblclick(node(r, "dw.DimCustomer"));
        expectFollows(r, before);
    });

    it("«Назад»", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        dblclick(node(r, "dw.DimCustomer"));
        r.flush();
        on(r);
        const before = filterIds(r);
        click(root(r).querySelector<HTMLButtonElement>(`button[title="${UI_TEXT.back}"]`)!);
        expectFollows(r, before);
    });

    it("клік по сірому «+N» на межі 10 рівнів", () => {
        const r = openReport({ rows: chainRows(14), focus: "c.v0", objects: { depth: { allLevels: true } } });
        on(r);
        const before = filterIds(r);
        click(badge(r, "c.v10", "down")!);
        expect(searchInput(r).value).toBe("c.v10");
        expectFollows(r, before);
    });
});
