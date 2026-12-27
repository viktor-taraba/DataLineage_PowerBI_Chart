import { describe, expect, it } from "vitest";
import {
    computeLineage, defaultFocus, edgeKind, fillChainGraph, inFillChain,
    OP, opsLabel, opsText, searchNodes, splitName, nodeStats, countByType,
} from "../src/graph";
import { DEMO, edgeList, graph } from "./helpers";

describe("splitName", () => {
    it("відділяє схему за останньою крапкою", () => {
        expect(splitName("dw.FactSales")).toEqual({ schema: "dw", name: "FactSales" });
        expect(splitName("DWH.dw.FactSales")).toEqual({ schema: "DWH.dw", name: "FactSales" });
    });
    it("прибирає квадратні дужки", () => {
        expect(splitName("[dw].[Fact Sales]")).toEqual({ schema: "dw", name: "Fact Sales" });
    });
    it("назва без схеми", () => {
        expect(splitName("FactSales")).toEqual({ schema: "", name: "FactSales" });
    });
});

describe("типи вузлів з LineageType", () => {
    it("перша літера — тип Source, друга — тип Target", () => {
        const g = graph([["dw.T1", "dw.V1", "TV"], ["dw.V1", "etl.P1", "VP"]]);
        expect(g.nodes.get("dw.T1").type).toBe("T");
        expect(g.nodes.get("dw.V1").type).toBe("V");
        expect(g.nodes.get("etl.P1").type).toBe("P");
    });
    it("невідома літера дає тип U, який уточнюється з інших рядків", () => {
        const g = graph([["x.A", "x.B", "?P"], ["x.A", "x.C", "TV"]]);
        expect(g.nodes.get("x.A").type).toBe("T");
        const g2 = graph([["x.A", "x.B", "XP"]]);
        expect(g2.nodes.get("x.A").type).toBe("U");
    });
    it("регістр коду не має значення", () => {
        const g = graph([["a.T", "a.P", "tp", "s"]]);
        expect(g.nodes.get("a.T").type).toBe("T");
        expect(g.nodes.get("a.P").type).toBe("P");
    });
});

describe("ребра з прапорців", () => {
    it("select у рядку TP — читання таблиця → процедура", () => {
        const g = graph([["dw.T", "etl.P", "TP", "s"]]);
        expect(edgeList(g)).toEqual([`dw.T>etl.P:read:${OP.S}`]);
    });

    it("модифікація в рядку TP розвертається: процедура → таблиця", () => {
        const g = graph([["dw.T", "etl.P", "TP", "id"]]);
        expect(edgeList(g)).toEqual([`etl.P>dw.T:write:${OP.I | OP.D}`]);
        expect(g.nodes.get("dw.T").parents.has("etl.P")).toBe(true);
        expect(g.nodes.get("dw.T").children.size).toBe(0);
    });

    it("кожна операція модифікації окремо теж дає розворот", () => {
        for (const f of ["i", "u", "d", "t"]) {
            const g = graph([["dw.T", "etl.P", "TP", f]]);
            const e = Array.from(g.edges.values());
            expect(e).toHaveLength(1);
            expect(e[0]).toMatchObject({ source: "etl.P", target: "dw.T", kind: "write" });
        }
    });

    it("select + модифікація в одному рядку зливаються в одне ребро модифікації з S", () => {
        const g = graph([["dw.T", "etl.P", "TP", "siu"]]);
        expect(edgeList(g)).toEqual([`etl.P>dw.T:write:${OP.S | OP.I | OP.U}`]);
        // зустрічного ребра читання немає ні в ребрах, ні в списках сусідів
        expect(g.nodes.get("dw.T").children.has("etl.P")).toBe(false);
        expect(g.nodes.get("etl.P").parents.has("dw.T")).toBe(false);
    });

    it("select і модифікація з різних рядків теж зливаються", () => {
        const g = graph([["dw.T", "etl.P", "TP", "s"], ["dw.T", "etl.P", "TP", "d"]]);
        expect(edgeList(g)).toEqual([`etl.P>dw.T:write:${OP.S | OP.D}`]);
    });

    it("дублікати рядків об'єднують прапорці через OR", () => {
        const g = graph([["dw.T", "etl.P", "TP", "i"], ["dw.T", "etl.P", "TP", "u"], ["dw.T", "etl.P", "TP", "i"]]);
        expect(edgeList(g)).toEqual([`etl.P>dw.T:write:${OP.I | OP.U}`]);
    });

    it("flipWrites = false лишає напрямок як у даних", () => {
        const g = graph([["etl.P", "dw.T", "PT", "i"]], { flipWrites: false });
        expect(edgeList(g)).toEqual([`etl.P>dw.T:write:${OP.I}`]);
        const g2 = graph([["dw.T", "etl.P", "TP", "i"]], { flipWrites: false });
        expect(edgeList(g2)).toEqual([`dw.T>etl.P:write:${OP.I}`]);
    });

    it("рядок PT із модифікацією не розвертається", () => {
        const g = graph([["etl.P", "dw.T", "PT", "i"]]);
        expect(edgeList(g)).toEqual([`etl.P>dw.T:write:${OP.I}`]);
    });

    it("select у TV / VV — залежність view", () => {
        const g = graph([["dw.T", "dw.V", "TV", "s"], ["dw.V", "dw.V2", "VV", "s"]]);
        expect(edgeList(g)).toEqual([`dw.T>dw.V:dep:${OP.S}`, `dw.V>dw.V2:dep:${OP.S}`]);
    });
});

