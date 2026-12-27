// @vitest-environment jsdom
/** renderer.ts: повідомлення й плашки — немає даних, фокус не обрано, не знайдено, видалено, межа рівнів, запобіжник. */
import { afterEach, describe, expect, it } from "vitest";
import { FakeRow } from "../fake-host";
import { button, chainRows, click, depthGroup, messageTitle, nodeIds, notice, openReport, rowsFrom, UI_TEXT } from "./ui";

afterEach(() => { document.body.replaceChildren(); });

const DEL_ROLES = ["source", "target", "lineageType", "linkId", "flagSelect", "sourceDeleted", "targetDeleted"] as const;

describe("повідомлення", () => {
    it("немає даних", () => {
        expect(messageTitle(openReport({ rows: [] }))).toBe(UI_TEXT.emptyTitle);
    });

    it("фокус не обрано: запрошення з кількістю об'єктів і зв'язків", () => {
        const r = openReport({ rows: chainRows(3) });
        expect(messageTitle(r)).toBe(UI_TEXT.promptTitle);
        expect(r.element!.textContent).toContain(UI_TEXT.promptBody(4, 3));
    });

    it("об'єкт у фокусі не знайдено", () => {
        const r = openReport({ focus: "x.Missing" });
        expect(messageTitle(r)).toBe(UI_TEXT.notFoundTitle("x.Missing"));
    });

    it("об'єкт у фокусі видалено: повідомлення, а з «Видалені» — його ланцюжок", () => {
        const rows = rowsFrom(["a.Old > a.P : TP s", "a.New > a.P : TP s"]);
        rows[0].srcDel = 1;
        const r = openReport({ rows, focus: "a.Old", roles: DEL_ROLES.slice() });
        expect(messageTitle(r)).toBe(UI_TEXT.deletedFocusTitle("a.Old"));
        click(button(r, UI_TEXT.deletedBtn));
        expect(messageTitle(r)).toBe("");
        expect(nodeIds(r)).toContain("a.Old");
    });

    it("вибір об'єкта прибирає повідомлення", () => {
        const r = openReport({ focus: "x.Missing" });
        r.format("depth", { focus: "etl.LoadSales" });
        expect(messageTitle(r)).toBe("");
    });
});

describe("межа 10 рівнів на графі", () => {
    it("ланцюжок рівно з 10 рівнів — плашки немає", () => {
        const r = openReport({ rows: chainRows(10), focus: "c.v0", objects: { depth: { allLevels: true } } });
        expect(nodeIds(r)).toContain("c.v10");
        expect(notice(r)).toBe("");
    });

    it("11 рівнів вниз і «Усі рівні» — плашка є", () => {
        const r = openReport({ rows: chainRows(11), focus: "c.v0", objects: { depth: { allLevels: true } } });
        expect(nodeIds(r)).not.toContain("c.v11");
        expect(notice(r)).toBe(UI_TEXT.depthCut(10));
    });

    it("11 рівнів вгору — плашка є", () => {
        const r = openReport({ rows: chainRows(11), focus: "c.v11", objects: { depth: { allLevels: true } } });
        expect(notice(r)).toBe(UI_TEXT.depthCut(10));
    });

    it("глибину обмежив користувач (3) — плашки немає", () => {
        const r = openReport({ rows: chainRows(15), focus: "c.v0", objects: { depth: { downstream: 3 } } });
        expect(text3(r)).toBe("3 / 15");
        expect(notice(r)).toBe("");
    });

    it("глибина 10 кнопками — плашка є", () => {
        const r = openReport({ rows: chainRows(15), focus: "c.v0", objects: { depth: { downstream: 9 } } });
        click(depthGroup(r, UI_TEXT.down).plus);
        expect(notice(r)).toBe(UI_TEXT.depthCut(10));
    });
});

function text3(r: ReturnType<typeof openReport>): string {
    return (depthGroup(r, UI_TEXT.down).val.textContent || "").trim();
}

describe("запобіжник", () => {
    /** Три рівні по 60 об'єктів: більше за «Макс. вузлів на екрані» = 100. */
    function wide(): FakeRow[] {
        const lines: string[] = [];
        for (let i = 0; i < 60; i++) {
            lines.push(`hub.H > a.x${i} : TT`, `a.x${i} > b.y${i} : TT`, `b.y${i} > c.z${i} : TT`);
        }
        return rowsFrom(lines);
    }

    it("понад межу вузлів показує частину й пояснює це плашкою", () => {
        const r = openReport({ rows: wide(), focus: "hub.H", objects: { depth: { downstream: 3, maxPerColumn: 50, maxVisible: 100 } } });
        const shown = nodeIds(r).length;
        expect(shown).toBeLessThanOrEqual(101);
        expect(notice(r)).toMatch(/^Показано \d+ з \d+ об'єктів: увімкнено запобіжник/);
    });
});

describe("режим «Тільки модифікації»", () => {
    it("об'єкт поза ланцюжками наповнення — пояснення, важливіше за інші плашки", () => {
        const r = openReport({ focus: "rpt.vSales" });
        click(button(r, UI_TEXT.modOnly));
        expect(notice(r)).toBe(UI_TEXT.notInFill);
        // З «+ джерела» view має джерела — плашки немає.
        click(button(r, UI_TEXT.modSources));
        expect(notice(r)).toBe("");
    });

    it("з «+ джерела» об'єкт без джерел і модифікацій — своє пояснення", () => {
        const rows = [...rowsFrom(["x.A > x.vA : TV"]), ...rowsFrom(["dw.T > etl.P : TP i"], 50)];
        const r = openReport({ rows, focus: "x.A", objects: { operations: { modificationsOnly: true, modsWithSources: true } } });
        expect(notice(r)).toBe(UI_TEXT.notInFillSources);
    });

    it("пояснення режиму важливіше за межу рівнів", () => {
        const r = openReport({ rows: chainRows(12), focus: "c.v0", objects: { depth: { allLevels: true }, operations: { modificationsOnly: true } } });
        expect(notice(r)).toBe(UI_TEXT.notInFill);
    });

    it("та сама плашка в списку", () => {
        const r = openReport({ focus: "rpt.vSales", objects: { depth: { view: "list" }, operations: { modificationsOnly: true } } });
        expect(notice(r)).toBe(UI_TEXT.notInFill);
    });
});
