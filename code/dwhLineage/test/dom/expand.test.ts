// @vitest-environment jsdom
/** Етап 2.2 у візуалі: розгорнуте «+N» не ховається під «+N ще»; «−» повертає попередній вигляд. */
import { afterEach, describe, expect, it } from "vitest";
import type { FakeRow } from "../fake-host";
import { badge, click, nodeIds, openReport, root, rowsFrom, text, UI_TEXT } from "./ui";

afterEach(() => { document.body.replaceChildren(); });

const pad = (i: number): string => String(i).padStart(2, "0");
const pillText = (r: ReturnType<typeof openReport>): string[] => Array.from(root(r).querySelectorAll(".dl-pill")).map(p => text(p));

function fanRows(nA: number, nB: number): FakeRow[] {
    const l = ["s.F > s.A : TT", "s.F > s.B : TT"];
    for (let i = 0; i < nA; i++) l.push(`s.A > a.x${pad(i)} : TT`);
    for (let i = 0; i < nB; i++) l.push(`s.B > b.y${pad(i)} : TT`);
    return rowsFrom(l);
}

describe("«+N» у колонку, де вже є ліміт", () => {
    it("вниз: друге «+N» у ту саму колонку показує нові об'єкти й не ховає попередні", () => {
        const r = openReport({ rows: fanRows(15, 5), focus: "s.F", objects: { depth: { downstream: 1 } } });
        click(badge(r, "s.A", "down")!);
        expect(nodeIds(r).filter(id => id.startsWith("a.")).length).toBe(15);
        const before = nodeIds(r);
        click(badge(r, "s.B", "down")!);
        expect(text(badge(r, "s.B", "down"))).toBe("−");
        for (let i = 0; i < 5; i++) expect(nodeIds(r)).toContain(`b.y${pad(i)}`);
        for (const id of before) expect(nodeIds(r)).toContain(id);
        expect(pillText(r)).toEqual([]);
        // «−» повертає вигляд до другого кліку.
        click(badge(r, "s.B", "down")!);
        expect(nodeIds(r).sort()).toEqual(before.sort());
    });

    it("більше за 15 + 15: решта в «+N ще» з правильним числом", () => {
        const r = openReport({ rows: fanRows(25, 10), focus: "s.F", objects: { depth: { downstream: 1 } } });
        click(badge(r, "s.A", "down")!);
        click(badge(r, "s.B", "down")!);
        expect(nodeIds(r).filter(id => id.startsWith("b.")).length).toBe(10);
        expect(nodeIds(r).filter(id => id.startsWith("a.")).length).toBe(20);
        expect(pillText(r)).toEqual([UI_TEXT.more(5)]);
    });

    it("бічне «+N» у повну колонку показує бічні входи", () => {
        const l = ["s.F > etl.P2 : PP c"];
        for (let i = 0; i < 15; i++) l.push(`s.F > t.t${pad(i)} : TT`);
        for (let i = 0; i < 3; i++) l.push(`etl.S${i} > etl.P2 : PP c`);
        const r = openReport({ rows: rowsFrom(l), focus: "s.F", objects: { depth: { downstream: 1 } } });
        const before = nodeIds(r);
        expect(before).toContain("etl.P2");
        click(badge(r, "etl.P2", "side")!);
        expect(text(badge(r, "etl.P2", "side"))).toBe("−");
        for (let i = 0; i < 3; i++) expect(nodeIds(r)).toContain(`etl.S${i}`);
        for (const id of before) expect(nodeIds(r)).toContain(id);
        expect(pillText(r)).toEqual([UI_TEXT.more(1)]);
        click(badge(r, "etl.P2", "side")!);
        expect(nodeIds(r).sort()).toEqual(before.sort());
    });

    it("«+N ще» після розгортань розгортає колонку повністю, як раніше", () => {
        const r = openReport({ rows: fanRows(25, 10), focus: "s.F", objects: { depth: { downstream: 1 } } });
        click(badge(r, "s.A", "down")!);
        click(badge(r, "s.B", "down")!);
        click(root(r).querySelector(".dl-pill")!);
        expect(nodeIds(r).filter(id => /^[ab]\./.test(id)).length).toBe(35);
        expect(pillText(r)).toEqual([UI_TEXT.collapse]);
    });
});