describe("виклики процедур", () => {
    it("flagcall — ребро виклику в напрямку даних", () => {
        const g = graph([["etl.Main", "etl.Child", "PP", "c"]]);
        expect(edgeList(g)).toEqual([`etl.Main>etl.Child:call:${OP.C}`]);
    });
    it("reverseCalls розвертає виклик", () => {
        const g = graph([["etl.Main", "etl.Child", "PP", "c"]], { reverseCalls: true });
        expect(edgeList(g)).toEqual([`etl.Child>etl.Main:call:${OP.C}`]);
    });
    it("includeCalls = false прибирає виклики, але лишає вузли", () => {
        const g = graph([["etl.Main", "etl.Child", "PP", "c"]], { includeCalls: false });
        expect(g.edges.size).toBe(0);
        expect(g.nodes.has("etl.Main")).toBe(true);
    });
    it("без прапорців PP вважається викликом і теж вимикається includeCalls", () => {
        expect(edgeList(graph([["etl.A", "etl.B", "PP"]]))).toEqual(["etl.A>etl.B:call:0"]);
        expect(graph([["etl.A", "etl.B", "PP"]], { includeCalls: false }).edges.size).toBe(0);
    });
});

describe("без прапорців — тип за літерами", () => {
    it("edgeKind", () => {
        expect(edgeKind("T", "P")).toBe("read");
        expect(edgeKind("V", "P")).toBe("read");
        expect(edgeKind("P", "T")).toBe("write");
        expect(edgeKind("P", "U")).toBe("write");
        expect(edgeKind("P", "P")).toBe("call");
        expect(edgeKind("T", "V")).toBe("dep");
        expect(edgeKind("V", "V")).toBe("dep");
    });
    it("поля прапорців не підключені: hasOps = false, напрямок як у даних", () => {
        const g = graph([["dw.T", "etl.P", "TP"], ["etl.P", "dw.T2", "PT"]]);
        expect(g.hasOps).toBe(false);
        expect(edgeList(g)).toEqual(["dw.T>etl.P:read:0", "etl.P>dw.T2:write:0"]);
    });
    it("усі прапорці 0 — теж тип за літерами", () => {
        const g = graph([["dw.T", "etl.P", "TP", ""]]);
        expect(g.hasOps).toBe(true);
        expect(edgeList(g)).toEqual(["dw.T>etl.P:read:0"]);
    });
    it("зустрічні TP і PT без прапорців зливаються в модифікацію", () => {
        const g = graph([["dw.T", "etl.P", "TP"], ["etl.P", "dw.T", "PT"]]);
        expect(edgeList(g)).toEqual([`etl.P>dw.T:write:${OP.S}`]);
    });
});

