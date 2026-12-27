// @vitest-environment jsdom
/** renderer.ts: панель інструментів і пошук (введення, стрілки, Enter, Escape, втрата фокуса). */
import { afterEach, describe, expect, it, vi } from "vitest";
import {
    button, chainRows, click, dblclick, depthGroup, isOn, key, listObjects, node, nodeIds, openReport, root, rowsFrom,
    saved, searchInput, searchItems, text, typeSearch, UI_TEXT, visible,
} from "./ui";

afterEach(() => { document.body.replaceChildren(); vi.useRealTimers(); });

const svgVisible = (r: ReturnType<typeof openReport>): boolean => visible(root(r).querySelector('svg[width="100%"]'));
const activeItem = (r: ReturnType<typeof openReport>): string => text(root(r).querySelector(".dl-search-item.dl-active .dl-search-name"));

describe("вигляд", () => {
    it("Граф / Список / Матриця перемикають, що видно", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        expect(svgVisible(r)).toBe(true);
        click(button(r, UI_TEXT.viewList));
        expect(svgVisible(r)).toBe(false);
        expect(visible(root(r).querySelector(".dl-list"))).toBe(true);
        expect(visible(button(r, UI_TEXT.fit))).toBe(false);
        click(button(r, UI_TEXT.viewMatrix));
        expect(visible(root(r).querySelector(".dl-matrix"))).toBe(true);
        expect(visible(root(r).querySelector(".dl-list"))).toBe(false);
        click(button(r, UI_TEXT.viewGraph));
        expect(svgVisible(r)).toBe(true);
        expect(visible(button(r, UI_TEXT.fit))).toBe(true);
    });

    it("повторний клік по активному вигляду нічого не зберігає", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        r.clearLog();
        click(button(r, UI_TEXT.viewGraph));
        expect(r.calls("persistProperties")).toEqual([]);
    });
});

describe("глибина", () => {
    it("± змінюють глибину, значення «показано / є», межі вимикають кнопки", () => {
        const r = openReport({ rows: chainRows(3), focus: "c.v0" });
        const d = depthGroup(r, UI_TEXT.down);
        expect(text(d.val)).toBe("2 / 3");
        click(d.plus);
        expect(text(depthGroup(r, UI_TEXT.down).val)).toBe("3 / 3");
        expect(depthGroup(r, UI_TEXT.down).plus.disabled).toBe(true);
        for (let i = 0; i < 3; i++) click(depthGroup(r, UI_TEXT.down).minus);
        expect(text(depthGroup(r, UI_TEXT.down).val)).toBe("0 / 3");
        expect(depthGroup(r, UI_TEXT.down).minus.disabled).toBe(true);
        expect(nodeIds(r)).toEqual(["c.v0"]);
        // Вгору нічого немає.
        expect(text(depthGroup(r, UI_TEXT.up).val)).toBe("0 / 0");
    });

    it("«Усі рівні» показує всі рівні й вимикає ±", () => {
        const r = openReport({ rows: chainRows(5), focus: "c.v0" });
        click(button(r, UI_TEXT.all));
        expect(isOn(button(r, UI_TEXT.all))).toBe(true);
        expect(nodeIds(r)).toContain("c.v5");
        expect(depthGroup(r, UI_TEXT.down).plus.disabled).toBe(true);
        click(button(r, UI_TEXT.all));
        expect(nodeIds(r)).not.toContain("c.v5");
    });

    it("± після «Усі рівні» вимикає «Усі рівні»", () => {
        const r = openReport({ rows: chainRows(5), focus: "c.v2", objects: { depth: { downstream: 1, upstream: 1 } } });
        click(button(r, UI_TEXT.all));
        click(button(r, UI_TEXT.all));
        click(depthGroup(r, UI_TEXT.up).plus);
        expect(isOn(button(r, UI_TEXT.all))).toBe(false);
        expect(text(depthGroup(r, UI_TEXT.up).val)).toBe("2 / 2");
    });

    it("без фокуса кнопки глибини вимкнені, значення «–»", () => {
        const r = openReport({});
        expect(depthGroup(r, UI_TEXT.down).plus.disabled).toBe(true);
        expect(text(depthGroup(r, UI_TEXT.down).val)).toBe("–");
        expect(button(r, UI_TEXT.selectLineage).disabled).toBe(true);
        expect(button(r, UI_TEXT.all).disabled).toBe(true);
    });
});

