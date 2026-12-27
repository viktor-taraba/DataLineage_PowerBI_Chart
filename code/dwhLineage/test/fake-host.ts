/**
 * Імітація хоста Power BI для автотестів і для сторінки demo/host.
 *
 * Модуль без залежностей від Node і vitest: його імпортує і jsdom-тест, і сторінка в браузері.
 * Відтворює лише те, чим користується візуал: persistProperties, applyJsonFilter / jsonFilters,
 * fetchMoreData, eventService, контекстне меню, hostCapabilities, типи update.
 *
 * Де поведінку справжнього Power BI не перевірено, стоїть позначка «НЕ ПЕРЕВІРЕНО в Power BI».
 * Такі місця описують найправдоподібнішу поведінку за документацією й повідомленнями спільноти;
 * тести, що на них спираються, перевіряють логіку візуалу, а не сам Power BI.
 */

/** VisualUpdateType із powerbi-visuals-api (const enum, тому значення задано явно). */
export const UpdateType = {
    Data: 2,
    Resize: 4,
    ViewMode: 8,
    Style: 16,
    ResizeEnd: 32,
    All: 62,
} as const;

/** Розмір порції даних — як window.count у capabilities.json. */
export const SEGMENT_ROWS = 30000;

/** Рядок вигаданих даних: одне поле — одна роль візуалу. */
export interface FakeRow {
    source: string | null;
    target: string | null;
    type?: string | null;
    linkId?: string | number | null;
    s?: number; i?: number; u?: number; d?: number; tr?: number; c?: number;
    srcMb?: number | null; tgtMb?: number | null;
    modified?: string | number | null;
    srcDel?: number | boolean | null; tgtDel?: number | boolean | null;
}

/** Ролі візуалу й поля FakeRow, з яких їх беруть. */
export type Role =
    | "source" | "target" | "lineageType" | "linkId"
    | "flagSelect" | "flagInsert" | "flagUpdate" | "flagDelete" | "flagTruncate" | "flagCall"
    | "sourceSizeMb" | "targetSizeMb" | "lastModified" | "sourceDeleted" | "targetDeleted";

const ROLE_FIELDS: [Role, keyof FakeRow, string, boolean][] = [
    // роль, поле, назва колонки в моделі, чи це міра (Sum/Max)
    ["source", "source", "Source", false],
    ["target", "target", "Target", false],
    ["lineageType", "type", "LineageType", false],
    ["linkId", "linkId", "LinkId", false],
    ["sourceDeleted", "srcDel", "SourceDeleted", false],
    ["targetDeleted", "tgtDel", "TargetDeleted", false],
    ["flagSelect", "s", "flagselect", true],
    ["flagInsert", "i", "flaginsert", true],
    ["flagUpdate", "u", "flagupdate", true],
    ["flagDelete", "d", "flagdelete", true],
    ["flagTruncate", "tr", "flagtruncate", true],
    ["flagCall", "c", "flagcall", true],
    ["sourceSizeMb", "srcMb", "SourceSizeMb", true],
    ["targetSizeMb", "tgtMb", "TargetSizeMb", true],
    ["lastModified", "modified", "LastModified", true],
];

export const ALL_ROLES: Role[] = ROLE_FIELDS.map(r => r[0]);
/** Типовий набір полів, як у звіті з обов'язковими полями й прапорцями. */
export const DEFAULT_ROLES: Role[] = [
    "source", "target", "lineageType", "linkId",
    "flagSelect", "flagInsert", "flagUpdate", "flagDelete", "flagTruncate", "flagCall",
];

export type Objects = Record<string, Record<string, any>>;

export interface HostCall {
    /** Порядковий номер виклику. */
    n: number;
    /** Назва методу: persistProperties, applyJsonFilter, select, clear, showContextMenu, fetchMoreData,
     *  renderingStarted, renderingFinished, renderingFailed, update. */
    method: string;
    args: any[];
}

