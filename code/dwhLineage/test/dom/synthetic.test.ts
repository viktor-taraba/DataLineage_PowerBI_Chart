// @vitest-environment jsdom
/** Великий синтетичний набір: той самий seed — ті самі рядки; візуал читає всі порції й будує хаб. */
import { afterEach, describe, expect, it } from "vitest";
import { SYNTHETIC_HUB, syntheticRows } from "../synthetic";
import { messageTitle, nodeIds, notice, openReport } from "./ui";

afterEach(() => { document.body.replaceChildren(); });

describe("синтетичний набір", () => {
    it("детермінований і близько 95 тис. зв'язків", () => {
        const a = syntheticRows(), b = syntheticRows();
        expect(a.length).toBe(b.length);
        expect(a.length).toBeGreaterThan(90000);
        expect(a.length).toBeLessThan(100000);
        expect(a[12345]).toEqual(b[12345]);
        expect(syntheticRows(7)[100]).not.toEqual(a[100]);
    });

    it("візуал довантажує 4 порції й будує хаб із запобіжником колонки", () => {
        const r = openReport({ rows: syntheticRows(), focus: SYNTHETIC_HUB });
        expect(r.calls("fetchMoreData").length).toBe(3);
        expect(messageTitle(r)).toBe("");
        expect(nodeIds(r)).toContain(SYNTHETIC_HUB);
        expect(nodeIds(r).length).toBeLessThanOrEqual(1000);
        expect(r.calls("renderingFinished").length).toBe(r.calls("update").length);
        expect(typeof notice(r)).toBe("string");
    }, 60000);
});
