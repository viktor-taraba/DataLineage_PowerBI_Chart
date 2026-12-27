// Згенеровано scripts/sync-engine.py з ../dwhLineage — не редагуйте тут.
import { EdgeRow, OP } from "./graph";

// Демо-дані в конвенції таблиці lineage: рядок TP означає, що процедура використовує таблицю,
// а прапорці кажуть, як саме: s — select, i — insert, u — update, d — delete, t — truncate, c — call.
export const DEMO_EDGES: [string, string, string, string][] = [
    ["stg.Customers", "etl.usp_Load_DimCustomer", "TP", "s"], ["dw.DimCustomer", "etl.usp_Load_DimCustomer", "TP", "iu"],
    ["stg.Products", "etl.usp_Load_DimProduct", "TP", "s"], ["dw.DimProduct", "etl.usp_Load_DimProduct", "TP", "ti"],
    ["stg.Stores", "etl.usp_Load_DimStore", "TP", "s"], ["dw.DimStore", "etl.usp_Load_DimStore", "TP", "ti"],
    ["stg.Calendar", "etl.usp_Load_DimDate", "TP", "s"], ["dw.DimDate", "etl.usp_Load_DimDate", "TP", "i"],
    ["stg.Orders", "etl.usp_Load_FactSales", "TP", "s"], ["stg.OrderLines", "etl.usp_Load_FactSales", "TP", "s"],
    ["stg.Currency", "etl.usp_Load_FactSales", "TP", "s"], ["dw.DimCustomer", "etl.usp_Load_FactSales", "TP", "s"],
    ["dw.DimProduct", "etl.usp_Load_FactSales", "TP", "s"], ["dw.DimStore", "etl.usp_Load_FactSales", "TP", "s"],
    // видаляє останній місяць і вставляє заново
    ["dw.FactSales", "etl.usp_Load_FactSales", "TP", "id"],
    ["stg.Returns", "etl.usp_Load_FactReturns", "TP", "s"], ["dw.FactSales", "etl.usp_Load_FactReturns", "TP", "s"],
    ["dw.FactReturns", "etl.usp_Load_FactReturns", "TP", "ti"],
    // SCD2: читає й оновлює ту саму таблицю
    ["dw.FactSales", "etl.usp_Update_DimCustomer_Scd", "TP", "s"], ["dw.DimCustomer", "etl.usp_Update_DimCustomer_Scd", "TP", "siu"],
    ["etl.usp_Load_All", "etl.usp_Load_FactSales", "PP", "c"], ["etl.usp_Load_All", "etl.usp_Load_DimCustomer", "PP", "c"],
    ["etl.usp_Load_All", "etl.usp_Load_DimProduct", "PP", "c"],
    ["dw.FactSales", "dw.vw_FactSales_Enriched", "TV", "s"], ["dw.DimCustomer", "dw.vw_FactSales_Enriched", "TV", "s"],
    ["dw.DimProduct", "dw.vw_FactSales_Enriched", "TV", "s"], ["dw.FactReturns", "dw.vw_NetSales", "TV", "s"],
    ["dw.vw_FactSales_Enriched", "dw.vw_NetSales", "VV", "s"], ["dw.vw_FactSales_Enriched", "dw.vw_Sales_Daily", "VV", "s"],
    ["dw.DimStore", "mart.vw_Sales_ByRegion", "TV", "s"], ["dw.vw_Sales_Daily", "mart.vw_Sales_ByRegion", "VV", "s"],
    ["dw.vw_NetSales", "mart.usp_Build_SalesAgg", "VP", "s"], ["dw.DimDate", "mart.usp_Build_SalesAgg", "TP", "s"],
    ["mart.SalesAgg", "mart.usp_Build_SalesAgg", "TP", "ti"],
    ["dw.FactSales", "mart.usp_Build_CustomerLTV", "TP", "s"], ["dw.DimCustomer", "mart.usp_Build_CustomerLTV", "TP", "s"],
    ["mart.CustomerLTV", "mart.usp_Build_CustomerLTV", "TP", "du"],
    ["mart.usp_Build_All", "mart.usp_Build_SalesAgg", "PP", "c"], ["mart.usp_Build_All", "mart.usp_Build_CustomerLTV", "PP", "c"],
    ["mart.SalesAgg", "rpt.vw_Sales_KPI", "TV", "s"], ["mart.SalesAgg", "rpt.vw_Sales_Trend", "TV", "s"],
    ["mart.CustomerLTV", "rpt.vw_Customer_Segments", "TV", "s"],
    ["rpt.vw_Sales_KPI", "rpt.vw_Exec_Dashboard", "VV", "s"], ["rpt.vw_Customer_Segments", "rpt.vw_Exec_Dashboard", "VV", "s"],
    ["rpt.vw_Exec_Dashboard", "rpt.usp_Export_Exec", "VP", "s"], ["rpt.ExecSnapshot", "rpt.usp_Export_Exec", "TP", "i"],
];
for (let i = 1; i <= 18; i++) {
    DEMO_EDGES.push(["mart.SalesAgg", `rpt.vw_Region_${String(i).padStart(2, "0")}`, "TV", "s"]);
}

