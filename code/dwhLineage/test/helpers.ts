import { buildGraph, BuildOptions, DEFAULT_BUILD, EdgeRow, Graph, OP } from "../src/graph";

/** Короткий запис прапорців: "s" select, "i" insert, "u" update, "d" delete, "t" truncate, "c" call. */
const BIT: Record<string, number> = { s: OP.S, i: OP.I, u: OP.U, d: OP.D, t: OP.TR, c: OP.C };

export function ops(flags: string): number {
    return flags.split("").reduce((m, ch) => m | BIT[ch], 0);
}

/**
 * Рядки lineage з кортежів [Source, Target, LineageType, прапорці?].
 * Якщо прапорці не вказані — поле ops не задається (як коли flag-поля не підключені у візуалі).
 */
export function rows(list: [string, string, string, string?][]): EdgeRow[] {
    return list.map(([source, target, lineageType, f], rowIndex) => ({
        source, target, lineageType, rowIndex,
        ...(f === undefined ? {} : { ops: ops(f) }),
    }));
}

export function graph(list: [string, string, string, string?][], opt: Partial<BuildOptions> = {}): Graph {
    return buildGraph(rows(list), { ...DEFAULT_BUILD, ...opt });
}

/** Ребро як рядок "from>to:kind:ops" — зручно порівнювати набори ребер. */
export function edgeList(g: Graph): string[] {
    return Array.from(g.edges.values())
        .map(e => `${e.source}>${e.target}:${e.kind}:${e.ops}`)
        .sort();
}

/** Демо-DWH, близький до тестових даних демо-сторінки. */
export const DEMO: [string, string, string, string?][] = [
    ["stg.Customers", "etl.usp_Load_DimCustomer", "TP", "s"],
    ["dw.DimCustomer", "etl.usp_Load_DimCustomer", "TP", "iu"],
    ["stg.Orders", "etl.usp_Load_FactSales", "TP", "s"],
    ["dw.DimCustomer", "etl.usp_Load_FactSales", "TP", "s"],
    ["dw.FactSales", "etl.usp_Load_FactSales", "TP", "id"],
    ["dw.FactSales", "etl.usp_Update_DimCustomer_Scd", "TP", "s"],
    ["dw.DimCustomer", "etl.usp_Update_DimCustomer_Scd", "TP", "siu"],
    ["etl.usp_Load_All", "etl.usp_Load_FactSales", "PP", "c"],
    ["dw.FactSales", "dw.vw_FactSales_Enriched", "TV", "s"],
    ["dw.vw_FactSales_Enriched", "dw.vw_Sales_Daily", "VV", "s"],
    ["dw.vw_FactSales_Enriched", "mart.usp_Build_SalesAgg", "VP", "s"],
    ["mart.SalesAgg", "mart.usp_Build_SalesAgg", "TP", "ti"],
    ["mart.SalesAgg", "rpt.vw_Sales_KPI", "TV", "s"],
    ["rpt.vw_Sales_KPI", "rpt.usp_Export_Kpi", "VP", "s"],
    ["rpt.KpiSnapshot", "rpt.usp_Export_Kpi", "TP", "i"],
    ["mart.SalesAgg", "rpt.vw_Region_01", "TV", "s"],
    ["mart.SalesAgg", "rpt.vw_Region_02", "TV", "s"],
];
