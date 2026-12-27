// @vitest-environment jsdom
/**
 * Етап 3.2: зайві перемальовування. Відповідь хоста на persistProperties не малює граф удруге й не скидає
 * масштаб; кожна зміна вигляду малює. Кількість малювань рахуємо шпигуном на LineageRenderer.prototype.render
 * (єдиний спосіб побачити «малювання», якого користувач не помічає, крім часу).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LineageRenderer } from "../../src/renderer";
import { UpdateType } from "../fake-host";
import {
    badge, button, chainRows, click, depthGroup, isOn, node, notice, openReport, root, tap, text, UI_TEXT, visible, zoomLabel,
} from "./ui";

let renders: ReturnType<typeof vi.spyOn>;
beforeEach(() => { renders = vi.spyOn(LineageRenderer.prototype, "render"); });
afterEach(() => { vi.restoreAllMocks(); document.body.replaceChildren(); });

const zoomIn = (r: ReturnType<typeof openReport>): void =>
    click(root(r).querySelector(`.dl-zoom button[title="${UI_TEXT.zoomIn}"]`)!);
const transform = (r: ReturnType<typeof openReport>): string =>
    (root(r).querySelector('svg[width="100%"] > g') as SVGGElement).getAttribute("transform") || "";

describe("«Вниз +» і відповідь хоста", () => {
    it("рівно одне малювання; масштаб, змінений до відповіді хоста, не скидається", () => {
        const r = openReport({ rows: chainRows(6), focus: "c.v0" });
        renders.mockClear();
        click(depthGroup(r, UI_TEXT.down).plus);
        expect(renders).toHaveBeenCalledTimes(1);
        // Поки Power BI не відповів, користувач наблизив граф.
        zoomIn(r);
        const z = zoomLabel(r), tr = transform(r);
        r.flush();
        expect(r.calls("persistProperties").length).toBeGreaterThan(0);
        expect(renders).toHaveBeenCalledTimes(1);
        expect(zoomLabel(r)).toBe(z);
        expect(transform(r)).toBe(tr);
        expect(text(depthGroup(r, UI_TEXT.down).val)).toBe("3 / 6");
    });

    it("renderingFinished — на кожен update, навіть коли малювання пропущено", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        r.clearLog();
        renders.mockClear();
        r.update(UpdateType.Data);
        r.update(UpdateType.Style);
        expect(renders).not.toHaveBeenCalled();
        expect(r.calls("renderingStarted").length).toBe(2);
        expect(r.calls("renderingFinished").length).toBe(2);
    });

    it("виділення через клік і відповідь хоста на фільтр не малюють граф", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        renders.mockClear();
        tap(node(r, "dw.FactSales"));
        r.flush();
        expect(renders).not.toHaveBeenCalled();
        expect(node(r, "dw.FactSales").classList.contains("dl-selected")).toBe(true);
    });

    it("стан кнопки й фільтр узгоджуються без малювання: фільтр зняли ззовні", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        click(button(r, UI_TEXT.selectLineage));
        r.flush();
        renders.mockClear();
        r.clearFilterExternally();
        expect(renders).not.toHaveBeenCalled();
        expect(isOn(button(r, UI_TEXT.selectLineage))).toBe(false);
    });

    it("після помилки малювання наступний update малює знову", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        // renderNow — внутрішнє малювання; підміняємо один раз, щоб змоделювати збій.
        vi.spyOn(LineageRenderer.prototype as unknown as { renderNow: () => void }, "renderNow").mockImplementationOnce(() => { throw new Error("збій малювання"); });
        r.resize(1000, 650);
        expect(r.calls("renderingFailed").length).toBe(1);
        renders.mockClear();
        r.update(UpdateType.Data);
        expect(renders).toHaveBeenCalledTimes(1);
        expect(r.lastError).toBeNull();
        expect(visible(root(r).querySelector('svg[width="100%"]'))).toBe(true);
    });
});

describe("кожна зміна вигляду малює", () => {
    const cases: [string, (r: ReturnType<typeof openReport>) => void][] = [
        ["розмір", r => r.resize(900, 600)],
        ["колір типу", r => r.format("colors", { table: { solid: { color: "#123456" } } })],
        ["тема", r => r.format("colors", { theme: "dark" })],
        ["шрифт", r => r.format("layout", { fontSize: 14 })],
        ["ширина вузла", r => r.format("layout", { nodeWidth: 220 })],
        ["легенда", r => r.format("layout", { showLegend: false })],
        ["ліміт колонки", r => r.format("depth", { maxPerColumn: 5 })],
        ["запобіжник", r => r.format("depth", { maxVisible: 100 })],
        ["фокус у панелі", r => r.format("depth", { focus: "dw.FactSales" })],
        ["глибина в панелі", r => r.format("depth", { upstream: 1 })],
        ["схеми в панелі", r => r.format("depth", { schemas: "dw" })],
        ["вигляд у панелі", r => r.format("depth", { view: "list" })],
        ["режим модифікацій у панелі", r => r.format("operations", { modificationsOnly: true })],
        ["операції (перебудова графа)", r => r.format("operations", { includeCalls: false })],
    ];
    for (const [name, act] of cases) {
        it(name, () => {
            const r = openReport({ focus: "etl.LoadSales" });
            renders.mockClear();
            act(r);
            r.flush();
            expect(renders).toHaveBeenCalledTimes(1);
        });
    }

    it("та сама зміна вдруге — без малювання", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        r.format("layout", { fontSize: 14 });
        renders.mockClear();
        r.format("layout", { fontSize: 14 });
        expect(renders).not.toHaveBeenCalled();
    });

    it("«+N», вигляд, «Видалені», «Усі рівні» малюють самі, а відповідь хоста — ні", () => {
        const r = openReport({ rows: chainRows(5), focus: "c.v0", objects: { depth: { downstream: 1 } } });
        renders.mockClear();
        click(badge(r, "c.v1", "down")!);
        expect(renders).toHaveBeenCalledTimes(1);
        click(button(r, UI_TEXT.all));
        r.flush();
        expect(renders).toHaveBeenCalledTimes(2);
        click(button(r, UI_TEXT.viewList));
        r.flush();
        expect(renders).toHaveBeenCalledTimes(3);
    });

    it("плашка межі рівнів лишається після пропущеного малювання", () => {
        const r = openReport({ rows: chainRows(12), focus: "c.v0", objects: { depth: { allLevels: true } } });
        r.update(UpdateType.Data);
        expect(notice(r)).toBe(UI_TEXT.depthCut(10));
    });
});
