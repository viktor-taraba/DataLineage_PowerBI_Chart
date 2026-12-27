"use strict";

import { buildGraph, EdgeRow, Graph, OP } from "./engine/graph";
import { demoRows } from "./engine/demoData";
import type { SampleId } from "./content";

/** Хаб: dw.DimDate читають 70 процедур, кожна наповнює свою таблицю вітрини. Для прикладу запобіжника. */
function hubRows(): EdgeRow[] {
    const rows: EdgeRow[] = [];
    const schemas = ["mart", "rpt", "fin", "ops", "hr"];
    let i = 0;
    const push = (source: string, target: string, lineageType: string, ops: number): void => {
        rows.push({ source, target, lineageType, ops, rowIndex: i++ });
    };
    push("stg.Calendar", "etl.usp_Load_DimDate", "TP", OP.S);
    push("dw.DimDate", "etl.usp_Load_DimDate", "TP", OP.I);
    for (let k = 1; k <= 70; k++) {
        const sch = schemas[k % schemas.length];
        const n = String(k).padStart(2, "0");
        push("dw.DimDate", `${sch}.usp_Build_${n}`, "TP", OP.S);
        push(`${sch}.Agg_${n}`, `${sch}.usp_Build_${n}`, "TP", OP.TR | OP.I);
    }
    return rows;
}

const cache = new Map<SampleId, Graph>();

export function sampleGraph(id: SampleId): Graph {
    if (!cache.has(id)) cache.set(id, buildGraph(id === "hub" ? hubRows() : demoRows));
    return cache.get(id);
}
