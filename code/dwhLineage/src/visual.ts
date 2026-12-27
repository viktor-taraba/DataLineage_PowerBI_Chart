"use strict";

import powerbi from "powerbi-visuals-api";
import { FormattingSettingsService } from "powerbi-visuals-utils-formattingmodel";
import "./../style/visual.less";

import VisualConstructorOptions = powerbi.extensibility.visual.VisualConstructorOptions;
import VisualUpdateOptions = powerbi.extensibility.visual.VisualUpdateOptions;
import IVisual = powerbi.extensibility.visual.IVisual;
import IVisualHost = powerbi.extensibility.visual.IVisualHost;
import ISelectionManager = powerbi.extensibility.ISelectionManager;
import DataView = powerbi.DataView;

import { THEME_ITEMS, VisualFormattingSettingsModel } from "./settings";
import { buildGraph, BuildOptions, EdgeRow, Graph, OP } from "./graph";
import { LineageRenderer, RenderSettings, ViewMode, ViewState, ZOOM_SPEEDS } from "./renderer";
import {
    basicInFilter, CrossFilterKind, decodeCrossFilter, encodeCrossFilter, filterTarget, FilterTarget, hasActiveJsonFilter,
    LinkPlan, normLinkId, planChain, planNodes, valuesSignature,
} from "./linkfilter";
import { clampLimit, LIMITS } from "./limits";
import { parseDate, parseFlag, parseNumber } from "./format";
import { COLOR_PROPS, ColorProp, resolveColors, ThemeName, themeOf } from "./theme";
import { DataChange, detectChange, RowsSnapshot } from "./datachange";

/** VisualUpdateType.Data (const enum з d.ts, тому значення явно). */
const UPDATE_DATA = 2;

/** FilterAction.merge: const enum з d.ts, тому значення задаємо явно (збірка не вбудовує такі enum між модулями). */
const FILTER_MERGE = 0 as powerbi.FilterAction;

/** Пояснення на кнопці «Вибрати ланцюжок»: скільки передано і чи точний фільтр за ІД. */
const UI_NOTES = {
    ids: (n: number, rows: number): string =>
        `Передано один фільтр за полем «ІД зв'язку»: ${n.toLocaleString("uk-UA")} значень (${rows.toLocaleString("uk-UA")} рядків).`,
    sharedIds: (n: number, ex: (string | number)[]): string =>
        `${n} ІД трапляються і поза ланцюжком (наприклад, ${ex.join(", ")}): інші візуали покажуть і ці рядки. Зробіть ІД унікальним для кожного рядка.`,
};

function zoomSpeedOf(v: powerbi.IEnumMember | undefined): number {
    const key = v && typeof v === "object" ? String(v.value) : String(v || "");
    return key === "slow" || key === "fast" ? ZOOM_SPEEDS[key] : ZOOM_SPEEDS.normal;
}

/** Схеми з налаштувань: через кому; порожньо — усі. */
function parseSchemas(v: unknown): string[] {
    return String(v || "").split(",").map(x => x.trim()).filter(Boolean).sort((a, b) => a.localeCompare(b));
}

function readView(v: powerbi.IEnumMember | undefined): ViewMode {
    const val = v && typeof v === "object" ? String(v.value) : String(v || "");
    return val === "list" || val === "matrix" ? val : "graph";
}

interface FormatState extends ViewState {
    focus: string | null;
}

export class Visual implements IVisual {
    private host: IVisualHost;
    private selectionManager: ISelectionManager;
    private formattingSettings: VisualFormattingSettingsModel;
    private formattingSettingsService = new FormattingSettingsService();
    private renderer: LineageRenderer;
    private root: HTMLDivElement;

    private dataView: DataView | null = null;
    private graph: Graph | null = null;
    /** Що з dataView прочитано востаннє: для дешевої перевірки, чи змінилися дані. */
    private rowsSnap: RowsSnapshot | null = null;
    /** Параметри побудови графа («Операції»), з якими побудовано поточний граф. */
    private lastBuildKey = "";
    private edgeRows: EdgeRow[] = [];
    private lastFormat: FormatState | null = null;
    private lastSignature = "";