const BIT: Record<string, number> = { s: OP.S, i: OP.I, u: OP.U, d: OP.D, t: OP.TR, c: OP.C };
/** Детермінований псевдовипадок за назвою — щоб демо виглядало однаково при кожному запуску. */
function hash(s: string): number {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
}

/** Демо-кількість рядків: таблиці мільйони/тисячі, views — без даних (як зазвичай у DMV). */
function estimateRows(id: string, type: string): number | undefined {
    if (type !== "T") return undefined;
    const h = hash(id);
    const base = id.indexOf("Fact") >= 0 ? 5e6 : id.indexOf("Dim") >= 0 ? 4e4 : 2e5;
    return Math.round(base * (0.3 + (h % 1000) / 400));
}

/** Демо-розмір у МБ: рядки × типова ширина рядка (факти ширші за довідники). */
function demoSizeMb(id: string, type: string): number | undefined {
    const rows = estimateRows(id, type);
    if (rows === undefined) return undefined;
    const width = id.indexOf("Fact") >= 0 ? 140 : id.indexOf("Dim") >= 0 ? 320 : 90;
    return Math.round(rows * width / 1048576 * 10) / 10;
}

const DAY = 86400000;
const NOW = new Date(2026, 11, 22, 6, 30).getTime();

/**
 * Видалені об'єкти (поля «Source видалено» / «Target видалено» = 1): стара таблиця-джерело
 * і стара view з її залежною. За замовчуванням візуал їх не показує.
 */
export const DELETED_OBJECTS = new Set(["stg.Orders_Old", "dw.vw_Sales_Legacy", "rpt.vw_Exec_Old"]);

const ALL_EDGES: [string, string, string, string][] = [
    ...DEMO_EDGES,
    ["stg.Orders_Old", "etl.usp_Load_FactSales", "TP", "s"],
    ["dw.FactSales", "dw.vw_Sales_Legacy", "TV", "s"],
    ["dw.vw_Sales_Legacy", "rpt.vw_Exec_Old", "VV", "s"],
];

export const demoRows: EdgeRow[] = ALL_EDGES.map(([source, target, lineageType, f], rowIndex) => ({
    source, target, lineageType, rowIndex,
    ops: f.split("").reduce((m, ch) => m | BIT[ch], 0),
    sourceSizeMb: demoSizeMb(source, lineageType[0]),
    targetSizeMb: demoSizeMb(target, lineageType[1]),
    // свіжі модифікації — нічне завантаження; читання й залежності — давніші зміни коду
    modified: NOW - (/[iudt]/.test(f) ? (hash(source + target) % 3) * DAY : (5 + hash(source + target) % 300) * DAY),
    sourceDeleted: DELETED_OBJECTS.has(source),
    targetDeleted: DELETED_OBJECTS.has(target),
}));
