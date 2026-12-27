// @vitest-environment jsdom
/** visual.ts: збереження у звіті й відновлення фокуса, глибини, вигляду, режимів і схем. */
import { afterEach, describe, expect, it } from "vitest";
import {
    button, chainRows, click, dblclick, depthGroup, isOn, listObjects, matrixRows, messageTitle, node, nodeIds,
    openReport, root, saved, searchInput, text, UI_TEXT, visible,
} from "./ui";

afterEach(() => { document.body.replaceChildren(); });

describe("збереження стану", () => {
    it("«Вниз +» зберігає глибину, і після повторного відкриття вона та сама", () => {
        const r = openReport({ rows: chainRows(6), focus: "c.v0" });
        expect(text(depthGroup(r, UI_TEXT.down).val)).toBe("2 / 6");
        click(depthGroup(r, UI_TEXT.down).plus);
        r.flush();
        expect(saved(r, "depth").downstream).toBe(3);
        expect(text(depthGroup(r, UI_TEXT.down).val)).toBe("3 / 6");
        r.reopen();
        r.flush();
        expect(text(depthGroup(r, UI_TEXT.down).val)).toBe("3 / 6");
        expect(nodeIds(r)).toContain("c.v3");
        expect(nodeIds(r)).not.toContain("c.v4");
    });

    it("подвійний клік зберігає новий фокус", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        dblclick(node(r, "dw.FactSales"));
        r.flush();
        expect(saved(r, "depth").focus).toBe("dw.FactSales");
        r.reopen();
        r.flush();
        expect(searchInput(r).value).toBe("dw.FactSales");
    });

    it("«Усі рівні» зберігається", () => {
        const r = openReport({ rows: chainRows(6), focus: "c.v0" });
        click(button(r, UI_TEXT.all));
        r.flush();
        expect(saved(r, "depth").allLevels).toBe(true);
        r.reopen();
        r.flush();
        expect(isOn(button(r, UI_TEXT.all))).toBe(true);
        expect(nodeIds(r)).toContain("c.v6");
    });

    it("вигляд «Список» і «Матриця» зберігаються", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        click(button(r, UI_TEXT.viewList));
        r.flush();
        expect(saved(r, "depth").view).toBe("list");
        r.reopen();
        r.flush();
        expect(isOn(button(r, UI_TEXT.viewList))).toBe(true);
        expect(listObjects(r).length).toBeGreaterThan(0);
        click(button(r, UI_TEXT.viewMatrix));
        r.flush();
        expect(saved(r, "depth").view).toBe("matrix");
        r.reopen();
        r.flush();
        expect(matrixRows(r)).toContain("etl.LoadSales");
    });

    it("«Тільки модифікації» і «+ джерела» зберігаються", () => {
        const r = openReport({ focus: "dw.FactSales" });
        click(button(r, UI_TEXT.modOnly));
        r.flush();
        click(button(r, UI_TEXT.modSources));
        r.flush();
        expect(saved(r, "operations")).toMatchObject({ modificationsOnly: true, modsWithSources: true });
        r.reopen();
        r.flush();
        expect(isOn(button(r, UI_TEXT.modOnly))).toBe(true);
        expect(isOn(button(r, UI_TEXT.modSources))).toBe(true);
    });

    it("обрані схеми зберігаються й відновлюються", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        const sbtn = root(r).querySelector<HTMLButtonElement>(".dl-schema > button")!;
        click(sbtn);
        const boxes = Array.from(root(r).querySelectorAll<HTMLInputElement>(".dl-schema-panel input[type=checkbox]"));
        const dw = boxes.find(b => text(b.closest(".dl-schema-row")!.querySelector(".dl-schema-name")) === "dw")!;
        dw.checked = true;
        dw.dispatchEvent(new Event("change", { bubbles: true }));
        r.flush();
        expect(saved(r, "depth").schemas).toBe("dw");
        r.reopen();
        r.flush();
        expect(text(root(r).querySelector(".dl-schema > button"))).toContain("dw");
    });

    it("«Назад» повертає попередній фокус і зберігає його", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        dblclick(node(r, "dw.FactSales"));
        r.flush();
        click(root(r).querySelector<HTMLButtonElement>("button[title='" + UI_TEXT.back + "']")!);
        r.flush();
        expect(saved(r, "depth").focus).toBe("etl.LoadSales");
    });
});

describe("панель форматування", () => {
    it("зміна фокуса в панелі форматування застосовується", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        r.format("depth", { focus: "rpt.vSales" });
        expect(searchInput(r).value).toBe("rpt.vSales");
    });

    it("глибина з панелі не перебиває кнопки ± при кожному update", () => {
        const r = openReport({ rows: chainRows(6), focus: "c.v0", objects: { depth: { downstream: 1 } } });
        expect(text(depthGroup(r, UI_TEXT.down).val)).toBe("1 / 6");
        click(depthGroup(r, UI_TEXT.down).plus);
        r.flush();
        r.resize(900, 600);
        expect(text(depthGroup(r, UI_TEXT.down).val)).toBe("2 / 6");
    });

    it("глибина понад межу з панелі обрізається до 10", () => {
        const r = openReport({ rows: chainRows(14), focus: "c.v0", objects: { depth: { downstream: 50 } } });
        expect(text(depthGroup(r, UI_TEXT.down).val)).toBe("10 / 14");
    });

    it("фокус, якого немає в даних, — повідомлення «не знайдено»", () => {
        const r = openReport({ focus: "nope.Nothing" });
        expect(messageTitle(r)).toBe(UI_TEXT.notFoundTitle("nope.Nothing"));
        expect(visible(root(r).querySelector(".dl-message"))).toBe(true);
    });
});
