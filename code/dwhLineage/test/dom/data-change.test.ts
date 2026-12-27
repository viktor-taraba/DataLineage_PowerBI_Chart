// @vitest-environment jsdom
/**
 * Етап 3.3: читання даних. Рядки перечитуються лише з прапорцем Data і лише якщо змінилося те, що читає візуал.
 * Перечитування рахуємо шпигуном на приватному Visual.readRows: інакше побачити його можна лише за часом.
 * Обидва шляхи перевірки: те саме посилання на рядки (за замовчуванням у FakeReport) і новий масив з тими
 * самими значеннями (freshRowsEachUpdate).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Visual } from "../../src/visual";
import { LineageRenderer } from "../../src/renderer";
import { DEFAULT_ROLES, FakeRow, SEGMENT_ROWS, UpdateType } from "../fake-host";
import { detectChange } from "../../src/datachange";
import {
    button, click, filterIds, idsTouching, isOn, messageTitle, node, nodeIds, openReport, root, rowsFrom, SMALL, tap, UI_TEXT,
} from "./ui";

let reads: ReturnType<typeof vi.spyOn>;
let renders: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
    reads = vi.spyOn(Visual.prototype as unknown as { readRows: () => unknown }, "readRows");
    renders = vi.spyOn(LineageRenderer.prototype, "render");
});
afterEach(() => { vi.restoreAllMocks(); document.body.replaceChildren(); });

/** ІД зв'язків, обидва кінці яких — на графі. */
function chainIds(r: ReturnType<typeof openReport>): number[] {
    const shown = new Set(Array.from(root(r).querySelectorAll(".dl-node")).map(n => n.getAttribute("data-id")));
    return r.rows.filter(x => shown.has(x.source as string) && shown.has(x.target as string)).map(x => Number(x.linkId)).sort((a, b) => a - b);
}

