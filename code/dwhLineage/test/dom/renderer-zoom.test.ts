// @vitest-environment jsdom
/** renderer.ts: масштаб — «Вмістити», кнопки − / +, коліщатко, збереження масштабу при перемальовуванні. */
import { afterEach, describe, expect, it, vi } from "vitest";
import { badge, button, chainRows, click, node, openReport, root, UI_TEXT, zoomLabel, tap } from "./ui";

afterEach(() => { document.body.replaceChildren(); vi.useRealTimers(); });

const pct = (r: ReturnType<typeof openReport>): number => parseInt(zoomLabel(r), 10);
const zoomBtn = (r: ReturnType<typeof openReport>, title: string): HTMLButtonElement =>
    root(r).querySelector(`.dl-zoom button[title="${title}"]`) as HTMLButtonElement;
const transform = (r: ReturnType<typeof openReport>): string =>
    (root(r).querySelector('svg[width="100%"] > g') as SVGGElement).getAttribute("transform") || "";

describe("масштаб", () => {
    it("після відкриття граф вписано, підпис показує відсотки", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        expect(zoomLabel(r)).toMatch(/^\d+%$/);
        expect(pct(r)).toBeLessThanOrEqual(100);
    });

    it("кнопки + і − змінюють масштаб у 1,25 раза, «Вмістити» повертає", () => {
        const r = openReport({ rows: chainRows(8), focus: "c.v0", objects: { depth: { allLevels: true } }, width: 600, height: 400 });
        const fit = pct(r);
        click(zoomBtn(r, UI_TEXT.zoomIn));
        expect(pct(r)).toBe(Math.round(fit * 1.25));
        click(zoomBtn(r, UI_TEXT.zoomOut));
        click(zoomBtn(r, UI_TEXT.zoomOut));
        expect(pct(r)).toBe(Math.round(fit / 1.25));
        click(button(r, UI_TEXT.fit));
        expect(pct(r)).toBe(fit);
    });

    it("розгортання «+N» не скидає масштаб", () => {
        const r = openReport({ rows: chainRows(5), focus: "c.v0", objects: { depth: { downstream: 1 } } });
        click(zoomBtn(r, UI_TEXT.zoomIn));
        const before = transform(r);
        click(badge(r, "c.v1", "down")!);
        expect(transform(r)).toBe(before);
    });

    it("виділення вузла не скидає масштаб", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        click(zoomBtn(r, UI_TEXT.zoomIn));
        const before = transform(r);
        tap(node(r, "dw.FactSales"));
        r.flush();
        expect(transform(r)).toBe(before);
    });

    it("коліщатко збільшує масштаб", () => {
        vi.useFakeTimers();
        const r = openReport({ focus: "etl.LoadSales" });
        const fit = pct(r);
        const s = root(r).querySelector('svg[width="100%"]')!;
        s.dispatchEvent(new WheelEvent("wheel", { deltaY: -100, clientX: 100, clientY: 100, bubbles: true, cancelable: true }));
        vi.advanceTimersByTime(500);
        expect(pct(r)).toBeGreaterThan(fit);
    });

    it("зміна глибини знову вписує граф", () => {
        const r = openReport({ rows: chainRows(8), focus: "c.v0", objects: { depth: { downstream: 1 } }, width: 600, height: 400 });
        click(zoomBtn(r, UI_TEXT.zoomIn));
        click(zoomBtn(r, UI_TEXT.zoomIn));
        const zoomed = pct(r);
        click(button(r, UI_TEXT.all));
        expect(pct(r)).not.toBe(zoomed);
    });

    it("масштаб не виходить за межі", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        for (let i = 0; i < 40; i++) click(zoomBtn(r, UI_TEXT.zoomIn));
        const max = pct(r);
        click(zoomBtn(r, UI_TEXT.zoomIn));
        expect(pct(r)).toBe(max);
        for (let i = 0; i < 60; i++) click(zoomBtn(r, UI_TEXT.zoomOut));
        const min = pct(r);
        expect(min).toBeGreaterThan(0);
        expect(min).toBeLessThan(max);
    });
});
