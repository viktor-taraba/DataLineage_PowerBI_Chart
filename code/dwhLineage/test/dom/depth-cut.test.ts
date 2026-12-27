// @vitest-environment jsdom
/**
 * Етап 2.3: межа 10 рівнів однаково видна на графі, у списку й матриці та в підказці «Вибрати ланцюжок».
 * У списку й матриці плашка — окремий рядок над заголовками, не поверх фільтра й даних.
 */
import { afterEach, describe, expect, it } from "vitest";
import type { FakeRow } from "../fake-host";
import { button, chainRows, click, filterIds, notice, openReport, root, rowsFrom, UI_TEXT, visible } from "./ui";

afterEach(() => { document.body.replaceChildren(); });

type View = "graph" | "list" | "matrix";
const VIEWS: View[] = ["graph", "list", "matrix"];
const cutText = (v: View): string => (v === "graph" ? UI_TEXT.depthCut(10) : UI_TEXT.depthCutTable(10));

/** Ланцюжок через процедури, щоб матриця мала рядки: t0 → p0 → t1 → p1 → … (n рівнів від t0). */
function procChain(n: number): FakeRow[] {
    const l: string[] = [];
    for (let i = 0; i < n; i++) {
        l.push(i % 2 === 0 ? `c.t${i} > c.p${i + 1} : TP s` : `c.t${i + 1} > c.p${i} : TP i`);
    }
    return rowsFrom(l);
}

const open = (rows: FakeRow[], focus: string, view: View, depth: Record<string, unknown> = { allLevels: true }): ReturnType<typeof openReport> =>
    openReport({ rows, focus, objects: { depth: { view, ...depth } } });

describe("плашка межі рівнів у трьох виглядах", () => {
    for (const view of VIEWS) {
        it(`${view}: 10 рівнів — плашки немає, 11 — є (вниз)`, () => {
            expect(notice(open(procChain(10), "c.t0", view))).toBe("");
            document.body.replaceChildren();
            expect(notice(open(procChain(11), "c.t0", view))).toBe(cutText(view));
        });

        it(`${view}: 11 рівнів угору — плашка є`, () => {
            const rows = chainRows(11);
            expect(notice(open(rows, "c.v11", view))).toBe(cutText(view));
        });

        it(`${view}: глибину обмежив користувач (3) — плашки немає`, () => {
            expect(notice(open(procChain(15), "c.t0", view, { downstream: 3 }))).toBe("");
        });

        it(`${view}: глибина 10 без «Усі рівні» — плашка є`, () => {
            expect(notice(open(procChain(15), "c.t0", view, { downstream: 10 }))).toBe(cutText(view));
        });
    }

    for (const view of ["list", "matrix"] as View[]) {
        it(`${view}: плашка — окремий рядок над заголовками, плашки над полотном не видно`, () => {
            const r = open(procChain(12), "c.t0", view);
            const host = root(r).querySelector<HTMLElement>(view === "list" ? ".dl-list" : ".dl-matrix")!;
            const row = host.querySelector<HTMLElement>(".dl-tnotice")!;
            expect(visible(row)).toBe(true);
            expect(visible(root(r).querySelector<HTMLElement>(".dl-notice"))).toBe(false);
            // Порядок: панель (фільтр / підсумок) → плашка → заголовки / таблиця.
            const kids = Array.from(host.children);
            expect(kids.indexOf(row)).toBe(kids.indexOf(host.querySelector(".dl-tbar")!) + 1);
            const next = host.querySelector(view === "list" ? ".dl-lhead" : ".dl-mscroll")!;
            expect(kids.indexOf(next)).toBeGreaterThan(kids.indexOf(row));
        });

        it(`${view}: пояснення «Тільки модифікації» важливіше за межу рівнів`, () => {
            const r = openReport({
                rows: chainRows(12), focus: "c.v0",
                objects: { depth: { view, allLevels: true }, operations: { modificationsOnly: true } },
            });
            expect(notice(r)).toBe(UI_TEXT.notInFill);
        });
    }

    it("перемикання вигляду: плашка переходить разом із виглядом", () => {
        const r = open(procChain(12), "c.t0", "graph");
        expect(notice(r)).toBe(UI_TEXT.depthCut(10));
        click(button(r, UI_TEXT.viewList));
        expect(notice(r)).toBe(UI_TEXT.depthCutTable(10));
        click(button(r, UI_TEXT.viewMatrix));
        expect(notice(r)).toBe(UI_TEXT.depthCutTable(10));
        click(button(r, UI_TEXT.viewGraph));
        expect(notice(r)).toBe(UI_TEXT.depthCut(10));
    });
});

describe("підказка «Вибрати ланцюжок»", () => {
    const btn = (r: ReturnType<typeof openReport>): HTMLButtonElement => button(r, UI_TEXT.selectLineage);

    it("ланцюжок обрізано — підказка каже, що передано лише показані рівні; крапки немає", () => {
        const r = open(procChain(12), "c.t0", "list");
        click(btn(r));
        r.flush();
        expect(btn(r).title).toContain(UI_TEXT.lineageDepthCut(10));
        expect(btn(r).classList.contains("dl-warn")).toBe(false);
        // Передано лише 10 рівнів: зв'язки до c.t11 / c.p11 і далі — ні.
        const ids = filterIds(r)!;
        const beyond = r.rows.filter(x => /\.(t|p)1[12]$/.test(String(x.source)) || /\.(t|p)1[12]$/.test(String(x.target))).map(x => Number(x.linkId));
        for (const id of beyond) expect(ids).not.toContain(id);
    });

    it("не обрізано або кнопку вимкнено — без цього речення", () => {
        const r = open(procChain(10), "c.t0", "graph");
        click(btn(r));
        r.flush();
        expect(btn(r).title).not.toContain(UI_TEXT.lineageDepthCut(10));
        document.body.replaceChildren();
        const r2 = open(procChain(12), "c.t0", "graph");
        expect(btn(r2).title).toBe(UI_TEXT.selectLineageHint);
    });

    it("глибина 3 — без цього речення", () => {
        const r = open(procChain(12), "c.t0", "graph", { downstream: 3 });
        click(btn(r));
        r.flush();
        // Інші пояснення (скільки значень передано) лишаються, речення про межу — ні.
        expect(btn(r).title).not.toContain(UI_TEXT.lineageDepthCut(10));
    });
});
