/**
 * Заміри розкладки хаба в Node без малювання (етап 3.1). Запуск: npm run bench.
 * Великий синтетичний набір (test/synthetic.ts, seed 42), фокус — найбільший хаб dw.DimDate.
 */
import { it } from "vitest";
import { buildGraph, computeLineage, EdgeRow, OP } from "../src/graph";
import { layoutLineage } from "../src/layout";
import { syntheticRows, SYNTHETIC_HUB } from "../test/synthetic";
import { median, report } from "./util";

function edgeRows(): EdgeRow[] {
    return syntheticRows().map((r, i) => ({
        source: String(r.source), target: String(r.target), lineageType: String(r.type), rowIndex: i, linkId: r.linkId,
        ops: (r.s ? OP.S : 0) | (r.i ? OP.I : 0) | (r.u ? OP.U : 0) | (r.d ? OP.D : 0) | (r.tr ? OP.TR : 0) | (r.c ? OP.C : 0),
    }));
}

it("розкладка хаба", () => {
    const g = buildGraph(edgeRows());
    const opt = { nodeWidth: 190, nodeHeight: 40, columnGap: 70, rowGap: 12, maxPerColumn: 15, maxVisible: 500, expandedLevels: new Set<number>() };
    const cases: [string, number, number, Partial<typeof opt>][] = [
        ["layout: хаб, глибина 2 / 2, ліміт 15", 2, 2, {}],
        ["layout: хаб, усі рівні, ліміт 15", 10, 10, {}],
        ["layout: хаб, усі рівні, ліміт 50, запобіжник 1000", 10, 10, { maxPerColumn: 50, maxVisible: 1000 }],
    ];
    for (const [name, up, down, o] of cases) {
        const lin = computeLineage(g, SYNTHETIC_HUB, up, down, undefined, 10);
        for (let i = 0; i < 2; i++) layoutLineage(g, lin, { ...opt, ...o }); // розігрів
        report(name, median(7, () => layoutLineage(g, lin, { ...opt, ...o })));
    }
});
