// @vitest-environment jsdom
/**
 * Відомі помилки 1.31. Кожен тест описує ПРАВИЛЬНУ поведінку й позначений it.fails:
 * поки помилка є, тест «очікувано падає». Після виправлення позначку треба зняти.
 * 1. Подвійний клік вимикав «Вибрати ланцюжок» — виправлено в 1.32, тести в clicks.test.ts.
 * 2. Фокус зник із даних і повернувся — візуал далі пише «не знайдено»; збережений фокус може стертися.
 * 3. Після оновлення даних зі зміненими ІД фільтр лишався зі старими — виправлено в 1.33 (етап 3.3), тести в data-change.test.ts.
 * 4. Після переходу між закладками діє новий фільтр, а виділення / кнопка лишаються старі.
 * Помилки 2 і 4 поки не виправлено.
 */
import { afterEach, describe, expect, it } from "vitest";
import {
    button, click, filterIds, idsTouching, isOn, messageTitle, node, nodeIds, openReport, root,
    saved, SMALL, UI_TEXT, tap,
} from "./ui";

afterEach(() => { document.body.replaceChildren(); });

const selected = (r: ReturnType<typeof openReport>): string[] =>
    Array.from(root(r).querySelectorAll(".dl-node.dl-selected")).map(n => (n.getAttribute("aria-label") || "").replace(/, [^,]+$/, ""));

describe("2. Фокус зник із даних і повернувся", () => {
    const withoutSales = SMALL.filter(x => x.source !== "etl.LoadSales" && x.target !== "etl.LoadSales");

    it("поки об'єкта немає — «не знайдено» (це правильно)", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        r.setRows(withoutSales);
        expect(messageTitle(r)).toBe(UI_TEXT.notFoundTitle("etl.LoadSales"));
    });

    it.fails("об'єкт повернувся в дані — граф знову будується навколо нього", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        r.setRows(withoutSales);
        r.setRows(SMALL);
        expect(messageTitle(r)).toBe("");
        expect(nodeIds(r)).toContain("etl.LoadSales");
    });

    it.fails("поки об'єкта немає, будь-яка дія не стирає збережений фокус", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        r.setRows(withoutSales);
        click(button(r, UI_TEXT.viewList));
        r.flush();
        expect(saved(r, "depth").focus).toBe("etl.LoadSales");
    });
});

describe("4. Перехід між закладками", () => {
    it.fails("закладка з іншим вибором вузлів — виділення як у закладці", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        tap(node(r, "dw.FactSales"));
        r.flush();
        r.saveBookmark("fact");
        tap(node(r, "stg.Orders"));
        r.flush();
        r.applyBookmark("fact");
        r.flush();
        expect(filterIds(r)).toEqual(idsTouching(r, ["dw.FactSales"]));
        expect(selected(r)).toEqual(["dw.FactSales"]);
    });

    it.fails("закладка з ланцюжком після вибору вузлів — кнопка ввімкнена, виділення немає", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        click(button(r, UI_TEXT.selectLineage));
        r.flush();
        r.saveBookmark("chain");
        tap(node(r, "dw.FactSales"));
        r.flush();
        r.applyBookmark("chain");
        r.flush();
        expect(isOn(button(r, UI_TEXT.selectLineage))).toBe(true);
        expect(selected(r)).toEqual([]);
    });
});
