/** Допоміжне для замірів: медіана кількох запусків і запис у bench/out/results.json. */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export function median(n: number, f: () => void): number {
    const t: number[] = [];
    for (let i = 0; i < n; i++) { const t0 = performance.now(); f(); t.push(performance.now() - t0); }
    t.sort((a, b) => a - b);
    return Math.round(t[n >> 1] * 10) / 10;
}

/** Записує значення під міткою BENCH_LABEL (наприклад, before / after). */
export function report(name: string, value: number | string): void {
    const label = process.env.BENCH_LABEL || "run";
    console.log(`[${label}] ${name}: ${value}`);
    const dir = join(process.cwd(), "bench", "out");
    mkdirSync(dir, { recursive: true });
    const file = join(dir, "results.json");
    let data: Record<string, Record<string, number | string>> = {};
    try { data = JSON.parse(readFileSync(file, "utf8")); } catch { /* перший запуск */ }
    (data[label] = data[label] || {})[name] = value;
    writeFileSync(file, JSON.stringify(data, null, 2));
}
