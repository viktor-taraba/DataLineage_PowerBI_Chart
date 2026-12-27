/**
 * Рендер без Power BI: LineageRenderer з типовими налаштуваннями й записом викликів зворотного зв'язку
 * (onSelect, onSelectLineage, onStateChange). Для тестів, де треба рахувати саме ці виклики.
 */
import "./ui";
import { buildGraph, EdgeRow, OP } from "../../src/graph";
import { LineageRenderer, RenderSettings, ViewState } from "../../src/renderer";
import { resolveColors } from "../../src/theme";
import { FakeRow } from "../fake-host";

export function toEdgeRows(rows: FakeRow[]): EdgeRow[] {
    return rows.map((r, i) => ({
        source: String(r.source), target: String(r.target), lineageType: String(r.type || ""), rowIndex: i,
        ops: (r.s ? OP.S : 0) | (r.i ? OP.I : 0) | (r.u ? OP.U : 0) | (r.d ? OP.D : 0) | (r.tr ? OP.TR : 0) | (r.c ? OP.C : 0),
        linkId: r.linkId ?? null,
    }));
}

export function defaultSettings(over: Partial<RenderSettings> = {}): RenderSettings {
    const c = resolveColors("light", {});
    return {
        theme: "light",
        colors: {
            T: c.table, V: c.view, P: c.procedure, U: c.unknown, focus: c.focusColor,
            read: c.readEdge, dep: c.depEdge, call: c.callEdge, modify: c.modifyEdge,
        },
        nodeWidth: 190, nodeHeight: 40, columnGap: 70, rowGap: 12, maxPerColumn: 15, maxVisible: 1000, fontSize: 12,
        showSchema: true, showOpLabels: true, showLegend: true, zoomSpeed: 0.0025, showSize: true,
        ...over,
    };
}

export interface RendererProbe {
    renderer: LineageRenderer;
    root: HTMLElement;
    /** Кожен виклик onSelect — список вибраних ІД. */
    select: string[][];
    /** Кожен виклик onSelectLineage — об'єкти ланцюжка або null (вимкнено). */
    lineage: (string[] | null)[];
    states: ViewState[];
}

export function openRenderer(rows: FakeRow[], state: Partial<ViewState>, settings: Partial<RenderSettings> = {}): RendererProbe {
    const root = document.createElement("div");
    document.body.appendChild(root);
    const probe = { root, select: [], lineage: [], states: [] } as unknown as RendererProbe;
    probe.renderer = new LineageRenderer(root, defaultSettings(settings), {
        onStateChange: s => probe.states.push({ ...s }),
        onSelect: ids => probe.select.push(ids.slice()),
        onSelectLineage: ids => probe.lineage.push(ids ? ids.slice() : null),
    });
    probe.renderer.setGraph(buildGraph(toEdgeRows(rows)));
    probe.renderer.setState({ up: 2, down: 2, allLevels: false, ...state });
    probe.renderer.resize(1100, 700);
    probe.renderer.render(true);
    return probe;
}