export interface ReportOptions {
    rows: FakeRow[];
    roles?: Role[];
    /** Назва таблиці моделі (для фільтра за ІД). */
    table?: string;
    width?: number;
    height?: number;
    /** Затримка відповіді хоста (мс). 0 і manual = true — відповіді лише через flush() (для тестів). */
    delayMs?: number;
    manual?: boolean;
    allowInteractions?: boolean;
    /** Скільки рядків хост погоджується довантажити; далі fetchMoreData повертає false. */
    fetchLimitRows?: number;
    /** Збережений стан звіту (для «відкрити звіт знову»). */
    objects?: Objects;
    jsonFilters?: any[];
}

interface Bookmark {
    jsonFilters: any[];
    objects: Objects | null;
}

const clone = <T>(v: T): T => (v === undefined ? v : JSON.parse(JSON.stringify(v)));

/**
 * «Звіт Power BI» з одним візуалом: тримає дані, збережені властивості, фільтр і закладки,
 * викликає update() візуалу й записує всі виклики хоста.
 */
export class FakeReport {
    rows: FakeRow[];
    roles: Role[];
    table: string;
    width: number;
    height: number;
    delayMs: number;
    manual: boolean;
    allowInteractions: boolean;
    fetchLimitRows: number;
    objects: Objects;
    jsonFilters: any[];
    log: HostCall[] = [];
    /** Збережені закладки: назва → знімок. */
    bookmarks = new Map<string, Bookmark>();
    /** Чи відновлює закладка властивості візуалу (objects). НЕ ПЕРЕВІРЕНО в Power BI: закладка з «Дані»
     *  точно відновлює фільтри; чи відновлює вона властивості, збережені persistProperties, не перевірено. */
    bookmarksRestoreObjects = false;

    element: HTMLElement | null = null;
    visual: any = null;
    private VisualClass: any = null;
    /** Скільки рядків уже віддано візуалу (порції по SEGMENT_ROWS). */
    private loadedRows = 0;
    private pending: number | null = null;
    private pendingTimer: any = null;
    private callN = 0;
    /** Помилка з останнього update() (візуал її прокидає далі, як у Power BI). */
    lastError: unknown = null;
    /** Слухачі для сторінки: викликаються після кожного update і кожного виклику хоста. */
    onChange: (() => void) | null = null;

    constructor(opt: ReportOptions) {
        // allowInteractions читається щоразу заново: тест може змінити його між діями.
        Object.defineProperty(this.host.hostCapabilities, "allowInteractions", { get: () => this.allowInteractions });
        this.rows = opt.rows;
        this.roles = opt.roles || DEFAULT_ROLES.slice();
        this.table = opt.table || "lineage";
        this.width = opt.width || 1100;
        this.height = opt.height || 700;
        this.delayMs = opt.delayMs || 0;
        this.manual = opt.manual !== false && !opt.delayMs;
        this.allowInteractions = opt.allowInteractions !== false;
        this.fetchLimitRows = opt.fetchLimitRows || Infinity;
        this.objects = clone(opt.objects || {});
        this.jsonFilters = clone(opt.jsonFilters || []);
    }

    // ---------- хост ----------

    private record(method: string, args: any[]): void {
        this.log.push({ n: ++this.callN, method, args: clone(args) });
        if (this.onChange) this.onChange();
    }

