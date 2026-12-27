// Згенеровано scripts/sync-engine.py з ../dwhLineage — не редагуйте тут.
"use strict";

/**
 * Жорсткі межі візуалу. Їх не можна вимкнути налаштуваннями: на великих графах саме кількість
 * вузлів на екрані визначає швидкість (заміри: 2 000 вузлів — побудова ~430 мс і кадри до 170 мс
 * під час масштабування; 500 — ~150 мс і 33 мс).
 */
export const LIMITS = {
    /** Рівнів у кожен бік від фокуса, включно з «Усі рівні» та точковим розгортанням. */
    maxDepth: 10,
    perColumn: { def: 15, min: 1, max: 50 },
    visible: { def: 500, min: 100, max: 1000 },
    matrixProcs: 100,
    matrixObjects: 50,
} as const;

/**
 * Обрізає значення до меж. Нечислове — значення за замовчуванням.
 * zeroIsMax: у старих версіях 0 означало «без обмеження» — тепер це верхня межа.
 */
export function clampLimit(v: unknown, min: number, max: number, def: number, zeroIsMax = false): number {
    const n = Math.round(Number(v));
    if (!isFinite(n)) return def;
    if (zeroIsMax && n === 0) return max;
    return Math.max(min, Math.min(max, n));
}

/** Глибина, яку просить користувач (кнопки ±, «Усі рівні»). */
export interface DepthRequest {
    allLevels: boolean;
    up: number;
    down: number;
}

/**
 * Чи обрізано ланцюжок жорсткою межею рівнів: у ланцюжку є глибші рівні, а користувач просить
 * «Усі рівні» або не менше межі. Якщо глибину обмежив сам користувач (наприклад, 3), обрізання немає.
 * Одна умова для плашки на графі, у списку й матриці та для підказки «Вибрати ланцюжок».
 */
export function depthCut(maxUp: number, maxDown: number, req: DepthRequest): { up: boolean; down: boolean; any: boolean } {
    const max = LIMITS.maxDepth;
    const up = maxUp > max && (req.allLevels || req.up >= max);
    const down = maxDown > max && (req.allLevels || req.down >= max);
    return { up, down, any: up || down };
}