    constructor(options: VisualConstructorOptions) {
        this.host = options.host;
        this.selectionManager = this.host.createSelectionManager();
        this.formattingSettings = new VisualFormattingSettingsModel();

        this.root = document.createElement("div");
        options.element.appendChild(this.root);

        this.renderer = new LineageRenderer(this.root, this.toRenderSettings(), {
            onStateChange: s => this.persistState(s),
            onSelect: ids => this.selectNodes(ids),
            onSelectLineage: (ids, includeDeleted) => this.selectLineage(ids, includeDeleted),
            onThemeChange: theme => this.switchTheme(theme),
        });

        // Контекстне меню Power BI (обов'язково для сертифікованих візуалів).
        this.root.addEventListener("contextmenu", e => {
            e.preventDefault();
            this.selectionManager.showContextMenu({}, { x: e.clientX, y: e.clientY });
        });
    }

    public update(options: VisualUpdateOptions): void {
        this.host.eventService.renderingStarted(options);
        try {
            const dv = options.dataViews && options.dataViews[0];

            // Довантаження сегментів, якщо ребер більше за 30 000 (aggregateSegments = true).
            if (dv && dv.metadata && dv.metadata.segment) {
                if (this.host.fetchMoreData(true)) {
                    this.host.eventService.renderingFinished(options);
                    return;
                }
            }

            this.formattingSettings = this.formattingSettingsService
                .populateFormattingSettingsModel(VisualFormattingSettingsModel, dv);
            this.applyTheme(dv);
            this.dataView = dv || null;

            // Рядки перечитуємо лише з прапорцем Data і лише якщо змінилося те, що читає візуал.
            const change: DataChange = this.rowsSnap && !(options.type & UPDATE_DATA) ? "none" : this.detectRowsChange(dv);
            if (change !== "none") this.edgeRows = this.readRows(dv);
            this.syncJsonFilterState(options.jsonFilters, dv);
            const buildOpt = this.buildOptions();
            const buildKey = JSON.stringify(buildOpt);
            let dataChanged = false;
            // Змінилися лише ІД — граф той самий; змінились «Операції» — перебудова без перечитування рядків.
            if (change === "all" || buildKey !== this.lastBuildKey || !this.graph) {
                this.graph = buildGraph(this.edgeRows, buildOpt);
                this.lastBuildKey = buildKey;
                dataChanged = true;
            }

            this.renderer.setSettings(this.toRenderSettings());
            this.renderer.setGraph(this.graph || buildGraph([]));
            this.applyFormatState();
            this.renderer.resize(options.viewport.width, options.viewport.height);

            const st = this.renderer.getState();
            const sig = [
                options.viewport.width, options.viewport.height,
                st.focus, st.up, st.down, st.allLevels, st.modificationsOnly, st.modsWithSources, st.view, st.showDeleted,
            ].join("|");
            const fit = dataChanged || sig !== this.lastSignature;
            this.lastSignature = sig;
            // Нічого не змінилося (наприклад, Power BI повернув щойно збережений стан) — не малюємо й не чіпаємо масштаб.
            this.renderer.renderIfChanged(fit);
            // Нові ІД при тому самому графі: фільтр, що діє, перераховуємо з новими значеннями.
            if (change === "ids") this.refreshFilterIds();
            this.host.eventService.renderingFinished(options);
        } catch (e) {
            this.host.eventService.renderingFailed(options, String(e));
            throw e;
        }
    }

    public getFormattingModel(): powerbi.visuals.FormattingModel {
        return this.formattingSettingsService.buildFormattingModel(this.formattingSettings);
    }

    // ---------- дані ----------

    /** Знімок того, що читає візуал, і порівняння з попереднім update(). */
    private detectRowsChange(dv: DataView | undefined): DataChange {
        const cols = dv && dv.table && dv.table.columns ? dv.table.columns : [];
        const rows = dv && dv.table && dv.table.rows ? dv.table.rows : [];
        const idx = (role: string): number => cols.findIndex(c => c.roles && c.roles[role]);
        const id = idx("linkId");
        const core = ["source", "target", "lineageType", "flagSelect", "flagInsert", "flagUpdate", "flagDelete", "flagTruncate",
            "flagCall", "lastModified", "sourceSizeMb", "targetSizeMb", "sourceDeleted", "targetDeleted"].map(idx);
        const columns = JSON.stringify([
            cols.map(c => [c.index, c.queryName, Object.keys(c.roles || {}).sort()]),
            id >= 0 ? filterTarget(cols[id]) : null,
        ]);
        const next: RowsSnapshot = { columns, rows, core, id };
        const change = detectChange(this.rowsSnap, next);
        this.rowsSnap = next;
        return change;
    }

