"use strict";

import powerbi from "powerbi-visuals-api";
import { formattingSettings } from "powerbi-visuals-utils-formattingmodel";
import { LIMITS } from "./limits";
import { THEME_COLORS } from "./theme";

import Card = formattingSettings.SimpleCard;
import Model = formattingSettings.Model;

function range(min: number, max: number): powerbi.visuals.NumUpDownFormat {
    return {
        minValue: { type: powerbi.visuals.ValidatorType.Min, value: min },
        maxValue: { type: powerbi.visuals.ValidatorType.Max, value: max },
    };
}

export const ZOOM_ITEMS: powerbi.IEnumMember[] = [
    { value: "slow", displayName: "Повільно" },
    { value: "normal", displayName: "Звичайно" },
    { value: "fast", displayName: "Швидко" },
];

export const THEME_ITEMS: powerbi.IEnumMember[] = [
    { value: "light", displayName: "Світла" },
    { value: "dark", displayName: "Темна" },
];

export const VIEW_ITEMS: powerbi.IEnumMember[] = [
    { value: "graph", displayName: "Граф" },
    { value: "list", displayName: "Список впливу" },
    { value: "matrix", displayName: "Матриця операцій" },
];

/** Глибина за замовчуванням. Кнопки ± у самому візуалі змінюють ці ж значення. */
class DepthCard extends Card {
    upstream = new formattingSettings.NumUpDown({
        name: "upstream", displayName: `Рівнів вгору (0–${LIMITS.maxDepth})`, value: 2, options: range(0, LIMITS.maxDepth),
    });
    downstream = new formattingSettings.NumUpDown({
        name: "downstream", displayName: `Рівнів вниз (0–${LIMITS.maxDepth})`, value: 2, options: range(0, LIMITS.maxDepth),
    });
    allLevels = new formattingSettings.ToggleSwitch({
        name: "allLevels", displayName: "Усі рівні", value: false,
    });
    maxPerColumn = new formattingSettings.NumUpDown({
        name: "maxPerColumn", displayName: `Макс. об'єктів у колонці (${LIMITS.perColumn.min}–${LIMITS.perColumn.max})`,
        value: LIMITS.perColumn.def, options: range(LIMITS.perColumn.min, LIMITS.perColumn.max),
    });
    view = new formattingSettings.ItemDropdown({
        name: "view", displayName: "Вигляд",
        items: VIEW_ITEMS,
        value: VIEW_ITEMS[0],
    });
    maxVisible = new formattingSettings.NumUpDown({
        name: "maxVisible", displayName: `Макс. вузлів на екрані (${LIMITS.visible.min}–${LIMITS.visible.max})`,
        value: LIMITS.visible.def, options: range(LIMITS.visible.min, LIMITS.visible.max),
    });
    schemas = new formattingSettings.TextInput({
        name: "schemas", displayName: "Схеми (через кому; порожньо — усі)", value: "", placeholder: "dw, mart",
    });
    focus = new formattingSettings.TextInput({
        name: "focus", displayName: "Об'єкт у фокусі", value: "", placeholder: "schema.object",
    });

    name = "depth";
    displayName = "Глибина та фокус";
    slices = [this.view, this.upstream, this.downstream, this.allLevels, this.maxPerColumn, this.maxVisible, this.schemas, this.focus];
}

class ColorsCard extends Card {
    /** Тема інтерфейсу. Кольори нижче, які користувач не змінював, підлаштовуються під тему. */
    theme = new formattingSettings.ItemDropdown({
        name: "theme", displayName: "Тема", items: THEME_ITEMS, value: THEME_ITEMS[0],
    });
    table = new formattingSettings.ColorPicker({ name: "table", displayName: "Таблиця (T)", value: { value: THEME_COLORS.light.table } });
    view = new formattingSettings.ColorPicker({ name: "view", displayName: "Представлення (V)", value: { value: THEME_COLORS.light.view } });
    procedure = new formattingSettings.ColorPicker({ name: "procedure", displayName: "Процедура (P)", value: { value: THEME_COLORS.light.procedure } });
    unknown = new formattingSettings.ColorPicker({ name: "unknown", displayName: "Невідомий тип", value: { value: THEME_COLORS.light.unknown } });
    focusColor = new formattingSettings.ColorPicker({ name: "focusColor", displayName: "Рамка фокуса", value: { value: THEME_COLORS.light.focusColor } });
    readEdge = new formattingSettings.ColorPicker({ name: "readEdge", displayName: "Ребро читання", value: { value: THEME_COLORS.light.readEdge } });
    depEdge = new formattingSettings.ColorPicker({ name: "depEdge", displayName: "Ребро залежності", value: { value: THEME_COLORS.light.depEdge } });
    callEdge = new formattingSettings.ColorPicker({ name: "callEdge", displayName: "Ребро виклику процедури", value: { value: THEME_COLORS.light.callEdge } });
    modifyEdge = new formattingSettings.ColorPicker({
        name: "modifyEdge", displayName: "Модифікація (insert, update, delete, truncate)", value: { value: THEME_COLORS.light.modifyEdge },
    });

