"use strict";

import { LiveFrame, Scenario, SCENARIOS } from "./content";
import { clear, h, plain, rich, s as svgEl } from "./dom";
import { sampleGraph } from "./samples";
import { drawSchematic } from "./schematics";
import { LineageRenderer, RenderSettings, ViewState, ZOOM_SPEEDS } from "./engine/renderer";
import { readableOn, resolveColors, ThemeName } from "./engine/theme";
import { setHelpTheme } from "./palette";

export interface HelpOptions {
    /** Тема довідки: світла (за замовчуванням) або темна. Діє й на живі приклади та схеми. */
    theme: ThemeName;
    startSection: string;
    sidebarWidth: number;
    fontSize: number;
    accent: string;
}

/** Типовий акцентний колір для кожної теми (у темній — світліший, щоб читався на темному фоні). */
export const ACCENTS: Record<ThemeName, string> = { light: "#6E56CF", dark: "#A592F2" };

export const DEFAULT_OPTIONS: HelpOptions = {
    theme: "light", startSection: "", sidebarWidth: 230, fontSize: 13, accent: ACCENTS.light,
};

/** Налаштування демонстрацій: як у візуалі за замовчуванням (з кольорами теми), трохи компактніше. */
function liveSettings(theme: ThemeName): RenderSettings {
    const c = resolveColors(theme, {});
    return {
        theme,
        colors: {
            T: c.table, V: c.view, P: c.procedure, U: c.unknown, focus: c.focusColor,
            read: c.readEdge, dep: c.depEdge, call: c.callEdge, modify: c.modifyEdge,
        },
        nodeWidth: 170, nodeHeight: 36, columnGap: 50, rowGap: 8, maxPerColumn: 6, maxVisible: 500, fontSize: 11,
        showSchema: true, showOpLabels: true, showLegend: true, zoomSpeed: ZOOM_SPEEDS.normal, showSize: true,
    };
}

const BASE_STATE: ViewState = {
    focus: null, up: 2, down: 2, allLevels: false, modificationsOnly: false, view: "graph", schemas: [], showDeleted: false,
};

/** Нижче цієї ширини список розділів стає випадним списком над карткою. */
const NARROW = 640;
/** Межі висоти демонстрації. */
const MIN_FRAME = 210;
const MAX_FRAME = 900;

export const HELP_TEXT = {
    search: "Пошук у довідці…",
    nothing: "Нічого не знайдено",
    prev: "← Назад",
    next: "Далі →",
    reset: "Скинути",
    resetHint: "Повернути демонстрацію до початкового вигляду",
    demoBadge: "Інтерактивне демо",
    demoNote: "ілюстративні дані, не з вашого DWH",
    tipTitle: "Порада",
    sideNote: "Усі таблиці, views і процедури в прикладах довідки — ілюстративні, а не реальні об'єкти вашого DWH.",
    themeToDark: "Темна тема",
    themeToLight: "Світла тема",
    themeHint: "Тема за замовчуванням задається в панелі форматування: «Довідка → Тема»",
};

/** Довідка: список розділів ліворуч і компактна картка праворуч. Не залежить від Power BI. */
export class HelpView {
    private root: HTMLDivElement;
    private nav: HTMLDivElement;
    private searchInput: HTMLInputElement;
    private select: HTMLSelectElement;
    private main: HTMLDivElement;

    private opt: HelpOptions = DEFAULT_OPTIONS;
    private scenarios: Scenario[] = SCENARIOS;
    private current = "";
    private appliedStart = "";
    private width = 0;
    private height = 0;
    private renderer: LineageRenderer | null = null;
    private liveBox: HTMLDivElement | null = null;
    private liveFrame: LiveFrame | null = null;
    private timers: number[] = [];
    /** Що впливає на вміст картки: без змін лише підганяємо розмір демонстрації. */
    private cardSig = "";

