// @vitest-environment jsdom
/** visual.ts: тема (кнопка й панель форматування) і події renderingStarted / Finished / Failed. */
import { afterEach, describe, expect, it } from "vitest";
import { THEME_COLORS } from "../../src/theme";
import { UpdateType } from "../fake-host";
import { click, node, openReport, root, rowsFrom, saved } from "./ui";

afterEach(() => { document.body.replaceChildren(); });

const themeBtn = (r: ReturnType<typeof openReport>): HTMLButtonElement => root(r).querySelector(".dl-theme-btn") as HTMLButtonElement;
const isDark = (r: ReturnType<typeof openReport>): boolean => !!root(r).querySelector(".dwh-lineage.dl-dark");

describe("тема", () => {
    it("кнопка перемикає на темну, зберігає вибір, і після відкриття тема та сама", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        expect(isDark(r)).toBe(false);
        click(themeBtn(r));
        r.flush();
        expect(isDark(r)).toBe(true);
        expect(saved(r, "colors").theme).toBe("dark");
        r.reopen();
        r.flush();
        expect(isDark(r)).toBe(true);
        click(themeBtn(r));
        r.flush();
        expect(isDark(r)).toBe(false);
        expect(saved(r, "colors").theme).toBe("light");
    });

    it("тема з панелі форматування", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        r.format("colors", { theme: "dark" });
        expect(isDark(r)).toBe(true);
    });

    it("кольори теми підставляються, коли користувач їх не задавав", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        click(themeBtn(r));
        r.flush();
        const html = root(r).innerHTML.toLowerCase();
        expect(html).toContain(THEME_COLORS.dark.procedure.toLowerCase());
    });

    it("кольори, задані користувачем, лишаються після зміни теми", () => {
        const r = openReport({ focus: "etl.LoadSales", objects: { colors: { table: { solid: { color: "#123456" } } } } });
        expect(node(r, "dw.FactSales").outerHTML).toContain("#123456");
        click(themeBtn(r));
        r.flush();
        expect(isDark(r)).toBe(true);
        const html = root(r).innerHTML.toLowerCase();
        expect(html).toContain("#123456");
        // Колір таблиці користувача на вузлі в темній темі той самий, а кольори без змін — із темної теми.
        expect(node(r, "dw.FactSales").outerHTML).toContain("#123456");
        expect(node(r, "etl.LoadSales").outerHTML.toLowerCase()).toContain(THEME_COLORS.dark.procedure.toLowerCase());
    });
});

describe("події малювання", () => {
    it("кожен update — рівно один renderingStarted і один renderingFinished", () => {
        const r = openReport({ focus: "etl.LoadSales" });
        r.clearLog();
        r.update(UpdateType.Data);
        r.update(UpdateType.Resize);
        r.update(UpdateType.Style);
        r.format("layout", { fontSize: 13 });
        const seq = r.log.filter(c => c.method !== "persistProperties").map(c => c.method);
        // update, started, finished — по одному на кожен update
        const updates = seq.filter(m => m === "update").length;
        expect(r.calls("renderingStarted").length).toBe(updates);
        expect(r.calls("renderingFinished").length).toBe(updates);
        expect(r.calls("renderingFailed").length).toBe(0);
    });

    it("порція даних: renderingFinished один раз, без малювання", () => {
        const rows = rowsFrom(Array.from({ length: 30010 }, (_, i) => `a.t${i % 50} > a.u${i % 40} : TT`));
        const r = openReport({ rows, focus: "a.t1", manual: true });
        const ups = r.calls("update").length;
        expect(r.calls("renderingFinished").length).toBe(ups);
    });

    it("помилка під час update — renderingFailed, а не renderingFinished", () => {
        const bad = { toString(): string { throw new Error("зламаний рядок"); } };
        const rows = [...rowsFrom(["a.T > a.P : TP s"]), { source: bad as unknown as string, target: "a.P", type: "TP", linkId: 9 }];
        const r = openReport({ rows, focus: "a.P" });
        expect(r.lastError).toBeTruthy();
        expect(r.calls("renderingFailed").length).toBe(1);
        expect(String(r.calls("renderingFailed")[0].args[0])).toContain("зламаний рядок");
        expect(r.calls("renderingFinished").length).toBe(0);
    });
});
