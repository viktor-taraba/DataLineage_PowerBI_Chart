// @vitest-environment jsdom
/**
 * Заміри visual.ts і renderer.ts у jsdom з імітацією хоста (етапи 3.2–3.4). Запуск: npm run bench.
 * Час у jsdom включає побудову DOM, але без справжнього малювання браузером.
 */
import "../test/dom-stubs";
import { afterEach, it, vi } from "vitest";
import { Visual } from "../src/visual";
import { LineageRenderer, UI_TEXT } from "../src/renderer";
import { FakeReport, UpdateType } from "../test/fake-host";
import { syntheticRows, SYNTHETIC_HUB } from "../test/synthetic";
import { median, report } from "./util";

afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); document.body.replaceChildren(); });

const rows = syntheticRows();

function open(): FakeReport {
    const r = new FakeReport({ rows, objects: { depth: { focus: SYNTHETIC_HUB } } });
    r.open(Visual);
    r.flush();
    return r;
}
const btn = (r: FakeReport, text: string): HTMLButtonElement =>
    Array.from(r.element!.querySelectorAll("button")).find(b => b.textContent === text) as HTMLButtonElement;
const downPlus = (r: FakeReport): HTMLButtonElement =>
    Array.from(r.element!.querySelectorAll<HTMLElement>(".dl-depth")).find(g => g.querySelector(".dl-label")!.textContent === UI_TEXT.down)!
        .querySelectorAll("button")[1] as HTMLButtonElement;

it("перемальовування після «Вниз +» і відповіді хоста (3.2)", () => {
    const r = open();
    const spy = vi.spyOn(LineageRenderer.prototype, "render");
    const zoom = (): string => r.element!.querySelector(".dl-zoom-val")!.textContent!;
    const zoomIn = (): void => r.element!.querySelector<HTMLButtonElement>(`.dl-zoom button[title="${UI_TEXT.zoomIn}"]`)!.click();
    spy.mockClear();
    const t0 = performance.now();
    downPlus(r).click();
    const tClick = performance.now() - t0;
    // Поки Power BI не відповів, користувач наблизив граф.
    zoomIn();
    const zUser = zoom();
    const t1 = performance.now();
    r.flush(); // відповідь хоста на persistProperties
    const tEcho = performance.now() - t1;
    report("«Вниз +»: кількість малювань (клік + відповідь хоста)", spy.mock.calls.length);
    report("«Вниз +»: клік, мс", Math.round(tClick));
    report("«Вниз +»: відповідь хоста, мс", Math.round(tEcho));
    report("«Вниз +»: масштаб після відповіді (користувач поставив " + zUser + ")", zoom());
});

it("update без зміни даних (3.3)", () => {
    const r = open();
    for (let i = 0; i < 2; i++) r.update(UpdateType.Data);
    report("update(Data), ті самі рядки, мс", median(5, () => r.update(UpdateType.Data)));
    report("update(Style) без Data, мс", median(5, () => r.update(UpdateType.Style)));
    report("update(ViewMode) без Data, мс", median(5, () => r.update(UpdateType.ViewMode)));
    // Змінився один ІД (порції вже довантажено): рядки оновлюються; з 1.33 ще й перераховується фільтр ланцюжка.
    btn(r, UI_TEXT.selectLineage).click();
    r.flush();
    r.freshRowsEachUpdate = true;
    const t0 = performance.now();
    const k = rows.findIndex(x => x.source === SYNTHETIC_HUB);
    r.rows = rows.map((x, i) => (i === k ? { ...x, linkId: 999999 } : x));
    r.update(UpdateType.Data);
    const tUpd = performance.now() - t0;
    report("update: змінився один ІД (фільтр ланцюжка діє), мс", Math.round(tUpd));
    report("фільтр ланцюжка після зміни ІД містить новий ІД", r.filterValues() && r.filterValues()!.includes(999999) ? "так" : "ні");
});

it("пошук на кожну літеру (3.4)", () => {
    // Підробляємо лише таймери, а не performance.now: інакше заміри покажуть нуль.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const r = open();
    const input = r.element!.querySelector<HTMLInputElement>(".dl-search input")!;
    input.focus();
    const query = "l3.usp_12";
    const per: number[] = [];
    for (let i = 1; i <= query.length; i++) {
        input.value = query.slice(0, i);
        const t0 = performance.now();
        input.dispatchEvent(new Event("input", { bubbles: true }));
        per.push(performance.now() - t0);
    }
    const t1 = performance.now();
    vi.advanceTimersByTime(200);
    const after = performance.now() - t1;
    report("пошук: на літеру, середнє, мс", Math.round(per.reduce((a, b) => a + b, 0) / per.length * 10) / 10);
    report("пошук: на літеру, найдовше, мс", Math.round(Math.max(...per)));
    report("пошук: усі 9 літер разом, мс", Math.round(per.reduce((a, b) => a + b, 0) + after));
    report("пошук: знайдено (перший рядок)", r.element!.querySelector(".dl-search-name")?.textContent || "—");
});

it("читання рядків і перевірка змін окремо (3.3)", async () => {
    const r = open();
    const dv = r.dataView();
    const v = r.visual as unknown as { readRows(dv: unknown): unknown[] };
    for (let i = 0; i < 2; i++) v.readRows(dv);
    report("readRows: 94 818 рядків, мс", median(5, () => v.readRows(dv)));
    // hashRows з 1.32 (копія): у 1.32 виконувався на кожен update разом із readRows.
    const edge = v.readRows(dv) as { source: string; target: string; lineageType: string; ops?: number; modified?: number; sourceSizeMb?: number; targetSizeMb?: number; sourceDeleted?: boolean; targetDeleted?: boolean }[];
    const hash132 = (): string => {
        let h = 0x811c9dc5;
        const add = (str: string): void => { for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); } };
        edge.forEach(r2 => { add(r2.source); add("\u0001"); add(r2.target); add("\u0001"); add(r2.lineageType); add(String(r2.ops));
            add(String(r2.modified)); add(String(r2.sourceSizeMb)); add(String(r2.targetSizeMb)); add(String(r2.sourceDeleted)); add(String(r2.targetDeleted)); add("\n"); });
        return (h >>> 0).toString(16);
    };
    report("hashRows (як у 1.32): 94 818 рядків, мс", median(5, hash132));
    let detect: ((a: unknown, b: unknown) => string) | null = null;
    try { detect = (await import("../src/datachange")).detectChange as never; } catch { /* у 1.32 модуля немає */ }
    if (detect) {
        const rowsA = dv.table.rows, rowsB = rowsA.map((x: unknown[]) => x.slice());
        const snap = (rows: unknown[][]): unknown => ({ columns: "c", rows, core: [0, 1, 2, 4, 5, 6, 7, 8, 9], id: 3 });
        report("перевірка змін: те саме посилання, мс", median(5, () => detect!(snap(rowsA), snap(rowsA))));
        report("перевірка змін: новий масив, ті самі значення, мс", median(5, () => detect!(snap(rowsA), snap(rowsB))));
    }
});
