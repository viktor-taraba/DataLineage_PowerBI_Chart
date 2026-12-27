// @vitest-environment jsdom
/** renderer.ts: вузли — клік, подвійний клік, Ctrl+клік, «+N», «−», бічне «+N», «+N ще», порожнє місце. */
import { afterEach, describe, expect, it } from "vitest";
import { FakeRow } from "../fake-host";
import {
    badge, button, chainRows, click, clickCanvas, dblclick, node, nodeIds, openReport, root, rowsFrom, saved,
    searchInput, text, UI_TEXT, tap,
} from "./ui";

afterEach(() => { document.body.replaceChildren(); });

const selected = (r: ReturnType<typeof openReport>): string[] =>
    Array.from(root(r).querySelectorAll(".dl-node.dl-selected")).map(n => (n.getAttribute("aria-label") || "").replace(/, [^,]+$/, ""));

/** Хаб із n залежними на одному рівні. */
function hubRows(n: number): FakeRow[] {
    return rowsFrom(Array.from({ length: n }, (_, i) => `hub.H > out.c${String(i).padStart(2, "0")} : TT`));
}

/** P1 викликає P2, P2 заповнює T1; P3 теж викликає P2 і є бічним входом. */
const SIDE = rowsFrom([
    "etl.P1 > etl.P2 : PP c",
    "dw.T1 > etl.P2 : TP i",
    "etl.P3 > etl.P2 : PP c",
    "etl.P3 > etl.P4 : PP c",
    "etl.P0 > etl.P3 : PP c",
]);

describe("клік", () => {
    it("клік виділяє вузол, Ctrl+клік додає ще один", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        tap(node(r, "dw.FactSales"));
        expect(selected(r)).toEqual(["dw.FactSales"]);
        tap(node(r, "stg.Orders"), { ctrlKey: true });
        expect(selected(r).sort()).toEqual(["dw.FactSales", "stg.Orders"]);
        tap(node(r, "stg.Orders"), { metaKey: true });
        expect(selected(r)).toEqual(["dw.FactSales"]);
    });

    it("клік по порожньому місцю знімає виділення", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        tap(node(r, "dw.FactSales"));
        clickCanvas(r);
        expect(selected(r)).toEqual([]);
    });

    it("подвійний клік робить об'єкт фокусом", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        dblclick(node(r, "dw.FactSales"));
        expect(searchInput(r).value).toBe("dw.FactSales");
        // Рамка фокуса — кольором фокуса з налаштувань.
        expect(node(r, "dw.FactSales").querySelector(".dl-node-border")!.getAttribute("stroke-width")).toBe("2.5");
        expect(node(r, "etl.LoadSales").querySelector(".dl-node-border")!.getAttribute("stroke-width")).toBe("1");
        r.flush();
        expect(saved(r, "depth").focus).toBe("dw.FactSales");
        expect(selected(r)).toEqual([]);
    });

    it("подвійний клік по фокусу нічого не змінює й не зберігає", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        r.clearLog();
        dblclick(node(r, "etl.LoadSales"));
        expect(r.calls("persistProperties").filter(c => JSON.stringify(c.args).includes('"focus"'))).toEqual([]);
        expect(searchInput(r).value).toBe("etl.LoadSales");
    });
});

describe("«+N» і «−» біля вузла", () => {
    it("«+N» вниз розгортає лише цей вузол, «−» згортає", () => {
        const r = openReport({ rows: chainRows(5), focus: "c.v0", objects: { depth: { downstream: 1 } } });
        const b = badge(r, "c.v1", "down");
        expect(text(b)).toBe("+1");
        click(b!);
        expect(nodeIds(r)).toContain("c.v2");
        expect(text(badge(r, "c.v1", "down"))).toBe("−");
        // Розгорнутий вузол сам має «+1» далі.
        expect(text(badge(r, "c.v2", "down"))).toBe("+1");
        click(badge(r, "c.v1", "down")!);
        expect(nodeIds(r)).not.toContain("c.v2");
        expect(text(badge(r, "c.v1", "down"))).toBe("+1");
    });

    it("«+N» вгору розгортає джерела", () => {
        const r = openReport({ rows: chainRows(5), focus: "c.v4", objects: { depth: { upstream: 1 } } });
        click(badge(r, "c.v3", "up")!);
        expect(nodeIds(r)).toContain("c.v2");
    });

    it("розгортання не зберігається у звіті й скидається зі зміною фокуса", () => {
        const r = openReport({ rows: chainRows(5), focus: "c.v0", objects: { depth: { downstream: 1 } } });
        r.clearLog();
        click(badge(r, "c.v1", "down")!);
        expect(r.calls("persistProperties")).toEqual([]);
        dblclick(node(r, "c.v1"));
        dblclick(node(r, "c.v0"));
        expect(nodeIds(r)).not.toContain("c.v2");
    });

    it("на межі 10 рівнів «+N» пропонує зробити об'єкт фокусом", () => {
        const r = openReport({ rows: chainRows(12), focus: "c.v0", objects: { depth: { allLevels: true } } });
        const b = badge(r, "c.v10", "down")!;
        expect(b.classList.contains("dl-limit")).toBe(true);
        click(b);
        expect(searchInput(r).value).toBe("c.v10");
        r.flush();
        expect(saved(r, "depth").focus).toBe("c.v10");
    });

    it("бічне «+N» показує бічний вхід у колонці об'єкта", () => {
        const r = openReport({ rows: SIDE, focus: "etl.P1" });
        expect(nodeIds(r)).not.toContain("etl.P3");
        const b = badge(r, "etl.P2", "side")!;
        expect(text(b)).toBe("+1");
        click(b);
        expect(nodeIds(r)).toContain("etl.P3");
        expect(text(badge(r, "etl.P2", "side"))).toBe("−");
        click(badge(r, "etl.P2", "side")!);
        expect(nodeIds(r)).not.toContain("etl.P3");
    });
});

describe("«+N ще» у колонці", () => {
    it("понад ліміт колонки решта ховається в «+N ще», клік показує всіх", () => {
        const r = openReport({ rows: hubRows(20), focus: "hub.H" });
        expect(nodeIds(r).length).toBe(1 + 15);
        const pill = root(r).querySelector(".dl-pill")!;
        expect(text(pill)).toBe(UI_TEXT.more(5));
        click(pill);
        expect(nodeIds(r).length).toBe(21);
        expect(text(root(r).querySelector(".dl-pill"))).toBe(UI_TEXT.collapse);
        click(root(r).querySelector(".dl-pill")!);
        expect(nodeIds(r).length).toBe(16);
    });

    it("ліміт колонки з панелі форматування", () => {
        const r = openReport({ rows: hubRows(20), focus: "hub.H", objects: { depth: { maxPerColumn: 5 } } });
        expect(nodeIds(r).length).toBe(6);
        expect(text(root(r).querySelector(".dl-pill"))).toBe(UI_TEXT.more(15));
    });

    it("обрані схеми мають перевагу в колонці", () => {
        const rows = [...hubRows(20), ...rowsFrom(["hub.H > zzz.Special : TT"], 100)];
        const r = openReport({ rows, focus: "hub.H", objects: { depth: { schemas: "zzz" } } });
        expect(nodeIds(r)).toContain("zzz.Special");
    });
});

describe("кнопка вигляду не зачіпає вибір", () => {
    it("«Вмістити» не знімає виділення", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        tap(node(r, "dw.FactSales"));
        click(button(r, UI_TEXT.fit));
        expect(selected(r)).toEqual(["dw.FactSales"]);
    });
});