    /** onThemeChange — кнопка теми: користувач обрав тему. Без колбека кнопок теми немає. */
    constructor(host: HTMLElement, private onThemeChange?: (theme: ThemeName) => void) {
        this.root = h("div", "dlh");
        host.appendChild(this.root);

        const side = h("div", "dlh-side");
        this.searchInput = h("input", "dlh-search");
        this.searchInput.type = "search";
        this.searchInput.placeholder = HELP_TEXT.search;
        this.searchInput.addEventListener("input", () => this.renderNav());
        this.nav = h("div", "dlh-nav");
        side.append(h("div", "dlh-side-top", this.searchInput, this.themeButton()), this.nav, h("div", "dlh-side-note", HELP_TEXT.sideNote));

        const top = h("div", "dlh-top");
        this.select = h("select", "dlh-select");
        this.select.addEventListener("change", () => this.show(this.select.value));
        top.append(this.select, this.themeButton());

        this.main = h("div", "dlh-main");
        this.root.append(side, h("div", "dlh-body", top, this.main));
    }

    /** Кнопки теми (у списку розділів і у вузькому режимі над карткою). */
    private themeBtns: HTMLButtonElement[] = [];

    private themeButton(): HTMLButtonElement {
        const b = h("button", "dlh-theme");
        b.type = "button";
        b.addEventListener("click", () => {
            if (this.onThemeChange) this.onThemeChange(this.opt.theme === "dark" ? "light" : "dark");
        });
        this.themeBtns.push(b);
        return b;
    }

    /** Іконка показує, на яку тему перемкне клік: місяць — темна, сонце — світла. */
    private drawThemeButtons(theme: ThemeName): void {
        const label = theme === "dark" ? HELP_TEXT.themeToLight : HELP_TEXT.themeToDark;
        for (const b of this.themeBtns) {
            b.style.display = this.onThemeChange ? "" : "none";
            b.title = label + ". " + HELP_TEXT.themeHint;
            b.setAttribute("aria-label", label);
            clear(b);
            const icon = svgEl("svg", { width: 14, height: 14, viewBox: "0 0 16 16", "aria-hidden": "true" });
            if (theme === "dark") {
                icon.append(svgEl("circle", { cx: 8, cy: 8, r: 3.2, fill: "currentColor" }));
                for (let i = 0; i < 8; i++) {
                    const a = (i * Math.PI) / 4;
                    icon.append(svgEl("line", {
                        x1: 8 + Math.cos(a) * 5, y1: 8 + Math.sin(a) * 5, x2: 8 + Math.cos(a) * 7, y2: 8 + Math.sin(a) * 7,
                        stroke: "currentColor", "stroke-width": 1.5, "stroke-linecap": "round",
                    }));
                }
            } else {
                icon.append(svgEl("path", { d: "M10.8 1.6A6.6 6.6 0 1 0 14.4 10.3 5.4 5.4 0 0 1 10.8 1.6Z", fill: "currentColor" }));
            }
            b.append(icon);
        }
    }

    setOptions(opt: HelpOptions): void {
        this.opt = opt;
        this.root.classList.toggle("dlh-dark", opt.theme === "dark");
        this.drawThemeButtons(opt.theme);
        setHelpTheme(opt.theme);
        this.root.style.setProperty("--dlh-accent", opt.accent);
        // Цифри кроків на акцентному кольорі: білі чи темні — що контрастніше.
        this.root.style.setProperty("--dlh-on-accent", readableOn(opt.accent));
        this.root.style.setProperty("--dlh-side", opt.sidebarWidth + "px");
        this.root.style.fontSize = opt.fontSize + "px";
        // Початковий розділ з налаштувань застосовується, коли його змінили, а не при кожному оновленні.
        if (opt.startSection !== this.appliedStart) {
            this.appliedStart = opt.startSection;
            const id = opt.startSection.trim().toLowerCase();
            if (id) this.current = id;
        }
    }

    resize(width: number, height: number): void {
        this.width = width;
        this.height = height;
        this.root.style.width = width + "px";
        this.root.style.height = height + "px";
        this.root.classList.toggle("dlh-narrow", width < NARROW);
    }