describe("інше в побудові графа", () => {
    it("посилання об'єкта на себе ігнорується", () => {
        const g = graph([["etl.P", "etl.P", "PP", "c"]]);
        expect(g.edges.size).toBe(0);
        expect(g.nodes.size).toBe(1);
    });
    it("рядки з порожнім Source або Target пропускаються", () => {
        const g = graph([["", "etl.P", "TP", "s"], ["dw.T", "", "TP", "s"]]);
        expect(g.nodes.size).toBe(0);
    });
    it("вузол пам'ятає індекси своїх рядків для cross-filter", () => {
        const g = graph([["dw.T", "etl.P", "TP", "s"], ["dw.T", "dw.V", "TV", "s"]]);
        expect(g.nodes.get("dw.T").rows).toEqual([0, 1]);
        expect(g.nodes.get("etl.P").rows).toEqual([0]);
    });
});

describe("підписи операцій", () => {
    it("opsLabel у фіксованому порядку S, I, U, D, TR, C", () => {
        expect(opsLabel(OP.D | OP.I)).toBe("I·D");
        expect(opsLabel(OP.U | OP.S | OP.I)).toBe("S·I·U");
        expect(opsLabel(OP.TR | OP.I)).toBe("I·TR");
        expect(opsLabel(0)).toBe("");
    });
    it("opsText", () => {
        expect(opsText(OP.I | OP.D)).toBe("insert, delete");
    });
});

describe("computeLineage", () => {
    // stg.A → P1 → T1 → V1 → V2, а також stg.B → P1
    const chain = graph([
        ["stg.A", "etl.P1", "TP", "s"],
        ["stg.B", "etl.P1", "TP", "s"],
        ["dw.T1", "etl.P1", "TP", "i"],
        ["dw.T1", "dw.V1", "TV", "s"],
        ["dw.V1", "dw.V2", "VV", "s"],
    ]);

    it("рівні зі знаком: вгору від'ємні, вниз додатні", () => {
        const lin = computeLineage(chain, "dw.T1", 5, 5);
        expect(Object.fromEntries(lin.level)).toEqual({
            "dw.T1": 0, "etl.P1": -1, "stg.A": -2, "stg.B": -2, "dw.V1": 1, "dw.V2": 2,
        });
        expect(lin.totalUp).toBe(3);
        expect(lin.totalDown).toBe(2);
        expect(lin.maxUp).toBe(2);
        expect(lin.maxDown).toBe(2);
    });

    it("обмеження глибини і бейджі «ще далі»", () => {
        const lin = computeLineage(chain, "dw.T1", 1, 1);
        expect(Array.from(lin.level.keys()).sort()).toEqual(["dw.T1", "dw.V1", "etl.P1"]);
        expect(lin.hiddenBeyond.get("etl.P1")).toBe(2); // stg.A і stg.B за межею
        expect(lin.hiddenBeyond.get("dw.V1")).toBe(1); // dw.V2
        // totals і max рахуються без обмеження глибини
        expect(lin.totalUp).toBe(3);
        expect(lin.maxDown).toBe(2);
    });

    it("глибина 0 — лише фокус", () => {
        const lin = computeLineage(chain, "dw.T1", 0, 0);
        expect(Array.from(lin.level.keys())).toEqual(["dw.T1"]);
    });

    it("Infinity — усі рівні, бейджів немає", () => {
        const lin = computeLineage(chain, "dw.T1", Infinity, Infinity);
        expect(lin.level.size).toBe(6);
        expect(lin.hiddenBeyond.size).toBe(0);
    });

    it("цикл не зациклює обхід, а вузол в обох напрямках лишається вгорі", () => {
        const g = graph(DEMO);
        const lin = computeLineage(g, "dw.FactSales", Infinity, Infinity);
        // SCD-процедура читає FactSales (вниз) і модифікує DimCustomer, з якого наповнюється FactSales (вгору)
        expect(lin.level.get("dw.DimCustomer")).toBe(-2);
        expect(lin.level.get("etl.usp_Update_DimCustomer_Scd")).toBeLessThan(0);
        expect(lin.level.get("dw.FactSales")).toBe(0);
    });

    it("defaultFocus — вузол з найбільшою кількістю зв'язків", () => {
        expect(defaultFocus(chain)).toBe("etl.P1");
        expect(defaultFocus(graph([]))).toBeNull();
    });
});