describe("режими й кнопки", () => {
    it("«+ джерела» видно лише в режимі «Тільки модифікації»", () => {
        const r = openReport({ focus: "dw.FactSales" });
        expect(visible(button(r, UI_TEXT.modSources))).toBe(false);
        click(button(r, UI_TEXT.modOnly));
        expect(isOn(button(r, UI_TEXT.modOnly))).toBe(true);
        expect(visible(button(r, UI_TEXT.modSources))).toBe(true);
        click(button(r, UI_TEXT.modOnly));
        expect(visible(button(r, UI_TEXT.modSources))).toBe(false);
    });

    it("«Тільки модифікації» ховає читання й view", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        expect(nodeIds(r)).toContain("stg.Orders");
        click(button(r, UI_TEXT.modOnly));
        expect(nodeIds(r)).not.toContain("rpt.vSales");
    });

    it("«Видалені» є лише за видалених об'єктів у даних", () => {
        const plain = openReport({ focus: "etl.LoadSales", roles: undefined });
        expect(visible(button(plain, UI_TEXT.deletedBtn))).toBe(false);
        document.body.replaceChildren();
        const rows = rowsFrom(["a.Old > a.P : TP s", "a.New > a.P : TP s"]);
        rows[0].srcDel = 1;
        const r = openReport({
            rows, focus: "a.P",
            roles: ["source", "target", "lineageType", "linkId", "flagSelect", "sourceDeleted", "targetDeleted"],
        });
        expect(visible(button(r, UI_TEXT.deletedBtn))).toBe(true);
        expect(nodeIds(r)).not.toContain("a.Old");
        click(button(r, UI_TEXT.deletedBtn));
        expect(nodeIds(r)).toContain("a.Old");
        r.flush();
        expect(saved(r, "operations").showDeleted).toBe(true);
    });

    it("«Назад» доступна після зміни фокуса", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        const back = root(r).querySelector<HTMLButtonElement>(`button[title="${UI_TEXT.back}"]`)!;
        expect(back.disabled).toBe(true);
        dblclick(node(r, "dw.FactSales"));
        expect(back.disabled).toBe(false);
        click(back);
        expect(searchInput(r).value).toBe("etl.LoadSales");
        expect(back.disabled).toBe(true);
    });

    it("лічильник ↑ / ↓ показує кількість об'єктів ланцюжка", () => {
        const r = openReport({ rows: chainRows(3), focus: "c.v1" });
        expect(text(root(r).querySelector(".dl-stats"))).toBe("↑ 1 · ↓ 2");
    });
});

describe("пошук", () => {
    it("введення показує знайдені об'єкти", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        typeSearch(r, "dim");
        expect(searchItems(r)).toEqual(["dw.DimCustomer"]);
        typeSearch(r, "zzz");
        expect(searchItems(r)).toEqual([]);
        expect(root(r).querySelector(".dl-search-head")!.textContent).toBe(UI_TEXT.notFound);
    });

    it("стрілки рухають вибір по колу, Enter обирає позначений", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        typeSearch(r, "etl");
        const items = searchItems(r);
        expect(items.length).toBe(3);
        key(searchInput(r), "ArrowDown");
        expect(activeItem(r)).toBe(items[0]);
        key(searchInput(r), "ArrowDown");
        expect(activeItem(r)).toBe(items[1]);
        key(searchInput(r), "ArrowUp");
        key(searchInput(r), "ArrowUp");
        expect(activeItem(r)).toBe(items[2]);
        key(searchInput(r), "Enter");
        expect(searchInput(r).value).toBe(items[2]);
        expect(searchItems(r)).toEqual([]);
        r.flush();
        expect(saved(r, "depth").focus).toBe(items[2]);
    });

    it("Enter без стрілок обирає перший", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        typeSearch(r, "vSales");
        key(searchInput(r), "Enter");
        expect(searchInput(r).value).toBe("rpt.vSales");
        expect(nodeIds(r)).toContain("rpt.vSales");
    });

    it("клік по знайденому обирає його", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        typeSearch(r, "orders");
        click(root(r).querySelector(".dl-search-item")!);
        expect(searchInput(r).value).toBe("stg.Orders");
    });

    it("Escape повертає назву фокуса й прибирає фокус із поля; список ховається з втратою фокуса", () => {
        vi.useFakeTimers();
        const r = openReport({ focus: "etl.LoadSales" });
        typeSearch(r, "dim");
        key(searchInput(r), "Escape");
        expect(document.activeElement).not.toBe(searchInput(r));
        vi.advanceTimersByTime(160);
        expect(searchItems(r)).toEqual([]);
        expect(searchInput(r).value).toBe("etl.LoadSales");
    });

    it("втрата фокуса через 150 мс ховає список і повертає назву фокуса", () => {
        vi.useFakeTimers();
        const r = openReport({ focus: "etl.LoadSales" });
        typeSearch(r, "dim");
        searchInput(r).blur();
        expect(searchItems(r)).toEqual(["dw.DimCustomer"]);
        vi.advanceTimersByTime(160);
        expect(searchItems(r)).toEqual([]);
        expect(searchInput(r).value).toBe("etl.LoadSales");
    });

    it("вибір у пошуку при ввімкненому «Вибрати ланцюжок» переводить фільтр на новий ланцюжок", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        click(button(r, UI_TEXT.selectLineage));
        r.flush();
        const before = r.filterValues();
        typeSearch(r, "vSales");
        key(searchInput(r), "Enter");
        r.flush();
        expect(isOn(button(r, UI_TEXT.selectLineage))).toBe(true);
        expect(r.filterValues()).not.toEqual(before);
    });

    it("фільтр типів T / V / P: без тексту список показує об'єкти обраних типів", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        const chip = (t: string): HTMLButtonElement => Array.from(root(r).querySelectorAll<HTMLButtonElement>(".dl-type-filter button")).find(b => b.textContent === t)!;
        click(chip("T"));
        click(chip("P"));
        expect(isOn(chip("T"))).toBe(false);
        expect(searchItems(r)).toEqual(["rpt.vSales"]);
        // Останній увімкнений тип вимкнути не можна.
        click(chip("V"));
        expect(isOn(chip("V"))).toBe(true);
    });

    it("порожній граф вимикає поле пошуку", () => {
        const r = openReport({ rows: [] });
        expect(searchInput(r).disabled).toBe(true);
    });

    it("фільтр «Список» — окреме поле, пошук його не чіпає", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        click(button(r, UI_TEXT.viewList));
        const all = listObjects(r).length;
        typeSearch(r, "dim");
        expect(listObjects(r).length).toBe(all);
    });
});
