// Згенеровано scripts/sync-engine.py з ../dwhLineage — не редагуйте тут.
/**
 * Відкладена дія без DOM: одна дія в черзі, нова замінює попередню, її можна виконати
 * негайно (flush) або скасувати (cancel). Використовується для одиночного кліку, який
 * чекає, чи не стане він подвійним, і для паузи в пошуку.
 */

/** Скільки чекати другого кліку, перш ніж застосувати одиночний (мс). */
export const CLICK_DELAY_MS = 250;

/** Пауза пошуку після останньої літери (мс). */
export const SEARCH_DELAY_MS = 150;

/** Таймер, який можна підмінити в тестах. */
export interface Timer {
    set(fn: () => void, ms: number): unknown;
    clear(handle: unknown): void;
}

const defaultTimer: Timer = {
    set: (fn, ms) => setTimeout(fn, ms),
    clear: h => clearTimeout(h as ReturnType<typeof setTimeout>),
};

export class DelayedAction {
    private handle: unknown = null;
    private action: (() => void) | null = null;

    constructor(private readonly ms: number, private readonly timer: Timer = defaultTimer) {}

    /** Чи є дія, що чекає. */
    get pending(): boolean {
        return this.action !== null;
    }

    /** Поставити дію в чергу; дія, що вже чекала, відкидається без виконання. */
    schedule(action: () => void): void {
        this.cancel();
        this.action = action;
        this.handle = this.timer.set(() => this.flush(), this.ms);
    }

    /** Виконати дію, що чекає, негайно. Повертає, чи була така дія. */
    flush(): boolean {
        const a = this.action;
        if (!a) return false;
        this.clearTimer();
        this.action = null;
        a();
        return true;
    }

    /** Відкинути дію, що чекає. Повертає, чи була така дія. */
    cancel(): boolean {
        const had = this.action !== null;
        this.clearTimer();
        this.action = null;
        return had;
    }

    private clearTimer(): void {
        if (this.handle !== null) this.timer.clear(this.handle);
        this.handle = null;
    }
}

/**
 * Правило кліків по об'єктах (граф, список, матриця).
 * Одиночний клік застосовується через CLICK_DELAY_MS; подвійний його скасовує.
 * Клік по іншому об'єкту до кінця затримки: звичайний замінює попередній,
 * Ctrl+клік спершу застосовує попередній, щоб швидкий вибір кількох об'єктів нічого не губив.
 */
export class ClickGate {
    private readonly delay: DelayedAction;

    constructor(
        private readonly applyClick: (id: string, multi: boolean) => void,
        private readonly applyDouble: (id: string) => void,
        ms = CLICK_DELAY_MS,
        timer?: Timer,
    ) {
        this.delay = new DelayedAction(ms, timer);
    }

    get pending(): boolean {
        return this.delay.pending;
    }

    click(id: string, multi: boolean): void {
        if (multi) this.delay.flush();
        this.delay.schedule(() => this.applyClick(id, multi));
    }

    dblclick(id: string): void {
        this.delay.cancel();
        this.applyDouble(id);
    }

    /** Скасувати клік, що чекає (кнопка «Вибрати ланцюжок», порожнє місце, зміна фокуса чи вигляду, нові дані). */
    cancel(): boolean {
        return this.delay.cancel();
    }
}