    /** Об'єкт, який візуал отримує як options.host. */
    readonly host: any = {
        createSelectionManager: () => ({
            select: (ids: any, multi?: boolean) => { this.record("select", [ids, multi]); return Promise.resolve([]); },
            clear: () => { this.record("clear", []); return Promise.resolve(); },
            showContextMenu: (id: any, pos: any) => { this.record("showContextMenu", [id, pos]); return Promise.resolve(); },
            registerOnSelectCallback: () => undefined,
            hasSelection: () => false,
            getSelectionIds: () => [],
        }),
        createSelectionIdBuilder: () => {
            const id: any = {};
            const b: any = {
                withTable: (_t: unknown, row: number) => { id.row = row; return b; },
                withCategory: () => b,
                withMeasure: () => b,
                createSelectionId: () => ({ ...id }),
            };
            return b;
        },
        /**
         * Зберегти властивості. Повертаються візуалу в наступному update() через dataView.metadata.objects.
         * НЕ ПЕРЕВІРЕНО в Power BI: тип цього update (тут — Data) і чи приходить він, коли значення не змінилось.
         */
        persistProperties: (changes: any) => {
            this.record("persistProperties", [changes]);
            for (const m of (changes && changes.merge) || []) {
                const o = (this.objects[m.objectName] = this.objects[m.objectName] || {});
                Object.assign(o, clone(m.properties));
            }
            for (const r of (changes && changes.remove) || []) {
                const o = this.objects[r.objectName];
                if (o) for (const k of Object.keys(r.properties || {})) delete o[k];
            }
            this.schedule(UpdateType.Data);
        },
        /**
         * Фільтр для інших візуалів. Повертається в options.jsonFilters наступного update().
         * null знімає фільтр. НЕ ПЕРЕВІРЕНО в Power BI: тип update після фільтра (тут — Data).
         */
        applyJsonFilter: (filter: any, objectName: string, property: string, action: number) => {
            this.record("applyJsonFilter", [filter, objectName, property, action]);
            this.jsonFilters = filter ? [clone(filter)] : [];
            this.schedule(UpdateType.Data);
        },
        /**
         * Довантажити наступну порцію (aggregateSegments = true): true — порцію буде віддано в наступному update.
         * Межа fetchLimitRows імітує відмову хоста (у Power BI — межа пам'яті), тоді повертає false.
         */
        fetchMoreData: (aggregate?: boolean) => {
            const more = this.loadedRows < this.rows.length && this.loadedRows < this.fetchLimitRows;
            this.record("fetchMoreData", [aggregate, more]);
            if (!more) return false;
            this.loadedRows = Math.min(this.rows.length, this.loadedRows + SEGMENT_ROWS, this.fetchLimitRows);
            this.schedule(UpdateType.Data);
            return true;
        },
        eventService: {
            renderingStarted: () => this.record("renderingStarted", []),
            renderingFinished: () => this.record("renderingFinished", []),
            renderingFailed: (_o: unknown, reason?: string) => this.record("renderingFailed", [reason]),
        },
        hostCapabilities: {},
        colorPalette: { isHighContrast: false, getColor: () => ({ value: "#000000" }) },
        tooltipService: { enabled: () => false, show: () => undefined, hide: () => undefined, move: () => undefined },
        launchUrl: () => undefined,
    };

    // ---------- керування «звітом» ----------

    /** Створює візуал і робить перший update (тип All, як при відкритті звіту). */
    open(VisualClass: any, element?: HTMLElement): any {
        this.VisualClass = VisualClass;
        this.element = element || document.createElement("div");
        if (!this.element.parentNode && typeof document !== "undefined") document.body.appendChild(this.element);
        this.loadedRows = Math.min(this.rows.length, SEGMENT_ROWS);
        this.visual = new VisualClass({ element: this.element, host: this.host });
        this.update(UpdateType.All);
        return this.visual;
    }

    /** «Відкрити звіт знову»: новий екземпляр візуалу зі збереженими властивостями й фільтром. */
    reopen(): any {
        this.cancelPending();
        if (this.element) this.element.replaceChildren();
        return this.open(this.VisualClass, this.element || undefined);
    }

    /** Будує options для update(). snap — стан звіту на момент виклику хоста (режим echoEach). */
    options(type: number, snap?: { objects: Objects; jsonFilters: any[] }): any {
        return {
            type,
            viewport: { width: this.width, height: this.height },
            viewMode: 1,
            editMode: 0,
            dataViews: [this.dataView(snap ? snap.objects : undefined)],
            jsonFilters: clone(snap ? snap.jsonFilters : this.jsonFilters),
        };
    }

