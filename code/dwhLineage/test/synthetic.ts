/**
 * Великий вигаданий набір для сторінки demo/host і замірів: ~95 тис. зв'язків, ~30 тис. об'єктів,
 * 7 шарів DWH і хаб dw.DimDate. Псевдовипадковий генератор із фіксованим початковим числом:
 * той самий seed — ті самі рядки, тож заміри повторюються. Сам набір ніде не зберігається.
 */
import type { FakeRow } from "./fake-host";

/** Найбільший хаб набору: на ньому міряють розкладку. */
export const SYNTHETIC_HUB = "dw.DimDate";

export function syntheticRows(seed = 42): FakeRow[] {
    let s = seed >>> 0;
    const rnd = (): number => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; };
    // Степеневий розподіл: кілька об'єктів стають «хабами».
    const pick = <T>(a: T[]): T => a[Math.floor(Math.pow(rnd(), 2.2) * a.length)];

    const layers: { t: string[]; p: string[]; v: string[] }[] = [];
    const sizes = [8000, 6500, 6500, 5300, 5300, 4000, 4000];
    sizes.forEach((n, i) => {
        const L = { t: [] as string[], p: [] as string[], v: [] as string[] };
        for (let k = 0; k < n; k++) {
            const r = rnd();
            if (i === 0 || r < 0.45) L.t.push(`l${i}.tbl_${k}`);
            else if (r < 0.75) L.p.push(`l${i}.usp_${k}`);
            else L.v.push(`l${i}.vw_${k}`);
        }
        layers.push(L);
    });
    const rows: FakeRow[] = [];
    // flags: s i u d tr c
    const add = (src: string, tgt: string, type: string, f: string): void => {
        const row: FakeRow = { source: src, target: tgt, type, linkId: rows.length + 1, s: 0, i: 0, u: 0, d: 0, tr: 0, c: 0 };
        for (const k of f.split(" ").filter(Boolean)) (row as unknown as Record<string, number>)[k] = 1;
        rows.push(row);
    };
    for (let i = 1; i < layers.length; i++) {
        const L = layers[i], prev = layers[i - 1], prev2 = layers[Math.max(0, i - 2)];
        const srcT = [...prev.t, ...prev2.t], srcV = [...prev.v, ...L.v.slice(0, 50)];
        for (const p of L.p) {
            const nIn = 3 + Math.floor(rnd() * 6);
            for (let k = 0; k < nIn; k++) add(pick(srcT), p, "TP", "s");
            if (srcV.length && rnd() < 0.3) add(pick(srcV), p, "VP", "s");
            const tgt = L.t.length ? pick(L.t) : prev.t[0];
            add(tgt, p, "TP", rnd() < 0.3 ? "i d" : rnd() < 0.5 ? "tr i" : "s i u");
            if (rnd() < 0.1 && L.p.length > 1) add(p, pick(L.p), "PP", "c");
            if (rnd() < 0.3) add(SYNTHETIC_HUB, p, "TP", "s");
        }
        for (const v of L.v) {
            const nIn = 2 + Math.floor(rnd() * 3);
            for (let k = 0; k < nIn; k++) add(pick(srcT), v, "TV", "s");
            if (srcV.length && rnd() < 0.3) add(pick(srcV), v, "VV", "s");
            if (rnd() < 0.3) add(SYNTHETIC_HUB, v, "TV", "s");
        }
    }
    return rows;
}
