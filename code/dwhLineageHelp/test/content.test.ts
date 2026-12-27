import { describe, expect, it } from "vitest";
import { GROUPS, SCENARIOS } from "../src/content";
import { sampleGraph } from "../src/samples";

describe("вбудований вміст довідки", () => {
    it("перша картка — загальний вступ", () => {
        expect(SCENARIOS[0].id).toBe("about");
        expect(SCENARIOS[0].bullets).toBe(true);
    });

    it("ідентифікатори розділів унікальні й без крапок", () => {
        const ids = SCENARIOS.map(s => s.id);
        expect(new Set(ids).size).toBe(ids.length);
        ids.forEach(id => expect(id).toMatch(/^[a-z]+$/));
    });

    it("прибрано розділи про свої скріншоти і швидкість", () => {
        const ids = SCENARIOS.map(s => s.id);
        expect(ids).not.toContain("howto");
        expect(ids).not.toContain("perf");
    });

    it("кожен розділ має групу зі списку, заголовок, вступ, кроки та ілюстрацію", () => {
        SCENARIOS.forEach(s => {
            expect(GROUPS).toContain(s.group);
            expect(s.title.length).toBeGreaterThan(3);
            expect(s.intro.length).toBeGreaterThan(10);
            expect(s.steps.length).toBeGreaterThanOrEqual(3);
            expect(s.frame).toBeDefined();
        });
    });

    it("тексти не згадують скріншоти, Excel чи «живий приклад»", () => {
        const all = SCENARIOS.map(s => [s.title, s.intro, s.tip || "", s.caption || "", ...s.steps].join(" ")).join(" ").toLowerCase();
        ["свої скріншоти", "скріншотом з вашого", "xlsx", "excel-шаблон", "живий приклад", "help-images"].forEach(w => expect(all).not.toContain(w));
    });

    it("картка впливу — про будь-який об'єкт, а межі візуалу — у панелі форматування", () => {
        expect(SCENARIOS.find(s => s.id === "impact").title).toBe("Що зачепить зміна об'єкта");
        expect(SCENARIOS.find(s => s.id === "settings").steps.join(" ")).toContain("Межі візуалу");
    });

    it("демонстрації посилаються на об'єкти, що є в тестових даних", () => {
        SCENARIOS.forEach(s => {
            if (!s.frame || s.frame.kind !== "live") return;
            const g = sampleGraph(s.frame.sample);
            if (s.frame.state.focus) expect(g.nodes.has(s.frame.state.focus), `${s.id}: ${s.frame.state.focus}`).toBe(true);
            if (s.frame.hover) expect(g.nodes.has(s.frame.hover), `${s.id}: ${s.frame.hover}`).toBe(true);
        });
    });

    it("тестові дані мають розмір, дати й видалені об'єкти, щоб розділи про них були наочними", () => {
        const g = sampleGraph("dwh");
        expect(g.hasSizes).toBe(true);
        expect(g.hasModified).toBe(true);
        expect(g.hasDeleted).toBe(true);
    });

    it("хаб для прикладу запобіжника більший за ліміт прикладу", () => {
        expect(sampleGraph("hub").nodes.get("dw.DimDate").children.size).toBe(70);
    });
});

describe("розділ «Як це працює»", () => {
    it("остання група, не перша й не друга, з усіма етапами", () => {
        const how = SCENARIOS.filter(s => s.group === "Як це працює").map(s => s.id);
        expect(GROUPS[GROUPS.length - 1]).toBe("Як це працює");
        expect(how).toEqual(["pipeline", "reading", "building", "traversal", "ordering", "routing", "rendering", "pbivisuals", "chainfilter", "devstory"]);
        expect(SCENARIOS.slice(0, 2).every(s => s.group !== "Як це працює")).toBe(true);
    });
});

describe("сторінки про кросфільтрацію й розробку", () => {
    const card = (id: string) => SCENARIOS.find(s => s.id === id);
    it("«Кросфільтрація і «Вибрати ланцюжок»» пояснює фільтр за ІД, запасний шлях і перемикач кнопки", () => {
        const text = card("chainfilter").steps.join(" ");
        for (const w of ["ІД зв'язку", "обидва", "один фільтр", "поза ланцюжком", "закладках", "сховати", "Клік по вузлу", "ігнорує"]) expect(text).toContain(w);
        expect(card("chainfilter").frame).toEqual({ kind: "schema", draw: "chainflow" });
    });
    it("«Як розроблявся» згадує останні версії й актуальну кількість тестів", () => {
        const text = card("devstory").steps.join(" ");
        for (const v of ["1.23", "1.24", "1.25", "1.26", "1.27", "1.28", "1.29", "1.31", "1.32", "1.33", "1.34", "1.35"]) expect(text).toContain(v);
        expect(text).toContain("476 автотестів");
    });
});