    /** Викликає update() візуалу. Помилку записує в lastError і не прокидає далі (Power BI теж її ловить). */
    update(type: number = UpdateType.Data, snap?: { objects: Objects; jsonFilters: any[] }): void {
        if (!this.visual) return;
        this.record("update", [type]);
        this.lastError = null;
        try {
            this.visual.update(this.options(type, snap));
        } catch (e) {
            this.lastError = e;
        }
        if (this.onChange) this.onChange();
    }

    /** Відповіді хоста, що чекають (після persistProperties, applyJsonFilter, fetchMoreData). */
    get hasPending(): boolean {
        return this.pending !== null || this.echoQueue.length > 0;
    }

    /** Доставити всі відповіді хоста, поки вони є (для тестів і ручного режиму). */
    flush(maxRounds = 20): void {
        let n = 0;
        while (this.hasPending && n++ < maxRounds) {
            if (this.echoQueue.length) {
                const e = this.echoQueue.shift()!;
                this.update(e.type, e);
                continue;
            }
            const type = this.pending as number;
            this.cancelPending();
            this.update(type);
        }
    }

    /**
     * Кожен виклик хоста — окремий update зі станом звіту на момент виклику (а не один спільний update
     * з останнім станом). НЕ ПЕРЕВІРЕНО в Power BI: чи об'єднує він кілька швидких persistProperties в один update.
     * Лише для ручного режиму (flush).
     */
    echoEach = false;
    private echoQueue: { type: number; objects: Objects; jsonFilters: any[] }[] = [];

    private schedule(type: number): void {
        if (this.echoEach && this.manual) {
            this.echoQueue.push({ type, objects: clone(this.objects), jsonFilters: clone(this.jsonFilters) });
            return;
        }
        this.pending = this.pending === null ? type : (this.pending | type);
        if (this.manual) return;
        if (this.pendingTimer) clearTimeout(this.pendingTimer);
        this.pendingTimer = setTimeout(() => {
            this.pendingTimer = null;
            const t = this.pending;
            this.pending = null;
            if (t !== null) this.update(t);
        }, this.delayMs);
    }

    private cancelPending(): void {
        this.pending = null;
        if (this.pendingTimer) clearTimeout(this.pendingTimer);
        this.pendingTimer = null;
    }

    /** Нові дані (оновлення набору даних): починаємо з першої порції. */
    setRows(rows: FakeRow[]): void {
        this.rows = rows;
        this.loadedRows = Math.min(rows.length, SEGMENT_ROWS);
        this.update(UpdateType.Data);
    }

    /** Змінити набір полів (прибрати чи додати поле в панелі полів). */
    setRoles(roles: Role[]): void {
        this.roles = roles;
        this.update(UpdateType.Data);
    }

    resize(width: number, height: number): void {
        this.width = width;
        this.height = height;
        this.update(UpdateType.Resize);
    }

    /** Змінити властивість у панелі форматування (як користувач). */
    format(objectName: string, props: Record<string, any>): void {
        const o = (this.objects[objectName] = this.objects[objectName] || {});
        for (const [k, v] of Object.entries(props)) {
            if (v === undefined) delete o[k];
            else o[k] = clone(v);
        }
        this.update(UpdateType.Style | UpdateType.Data);
    }

    /** Зняти фільтр ззовні (панель фільтрів, «Очистити фільтри»). */
    clearFilterExternally(): void {
        this.jsonFilters = [];
        this.update(UpdateType.Data);
    }

    saveBookmark(name: string): void {
        this.bookmarks.set(name, { jsonFilters: clone(this.jsonFilters), objects: clone(this.objects) });
    }

    /** Перейти до закладки: відновлює фільтр (і властивості, якщо bookmarksRestoreObjects). */
    applyBookmark(name: string): void {
        const b = this.bookmarks.get(name);
        if (!b) return;
        this.jsonFilters = clone(b.jsonFilters);
        if (this.bookmarksRestoreObjects && b.objects) this.objects = clone(b.objects);
        this.update(UpdateType.Data);
    }

    // ---------- дані ----------