describe("fillChainGraph — режим «тільки модифікації»", () => {
    const g = graph(DEMO);
    const fill = fillChainGraph(g);
    const kept = edgeList(fill);

    it("усі ребра модифікації лишаються", () => {
        const writes = edgeList(g).filter(e => e.includes(":write:"));
        for (const w of writes) expect(kept).toContain(w);
    });

    it("читання вхідних даних завантажувача лишається", () => {
        expect(kept).toContain(`stg.Orders>etl.usp_Load_FactSales:read:${OP.S}`);
    });

    it("view, що є входом ETL-процедури, і ланцюжок до нього лишаються", () => {
        expect(kept).toContain(`dw.FactSales>dw.vw_FactSales_Enriched:dep:${OP.S}`);
        expect(kept).toContain(`dw.vw_FactSales_Enriched>mart.usp_Build_SalesAgg:read:${OP.S}`);
        expect(kept).toContain(`mart.SalesAgg>rpt.vw_Sales_KPI:dep:${OP.S}`);
    });

    it("виклик процедури-оркестратора лишається", () => {
        expect(kept).toContain(`etl.usp_Load_All>etl.usp_Load_FactSales:call:${OP.C}`);
    });

    it("звітні views, що ні в що не пишуть, ховаються", () => {
        expect(kept.some(e => e.includes("vw_Sales_Daily"))).toBe(false);
        expect(kept.some(e => e.includes("vw_Region_01"))).toBe(false);
        expect(inFillChain(fill, "rpt.vw_Region_01")).toBe(false);
        expect(inFillChain(fill, "dw.FactSales")).toBe(true);
    });

    it("усі вузли зберігаються, щоб працювали пошук і фокус", () => {
        expect(fill.nodes.size).toBe(g.nodes.size);
        expect(fill.nodes.get("rpt.vw_Region_01").parents.size).toBe(0);
    });

    it("сусіди узгоджені з ребрами й повний граф не змінюється", () => {
        fill.nodes.forEach(n => {
            n.children.forEach(c => expect(fill.edges.has(n.id + "\u0001" + c)).toBe(true));
        });
        expect(g.nodes.get("mart.SalesAgg").children.has("rpt.vw_Region_01")).toBe(true);
    });

    it("lineage у підграфі: вниз від FactSales немає звітних views", () => {
        const lin = computeLineage(fill, "dw.FactSales", Infinity, Infinity);
        expect(lin.level.has("rpt.vw_Region_02")).toBe(false);
        expect(lin.level.has("rpt.KpiSnapshot")).toBe(true);
        expect(lin.level.has("stg.Orders")).toBe(true);
    });

    it("граф без модифікацій стає порожнім за ребрами", () => {
        const f = fillChainGraph(graph([["dw.T", "dw.V", "TV", "s"], ["dw.V", "etl.P", "VP", "s"]]));
        expect(f.edges.size).toBe(0);
    });
});

