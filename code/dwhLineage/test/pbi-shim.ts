/**
 * Заміна powerbi-visuals-api під час тестів і на сторінці demo/host.
 * Пакет містить лише типи; у справжньому Power BI ці const enum вбудовує збірка pbiviz.
 */
export default {
    visuals: { ValidatorType: { Min: 0, Max: 1, Required: 2 } },
    FilterAction: { merge: 0, remove: 1 },
    VisualUpdateType: { Data: 2, Resize: 4, ViewMode: 8, Style: 16, ResizeEnd: 32, All: 62 },
};