for (const fresh of [false, true]) {
    const mode = fresh ? "новий масив рядків" : "те саме посилання на рядки";
    const open = (opt: Parameters<typeof openReport>[0] = {}): ReturnType<typeof openReport> => {
        const r = openReport({ focus: "etl.LoadSales", ...opt });
        r.freshRowsEachUpdate = fresh;
        reads.mockClear();
        renders.mockClear();
        return r;
    };

    describe(`дані (${mode})`, () => {
        it("лише виділення: рядки не перечитуються, граф не малюється", () => {
            const r = open();
            tap(node(r, "dw.FactSales"));
            r.flush();
            expect(reads).not.toHaveBeenCalled();
            expect(renders).not.toHaveBeenCalled();
        });

        it("лише формат без прапорця Data: рядки не перечитуються", () => {
            const r = open();
            r.update(UpdateType.Style);
            r.update(UpdateType.ViewMode);
            r.update(UpdateType.Resize);
            expect(reads).not.toHaveBeenCalled();
        });

        it("прапорець Data, дані ті самі: рядки не перечитуються", () => {
            const r = open();
            r.update(UpdateType.Data);
            expect(reads).not.toHaveBeenCalled();
            expect(renders).not.toHaveBeenCalled();
        });

        it("змінився один ІД: рядки оновлено, граф не перебудовано, фільтр ланцюжка — з новим ІД", () => {
            const r = open();
            click(button(r, UI_TEXT.selectLineage));
            r.flush();
            reads.mockClear(); renders.mockClear();
            const rows = SMALL.map(x => (x.target === "etl.LoadSales" && x.source === "stg.Orders" ? { ...x, linkId: 777 } : x));
            r.setRows(rows);
            r.flush();
            expect(reads).toHaveBeenCalledTimes(1);
            expect(renders).not.toHaveBeenCalled();
            expect(isOn(button(r, UI_TEXT.selectLineage))).toBe(true);
            expect(filterIds(r)).toContain(777);
            expect(filterIds(r)).toEqual(chainIds(r));
        });

        it("змінилися всі ІД: фільтр вибраних вузлів — з новими ІД", () => {
            const r = open();
            tap(node(r, "dw.FactSales"));
            r.flush();
            r.setRows(SMALL.map(x => ({ ...x, linkId: Number(x.linkId) + 1000 })));
            r.flush();
            expect(filterIds(r)).toEqual(idsTouching(r, ["dw.FactSales"]));
            expect(node(r, "dw.FactSales").classList.contains("dl-selected")).toBe(true);
        });

        it("змінилася дата чи розмір: перечитано й перебудовано", () => {
            const roles = [...DEFAULT_ROLES, "lastModified", "sourceSizeMb"] as typeof DEFAULT_ROLES;
            const r = open({ roles });
            r.setRows(SMALL.map((x, i) => (i === 0 ? { ...x, modified: "2026-01-02" } : x)));
            expect(reads).toHaveBeenCalledTimes(1);
            expect(renders).toHaveBeenCalledTimes(1);
            reads.mockClear(); renders.mockClear();
            r.setRows(r.rows.map((x, i) => (i === 1 ? { ...x, srcMb: 12.5 } : x)));
            expect(reads).toHaveBeenCalledTimes(1);
            expect(renders).toHaveBeenCalledTimes(1);
        });

        it("змінилася назва об'єкта: перечитано, новий граф", () => {
            const r = open();
            r.setRows(SMALL.map(x => (x.source === "stg.Orders" ? { ...x, source: "stg.Orders2" } : x)));
            expect(nodeIds(r)).toContain("stg.Orders2");
            expect(nodeIds(r)).not.toContain("stg.Orders");
        });

        it("додали поле: перечитано", () => {
            const r = open();
            r.setRoles([...DEFAULT_ROLES, "lastModified"]);
            expect(reads).toHaveBeenCalledTimes(1);
        });

        it("прибрали поле: одразу «Немає даних»", () => {
            const r = open();
            r.setRoles(DEFAULT_ROLES.filter(x => x !== "linkId"));
            expect(messageTitle(r)).toBe(UI_TEXT.emptyTitle);
        });

        it("порожні дані: одразу «Немає даних»", () => {
            const r = open();
            r.setRows([]);
            expect(messageTitle(r)).toBe(UI_TEXT.emptyTitle);
            expect(nodeIds(r)).toEqual([]);
        });

        it("зміна «Операцій» перебудовує граф без перечитування рядків", () => {
            const r = open({ focus: "etl.Master" });
            r.format("operations", { includeCalls: false });
            expect(reads).not.toHaveBeenCalled();
            expect(nodeIds(r)).not.toContain("etl.LoadSales");
        });
    });
}

describe("порції", () => {
    it("після останньої порції граф повний; рядки читаються один раз — з останньою порцією", () => {
        const rows: FakeRow[] = [];
        for (let i = 0; i < SEGMENT_ROWS * 2 + 5; i++) rows.push({ source: `s.t${i % 500}`, target: `s.u${i % 400}`, type: "TT", linkId: i + 1 });
        rows.push({ source: "late.Src", target: "late.Dst", type: "TT", linkId: 999999 });
        reads.mockClear();
        const r = openReport({ rows, focus: "late.Dst" });
        expect(nodeIds(r)).toContain("late.Src");
        expect(reads).toHaveBeenCalledTimes(1);
    });
});