    /** Після оновлення даних зі зміненими ІД: фільтр ланцюжка чи вузлів перераховуємо з новими рядками. */
    private refreshFilterIds(): void {
        if (!this.filterActive) return;
        const k = this.filterKind;
        if (k.kind === "nodes") this.selectNodes(k.ids);
        else if (k.kind === "chain" && this.renderer.isLineageSelected()) this.renderer.refreshLineageSelection();
    }

    private readRows(dv: DataView | undefined): EdgeRow[] {
        if (!dv || !dv.table || !dv.table.columns) return [];
        const cols = dv.table.columns;
        const idx = (role: string): number => cols.findIndex(c => c.roles && c.roles[role]);
        const si = idx("source"), ti = idx("target"), li = idx("lineageType");
        // Обов'язкові поля: Source, Target і «ІД зв'язку» (з 1.27). Без них граф не будується — візуал просить їх додати.
        // З 1.35 «ІД зв'язку» обов'язковий і в кожному рядку: рядок без ІД пропускається, як рядок без Source чи Target.
        const idI = idx("linkId");
        this.linkTarget = idI >= 0 ? filterTarget(cols[idI]) : null;
        if (si < 0 || ti < 0 || idI < 0) return [];
        // Прапорці операцій: значення > 0 вважається одиницею (працює і з Sum, і з Max).
        const flagCols: [number, number][] = ([
            ["flagSelect", OP.S], ["flagInsert", OP.I], ["flagUpdate", OP.U],
            ["flagDelete", OP.D], ["flagTruncate", OP.TR], ["flagCall", OP.C],
        ] as [string, number][]).map(([role, bit]) => [idx(role), bit] as [number, number]).filter(([i]) => i >= 0);
        const hasFlags = flagCols.length > 0;
        // Необов'язкові метадані: розмір Source / Target і дата останньої зміни зв'язку.
        const lmI = idx("lastModified");
        const ssI = idx("sourceSizeMb"), tsI = idx("targetSizeMb");
        const sdI = idx("sourceDeleted"), tdI = idx("targetDeleted");
        const out: EdgeRow[] = [];
        dv.table.rows.forEach((r, i) => {
            const s = r[si], t = r[ti];
            if (s === null || s === undefined || t === null || t === undefined) return;
            if (normLinkId(r[idI]) === null) return;
            out.push({
                source: String(s).trim(),
                target: String(t).trim(),
                lineageType: li >= 0 && r[li] !== null && r[li] !== undefined ? String(r[li]) : "",
                ops: hasFlags ? flagCols.reduce((m, [ci, bit]) => (Number(r[ci]) > 0 ? m | bit : m), 0) : undefined,
                rowIndex: i,
                modified: lmI >= 0 ? parseDate(r[lmI]) : undefined,
                sourceSizeMb: ssI >= 0 ? parseNumber(r[ssI]) : undefined,
                targetSizeMb: tsI >= 0 ? parseNumber(r[tsI]) : undefined,
                sourceDeleted: sdI >= 0 ? parseFlag(r[sdI]) : undefined,
                targetDeleted: tdI >= 0 ? parseFlag(r[tdI]) : undefined,
                linkId: r[idI] as string | number | null,
            });
        });
        return out;
    }

    // ---------- налаштування і стан ----------

    private buildOptions(): BuildOptions {
        const o = this.formattingSettings.operations;
        return {
            flipWrites: o.flipWrites.value,
            includeCalls: o.includeCalls.value,
            reverseCalls: o.reverseCalls.value,
        };
    }

