/** delay.ts: відкладена дія й правило кліків (без DOM, з ручним таймером). */
import { describe, expect, it } from "vitest";
import { ClickGate, CLICK_DELAY_MS, DelayedAction, Timer } from "../src/delay";

/** Ручний таймер: час іде лише через tick(). */
function manualTimer(): Timer & { tick(ms: number): void; active(): number } {
    let now = 0, seq = 0;
    const jobs = new Map<number, { at: number; fn: () => void }>();
    return {
        set: (fn, ms) => { jobs.set(++seq, { at: now + ms, fn }); return seq; },
        clear: h => { jobs.delete(h as number); },
        tick(ms) {
            now += ms;
            for (const [k, j] of Array.from(jobs.entries()).sort((a, b) => a[1].at - b[1].at)) {
                if (j.at <= now && jobs.has(k)) { jobs.delete(k); j.fn(); }
            }
        },
        active: () => jobs.size,
    };
}

describe("DelayedAction", () => {
    it("виконує дію після затримки, не раніше", () => {
        const t = manualTimer(); const d = new DelayedAction(100, t); let n = 0;
        d.schedule(() => n++);
        t.tick(99); expect(n).toBe(0); expect(d.pending).toBe(true);
        t.tick(1); expect(n).toBe(1); expect(d.pending).toBe(false);
    });

    it("нова дія замінює попередню", () => {
        const t = manualTimer(); const d = new DelayedAction(100, t); const log: string[] = [];
        d.schedule(() => log.push("a"));
        t.tick(50);
        d.schedule(() => log.push("b"));
        t.tick(60); expect(log).toEqual([]);
        t.tick(40); expect(log).toEqual(["b"]);
        expect(t.active()).toBe(0);
    });

    it("flush виконує негайно, cancel відкидає; обидва кажуть, чи була дія", () => {
        const t = manualTimer(); const d = new DelayedAction(100, t); let n = 0;
        expect(d.flush()).toBe(false);
        d.schedule(() => n++);
        expect(d.flush()).toBe(true); expect(n).toBe(1);
        t.tick(200); expect(n).toBe(1);
        d.schedule(() => n++);
        expect(d.cancel()).toBe(true); expect(d.cancel()).toBe(false);
        t.tick(200); expect(n).toBe(1);
        expect(t.active()).toBe(0);
    });
});

describe("ClickGate", () => {
    const gate = (): { g: ClickGate; t: ReturnType<typeof manualTimer>; log: string[] } => {
        const t = manualTimer(); const log: string[] = [];
        const g = new ClickGate((id, m) => log.push((m ? "+" : "") + id), id => log.push("dbl:" + id), CLICK_DELAY_MS, t);
        return { g, t, log };
    };

    it("типова затримка — 250 мс", () => {
        expect(CLICK_DELAY_MS).toBe(250);
    });

    it("одиночний клік застосовується через затримку", () => {
        const { g, t, log } = gate();
        g.click("A", false);
        t.tick(249); expect(log).toEqual([]);
        t.tick(1); expect(log).toEqual(["A"]);
    });

    it("подвійний клік скасовує одиночний", () => {
        const { g, t, log } = gate();
        g.click("A", false); g.click("A", false); g.dblclick("A");
        t.tick(1000); expect(log).toEqual(["dbl:A"]);
    });

    it("звичайний клік по іншому об'єкту замінює попередній", () => {
        const { g, t, log } = gate();
        g.click("A", false); t.tick(100); g.click("B", false);
        t.tick(1000); expect(log).toEqual(["B"]);
    });

    it("Ctrl+клік спершу застосовує попередній клік", () => {
        const { g, t, log } = gate();
        g.click("A", false); g.click("B", true); g.click("C", true);
        expect(log).toEqual(["A", "+B"]);
        t.tick(250); expect(log).toEqual(["A", "+B", "+C"]);
    });

    it("cancel відкидає клік, що чекає", () => {
        const { g, t, log } = gate();
        g.click("A", false);
        expect(g.pending).toBe(true);
        expect(g.cancel()).toBe(true);
        t.tick(1000); expect(log).toEqual([]);
    });
});