describe("detectChange без DOM", () => {
    const snap = (rows: unknown[][], over: Partial<Parameters<typeof detectChange>[1]> = {}): Parameters<typeof detectChange>[1] =>
        ({ columns: "c", rows, core: [0, 1, 2], id: 3, ...over });

    it("ті самі значення — none; змінився ІД — ids; змінилося ядро — all", () => {
        const a = [["x", "y", "TT", 1], ["y", "z", "TT", 2]];
        expect(detectChange(snap(a), snap(a))).toBe("none");
        expect(detectChange(snap(a), snap(a.map(r => r.slice())))).toBe("none");
        expect(detectChange(snap(a), snap([["x", "y", "TT", 1], ["y", "z", "TT", 5]]))).toBe("ids");
        expect(detectChange(snap(a), snap([["x", "y", "TV", 1], ["y", "z", "TT", 2]]))).toBe("all");
        expect(detectChange(snap(a), snap([a[0]]))).toBe("all");
    });

    it("колонки, ролі чи колонка ІД змінилися — all; дати порівнюються за значенням", () => {
        const a = [["x", "y", new Date(1000), 1]];
        expect(detectChange(snap(a), snap([["x", "y", new Date(1000), 1]]))).toBe("none");
        expect(detectChange(snap(a), snap([["x", "y", new Date(2000), 1]]))).toBe("all");
        expect(detectChange(snap(a), snap(a, { columns: "d" }))).toBe("all");
        expect(detectChange(snap(a), snap(a, { id: -1 }))).toBe("all");
        expect(detectChange(snap(a), snap(a, { core: [0, 1] }))).toBe("all");
        expect(detectChange(null, snap(a))).toBe("all");
    });
});

describe("двічі швидко «Вниз +» із запізнілою відповіддю хоста (кожен persistProperties — окремий update)", () => {
    it("ГЛИБИНА СТРИБАЄ НАЗАД: перша відповідь повертає 3, хоча вже 4 (не виправлено — на рішення)", () => {
        const r = openReport({ rows: chainRows(), focus: "c.v0" });
        r.echoEach = true;
        const down = (): HTMLElement => Array.from(root(r).querySelectorAll<HTMLElement>(".dl-depth")).find(g => g.querySelector(".dl-label")!.textContent === UI_TEXT.down)!;
        const plus = (): HTMLButtonElement => down().querySelectorAll("button")[1] as HTMLButtonElement;
        const shown = (): string => down().querySelector(".dl-depth-val")!.textContent!;
        click(plus()); // 3
        click(plus()); // 4
        expect(shown()).toBe("4 / 8");
        const seen: string[] = [];
        // Доставляємо відповіді по одній і записуємо, що бачить користувач після кожної.
        while (r.hasPending) { r.flush(1); seen.push(shown()); }
        // Поточна поведінка: після першої відповіді — «3 / 8», після другої знову «4 / 8».
        expect(seen).toEqual(["3 / 8", "4 / 8"]);
    });
});

function chainRows(): FakeRow[] {
    return rowsFrom(Array.from({ length: 8 }, (_, i) => `c.v${i} > c.v${i + 1} : VV`));
}

describe("ІД з'явився чи зник (з 1.35 рядок без ІД не читається)", () => {
    it("detectChange: значення ІД змінилось — ids; ІД зник чи з'явився — all", () => {
        const s = (rows: unknown[][]): Parameters<typeof detectChange>[1] => ({ columns: "c", rows, core: [0, 1], id: 2 });
        expect(detectChange(s([["a", "b", 1]]), s([["a", "b", 2]]))).toBe("ids");
        expect(detectChange(s([["a", "b", 1]]), s([["a", "b", null]]))).toBe("all");
        expect(detectChange(s([["a", "b", ""]]), s([["a", "b", 3]]))).toBe("all");
        // null → "" — обидва «без ІД»: набір рядків той самий, змінилося лише значення.
        expect(detectChange(s([["a", "b", null]]), s([["a", "b", ""]]))).toBe("ids");
    });

    it("у візуалі: ІД зник — об'єкт зникає з графа, ІД повернувся — з'являється", () => {
        const r = openReport({ focus: "etl.LoadCustomer" });
        expect(nodeIds(r)).toContain("stg.Customers");
        r.setRows(SMALL.map((x, i) => (i === 0 ? { ...x, linkId: null } : x)));
        expect(nodeIds(r)).not.toContain("stg.Customers");
        r.setRows(SMALL.map(x => ({ ...x })));
        expect(nodeIds(r)).toContain("stg.Customers");
    });
});
