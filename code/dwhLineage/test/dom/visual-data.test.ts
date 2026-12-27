// @vitest-environment jsdom
/** visual.ts: читання даних із dataView (ролі, прапорці, порожні значення, порції, порожні дані). */
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_ROLES, FakeRow, Role, SEGMENT_ROWS } from "../fake-host";
import { messageTitle, nodeIds, openReport, root, rowsFrom, SMALL, UI_TEXT, listObjects, button, click } from "./ui";

afterEach(() => { document.body.replaceChildren(); });

const without = (...drop: Role[]): Role[] => DEFAULT_ROLES.filter(r => !drop.includes(r));

/** Колір обведення ребра між двома об'єктами (у будь-якому напрямку). */
function edgeStroke(r: ReturnType<typeof openReport>, a: string, b: string): string | null {
    const p = Array.from(root(r).querySelectorAll(".dl-edge")).find(e =>
        (e.getAttribute("data-s") === a && e.getAttribute("data-t") === b) || (e.getAttribute("data-s") === b && e.getAttribute("data-t") === a));
    return p ? p.getAttribute("stroke") : null;
}

describe("ролі", () => {
    it("усі обов'язкові поля: граф будується навколо фокуса", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        expect(messageTitle(r)).toBe("");
        expect(nodeIds(r)).toContain("etl.LoadSales");
        expect(nodeIds(r)).toContain("dw.FactSales");
    });

    for (const role of ["source", "target", "linkId"] as Role[]) {
        it(`без поля ${role} — «Немає даних» і підказка додати поля`, () => {
            const r = openReport({ focus: "etl.LoadSales", roles: without(role) });
            expect(messageTitle(r)).toBe(UI_TEXT.emptyTitle);
            expect(root(r).textContent).toContain(UI_TEXT.empty);
            expect(nodeIds(r)).toEqual([]);
        });
    }

    it("без LineageType граф усе одно будується", () => {
        const r = openReport({ focus: "etl.LoadSales", roles: without("lineageType") });
        expect(messageTitle(r)).toBe("");
        expect(nodeIds(r)).toContain("etl.LoadSales");
    });
});

describe("прапорці операцій", () => {
    it("insert / update дають колір модифікації, select — колір читання", () => {
        const r = openReport({ focus: "etl.LoadCustomer", objects: { colors: { modifyEdge: { solid: { color: "#aa0000" } }, readEdge: { solid: { color: "#00aa00" } } } } });
        expect(edgeStroke(r, "dw.DimCustomer", "etl.LoadCustomer")).toBe("#aa0000");
        expect(edgeStroke(r, "stg.Customers", "etl.LoadCustomer")).toBe("#00aa00");
    });

    it("значення прапорця > 0 вважається одиницею (Sum кількох рядків)", () => {
        const rows = rowsFrom(["a.T > a.P : TP"]);
        rows[0].i = 3;
        const r = openReport({ rows, focus: "a.P", objects: { colors: { modifyEdge: { solid: { color: "#aa0000" } } } } });
        expect(edgeStroke(r, "a.T", "a.P")).toBe("#aa0000");
    });

    it("без полів прапорців немає ребер модифікації", () => {
        const flags: Role[] = ["flagSelect", "flagInsert", "flagUpdate", "flagDelete", "flagTruncate", "flagCall"];
        const r = openReport({ focus: "etl.LoadCustomer", roles: without(...flags), objects: { colors: { modifyEdge: { solid: { color: "#aa0000" } } } } });
        expect(nodeIds(r)).toContain("dw.DimCustomer");
        expect(edgeStroke(r, "dw.DimCustomer", "etl.LoadCustomer")).not.toBe("#aa0000");
    });
});