    /**
     * Тема: кольори, які користувач задав сам (є серед збережених властивостей «Кольори»), лишаються;
     * решта — типові для теми. Панель форматування теж показує типові кольори обраної теми.
     */
    private applyTheme(dv: DataView | undefined): void {
        const c = this.formattingSettings.colors;
        const theme: ThemeName = themeOf(c.theme.value && c.theme.value.value);
        const saved = (dv && dv.metadata && dv.metadata.objects && dv.metadata.objects.colors) || {};
        const explicit: Partial<Record<ColorProp, string>> = {};
        for (const p of COLOR_PROPS) {
            const v = saved[p] as { solid?: { color?: string } } | undefined;
            if (v && v.solid && v.solid.color) explicit[p] = v.solid.color;
        }
        const colors = resolveColors(theme, explicit);
        for (const p of COLOR_PROPS) c[p].value = { value: colors[p] };
        this.theme = theme;
    }

    private theme: ThemeName = "light";

    /**
     * Кнопка теми на візуалі: тема змінюється одразу і зберігається в те саме налаштування, що й у панелі
     * форматування («Кольори → Тема»). Кольори, які користувач задав сам, лишаються.
     */
    private switchTheme(theme: ThemeName): void {
        const c = this.formattingSettings.colors;
        const item = THEME_ITEMS.find(i => i.value === theme) || THEME_ITEMS[0];
        c.theme.value = item;
        this.applyTheme(this.dataView || undefined);
        this.renderer.setSettings(this.toRenderSettings());
        this.renderer.render(false);
        this.host.persistProperties({
            merge: [{ objectName: "colors", selector: null, properties: { theme } }],
        });
    }

    private toRenderSettings(): RenderSettings {
        const c = this.formattingSettings.colors;
        const l = this.formattingSettings.layout;
        return {
            theme: this.theme,
            colors: {
                T: c.table.value.value,
                V: c.view.value.value,
                P: c.procedure.value.value,
                U: c.unknown.value.value,
                focus: c.focusColor.value.value,
                read: c.readEdge.value.value,
                dep: c.depEdge.value.value,
                call: c.callEdge.value.value,
                modify: c.modifyEdge.value.value,
            },
            nodeWidth: l.nodeWidth.value,
            nodeHeight: l.nodeHeight.value,
            columnGap: l.columnGap.value,
            rowGap: l.rowGap.value,
            fontSize: l.fontSize.value,
            showSchema: l.showSchema.value,
            showLegend: l.showLegend.value,
            showSelectLineage: l.showSelectLineage.value,
            zoomSpeed: zoomSpeedOf(l.zoomSpeed.value),
            showSize: l.showSize.value,
            showOpLabels: this.formattingSettings.operations.showOpLabels.value,
            // Збережені в старих звітах значення обрізаються до нових меж (0 «без обмеження» → верхня межа).
            maxPerColumn: clampLimit(this.formattingSettings.depth.maxPerColumn.value,
                LIMITS.perColumn.min, LIMITS.perColumn.max, LIMITS.perColumn.def, true),
            maxVisible: clampLimit(this.formattingSettings.depth.maxVisible.value,
                LIMITS.visible.min, LIMITS.visible.max, LIMITS.visible.def, true),
        };
    }

    private readFormatState(): FormatState {
        const d = this.formattingSettings.depth;
        return {
            focus: (d.focus.value || "").trim() || null,
            up: clampLimit(d.upstream.value, 0, LIMITS.maxDepth, 2),
            down: clampLimit(d.downstream.value, 0, LIMITS.maxDepth, 2),
            allLevels: !!d.allLevels.value,
            modificationsOnly: !!this.formattingSettings.operations.modificationsOnly.value,
            modsWithSources: !!this.formattingSettings.operations.modsWithSources.value,
            showDeleted: !!this.formattingSettings.operations.showDeleted.value,
            view: readView(d.view.value),
            schemas: parseSchemas(d.schemas.value),
        };
    }