    name = "colors";
    displayName = "Кольори";
    slices = [
        this.theme,
        this.table, this.view, this.procedure, this.unknown, this.focusColor,
        this.modifyEdge,
        this.readEdge, this.depEdge, this.callEdge,
    ];
}

class LayoutCard extends Card {
    nodeWidth = new formattingSettings.NumUpDown({ name: "nodeWidth", displayName: "Ширина вузла", value: 190, options: range(80, 600) });
    nodeHeight = new formattingSettings.NumUpDown({ name: "nodeHeight", displayName: "Висота вузла", value: 40, options: range(24, 120) });
    columnGap = new formattingSettings.NumUpDown({ name: "columnGap", displayName: "Відстань між колонками", value: 70, options: range(20, 400) });
    rowGap = new formattingSettings.NumUpDown({ name: "rowGap", displayName: "Відстань між рядками", value: 12, options: range(2, 100) });
    fontSize = new formattingSettings.NumUpDown({ name: "fontSize", displayName: "Розмір шрифту", value: 12, options: range(8, 24) });
    showSchema = new formattingSettings.ToggleSwitch({ name: "showSchema", displayName: "Показувати схему", value: true });
    showLegend = new formattingSettings.ToggleSwitch({ name: "showLegend", displayName: "Легенда", value: true });
    showSelectLineage = new formattingSettings.ToggleSwitch({
        name: "showSelectLineage", displayName: "Кнопка «Вибрати ланцюжок»", value: true,
    });
    showSize = new formattingSettings.ToggleSwitch({
        name: "showSize", displayName: "Розмір на вузлах (якщо поля підключено)", value: true,
    });
    zoomSpeed = new formattingSettings.ItemDropdown({
        name: "zoomSpeed", displayName: "Швидкість масштабування коліщатком",
        items: ZOOM_ITEMS,
        value: ZOOM_ITEMS[1],
    });

    name = "layout";
    displayName = "Розкладка";
    slices = [this.nodeWidth, this.nodeHeight, this.columnGap, this.rowGap, this.fontSize, this.showSchema, this.showSize, this.showLegend, this.showSelectLineage, this.zoomSpeed];
}

/** Як трактувати прапорці flagselect … flagcall. */
class OperationsCard extends Card {
    modificationsOnly = new formattingSettings.ToggleSwitch({
        name: "modificationsOnly", displayName: "Тільки модифікації (ланцюжки наповнення таблиць)", value: false,
    });
    modsWithSources = new formattingSettings.ToggleSwitch({
        name: "modsWithSources", displayName: "Тільки модифікації: враховувати джерела фокуса", value: false,
    });
    showOpLabels = new formattingSettings.ToggleSwitch({
        name: "showOpLabels", displayName: "Підписи операцій на ребрах (S, I, U, D, TR)", value: true,
    });
    flipWrites = new formattingSettings.ToggleSwitch({
        name: "flipWrites", displayName: "Запис у рядку TP: процедура → таблиця", value: true,
    });
    includeCalls = new formattingSettings.ToggleSwitch({
        name: "includeCalls", displayName: "Враховувати виклики процедур", value: true,
    });
    reverseCalls = new formattingSettings.ToggleSwitch({
        name: "reverseCalls", displayName: "Розвернути напрямок викликів", value: false,
    });

    name = "operations";
    displayName = "Операції";
    showDeleted = new formattingSettings.ToggleSwitch({
        name: "showDeleted", displayName: "Показувати видалені об'єкти", value: false,
    });
    slices = [this.modificationsOnly, this.modsWithSources, this.showDeleted, this.showOpLabels, this.flipWrites, this.includeCalls, this.reverseCalls];
}

export class VisualFormattingSettingsModel extends Model {
    depth = new DepthCard();
    colors = new ColorsCard();
    operations = new OperationsCard();
    layout = new LayoutCard();
    cards = [this.depth, this.operations, this.colors, this.layout];
}
