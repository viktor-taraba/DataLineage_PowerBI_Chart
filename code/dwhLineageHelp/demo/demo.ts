import { ACCENTS, DEFAULT_OPTIONS, HelpView } from "../src/help";

/** Демо довідки. ?s=impact — відкрити розділ; ?theme=dark — темна тема; ?w=…&h=… — розмір візуалу. */
const params = new URLSearchParams(location.search);
const root = document.getElementById("app") as HTMLDivElement;
const view: HelpView = new HelpView(root, t => {
    view.setOptions({ ...DEFAULT_OPTIONS, theme: t, accent: ACCENTS[t], startSection: params.get("s") || "" });
    view.render();
});
const theme = params.get("theme") === "dark" ? "dark" : "light";
view.setOptions({ ...DEFAULT_OPTIONS, theme, accent: ACCENTS[theme], startSection: params.get("s") || "" });
const size = (): void => {
    const w = Number(params.get("w")) || root.parentElement.clientWidth;
    const h = Number(params.get("h")) || window.innerHeight - 34;
    view.resize(w, h);
};
size();
view.render();
window.addEventListener("resize", () => { size(); view.render(); });