    /**
     * Значення з панелі форматування застосовуються лише тоді, коли вони змінились.
     * Так кнопки ± у візуалі не «перебиваються» при кожному update.
     */
    private applyFormatState(): void {
        const f = this.readFormatState();
        const prev = this.lastFormat;
        const patch: Partial<ViewState> = {};
        if (!prev || f.focus !== prev.focus) { if (f.focus) patch.focus = f.focus; }
        if (!prev || f.up !== prev.up) patch.up = f.up;
        if (!prev || f.down !== prev.down) patch.down = f.down;
        if (!prev || f.allLevels !== prev.allLevels) patch.allLevels = f.allLevels;
        if (!prev || f.modificationsOnly !== prev.modificationsOnly) patch.modificationsOnly = f.modificationsOnly;
        if (!prev || f.modsWithSources !== prev.modsWithSources) patch.modsWithSources = f.modsWithSources;
        if (!prev || f.showDeleted !== prev.showDeleted) patch.showDeleted = f.showDeleted;
        if (!prev || f.view !== prev.view) patch.view = f.view;
        if (!prev || f.schemas.join("\u0001") !== prev.schemas.join("\u0001")) patch.schemas = f.schemas;
        if (Object.keys(patch).length) this.renderer.setState(patch);
        this.lastFormat = f;
    }

    /** Зберігає фокус і глибину у звіті, щоб після відкриття він показував той самий вигляд. */
    private persistState(s: ViewState): void {
        this.lastFormat = { ...s };
        this.host.persistProperties({
            merge: [{
                objectName: "depth",
                selector: null,
                properties: {
                    upstream: s.up,
                    downstream: s.down,
                    allLevels: s.allLevels,
                    focus: s.focus || "",
                    view: s.view,
                    schemas: s.schemas.join(", "),
                },
            }, {
                objectName: "operations",
                selector: null,
                properties: { modificationsOnly: s.modificationsOnly, modsWithSources: !!s.modsWithSources, showDeleted: s.showDeleted },
            }],
        });
    }

    // ---------- cross-filter ----------

    /**
     * Кросфільтрація: і клік по вузлу, і «Вибрати ланцюжок» передають іншим візуалам один фільтр
     * «ІД зв'язку In [...]» через applyJsonFilter. selectionManager.select не використовується: коли у capabilities
     * є властивість filter, він не фільтрує інші візуали.
     */

    /** Таблиця й колонка моделі для поля «ІД зв'язку». */
    private linkTarget: FilterTarget | null = null;
    /** Чи діє фільтр, переданий візуалом. */
    private filterActive = false;
    private filterSig = "";
    /** Який фільтр діє: ланцюжок чи вибрані вузли. */
    private filterKind: CrossFilterKind = { kind: "none" };
    /** Фільтр щойно передано: чекаємо, доки Power BI поверне його в jsonFilters, і до того не вважаємо, що його зняли ззовні. */
    private awaitingEcho = false;
    private firstUpdate = true;
    /** Остання передача — для підказки кнопки й діагностики. */
    public lastChainStats: { kind: string; rows: number; values: number; ms: number } | null = null;

    /**
     * Узгоджує візуал з фільтром, який Power BI зберігає у звіті. Після відкриття звіту чи переходу за закладкою
     * фільтр уже може діяти: для ланцюжка вмикається кнопка, для вузлів — їх виділення.
     * Якщо фільтр зняли ззовні (панель фільтрів, закладка без нього), кнопка й виділення знімаються.
     */
    private syncJsonFilterState(filters: unknown[] | undefined, dv: DataView | undefined): void {
        const present = hasActiveJsonFilter(filters);
        const first = this.firstUpdate;
        this.firstUpdate = false;
        if (present && !this.filterActive) {
            // Відновлення: що саме діє, візуал записав поруч із фільтром (до 1.29 — лише ланцюжок).
            const objects = dv && dv.metadata && dv.metadata.objects;
            const saved = decodeCrossFilter(objects && objects.depth && objects.depth.crossFilter);
            this.filterActive = true;
            this.awaitingEcho = false;
            this.filterKind = saved.kind === "nodes" ? saved : { kind: "chain" };
            if (this.filterKind.kind === "nodes") this.renderer.setSelection(this.filterKind.ids);
            else if (!this.renderer.isLineageSelected()) this.renderer.setLineageSelected(true);
        } else if (present) {
            this.awaitingEcho = false;
        } else if (this.filterActive && !this.awaitingEcho && !first) {
            const was = this.filterKind;
            this.filterActive = false;
            this.filterSig = "";
            this.filterKind = { kind: "none" };
            if (was.kind === "nodes") this.renderer.setSelection([]);
            if (this.renderer.isLineageSelected()) this.renderer.setLineageSelected(false, false);
        }
        // Кнопку «Вибрати ланцюжок» сховано: фільтр ланцюжка (зокрема збережений) знімаємо. Фільтр вузлів лишається.
        if (!this.formattingSettings.layout.showSelectLineage.value && this.filterKind.kind === "chain") {
            this.applyIdFilter(null, { kind: "none" });
            if (this.renderer.isLineageSelected()) this.renderer.setLineageSelected(false, false);
        }
    }