    render(): void {
        if (!this.scenarios.some(s => s.id === this.current)) this.current = this.scenarios[0].id;
        const o = this.opt;
        const sig = [this.current, o.theme, o.accent, o.sidebarWidth, o.fontSize, this.width, this.height].join("|");
        if (sig === this.cardSig) return;
        // Змінився лише розмір — перебудовуємо картку, але без скидання навігації.
        this.cardSig = sig;
        this.renderNav();
        this.renderCard();
    }

    show(id: string): void {
        if (id === this.current) return;
        this.current = id;
        this.cardSig = "";
        this.render();
        this.main.scrollTop = 0;
    }

    // ---------- навігація ----------

    private matches(sc: Scenario, q: string): boolean {
        if (!q) return true;
        const hay = [sc.title, sc.intro, sc.tip || "", ...sc.steps].map(plain).join(" ").toLowerCase();
        return q.split(/\s+/).every(w => hay.indexOf(w) >= 0);
    }

    private renderNav(): void {
        clear(this.nav);
        const q = this.searchInput.value.trim().toLowerCase();
        const visible = this.scenarios.filter(sc => this.matches(sc, q));
        if (!visible.length) this.nav.append(h("div", "dlh-nav-empty", HELP_TEXT.nothing));
        let group = "";
        visible.forEach(sc => {
            if (sc.group !== group) {
                group = sc.group;
                this.nav.append(h("div", "dlh-nav-group", group));
            }
            const item = h("button", "dlh-nav-item", sc.title);
            if (sc.id === this.current) item.classList.add("dlh-on");
            item.addEventListener("click", () => this.show(sc.id));
            this.nav.append(item);
        });

        clear(this.select);
        const groups = new Map<string, HTMLOptGroupElement>();
        this.scenarios.forEach(sc => {
            if (!groups.has(sc.group)) {
                const og = document.createElement("optgroup");
                og.label = sc.group;
                groups.set(sc.group, og);
                this.select.append(og);
            }
            const o = document.createElement("option");
            o.value = sc.id;
            o.textContent = sc.title;
            groups.get(sc.group).append(o);
        });
        this.select.value = this.current;
    }

    // ---------- картка ----------

    private renderCard(): void {
        this.disposeLive();
        clear(this.main);
        const idx = this.scenarios.findIndex(s => s.id === this.current);
        const sc = this.scenarios[idx];
        if (!sc) return;
        const card = h("div", "dlh-card");
        card.append(h("div", "dlh-crumb", sc.group));
        card.append(h("h2", "dlh-title", rich(sc.title)));
        if (sc.intro) card.append(h("p", "dlh-intro", rich(sc.intro)));

        const cols = h("div", "dlh-cols");
        if (sc.steps.length) {
            const list = h(sc.bullets ? "ul" : "ol", sc.bullets ? "dlh-bullets" : "dlh-steps");
            sc.steps.forEach(st => list.append(h("li", undefined, rich(st))));
            cols.append(list);
        }
        card.append(cols);
        const fig = sc.frame ? this.frameEl(sc) : null;
        if (fig) card.append(fig);
        if (sc.tip) card.append(h("div", "dlh-tip", h("strong", undefined, HELP_TEXT.tipTitle + ". "), rich(sc.tip)));

        const pager = h("div", "dlh-pager");
        const prev = this.scenarios[idx - 1], next = this.scenarios[idx + 1];
        if (prev) {
            const b = h("button", "dlh-page", h("span", "dlh-page-dir", HELP_TEXT.prev), h("span", "dlh-page-name", prev.title));
            b.addEventListener("click", () => this.show(prev.id));
            pager.append(b);
        } else pager.append(h("span"));
        if (next) {
            const b = h("button", "dlh-page dlh-page-next", h("span", "dlh-page-dir", HELP_TEXT.next), h("span", "dlh-page-name", next.title));
            b.addEventListener("click", () => this.show(next.id));
            pager.append(b);
        }
        card.append(pager);
        this.main.append(card);
        if (this.liveFrame && fig) this.startLive(this.frameHeight(card, fig));
    }

