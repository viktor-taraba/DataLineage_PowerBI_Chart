"use strict";

import powerbi from "powerbi-visuals-api";
import { FormattingSettingsService } from "powerbi-visuals-utils-formattingmodel";
import "./../style/visual.less";

import VisualConstructorOptions = powerbi.extensibility.visual.VisualConstructorOptions;
import VisualUpdateOptions = powerbi.extensibility.visual.VisualUpdateOptions;
import IVisual = powerbi.extensibility.visual.IVisual;
import IVisualHost = powerbi.extensibility.visual.IVisualHost;
import ISelectionManager = powerbi.extensibility.ISelectionManager;

import { HelpFormattingModel, THEME_ITEMS } from "./settings";
import { ACCENTS, DEFAULT_OPTIONS, HelpOptions, HelpView } from "./help";
import { ThemeName } from "./engine/theme";

function clamp(v: number, min: number, max: number, def: number): number {
    return typeof v === "number" && isFinite(v) ? Math.min(max, Math.max(min, v)) : def;
}

/** Довідка повністю вбудована: полів даних немає, з Power BI береться лише розмір і налаштування форматування. */
export class Visual implements IVisual {
    private host: IVisualHost;
    private selectionManager: ISelectionManager;
    private formatting = new HelpFormattingModel();
    private formattingService = new FormattingSettingsService();
    private view: HelpView;

    constructor(options: VisualConstructorOptions) {
        this.host = options.host;
        this.selectionManager = this.host.createSelectionManager();
        const root = document.createElement("div");
        options.element.appendChild(root);
        this.view = new HelpView(root, theme => this.switchTheme(theme));
        root.addEventListener("contextmenu", e => {
            e.preventDefault();
            this.selectionManager.showContextMenu({}, { x: e.clientX, y: e.clientY });
        });
        // Полів даних немає: якщо Power BI ще не викликав update, показуємо довідку за розміром контейнера.
        const el = options.element;
        window.requestAnimationFrame(() => {
            if (this.updated || !el.clientWidth || !el.clientHeight) return;
            this.view.setOptions(DEFAULT_OPTIONS);
            this.view.resize(el.clientWidth, el.clientHeight);
            this.view.render();
        });
    }

    private updated = false;

    public update(options: VisualUpdateOptions): void {
        this.host.eventService.renderingStarted(options);
        this.updated = true;
        try {
            const dv = options.dataViews && options.dataViews[0];
            this.formatting = this.formattingService.populateFormattingSettingsModel(HelpFormattingModel, dv);
            this.dataView = dv;
            this.view.setOptions(this.readOptions(dv));
            this.view.resize(options.viewport.width, options.viewport.height);
            this.view.render();
            this.host.eventService.renderingFinished(options);
        } catch (e) {
            this.host.eventService.renderingFailed(options, String(e));
            throw e;
        }
    }

    private dataView: powerbi.DataView | undefined;

    /**
     * Кнопка теми в довідці: тема змінюється одразу і зберігається в те саме налаштування,
     * що й у панелі форматування («Довідка → Тема»).
     */
    private switchTheme(theme: ThemeName): void {
        this.formatting.help.theme.value = THEME_ITEMS.find(i => i.value === theme) || THEME_ITEMS[0];
        this.view.setOptions(this.readOptions(this.dataView));
        this.view.render();
        this.host.persistProperties({ merge: [{ objectName: "help", selector: null, properties: { theme } }] });
    }

    public getFormattingModel(): powerbi.visuals.FormattingModel {
        return this.formattingService.buildFormattingModel(this.formatting);
    }

    private readOptions(dv: powerbi.DataView | undefined): HelpOptions {
        const h = this.formatting.help;
        const theme: ThemeName = h.theme.value && h.theme.value.value === "dark" ? "dark" : "light";
        // Акцентний колір, збережений у звіті, лишається; інакше — типовий для теми (і панель показує саме його).
        const saved = dv && dv.metadata && dv.metadata.objects && dv.metadata.objects.help;
        const own = saved && saved.accent as { solid?: { color?: string } } | undefined;
        if (!(own && own.solid && own.solid.color)) h.accent.value = { value: ACCENTS[theme] };
        return {
            theme,
            startSection: String(h.startSection.value || ""),
            sidebarWidth: clamp(h.sidebarWidth.value, 160, 400, DEFAULT_OPTIONS.sidebarWidth),
            fontSize: clamp(h.fontSize.value, 10, 18, DEFAULT_OPTIONS.fontSize),
            accent: (h.accent.value && h.accent.value.value) || DEFAULT_OPTIONS.accent,
        };
    }
}