    private applyIdFilter(values: (string | number)[] | null, kind: CrossFilterKind): void {
        const changedKind = encodeCrossFilter(kind) !== encodeCrossFilter(this.filterKind);
        if (!values || !values.length) {
            if (this.filterActive) this.host.applyJsonFilter(null, "general", "filter", FILTER_MERGE);
            this.filterActive = false;
            this.filterSig = "";
            this.awaitingEcho = false;
            this.filterKind = { kind: "none" };
            if (changedKind) this.persistCrossFilter({ kind: "none" });
            return;
        }
        const sig = valuesSignature(values);
        if (this.filterActive && sig === this.filterSig && !changedKind) return;
        const filter = basicInFilter(this.linkTarget, values) as unknown as powerbi.IFilter;
        this.host.applyJsonFilter(filter, "general", "filter", FILTER_MERGE);
        this.filterActive = true;
        this.filterSig = sig;
        this.awaitingEcho = true;
        this.filterKind = kind;
        if (changedKind) this.persistCrossFilter(kind);
    }

    /** Що за фільтр діє — щоб після відкриття звіту відновити кнопку або виділення вузлів. */
    private persistCrossFilter(kind: CrossFilterKind): void {
        this.host.persistProperties({
            merge: [{ objectName: "depth", selector: null, properties: { crossFilter: encodeCrossFilter(kind) } }],
        });
    }

    /** Попередження про неточний фільтр: ІД, що трапляються й поза обраними рядками. */
    private planNote(plan: LinkPlan): string | null {
        return plan.shared ? UI_NOTES.sharedIds(plan.shared, plan.examples) : null;
    }

    /** «Вибрати ланцюжок»: зв'язки, у яких і Source, і Target належать ланцюжку, — один фільтр за ІД. */
    private selectLineage(ids: string[] | null, includeDeleted = true): void {
        if (!this.host.hostCapabilities.allowInteractions) return;
        if (!ids || !this.dataView || !this.dataView.table) {
            if (this.filterKind.kind === "chain") this.applyIdFilter(null, { kind: "none" });
            this.renderer.setLineageNote(null);
            return;
        }
        const t0 = performance.now();
        const plan = planChain(this.edgeRows, new Set(ids), includeDeleted);
        this.applyIdFilter(plan.values, { kind: "chain" });
        const warn = this.planNote(plan);
        this.renderer.setLineageNote(warn || UI_NOTES.ids(plan.values.length, plan.rows), !!warn);
        this.lastChainStats = { kind: "chain", rows: plan.rows, values: plan.values.length, ms: Math.round(performance.now() - t0) };
    }

    /** Клік по вузлах: зв'язки, де обраний об'єкт є Source або Target, — теж один фільтр за ІД. */
    private selectNodes(ids: string[]): void {
        // На плитці дашборда та в інших режимах без взаємодії cross-filter вимкнено.
        if (!this.host.hostCapabilities.allowInteractions) return;
        this.renderer.setLineageNote(null);
        if (!ids.length || !this.dataView || !this.dataView.table) {
            this.applyIdFilter(null, { kind: "none" });
            return;
        }
        const t0 = performance.now();
        const plan = planNodes(this.edgeRows, new Set(ids));
        this.applyIdFilter(plan.values, { kind: "nodes", ids: ids.slice() });
        this.lastChainStats = { kind: "nodes", rows: plan.rows, values: plan.values.length, ms: Math.round(performance.now() - t0) };
    }
}