    /**
     * Рядки dataView між update() без змін даних — той самий масив (як і очікується від Power BI).
     * НЕ ПЕРЕВІРЕНО в Power BI: чи зберігається посилання на table.rows, коли дані не змінилися.
     * freshRowsEachUpdate = true — щоразу новий масив з тими самими значеннями (перевірка повного порівняння).
     */
    freshRowsEachUpdate = false;
    private rowsCache: { src: FakeRow[]; roles: string; loaded: number; rows: any[][] } | null = null;

    /** dataView у форматі таблиці (як у Power BI для table mapping), з порціями. */
    dataView(objects?: Objects): any {
        const present = ROLE_FIELDS.filter(([role]) => this.roles.includes(role));
        const columns = present.map(([role, , name, measure], index) => ({
            displayName: name,
            queryName: measure ? `Sum(${this.table}.${name})` : `${this.table}.${name}`,
            roles: { [role]: true },
            index,
            isMeasure: measure,
            type: {},
            expr: measure ? undefined : { source: { entity: this.table }, ref: name },
        }));
        const c = this.rowsCache;
        const rolesKey = present.map(p => p[0]).join(",");
        let rows: any[][];
        if (!this.freshRowsEachUpdate && c && c.src === this.rows && c.roles === rolesKey && c.loaded === this.loadedRows) {
            rows = c.rows;
        } else {
            rows = this.rows.slice(0, this.loadedRows).map(r => present.map(([, field]) => {
                const v = r[field];
                return v === undefined ? null : v;
            }));
            this.rowsCache = { src: this.rows, roles: rolesKey, loaded: this.loadedRows, rows };
        }
        const metadata: any = { columns, objects: clone(objects || this.objects) };
        // Ще не все довантажено — Power BI позначає це сегментом (і тоді, коли хост далі вантажити відмовиться).
        // НЕ ПЕРЕВІРЕНО в Power BI: чи лишається segment після відмови fetchMoreData на межі пам'яті.
        if (this.loadedRows < this.rows.length) metadata.segment = {};
        return { metadata, table: { columns, rows, identity: rows.map((_, i) => ({ key: "r" + i })) } };
    }

    // ---------- журнал ----------

    calls(method: string): HostCall[] {
        return this.log.filter(c => c.method === method);
    }

    clearLog(): void {
        this.log = [];
    }

    /** Останній фільтр, переданий візуалом (null — знято, undefined — не передавався). */
    lastFilter(): any {
        const c = this.calls("applyJsonFilter");
        return c.length ? c[c.length - 1].args[0] : undefined;
    }

    /** Значення поточного фільтра (те, що бачать інші візуали). */
    filterValues(): (string | number)[] | null {
        const f = this.jsonFilters[0];
        return f && Array.isArray(f.values) ? f.values : null;
    }

    /** Рядки, які пройшли б фільтр візуалу (для таблиці поруч на сторінці). */
    filteredRows(): FakeRow[] {
        const vals = this.filterValues();
        if (!vals) return this.rows;
        const set = new Set(vals.map(v => typeof v + ":" + v));
        return this.rows.filter(r => r.linkId !== null && r.linkId !== undefined && set.has(typeof r.linkId + ":" + r.linkId));
    }
}

/** Вигадані рядки за короткою нотацією: "src.A > etl.P : TP s i", ІД — порядковий номер від 1. */
export function rowsFrom(lines: string[], firstId = 1): FakeRow[] {
    return lines.map((line, k) => {
        const [pair, rest = ""] = line.split(":");
        const [source, target] = pair.split(">").map(x => x.trim());
        const parts = rest.trim().split(/\s+/).filter(Boolean);
        const row: FakeRow = { source, target, type: parts[0] || "TT", linkId: firstId + k, s: 0, i: 0, u: 0, d: 0, tr: 0, c: 0 };
        for (const p of parts.slice(1)) {
            if (p === "s" || p === "i" || p === "u" || p === "d" || p === "tr" || p === "c") (row as any)[p] = 1;
        }
        return row;
    });
}