describe("searchNodes — пошук за назвою і типом", () => {
    const g = graph([
        ["stg.Orders", "etl.usp_Load_Orders", "TP", "s"],
        ["dw.Orders", "etl.usp_Load_Orders", "TP", "i"],
        ["dw.Orders", "dw.vw_Orders", "TV", "s"],
        ["dw.Orders", "rpt.vw_OrdersDaily", "TV", "s"],
        ["dw.Orders", "mart.usp_Build_Orders", "TP", "s"],
        ["dw.Customers", "rpt.vw_OrdersDaily", "TV", "s"],
    ]);
    const ids = (r: { hits: { id: string }[] }): string[] => r.hits.map(h => h.id);

    it("знаходить за частиною назви без урахування регістру", () => {
        const r = searchNodes(g, "orders", null);
        expect(r.total).toBe(6);
        expect(ids(r)).toContain("rpt.vw_OrdersDaily");
    });

    it("точний збіг назви — першим, далі ті, що починаються із запиту", () => {
        const r = searchNodes(g, "orders", null);
        expect(ids(r).slice(0, 2)).toEqual(["dw.Orders", "stg.Orders"]);
    });

    it("фільтр типів обмежує результати", () => {
        expect(ids(searchNodes(g, "orders", new Set(["P"])))).toEqual(["etl.usp_Load_Orders", "mart.usp_Build_Orders"]);
        expect(searchNodes(g, "orders", new Set(["V"])).total).toBe(2);
        expect(searchNodes(g, "orders", new Set(["T", "V"])).total).toBe(4);
    });

    it("порожній запит з фільтром — перегляд за кількістю зв'язків", () => {
        const r = searchNodes(g, "", new Set(["T"]));
        expect(r.total).toBe(3);
        expect(r.hits[0].id).toBe("dw.Orders");
    });

    it("limit обмежує показ, total — ні", () => {
        const r = searchNodes(g, "", null, 2);
        expect(r.hits).toHaveLength(2);
        expect(r.total).toBe(g.nodes.size);
    });

    it("нічого не знайдено", () => {
        expect(searchNodes(g, "nothing", null)).toEqual({ hits: [], total: 0 });
    });
});

describe("nodeStats — розбивка зв'язків за типами", () => {
    const g = graph([
        ["stg.A", "etl.P1", "TP", "s"],
        ["stg.B", "etl.P1", "TP", "s"],
        ["dw.T1", "etl.P1", "TP", "i"],
        ["dw.T1", "dw.V1", "TV", "s"],
        ["dw.T1", "mart.P2", "TP", "s"],
        ["mart.T2", "mart.P2", "TP", "ti"],
        ["dw.V1", "dw.V2", "VV", "s"],
    ]);

    it("прямі джерела й залежні за типами", () => {
        const st = nodeStats(g, "dw.T1");
        expect(st.directUp).toEqual({ T: 0, V: 0, P: 1, U: 0, total: 1 });
        expect(st.directDown).toEqual({ T: 0, V: 1, P: 1, U: 0, total: 2 });
    });

    it("увесь ланцюжок за типами і кількість рівнів", () => {
        const st = nodeStats(g, "dw.T1");
        expect(st.allUp).toEqual({ T: 2, V: 0, P: 1, U: 0, total: 3 });
        expect(st.allDown).toEqual({ T: 1, V: 2, P: 1, U: 0, total: 4 });
        expect(st.depthUp).toBe(2);
        expect(st.depthDown).toBe(2);
    });

    it("countByType пропускає невідомі id", () => {
        expect(countByType(g, ["stg.A", "nope", "dw.V1"])).toEqual({ T: 1, V: 1, P: 0, U: 0, total: 2 });
    });
});

