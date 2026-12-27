import { buildGraph } from "../src/graph";
import { demoRows } from "./data";
import { LineageRenderer, RenderSettings } from "../src/renderer";
import { resolveColors, ThemeName } from "../src/theme";

/** ?theme=dark — почати з темної теми; далі тему перемикає кнопка на панелі інструментів. */
const startTheme: ThemeName = new URLSearchParams(location.search).get("theme") === "dark" ? "dark" : "light";

function settings(theme: ThemeName): RenderSettings {
    const c = resolveColors(theme, {});
    document.documentElement.classList.toggle("dl-page-dark", theme === "dark");
    return {
        theme,
        colors: {
            T: c.table, V: c.view, P: c.procedure, U: c.unknown, focus: c.focusColor,
            read: c.readEdge, dep: c.depEdge, call: c.callEdge, modify: c.modifyEdge,
        },
        nodeWidth: 190, nodeHeight: 40, columnGap: 70, rowGap: 12, maxPerColumn: 8, maxVisible: 2000, fontSize: 12,
        showSchema: true, showOpLabels: true, showLegend: true, zoomSpeed: 0.0025, showSize: true,
    };
}

const rows = demoRows;
const root = document.getElementById("app") as HTMLDivElement;
const renderer: LineageRenderer = new LineageRenderer(root, settings(startTheme), {
    onStateChange: () => undefined,
    onSelect: () => undefined,
    onSelectLineage: () => undefined,
    onThemeChange: theme => {
        renderer.setSettings(settings(theme));
        renderer.render(false);
    },
});
renderer.setGraph(buildGraph(rows));
renderer.setState({ up: 2, down: 2, allLevels: false });
const size = (): void => renderer.resize(root.parentElement.clientWidth, 640);
size();
renderer.render(true);
window.addEventListener("resize", () => { size(); renderer.render(true); });