describe("порожні значення", () => {
    it("рядки з порожнім Source або Target пропускаються, решта читається", () => {
        const rows: FakeRow[] = [...SMALL, { source: null, target: "etl.LoadSales", type: "TP", linkId: 100 }, { source: "x.Ghost", target: null, type: "TP", linkId: 101 }];
        const r = openReport({ rows, focus: "etl.LoadSales" });
        expect(messageTitle(r)).toBe("");
        expect(nodeIds(r)).not.toContain("x.Ghost");
        expect(nodeIds(r)).not.toContain("null");
    });

    it("рядок без «ІД зв'язку» пропускається, як рядок без Source чи Target (з 1.35)", () => {
        // stg.Customers зв'язаний з графом лише рядком 0: без ІД він зникає, решта будується.
        for (const empty of [null, "", "   "]) {
            const rows = SMALL.map((x, i) => (i === 0 ? { ...x, linkId: empty } : x));
            const r = openReport({ rows, focus: "etl.LoadCustomer" });
            expect(nodeIds(r)).not.toContain("stg.Customers");
            expect(nodeIds(r)).toContain("dw.DimCustomer");
            document.body.replaceChildren();
        }
    });

    it("ІД 0 — звичайний ІД, рядок читається", () => {
        const rows = SMALL.map((x, i) => (i === 0 ? { ...x, linkId: 0 } : x));
        const r = openReport({ rows, focus: "etl.LoadCustomer" });
        expect(nodeIds(r)).toContain("stg.Customers");
    });

    it("усі рядки без ІД — «Немає даних»", () => {
        const r = openReport({ rows: SMALL.map(x => ({ ...x, linkId: null })), focus: "etl.LoadCustomer" });
        expect(messageTitle(r)).toBe(UI_TEXT.emptyTitle);
    });

    it("без даних — «Немає даних»", () => {
        const r = openReport({ rows: [], focus: "etl.LoadSales" });
        expect(messageTitle(r)).toBe(UI_TEXT.emptyTitle);
    });

    it("без фокуса нічого не будується, лише запрошення обрати об'єкт", () => {
        const r = openReport({});
        expect(messageTitle(r)).toBe(UI_TEXT.promptTitle);
        expect(nodeIds(r)).toEqual([]);
    });

    it("дані очистили — одразу «Немає даних», а не старий граф", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        expect(nodeIds(r).length).toBeGreaterThan(0);
        r.setRows([]);
        expect(messageTitle(r)).toBe(UI_TEXT.emptyTitle);
        expect(nodeIds(r)).toEqual([]);
    });

    it("прибрали поле Target — одразу «Немає даних»", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        r.setRoles(without("target"));
        expect(messageTitle(r)).toBe(UI_TEXT.emptyTitle);
    });
});

describe("порції даних", () => {
    /** Довгий ланцюжок + у кінці зв'язок, який є лише в останній порції. */
    function bigRows(n: number): FakeRow[] {
        const rows: FakeRow[] = [];
        for (let i = 0; i < n - 1; i++) rows.push({ source: `s.t${i % 997}`, target: `s.u${i % 991}`, type: "TT", linkId: i + 1 });
        rows.push({ source: "late.Src", target: "late.Dst", type: "TT", linkId: n });
        return rows;
    }

    it("довантажує порції по 30 000 і будує граф після останньої", () => {
        const rows = bigRows(SEGMENT_ROWS * 2 + 10);
        const r = openReport({ rows, focus: "late.Dst" });
        const fetches = r.calls("fetchMoreData");
        // Дві догрузки; після останньої порції segment немає, і візуал більше не просить.
        expect(fetches.map(c => c.args[1])).toEqual([true, true]);
        expect(nodeIds(r)).toContain("late.Src");
        // Кожен update завершився рівно одним renderingFinished.
        expect(r.calls("renderingFinished").length).toBe(r.calls("update").length);
    });

    it("хост відмовив довантажувати — граф будується з отриманого", () => {
        const rows = bigRows(SEGMENT_ROWS * 2 + 10);
        const r = openReport({ rows, focus: "late.Dst", fetchLimitRows: SEGMENT_ROWS });
        expect(r.calls("fetchMoreData").map(c => c.args[1])).toEqual([false]);
        expect(nodeIds(r)).not.toContain("late.Src");
        expect(messageTitle(r)).toBe(UI_TEXT.notFoundTitle("late.Dst"));
    });
});

describe("операції в панелі форматування", () => {
    it("вимкнення викликів процедур прибирає ребра викликів", () => {
        const r = openReport({ focus: "etl.Master" });
        expect(nodeIds(r)).toContain("etl.LoadSales");
        r.format("operations", { includeCalls: false });
        expect(nodeIds(r)).not.toContain("etl.LoadSales");
    });
});

describe("табличний вигляд бачить ті самі дані", () => {
    it("список показує об'єкти ланцюжка", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        click(button(r, UI_TEXT.viewList));
        expect(listObjects(r)).toContain("dw.FactSales");
    });
});