describe("computeLineage — точкове розгортання об'єкта", () => {
    // Фокус dw.F наповнюють дві процедури; кожна читає свої таблиці; stg.A1 сама наповнюється з src.X.
    const g = graph([
        ["dw.F", "etl.P1", "TP", "i"],
        ["dw.F", "etl.P2", "TP", "i"],
        ["stg.A1", "etl.P1", "TP", "s"],
        ["stg.A2", "etl.P1", "TP", "s"],
        ["stg.B1", "etl.P2", "TP", "s"],
        ["stg.A1", "etl.L", "TP", "i"],
        ["src.X", "etl.L", "TP", "s"],
        ["dw.F", "dw.V1", "TV", "s"],
        ["dw.V1", "rpt.V2", "VV", "s"],
        ["dw.V1", "rpt.V3", "VV", "s"],
    ]);

    it("без розгортань — бейджі «ще далі» на межі глибини", () => {
        const lin = computeLineage(g, "dw.F", 1, 1);
        expect(lin.hiddenBeyond.get("etl.P1")).toBe(2);
        expect(lin.hiddenBeyond.get("etl.P2")).toBe(1);
        expect(lin.hiddenBeyond.get("dw.V1")).toBe(2);
        expect(lin.expandedShown.size).toBe(0);
    });

    it("розгортається лише обраний об'єкт, а не весь рівень", () => {
        const lin = computeLineage(g, "dw.F", 1, 1, new Set(["etl.P1"]));
        expect(lin.level.get("stg.A1")).toBe(-2);
        expect(lin.level.get("stg.A2")).toBe(-2);
        expect(lin.level.has("stg.B1")).toBe(false); // джерело іншої процедури того ж рівня
        expect(lin.hiddenBeyond.has("etl.P1")).toBe(false);
        expect(lin.hiddenBeyond.get("etl.P2")).toBe(1);
        expect(lin.expandedShown.has("etl.P1")).toBe(true);
    });

    it("додані об'єкти можна розгортати далі", () => {
        const one = computeLineage(g, "dw.F", 1, 1, new Set(["etl.P1"]));
        expect(one.hiddenBeyond.get("stg.A1")).toBe(1); // її наповнює etl.L
        const two = computeLineage(g, "dw.F", 1, 1, new Set(["etl.P1", "stg.A1"]));
        expect(two.level.get("etl.L")).toBe(-3);
        expect(two.hiddenBeyond.get("etl.L")).toBe(1); // src.X
        const three = computeLineage(g, "dw.F", 1, 1, new Set(["etl.P1", "stg.A1", "etl.L"]));
        expect(three.level.get("src.X")).toBe(-4);
    });

    it("порядок у наборі не має значення (нерухома точка)", () => {
        const a = computeLineage(g, "dw.F", 1, 1, new Set(["etl.L", "stg.A1", "etl.P1"]));
        const b = computeLineage(g, "dw.F", 1, 1, new Set(["etl.P1", "stg.A1", "etl.L"]));
        expect(Object.fromEntries(a.level)).toEqual(Object.fromEntries(b.level));
    });

    it("праворуч розгортаються залежні", () => {
        const lin = computeLineage(g, "dw.F", 1, 1, new Set(["dw.V1"]));
        expect(lin.level.get("rpt.V2")).toBe(2);
        expect(lin.level.get("rpt.V3")).toBe(2);
    });

    it("фокус і об'єкти поза ланцюжком у наборі ігноруються", () => {
        const lin = computeLineage(g, "dw.F", 1, 1, new Set(["dw.F", "stg.A1", "nope"]));
        expect(lin.level.has("src.X")).toBe(false); // stg.A1 не в ланцюжку — її розгортання не діє
        expect(lin.expandedShown.size).toBe(0);
    });

    it("без розгортань результат як і раніше", () => {
        const a = computeLineage(g, "dw.F", 1, 1);
        const b = computeLineage(g, "dw.F", 1, 1, new Set());
        expect(Object.fromEntries(a.level)).toEqual(Object.fromEntries(b.level));
    });
});