    /** Висота демонстрації: усе, що лишилося у видимій частині картки, у межах MIN_FRAME…MAX_FRAME. */
    private frameHeight(card: HTMLElement, fig: HTMLElement): number {
        const cs = window.getComputedStyle(this.main);
        const avail = this.main.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
        // Поки демонстрація порожня, висота картки — це все, крім неї самої.
        const rest = card.offsetHeight;
        return Math.max(MIN_FRAME, Math.min(MAX_FRAME, Math.floor(avail - rest - 2)));
    }

    private frameEl(sc: Scenario): HTMLElement {
        const wrap = h("figure", "dlh-figure");
        const box = h("div", "dlh-frame");
        if (sc.frame.kind === "live") {
            const live = h("div", "dlh-live");
            const reset = h("button", "dlh-reset", "↺ " + HELP_TEXT.reset);
            reset.title = HELP_TEXT.resetHint;
            const frame = sc.frame;
            reset.addEventListener("click", () => {
                const hgt = this.renderer ? live.clientHeight : MIN_FRAME;
                this.disposeLive();
                this.liveFrame = frame;
                this.liveBox = live;
                this.startLive(hgt);
            });
            wrap.append(h("div", "dlh-livebar",
                h("span", "dlh-livebadge", HELP_TEXT.demoBadge, h("span", "dlh-livenote", " · " + HELP_TEXT.demoNote)), reset));
            box.append(live);
            box.classList.add("dlh-frame-live");
            this.liveBox = live;
            this.liveFrame = sc.frame;
        } else {
            box.append(drawSchematic(sc.frame.draw, { accent: this.opt.accent }));
        }
        wrap.append(box);
        if (sc.caption) wrap.append(h("figcaption", "dlh-caption", rich(sc.caption)));
        return wrap;
    }

    // ---------- демонстрація ----------

    private startLive(height: number): void {
        const f = this.liveFrame, box = this.liveBox;
        if (!f || !box) return;
        clear(box);
        const w = Math.max(300, box.clientWidth);
        const r = new LineageRenderer(box, { ...liveSettings(this.opt.theme), ...(f.settings || {}) }, {
            onStateChange: () => undefined,
            onSelect: () => undefined,
            onSelectLineage: () => undefined,
        });
        r.setGraph(sampleGraph(f.sample));
        r.setState({ ...BASE_STATE, ...f.state, schemas: (f.state.schemas || []).slice() });
        r.resize(w, height);
        r.render(true);
        this.renderer = r;
        const after = (ms: number, fn: () => void): void => { this.timers.push(window.setTimeout(fn, ms)); };
        if (f.typeSearch) {
            const input = box.querySelector<HTMLInputElement>(".dl-search input");
            if (input) {
                input.value = f.typeSearch;
                input.dispatchEvent(new Event("input"));
            }
        }
        if (f.spot) this.spotlight(box, f.spot);
        if (f.hover) {
            after(250, () => {
                const node = Array.from(box.querySelectorAll<SVGGElement>("g.dl-node")).find(n => n.getAttribute("data-id") === f.hover);
                if (!node) return;
                const rc = node.getBoundingClientRect();
                node.dispatchEvent(new MouseEvent("mouseenter", { clientX: rc.right - 20, clientY: rc.bottom - 6 }));
            });
        }
    }

    /** Підсвічує елементи панелі інструментів: CSS-селектор або точний текст. */
    private spotlight(box: HTMLElement, spots: string[]): void {
        spots.forEach(sp => {
            let targets: Element[] = [];
            try { targets = Array.from(box.querySelectorAll(sp)); } catch { targets = []; }
            if (!targets.length) {
                targets = Array.from(box.querySelectorAll(".dl-toolbar button, .dl-toolbar span, .dl-toolbar label"))
                    .filter(e => (e.textContent || "").trim() === sp)
                    .map(e => e.closest(".dl-depth") || e);
            }
            targets.forEach(t => t.classList.add("dlh-spot"));
        });
    }

    private disposeLive(): void {
        this.timers.forEach(t => window.clearTimeout(t));
        this.timers = [];
        if (this.liveBox) clear(this.liveBox);
        this.renderer = null;
        this.liveBox = null;
        this.liveFrame = null;
    }
}
