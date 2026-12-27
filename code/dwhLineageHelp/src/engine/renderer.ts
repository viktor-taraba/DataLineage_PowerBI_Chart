// Згенеровано scripts/sync-engine.py з ../dwhLineage — не редагуйте тут.
"use strict";

import {
    Graph, GraphNode, ObjType, EdgeKind, computeLineage, dirLevel, LineageDir, LineageResult, edgeKey,
    fillChainGraph, inFillChain, searchNodes, nodeStats, NodeStats, TypeCounts, schemaCounts, OP_ORDER,
    GraphEdge, OP, WRITE_OPS, opsLabel, opsText, letterColorKey, ColorKey,
} from "./graph";
import { layoutLineage, Layout, EdgeRoute } from "./layout";
import { impactRows, opsMatrix } from "./tables";
import { depthCut, LIMITS } from "./limits";
import { fmtAgo, fmtDate, fmtInt, fmtSize, plural } from "./format";
import { ListView, MatrixView, TableHost } from "./tableviews";
import { readableOn, THEME_PALETTE, ThemeName, ThemePalette } from "./theme";
import { ClickGate, DelayedAction, SEARCH_DELAY_MS } from "./delay";

const SVG_NS = "http://www.w3.org/2000/svg";
const FONT = "'Segoe UI', wf_segoe-ui_normal, helvetica, arial, sans-serif";

export interface RenderSettings {
    /** Тема інтерфейсу; без значення — світла. */
    theme?: ThemeName;
    colors: Record<ObjType, string> & { focus: string; modify: string; read: string; dep: string; call: string };
    nodeWidth: number;
    nodeHeight: number;
    columnGap: number;
    rowGap: number;
    maxPerColumn: number;
    maxVisible: number;
    fontSize: number;
    showSchema: boolean;
    showOpLabels: boolean;
    showLegend: boolean;
    /** Кнопка «Вибрати ланцюжок» на панелі інструментів; без значення — показано. */
    showSelectLineage?: boolean;
    /** Швидкість масштабування коліщатком: множник на піксель прокручування. */
    zoomSpeed: number;
    /** Показувати розмір на вузлах (якщо поля розміру підключено). */
    showSize: boolean;
}

export const ZOOM_SPEEDS = { slow: 0.0012, normal: 0.0025, fast: 0.005 } as const;

export interface ViewState {
    focus: string | null;
    up: number;
    down: number;
    allLevels: boolean;
    /** Режим «тільки модифікації»: лише ланцюжки наповнення таблиць. */
    modificationsOnly: boolean;
    /** До «тільки модифікацій» додати джерела фокуса і як вони наповнюються (навіть якщо фокус нічого не модифікує). */
    modsWithSources?: boolean;
    /** Вигляд: граф, список впливу або матриця операцій. */
    view: ViewMode;
    /** Обрані схеми; порожній список — усі. */
    schemas: string[];
    /** Показувати видалені об'єкти й зв'язки (поля «Source видалено» / «Target видалено»). За замовчуванням — ні. */
    showDeleted: boolean;
}

export type ViewMode = "graph" | "list" | "matrix";

/** Межі масштабу і затримка перед остаточним перемальовуванням після жесту. */
const ZOOM_MIN = 0.05;
const ZOOM_MAX = 4;
const COMMIT_DELAY = 160;
/** Нижче цього масштабу тексти на вузлах і підписи операцій ховаються (видно в підказці). */
const LOD_ZOOM = 0.3;

/** Половина ширини зони наведення на ребро, у екранних пікселях. */
const HIT_HALF = 7;

/** Обмеження розміру матриці операцій. */
const MATRIX_MAX_PROCS = LIMITS.matrixProcs;
const MATRIX_MAX_OBJECTS = LIMITS.matrixObjects;
const MAX_DEPTH = LIMITS.maxDepth;

export interface RendererCallbacks {
    /** Користувач змінив фокус або глибину — хост може зберегти стан у звіті. */
    onStateChange(state: ViewState): void;
    /** Вибір вузлів для cross-filter. Порожній масив — скинути вибір. */
    onSelect(ids: string[]): void;
    /** Вибір усього ланцюжка: рядки, де обидва кінці в наборі. null — скинути. */
    onSelectLineage?(ids: string[] | null, includeDeleted?: boolean): void;
    /** Кнопка теми на панелі інструментів: користувач обрав тему. Без колбека кнопки немає. */
    onThemeChange?(theme: ThemeName): void;
}

export const UI_TEXT = {
    search: "Пошук об'єкта за назвою…",
    tipUp: "Джерела",
    tipDown: "Залежні",
    tipDirect: "прямі",
    tipAll: "усі рівні",
    tipNone: "немає",
    tipFocus: "фокус",
    tipModifiedBy: "Модифікують",
    tipModifies: "Модифікує",
    tipMore: (n: number): string => `і ще ${n}`,
    tipManyEdges: (n: number): string => `Тут проходять ${n} ${plural(n, "зв'язок", "зв'язки", "зв'язків")}`,
    tipLevels: (n: number): string => `${n} ${plural(n, "рівень", "рівні", "рівнів")}`,
    tipMode: "Режим «Тільки модифікації»: враховано лише ланцюжки наповнення",
    tipModeSources: "Режим «Тільки модифікації + джерела»: ланцюжки наповнення і джерела фокуса",
    tipHint: "Подвійний клік — зробити фокусом · Ctrl+клік — вибрати кілька",
    tipBeyond: (n: number, up: boolean): string =>
        `Ще ${n} ${plural(n, "зв'язок", "зв'язки", "зв'язків")} за межею глибини. `
        + `Клік — показати ${up ? "джерела" : "залежні"} лише цього об'єкта`,
    tipAtLimit: (n: number, max: number): string =>
        `Ще ${n} ${plural(n, "зв'язок", "зв'язки", "зв'язків")}, але це межа візуалу — ${max} рівнів від фокуса. `
        + "Клік — зробити цей об'єкт фокусом і йти далі від нього",
    depthHint: (max: number): string => `Поточна / фактична глибина. Візуал показує не більше ${max} рівнів у кожен бік`,
    depthCut: (max: number): string =>
        `Показано не більше ${max} рівнів у кожен бік. Щоб іти далі, зробіть крайній об'єкт фокусом (клік по його «+N»).`,
    depthCutTable: (max: number): string =>
        `Показано не більше ${max} рівнів у кожен бік. Щоб іти далі, двічі клацніть об'єкт крайнього рівня`,
    lineageDepthCut: (max: number): string => `Передано лише показані рівні: не більше ${max} у кожен бік`,
    tipCycle: (up: boolean): string =>
        `. Об'єкт через цикл є і джерелом, і залежним фокуса; цей бейдж — для ${up ? "джерел" : "залежних"}`,
    tipSide: (n: number): string =>
        `Ще ${n} ${plural(n, "джерело", "джерела", "джерел")} цього об'єкта поза ланцюжком (бічні входи): вони дають дані сюди, але не пов'язані з фокусом. `
        + "Клік — показати їх у цій самій колонці",
    tipSideCollapse: "Клік — сховати бічні входи цього об'єкта",
    tipSideNode: (host: string): string => `Бічне джерело для ${host}: не належить ланцюжку фокуса, показане кліком по «+N» біля ${host}`,
    sidePill: "бічне",
    tipCollapseNode: (up: boolean): string => `Клік — сховати розгорнуті ${up ? "джерела" : "залежні"} цього об'єкта`,
    emptyTitle: "Немає даних",
    promptTitle: "Оберіть об'єкт для аналізу",
    promptBody: (n: number, e: number): string =>
        `Почніть вводити назву таблиці, view чи процедури в полі пошуку вгорі ліворуч і виберіть її зі списку. `
        + `Кнопки T / V / P поруч звужують пошук за типом. У даних ${n} ${plural(n, "об'єкт", "об'єкти", "об'єктів")} `
        + `і ${e} ${plural(e, "зв'язок", "зв'язки", "зв'язків")}.`,
    notFoundTitle: (id: string): string => `Об'єкт «${id}» не знайдено в даних`,
    notFoundBody: "Можливо, його прибрано фільтром звіту або перейменовано. Оберіть інший об'єкт у полі пошуку вгорі ліворуч.",
    deletedFocusTitle: (id: string): string => `Об'єкт «${id}» позначено як видалений`,
    deletedFocusBody: "Видалені об'єкти зараз приховано. Увімкніть «Видалені» на панелі інструментів, щоб побачити його ланцюжок, або оберіть інший об'єкт.",
    deletedBtn: "Видалені",
    themeToDark: "Темна тема",
    themeToLight: "Світла тема",
    themeHint: "Тема за замовчуванням задається в панелі форматування: «Кольори → Тема»",
    deletedHint: (n: number, e: number): string =>
        `Показати видалені об'єкти (${n}) і їхні зв'язки (${e}). За замовчуванням приховано`,
    tipDeleted: "видалено",
    tipDeletedEdge: "Зв'язку вже немає: видалено Source або Target",
    eSource: "Звідки",
    eTarget: "Куди",
    eOps: "Операції",
    eOpsNone: "Прапорці операцій не задано — тип зв'язку визначено за LineageType",
    eOpsWriteNoFlags: "модифікація (без прапорців операцій)",
    eOpWord: { S: "читання (select)", I: "вставка (insert)", U: "оновлення (update)", D: "видалення (delete)", TR: "очищення (truncate)", C: "виклик (call)" } as Record<string, string>,
    eData: "У даних",
    eLevel: (lv: number): string => (lv === 0 ? "фокус" : `рівень ${lv > 0 ? "+" : "−"}${Math.abs(lv)}`),
    eFlipped: (src: string, tgt: string, code: string): string =>
        `У таблиці lineage рядок записано як ${src} → ${tgt} (${code}). Стрілку розвернуто: процедура модифікує цей об'єкт.`,
    eAlsoReads: "Процедура також читає цей об'єкт (S): читання й модифікацію показано одним зв'язком.",
    eCallsReversed: "Напрямок викликів розвернуто в налаштуваннях: стрілка йде від викликаної процедури до тієї, що викликає.",
    eLetters: { T: "таблиця", V: "view", P: "процедура" } as Record<string, string>,
    eFoot: "Наведіть на вузол — деталі об'єкта · подвійний клік по вузлу — зробити фокусом",
    eSentence: {
        write: (a: string, b: string, alsoRead: boolean): [string, string, string] => [a, alsoRead ? " читає й модифікує " : " модифікує ", b],
        read: (a: string, b: string): [string, string, string] => [b, " читає ", a],
        dep: (a: string, b: string): [string, string, string] => [b, " побудовано на ", a],
        call: (a: string, b: string, reversed: boolean): [string, string, string] => (reversed ? [b, " викликає ", a] : [a, " викликає ", b]),
    },
    legendDeleted: "видалено",
    tipPillMore: "Клік — показати всі об'єкти колонки",
    tipPillCollapse: "Клік — згорнути колонку",
    kindName: { write: "модифікація", read: "читання", dep: "залежність view", call: "виклик процедури" } as Record<EdgeKind, string>,
    typeLabel: "Тип:",
    schemaAll: "Схеми: усі",
    schemaSome: (names: string[], total: number): string =>
        names.length <= 2 ? `Схеми: ${names.map(n => n || "без схеми").join(", ")}` : `Схеми: ${names.length} з ${total}`,
    schemaHint: "Фільтр схем: пошук, список і матриця показують лише обрані схеми, на графі інші схеми приглушено. Нічого не обрано — усі схеми",
    schemaSearch: "Знайти схему…",
    schemaClear: "Усі схеми",
    schemaOnlyFound: "Обрати знайдені",
    schemaNone: "без схеми",
    legendOut: "інші схеми (приглушено)",
    tipSize: "Розмір",
    tipModified: "Змінено",
    tipData: "Дані",
    tipLastWrite: "Остання модифікація",
    typeChipHint: (name: string): string => `Показувати ${name} у пошуку, списку й матриці. Клік вмикає або вимикає`,
    typePlural: { T: "таблиці", V: "views", P: "процедури", U: "інші" } as Record<ObjType, string>,
    found: (total: number, shown: number): string =>
        total > shown ? `Знайдено ${total}, показано ${shown}. Уточніть назву` : `Знайдено ${total}`,
    browse: (types: string, total: number, shown: number): string =>
        `${types.charAt(0).toUpperCase()}${types.slice(1)}: ${total}` + (total > shown ? `, показано ${shown} з найбільшою кількістю зв'язків` : "")
        + ". Введіть частину назви, щоб звузити",
    up: "Вгору",
    down: "Вниз",
    all: "Усі рівні",
    allHint: (max: number): string => `Показати весь ланцюжок, але не більше ${max} рівнів у кожен бік`,
    viewGraph: "Граф",
    viewList: "Список",
    viewMatrix: "Матриця",
    viewHint: { graph: "Граф зв'язків", list: "Список впливу: усі об'єкти ланцюжка з рівнями, сортуванням і фільтром", matrix: "Матриця операцій: процедури × таблиці та views ланцюжка" } as Record<ViewMode, string>,
    selectLineage: "Вибрати ланцюжок",
    selectLineageHint: "Фільтрує інші візуали звіту до зв'язків поточного ланцюжка (обидва кінці в ланцюжку). Звідти їх можна вивантажити через «Export data». Повторний клік — скинути",
    modOnly: "Тільки модифікації",
    modOnlyHint: "Лише ланцюжки наповнення таблиць: модифікації та те, що веде до них. Чисті читання й звітні views приховано.",
    modSources: "+ джерела",
    modSourcesHint: "Додати до ланцюжків наповнення джерела фокуса: звідки він бере дані і як ці джерела наповнюються — навіть якщо сам фокус нічого не модифікує.",
    notInFill: "Об'єкт нічого не модифікує і не викликає процедур, що модифікують, тому в режимі «Тільки модифікації» його зв'язки, зокрема з джерелами, приховано. Увімкніть «+ джерела», щоб побачити, звідки він бере дані і як вони наповнюються, або вимкніть «Тільки модифікації».",
    notInFillSources: "Об'єкт нічого не модифікує, не викликає процедур, що модифікують, і не має джерел. Вимкніть «Тільки модифікації», щоб побачити всі його зв'язки.",
    fit: "Вмістити",
    zoomIn: "Збільшити",
    zoomOut: "Зменшити",
    back: "Назад",
    focus: "фокус",
    more: (n: number): string => `+${n} ще`,
    collapse: "згорнути",
    collapseOver: (n: number): string => `згорнути · +${n} понад ліміт`,
    safety: (shown: number, total: number, per: number): string =>
        `Показано ${shown} з ${total} об'єктів: увімкнено запобіжник (до ${per} у колонці). `
        + "Зменшіть глибину або змініть «Макс. вузлів на екрані» в налаштуваннях.",
    empty: "Додайте поля Source, Target, LineageType і «ІД зв'язку»",
    notFound: "Нічого не знайдено",
    objects: "об'єктів",
    statsHint: (up: number, down: number): string =>
        `Усього в ланцюжку без обмеження глибини: ${up} ${plural(up, "джерело", "джерела", "джерел")} і ${down} ${plural(down, "залежний", "залежні", "залежних")}`,
    levels: "рівнів",
    ops: "операції",
    legend: {
        modify: "модифікація", read: "читання", dep: "залежність view", call: "виклик процедури",
    } as Record<ColorKey, string>,
    typeName: { T: "таблиця", V: "view", P: "процедура", U: "об'єкт" } as Record<ObjType, string>,
};

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
}

function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}): SVGElementTagNameMap[K] {
    const e = document.createElementNS(SVG_NS, tag);
    for (const k in attrs) e.setAttribute(k, String(attrs[k]));
    return e;
}

/** SVG-шлях маршруту: прямі сегменти через колонки, між колонками — криві з горизонтальними дотичними. */
export function routePath(r: EdgeRoute): string {
    const p = r.points;
    if (r.shape === "same") {
        const [x0, y0] = p[0], [x1, y1] = p[1];
        const bulge = 22 + Math.min(40, Math.abs(y1 - y0) * 0.15);
        return `M${x0},${y0} C${x0 + bulge},${y0} ${x0 + bulge},${y1} ${x1},${y1}`;
    }
    let d = `M${p[0][0]},${p[0][1]}`;
    for (let i = 1; i < p.length; i++) {
        const [x0, y0] = p[i - 1], [x1, y1] = p[i];
        if (r.straight[i - 1]) {
            d += ` L${x1},${y1}`;
        } else {
            const mx = (x0 + x1) / 2;
            d += ` C${mx},${y0} ${mx},${y1} ${x1},${y1}`;
        }
    }
    return d;
}

export class LineageRenderer {
    private root: HTMLElement;
    private cb: RendererCallbacks;
    private graph: Graph | null = null;
    private settings: RenderSettings;
    private state: ViewState = {
        focus: null, up: 2, down: 2, allLevels: false, modificationsOnly: false, modsWithSources: false,
        view: "graph", schemas: [], showDeleted: false,
    };
    /** Повний граф із даних. this.graph — активний: повний або підграф наповнення. */
    private baseGraph: Graph | null = null;
    private fillGraph: Graph | null = null;
    /** Підграф «тільки модифікації + джерела» для поточного фокуса. */
    private fillSrcGraph: Graph | null = null;
    private fillSrcFrom: Graph | null = null;
    private fillSrcFocus: string | null = null;
    /** Граф, з якого порахований fillGraph (з видаленими або без них). */
    private fillFrom: Graph | null = null;
    private delBtn: HTMLButtonElement;
    private history: string[] = [];
    private expandedLevels = new Set<number>();
    /** Точково розгорнуті об'єкти (кнопка «+N» біля об'єкта). */
    /** Точкові розгортання «+N» окремо для джерел (ліворуч) і залежних (праворуч). */
    private expandedNodes = {
        up: new Set<string>(), down: new Set<string>(), side: new Set<string>(),
        /** Порядок розгортань ("down:id" → номер): об'єкти з останнього «+N» розкладка показує першими. */
        order: new Map<string, number>(),
    };
    private expandCounter = 0;
    /** Номер графа: зростає з кожним новим об'єктом графа в setGraph (для drawKey). */
    private graphSeq = 0;
    /** Ключ останнього успішного малювання (null — ще не малювали або малювання впало). */
    private lastDrawKey: string | null = null;
    /** Фокус зі звіту, якого немає в поточних даних (для повідомлення). */
    private missingFocus: string | null = null;
    private selected = new Set<string>();
    /** Одиночний клік по об'єкту чекає CLICK_DELAY_MS: подвійний клік його скасовує (граф, список, матриця). */
    private clicks = new ClickGate((id, multi) => this.toggleSelect(id, multi), id => this.focusByDoubleClick(id));
    /** Пошук виконується через SEARCH_DELAY_MS після останньої літери, а не на кожну. */
    private searchDelay = new DelayedAction(SEARCH_DELAY_MS);
    private lin: LineageResult | null = null;
    private layout: Layout | null = null;
    private uid = Array.from(window.crypto.getRandomValues(new Uint8Array(4)), b => b.toString(16)).join("");

    // DOM
    private toolbar: HTMLDivElement;
    private searchInput: HTMLInputElement;
    private searchList: HTMLDivElement;
    private typeChips = new Map<ObjType, HTMLButtonElement>();
    private schemaBtn: HTMLButtonElement;
    private schemaPanel: HTMLDivElement;
    private schemaList: HTMLDivElement;
    private schemaSearch: HTMLInputElement;
    /** Фільтр типів для пошуку. Усі три — без фільтра. */
    private typeFilter = new Set<ObjType>(["T", "V", "P"]);
    private activeHit = -1;
    private backBtn: HTMLButtonElement;
    private upVal: HTMLSpanElement;
    private downVal: HTMLSpanElement;
    private upMinus: HTMLButtonElement;
    private upPlus: HTMLButtonElement;
    private downMinus: HTMLButtonElement;
    private downPlus: HTMLButtonElement;
    private allBtn: HTMLButtonElement;
    private modBtn: HTMLButtonElement;
    private viewBtns = new Map<ViewMode, HTMLButtonElement>();
    private fitBtn: HTMLButtonElement;
    private selLinBtn: HTMLButtonElement;
    private themeBtn: HTMLButtonElement;
    private modSrcBtn: HTMLButtonElement;
    private lineageSelected = false;
    private lineageSig = "";
    private lineageNote: string | null = null;
    /** Чи обрізано поточний ланцюжок межею рівнів (для плашки й підказки «Вибрати ланцюжок»). */
    private cut = { up: false, down: false, any: false };
    private lineageWarn = false;
    private listView: ListView;
    private matrixView: MatrixView;
    private stats: HTMLSpanElement;
    private message: HTMLDivElement;
    private legend: HTMLDivElement;
    private notice: HTMLDivElement;
    private tip: HTMLDivElement;
    private tipTimer: number | null = null;
    private statsCache = new Map<string, NodeStats>();
    /** Видимі лінії ребер за ключем — щоб підсвітити всі ребра під курсором. */
    private edgePaths = new Map<string, SVGPathElement>();
    private hoverEdges: SVGPathElement[] = [];
    private nodeEls = new Map<string, SVGGElement>();
    private edgeLabels = new Map<string, SVGGElement>();
    private litEls: Element[] = [];
    private svgEl: SVGSVGElement;
    private viewport: SVGGElement;
    private measureCtx: CanvasRenderingContext2D | null;

    // pan / zoom
    private legendKeys: Set<string> | null = null;
    private k = 1;
    private liveFrame = 0;
    private commitTimer = 0;
    private canvasEl: HTMLDivElement;
    private zoomLabel: HTMLSpanElement;
    private zoomBox: HTMLDivElement;
    private tx = 0;
    private ty = 0;
    private width = 0;
    private height = 0;

    constructor(root: HTMLElement, settings: RenderSettings, cb: RendererCallbacks) {
        this.root = root;
        this.settings = settings;
        this.cb = cb;
        this.measureCtx = document.createElement("canvas").getContext("2d");
        this.buildDom();
        this.setSettings(settings);
    }

    // ---------- публічний API ----------

    setGraph(graph: Graph): void {
        if (graph !== this.baseGraph) {
            this.graphSeq++;
            // Нові дані: клік, що чекав, стосувався старого графа.
            this.clicks.cancel();
            this.baseGraph = graph;
            this.fillGraph = null;
            this.fillSrcGraph = null;
            this.fillFrom = null;
            if (this.delBtn) this.delBtn.title = "";
            this.updateSchemaButton();
        }
        this.applyMode();
        this.searchInput.disabled = graph.nodes.size === 0;
        if (this.state.focus && !this.activeBase().nodes.has(this.state.focus)) {
            this.missingFocus = this.state.focus;
            this.state.focus = null;
        }
    }

    /** Після ввімкнення «Видалені» повертає фокус, який зник, бо об'єкт видалено. */
    private restoreFocus(): void {
        const m = this.missingFocus;
        if (!this.state.focus && m && this.baseGraph && this.activeBase().nodes.has(m)) {
            this.state.focus = m;
            this.missingFocus = null;
        }
    }

    /** Повний граф або граф без видалених — за перемикачем «Видалені». */
    private activeBase(): Graph {
        const g = this.baseGraph;
        return !g.hasDeleted || this.state.showDeleted || !g.withoutDeleted ? g : g.withoutDeleted();
    }

    setSettings(s: RenderSettings): void {
        this.settings = s;
        const theme: ThemeName = s.theme === "dark" ? "dark" : "light";
        this.pal = THEME_PALETTE[theme];
        this.root.classList.toggle("dl-dark", theme === "dark");
        this.drawThemeButton(theme);
        // Кнопку «Вибрати ланцюжок» сховано в налаштуваннях: фільтр, якщо діяв, знімаємо — без кнопки його не зняти.
        if (s.showSelectLineage === false && this.lineageSelected) this.setLineageSelected(false);
        if (this.selLinBtn) this.updateToolbar();
        this.typeChips.forEach((chip, t) => {
            const on = this.typeFilter.has(t);
            chip.style.background = on ? s.colors[t] : "";
            chip.style.borderColor = s.colors[t];
            chip.style.color = on ? readableOn(s.colors[t]) : s.colors[t];
        });
    }

    /** Іконка й підказка кнопки теми; без колбека onThemeChange кнопку сховано. */
    private drawThemeButton(theme: ThemeName): void {
        const b = this.themeBtn;
        if (!b) return;
        b.style.display = this.cb.onThemeChange ? "" : "none";
        const label = theme === "dark" ? UI_TEXT.themeToLight : UI_TEXT.themeToDark;
        b.title = label + ". " + UI_TEXT.themeHint;
        b.setAttribute("aria-label", label);
        while (b.firstChild) b.removeChild(b.firstChild);
        const icon = svg("svg", { width: 14, height: 14, viewBox: "0 0 16 16", "aria-hidden": "true" });
        if (theme === "dark") {
            // сонце
            icon.appendChild(svg("circle", { cx: 8, cy: 8, r: 3.2, fill: "currentColor" }));
            for (let i = 0; i < 8; i++) {
                const a = (i * Math.PI) / 4;
                icon.appendChild(svg("line", {
                    x1: 8 + Math.cos(a) * 5, y1: 8 + Math.sin(a) * 5, x2: 8 + Math.cos(a) * 7, y2: 8 + Math.sin(a) * 7,
                    stroke: "currentColor", "stroke-width": 1.5, "stroke-linecap": "round",
                }));
            }
        } else {
            // місяць
            icon.appendChild(svg("path", { d: "M10.8 1.6A6.6 6.6 0 1 0 14.4 10.3 5.4 5.4 0 0 1 10.8 1.6Z", fill: "currentColor" }));
        }
        b.appendChild(icon);
    }

    /** Кольори, які SVG і табличні вигляди беруть з теми. */
    private pal: ThemePalette = THEME_PALETTE.light;

    /** Обирає активний граф за режимом. Підграф наповнення рахується один раз на набір даних. */
    private applyMode(): void {
        if (!this.baseGraph) return;
        let g = this.activeBase();
        if (this.state.modificationsOnly && this.state.modsWithSources && this.state.focus) {
            // Підграф з джерелами залежить від фокуса: рахуємо заново лише при зміні фокуса чи даних.
            if (!this.fillSrcGraph || this.fillSrcFrom !== g || this.fillSrcFocus !== this.state.focus) {
                this.fillSrcGraph = fillChainGraph(g, [this.state.focus]);
                this.fillSrcFrom = g;
                this.fillSrcFocus = this.state.focus;
            }
            g = this.fillSrcGraph;
        } else if (this.state.modificationsOnly) {
            if (!this.fillGraph || this.fillFrom !== g) {
                this.fillGraph = fillChainGraph(g);
                this.fillFrom = g;
            }
            g = this.fillGraph;
        }
        if (g !== this.graph) {
            this.legendKeys = null;
            this.statsCache.clear();
        }
        this.graph = g;
    }

    /** Стан ззовні (збережений у звіті). Не викликає onStateChange. */
    setState(s: Partial<ViewState>): void {
        const prevFocus = this.state.focus;
        const prevMode = this.state.modificationsOnly;
        const prevSrc = this.state.modsWithSources;
        const prevDel = this.state.showDeleted;
        if (s.focus) this.missingFocus = null;
        this.state = { ...this.state, ...s };
        if (s.schemas && this.schemaBtn) this.updateSchemaButton();
        if (this.state.showDeleted !== prevDel && this.schemaBtn && this.baseGraph) this.updateSchemaButton();
        if (this.state.focus !== prevFocus || this.state.modificationsOnly !== prevMode || this.state.showDeleted !== prevDel
            || this.state.modsWithSources !== prevSrc) {
            this.expandedLevels.clear();
            this.clearExpanded();
        }
        this.applyMode();
        if (this.state.showDeleted !== prevDel) this.restoreFocus();
    }

    getState(): ViewState {
        return { ...this.state };
    }

    resize(width: number, height: number): void {
        this.width = width;
        this.height = height;
        this.root.style.width = width + "px";
        this.root.style.height = height + "px";
    }

    /**
     * Усе, що впливає на картинку: граф (новий об'єкт — нові дані), увесь ViewState зі схемами,
     * налаштування вигляду з кольорами й темою, розмір, розгорнуті вузли й колонки, фільтр типів.
     * Виділення, стан кнопки «Вибрати ланцюжок» і фільтр сюди не входять: їх оновлюють окремо.
     */
    private drawKey(): string {
        const e = this.expandedNodes;
        return JSON.stringify([
            this.graphSeq, this.state, this.settings, this.width, this.height,
            Array.from(e.up), Array.from(e.down), Array.from(e.side), Array.from(e.order.entries()),
            Array.from(this.expandedLevels), Array.from(this.typeFilter),
        ]);
    }

    /**
     * Намалювати, лише якщо з останнього малювання щось змінилося. Для visual.ts: Power BI після
     * persistProperties повертає той самий стан, і малювати його вдруге (та ще й з fit) не треба.
     * Нічого не змінилося — не малює й не чіпає масштаб. Повертає, чи малював.
     */
    renderIfChanged(fit = true): boolean {
        if (this.lastDrawKey !== null && this.drawKey() === this.lastDrawKey) return false;
        this.render(fit);
        return true;
    }

    /** Малює завжди (довідка й внутрішні дії рендера). Після помилки наступний renderIfChanged малює знову. */
    render(fit = true): void {
        this.lastDrawKey = null;
        this.renderNow(fit);
        this.lastDrawKey = this.drawKey();
    }

    private renderNow(fit: boolean): void {
        this.clearSvg();
        // У режимі з джерелами граф залежить від фокуса — оновлюємо його перед побудовою.
        if (this.state.modificationsOnly && this.state.modsWithSources) this.applyMode();
        const g = this.graph;
        if (!g || g.nodes.size === 0) {
            this.lin = null;
            this.cut = { up: false, down: false, any: false };
            this.svgEl.style.display = "none";
            this.listView.root.style.display = "none";
            this.matrixView.root.style.display = "none";
            this.showMessage(UI_TEXT.emptyTitle, UI_TEXT.empty, false);
            this.notice.style.display = "none";
            this.updateToolbar();
            return;
        }
        if (this.state.focus && !g.nodes.has(this.state.focus)) {
            this.missingFocus = this.state.focus;
            this.state.focus = null;
        }
        if (!this.state.focus) {
            // Без обраного об'єкта нічого не будуємо: на великому DWH автоматичний фокус
            // (найбільш зв'язаний об'єкт) — це зазвичай хаб, і будувати його довго й марно.
            this.lin = null;
            this.cut = { up: false, down: false, any: false };
            this.layout = null;
            this.svgEl.style.display = "none";
            this.listView.root.style.display = "none";
            this.matrixView.root.style.display = "none";
            this.legend.style.display = "none";
            this.notice.style.display = "none";
            const delNode = this.missingFocus && this.baseGraph.nodes.get(this.missingFocus);
            if (delNode && delNode.deleted && !this.state.showDeleted) {
                this.showMessage(UI_TEXT.deletedFocusTitle(this.missingFocus), UI_TEXT.deletedFocusBody, true);
            } else if (this.missingFocus) {
                this.showMessage(UI_TEXT.notFoundTitle(this.missingFocus), UI_TEXT.notFoundBody, true);
            } else {
                this.showMessage(UI_TEXT.promptTitle, UI_TEXT.promptBody(g.nodes.size, g.edges.size), true);
            }
            this.updateToolbar();
            this.syncSearchInput();
            return;
        }
        this.showMessage("");
        // «Усі рівні» — до жорсткої межі MAX_DEPTH у кожен бік.
        const up = Math.min(this.state.allLevels ? MAX_DEPTH : this.state.up, MAX_DEPTH);
        const down = Math.min(this.state.allLevels ? MAX_DEPTH : this.state.down, MAX_DEPTH);
        this.lin = computeLineage(g, this.state.focus, up, down, this.expandedNodes, MAX_DEPTH);
        this.cut = depthCut(this.lin.maxUp, this.lin.maxDown, this.state);
        // Розгортання об'єктів, яких більше немає в ланцюжку (згорнуто батька, зменшено глибину), забуваємо.
        for (const [dir, set] of [["up", this.expandedNodes.up], ["down", this.expandedNodes.down], ["side", this.expandedNodes.side]] as [string, Set<string>][]) {
            set.forEach(id => {
                if (!this.lin.level.has(id)) { set.delete(id); this.expandedNodes.order.delete(dir + ":" + id); }
            });
        }
        this.syncLineageSelection();
        const view = this.state.view;
        this.svgEl.style.display = view === "graph" ? "block" : "none";
        this.listView.root.style.display = view === "list" ? "flex" : "none";
        this.matrixView.root.style.display = view === "matrix" ? "flex" : "none";
        if (view !== "graph") {
            this.layout = null;
            this.legend.style.display = "none";
            this.renderTables();
            this.updateToolbar();
            this.syncSearchInput();
            // У списку й матриці плашка — окремим рядком над заголовками, а не поверх фільтра й даних.
            // Пояснення режиму «Тільки модифікації» важливіше за межу рівнів.
            const note = this.modeNote() || (this.cut.any ? UI_TEXT.depthCutTable(MAX_DEPTH) : "");
            this.notice.style.display = "none";
            (view === "list" ? this.listView : this.matrixView).setNotice(note);
            return;
        }
        const s = this.settings;
        const schemasSel = new Set(this.state.schemas);
        this.layout = layoutLineage(g, this.lin, {
            nodeWidth: s.nodeWidth,
            nodeHeight: s.nodeHeight,
            columnGap: s.columnGap,
            rowGap: s.rowGap,
            maxPerColumn: s.maxPerColumn,
            maxVisible: s.maxVisible,
            expandedLevels: this.expandedLevels,
            prefer: this.state.schemas.length ? (id: string) => schemasSel.has(g.nodes.get(id).schema) : undefined,
        });
        this.drawDefs();
        this.drawHeaders();
        this.drawEdges();
        this.drawNodes();
        this.drawPills();
        this.updateToolbar();
        this.syncSearchInput();
        this.drawLegend();
        const sf = this.layout.safety;
        let note = sf ? UI_TEXT.safety(sf.shown, sf.total, sf.perColumn) : "";
        if (this.cut.any) note = (note ? note + " " : "") + UI_TEXT.depthCut(MAX_DEPTH);
        const mn = this.modeNote();
        if (mn) note = mn;
        this.notice.textContent = note;
        this.notice.style.display = note ? "block" : "none";
        if (fit) this.fit(); else this.applyTransform();
    }

    // ---------- DOM ----------

    private buildDom(): void {
        const r = this.root;
        r.classList.add("dwh-lineage");
        r.style.fontFamily = FONT;

        this.toolbar = el("div", "dl-toolbar");

        const searchWrap = el("div", "dl-search");
        this.searchInput = el("input");
        this.searchInput.type = "search";
        this.searchInput.placeholder = UI_TEXT.search;
        this.searchInput.setAttribute("aria-label", UI_TEXT.search);
        this.searchList = el("div", "dl-search-list");
        searchWrap.append(this.searchInput, this.searchList);
        // Пошук — через паузу після останньої літери; порожнє поле — одразу.
        this.searchInput.addEventListener("input", () => {
            if (this.searchInput.value.trim()) this.searchDelay.schedule(() => this.updateSearch());
            else this.searchNow();
        });
        this.searchInput.addEventListener("focus", () => {
            // Обране значення лишається в полі; при фокусі виділяємо його, щоб нове введення одразу замінило.
            this.searchInput.select();
            if (this.isTypedQuery() || !this.allTypes() || this.state.schemas.length) this.searchNow();
        });
        this.searchInput.addEventListener("keydown", e => {
            // Enter і стрілки до кінця паузи: спершу пошук для поточного тексту, інакше дія — по старому списку.
            if (e.key === "Enter" || e.key === "ArrowDown" || e.key === "ArrowUp") this.searchDelay.flush();
            const items = this.searchList.querySelectorAll<HTMLElement>(".dl-search-item");
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                if (!items.length) return;
                this.activeHit = (this.activeHit + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
                items.forEach((it, i) => it.classList.toggle("dl-active", i === this.activeHit));
                items[this.activeHit].scrollIntoView({ block: "nearest" });
            } else if (e.key === "Enter") {
                const pick = items[this.activeHit >= 0 ? this.activeHit : 0];
                if (pick) pick.click();
            } else if (e.key === "Escape") {
                // Відкладений пошук не повинен знову відкрити список.
                this.searchDelay.cancel();
                this.syncSearchInput(true);
                this.searchInput.blur();
            }
        });
        this.searchInput.addEventListener("blur", () => setTimeout(() => {
            this.searchDelay.cancel();
            this.hideSearch();
            // Незавершене введення не лишається: у полі знову назва обраного об'єкта.
            this.syncSearchInput(true);
        }, 150));

        // Фільтр типів для пошуку: T / V / P.
        const typeWrap = el("div", "dl-type-filter");
        typeWrap.appendChild(el("span", "dl-label", UI_TEXT.typeLabel));
        (["T", "V", "P"] as ObjType[]).forEach(t => {
            const chip = el("button", "dl-chip dl-on", t);
            chip.title = UI_TEXT.typeChipHint(UI_TEXT.typePlural[t]);
            chip.setAttribute("aria-pressed", "true");
            chip.addEventListener("mousedown", e => e.preventDefault());
            chip.addEventListener("click", () => this.toggleType(t));
            this.typeChips.set(t, chip);
            typeWrap.appendChild(chip);
        });

        this.backBtn = el("button", "dl-btn", "←");
        this.backBtn.title = UI_TEXT.back;
        this.backBtn.addEventListener("click", () => {
            const prev = this.history.pop();
            if (prev) this.changeFocus(prev, false);
        });

        const depthGroup = (label: string): [HTMLDivElement, HTMLButtonElement, HTMLSpanElement, HTMLButtonElement] => {
            const grp = el("div", "dl-depth");
            const minus = el("button", "dl-btn", "−");
            const val = el("span", "dl-depth-val");
            const plus = el("button", "dl-btn", "+");
            grp.append(el("span", "dl-label", label), minus, val, plus);
            return [grp, minus, val, plus];
        };
        const [upGrp, upMinus, upVal, upPlus] = depthGroup(UI_TEXT.up);
        const [downGrp, downMinus, downVal, downPlus] = depthGroup(UI_TEXT.down);
        Object.assign(this, { upMinus, upVal, upPlus, downMinus, downVal, downPlus });
        upMinus.addEventListener("click", () => this.changeDepth("up", -1));
        upPlus.addEventListener("click", () => this.changeDepth("up", 1));
        downMinus.addEventListener("click", () => this.changeDepth("down", -1));
        downPlus.addEventListener("click", () => this.changeDepth("down", 1));

        this.allBtn = el("button", "dl-btn dl-toggle", UI_TEXT.all);
        this.allBtn.title = UI_TEXT.allHint(MAX_DEPTH);
        this.allBtn.addEventListener("click", () => {
            this.state.allLevels = !this.state.allLevels;
            this.commit();
        });

        this.modBtn = el("button", "dl-btn dl-toggle", UI_TEXT.modOnly);
        this.modBtn.title = UI_TEXT.modOnlyHint;
        this.modBtn.addEventListener("click", () => {
            this.state.modificationsOnly = !this.state.modificationsOnly;
            this.expandedLevels.clear();
            this.clearExpanded();
            this.applyMode();
            this.commit();
        });
        // «+ джерела» — лише поки ввімкнено «Тільки модифікації».
        this.modSrcBtn = el("button", "dl-btn dl-toggle", UI_TEXT.modSources);
        this.modSrcBtn.title = UI_TEXT.modSourcesHint;
        this.modSrcBtn.addEventListener("click", () => {
            this.state.modsWithSources = !this.state.modsWithSources;
            this.expandedLevels.clear();
            this.clearExpanded();
            this.applyMode();
            this.commit();
        });
        const modGrp = el("span", "dl-mod-grp");
        modGrp.append(this.modBtn, this.modSrcBtn);

        this.delBtn = el("button", "dl-btn dl-toggle dl-del-btn", UI_TEXT.deletedBtn);
        this.delBtn.style.display = "none";
        this.delBtn.addEventListener("click", () => {
            this.state.showDeleted = !this.state.showDeleted;
            this.expandedLevels.clear();
            this.clearExpanded();
            this.applyMode();
            this.restoreFocus();
            this.updateSchemaButton();
            this.commit();
        });

        this.fitBtn = el("button", "dl-btn", UI_TEXT.fit);
        this.fitBtn.addEventListener("click", () => this.fit());

        // Тема: іконка показує, на яку тему перемкне клік (місяць — темна, сонце — світла).
        this.themeBtn = el("button", "dl-btn dl-theme-btn");
        this.themeBtn.addEventListener("click", () => {
            if (this.cb.onThemeChange) this.cb.onThemeChange(this.settings.theme === "dark" ? "light" : "dark");
        });

        this.selLinBtn = el("button", "dl-btn dl-toggle", UI_TEXT.selectLineage);
        this.selLinBtn.title = UI_TEXT.selectLineageHint;
        this.selLinBtn.addEventListener("click", () => {
            this.clicks.cancel();
            this.lineageSelected = !this.lineageSelected;
            this.lineageSig = "";
            if (this.lineageSelected) {
                this.selected.clear();
                this.applySelectionStyles();
                this.syncLineageSelection();
            } else {
                this.lineageNote = null;
                if (this.cb.onSelectLineage) this.cb.onSelectLineage(null);
            }
            this.updateToolbar();
        });

        const seg = el("div", "dl-seg");
        seg.setAttribute("role", "group");
        ([["graph", UI_TEXT.viewGraph], ["list", UI_TEXT.viewList], ["matrix", UI_TEXT.viewMatrix]] as [ViewMode, string][]).forEach(([m, label]) => {
            const b = el("button", "dl-seg-btn", label);
            b.title = UI_TEXT.viewHint[m];
            b.addEventListener("click", () => {
                if (this.state.view === m) return;
                this.clicks.cancel();
                this.state.view = m;
                this.commit();
            });
            this.viewBtns.set(m, b);
            seg.appendChild(b);
        });

        this.stats = el("span", "dl-stats");

        // Фільтр схем: кнопка з випадною панеллю прапорців (множинний вибір).
        const schemaWrap = el("div", "dl-schema");
        this.schemaBtn = el("button", "dl-btn dl-toggle", UI_TEXT.schemaAll + " ▾");
        this.schemaBtn.title = UI_TEXT.schemaHint;
        this.schemaBtn.addEventListener("click", () => this.toggleSchemaPanel());
        this.schemaPanel = el("div", "dl-schema-panel");
        this.schemaSearch = el("input");
        this.schemaSearch.type = "search";
        this.schemaSearch.placeholder = UI_TEXT.schemaSearch;
        this.schemaSearch.addEventListener("input", () => this.fillSchemaList());
        this.schemaSearch.addEventListener("keydown", e => { if (e.key === "Escape") this.toggleSchemaPanel(false); });
        const actions = el("div", "dl-schema-actions");
        const clearBtn = el("button", "dl-btn", UI_TEXT.schemaClear);
        clearBtn.addEventListener("click", () => this.setSchemas([]));
        const foundBtn = el("button", "dl-btn", UI_TEXT.schemaOnlyFound);
        foundBtn.addEventListener("click", () => {
            const q = this.schemaSearch.value.trim().toLowerCase();
            if (!q || !this.baseGraph) return;
            const found = schemaCounts(this.activeBase()).map(([n]) => n)
                .filter(n => (n || UI_TEXT.schemaNone).toLowerCase().indexOf(q) >= 0);
            this.setSchemas(Array.from(new Set([...this.state.schemas, ...found])));
        });
        actions.append(clearBtn, foundBtn);
        this.schemaList = el("div", "dl-schema-list");
        this.schemaPanel.append(this.schemaSearch, actions, this.schemaList);
        schemaWrap.append(this.schemaBtn, this.schemaPanel);
        document.addEventListener("mousedown", e => {
            if (this.schemaPanel.style.display === "block" && !schemaWrap.contains(e.target as Node)) this.toggleSchemaPanel(false);
        });

        this.toolbar.append(seg, searchWrap, typeWrap, schemaWrap, this.backBtn, upGrp, downGrp, this.allBtn, modGrp, this.delBtn, this.selLinBtn, this.fitBtn, this.themeBtn, this.stats);

        const canvasWrap = el("div", "dl-canvas");
        this.canvasEl = canvasWrap;
        this.svgEl = svg("svg", { width: "100%", height: "100%" });
        this.viewport = svg("g");
        this.svgEl.appendChild(this.viewport);
        this.message = el("div", "dl-message");
        this.legend = el("div", "dl-legend");
        this.notice = el("div", "dl-notice");
        const host: TableHost = {
            color: key => this.settings.colors[key],
            palette: () => this.pal,
            badge: (t, cls) => this.badge(t, cls),
            bindTip: (target, build) => this.bindTip(target, build),
            nodeTip: id => this.nodeTip(this.graph.nodes.get(id)),
            typeOf: id => this.graph.nodes.get(id).type,
            isSelected: id => this.selected.has(id),
            select: (id, multi) => this.clicks.click(id, multi),
            focus: id => this.clicks.dblclick(id),
            typeFilter: () => (this.allTypes() ? null : this.typeFilter),
            schemaFilter: () => this.schemaSet(),
            edgeModified: (a, b) => {
                const e1 = this.graph.edges.get(edgeKey(a, b)), e2 = this.graph.edges.get(edgeKey(b, a));
                const vals = [e1 && e1.modified, e2 && e2.modified].filter((v): v is number => v !== undefined);
                return vals.length ? Math.max(...vals) : undefined;
            },
            hasSizes: () => !!(this.graph && this.graph.hasSizes),
            edgeDeleted: (a, b) => {
                const list = [this.graph.edges.get(edgeKey(a, b)), this.graph.edges.get(edgeKey(b, a))].filter(Boolean);
                return list.length > 0 && list.every(e => e.deleted);
            },
            hasModified: () => !!(this.graph && this.graph.hasModified),
        };
        this.listView = new ListView(host);
        this.matrixView = new MatrixView(host);
        const zoom = el("div", "dl-zoom");
        const zOut = el("button", "dl-btn", "−");
        zOut.title = UI_TEXT.zoomOut;
        zOut.setAttribute("aria-label", UI_TEXT.zoomOut);
        zOut.addEventListener("click", () => this.zoomButton(1 / 1.25));
        this.zoomLabel = el("span", "dl-zoom-val", "100%");
        const zIn = el("button", "dl-btn", "+");
        zIn.title = UI_TEXT.zoomIn;
        zIn.setAttribute("aria-label", UI_TEXT.zoomIn);
        zIn.addEventListener("click", () => this.zoomButton(1.25));
        zoom.append(zOut, this.zoomLabel, zIn);
        this.zoomBox = zoom;
        canvasWrap.append(this.svgEl, this.listView.root, this.matrixView.root, this.message, this.legend, this.notice, zoom);

        this.tip = el("div", "dl-tip");
        this.tip.setAttribute("role", "tooltip");
        r.append(this.toolbar, canvasWrap, this.tip);
        this.bindPanZoom();
    }

    /** Повідомлення посередині полотна: заголовок, пояснення; warn — жовта рамка попередження. */
    private showMessage(title: string, body = "", warn = false): void {
        while (this.message.firstChild) this.message.removeChild(this.message.firstChild);
        this.message.style.display = title ? "flex" : "none";
        if (!title) return;
        const card = el("div", "dl-message-card" + (warn ? " dl-warn" : ""));
        card.appendChild(el("div", "dl-message-title", title));
        if (body) card.appendChild(el("div", "dl-message-body", body));
        this.message.appendChild(card);
    }

    private clearSvg(): void {
        this.hideTip();
        this.edgePaths.clear();
        this.edgeLabels.clear();
        this.nodeEls.clear();
        this.hoverEdges = [];
        this.litEls = [];
        this.viewport.classList.remove("dl-hl");
        while (this.viewport.firstChild) this.viewport.removeChild(this.viewport.firstChild);
        const old = this.svgEl.querySelector("defs");
        if (old) old.remove();
    }

    private updateToolbar(): void {
        const lin = this.lin;
        const st = this.state;
        // Доступна глибина — фактична, але не більше жорсткої межі.
        const maxUp = lin ? Math.min(lin.maxUp, MAX_DEPTH) : 0;
        const maxDown = lin ? Math.min(lin.maxDown, MAX_DEPTH) : 0;
        const shownUp = st.allLevels ? maxUp : Math.min(st.up, maxUp);
        const shownDown = st.allLevels ? maxDown : Math.min(st.down, maxDown);
        this.upVal.textContent = `${shownUp} / ${lin ? lin.maxUp : 0}`;
        this.downVal.textContent = `${shownDown} / ${lin ? lin.maxDown : 0}`;
        this.upVal.title = this.downVal.title = UI_TEXT.depthHint(MAX_DEPTH);
        this.upMinus.disabled = st.allLevels || st.up <= 0;
        this.downMinus.disabled = st.allLevels || st.down <= 0;
        this.upPlus.disabled = st.allLevels || st.up >= maxUp;
        this.downPlus.disabled = st.allLevels || st.down >= maxDown;
        const noFocus = !lin;
        this.allBtn.disabled = noFocus;
        this.modBtn.disabled = noFocus;
        this.selLinBtn.disabled = noFocus;
        this.fitBtn.disabled = noFocus;
        if (noFocus) {
            this.upMinus.disabled = this.upPlus.disabled = this.downMinus.disabled = this.downPlus.disabled = true;
            this.upVal.textContent = this.downVal.textContent = "–";
        }
        this.allBtn.classList.toggle("dl-on", st.allLevels);
        this.allBtn.setAttribute("aria-pressed", String(st.allLevels));
        this.viewBtns.forEach((b, m) => {
            b.classList.toggle("dl-on", st.view === m);
            b.setAttribute("aria-pressed", String(st.view === m));
        });
        this.fitBtn.style.display = st.view === "graph" ? "" : "none";
        if (this.zoomBox) this.zoomBox.style.display = st.view === "graph" && lin ? "flex" : "none";
        this.selLinBtn.classList.toggle("dl-on", this.lineageSelected);
        this.selLinBtn.setAttribute("aria-pressed", String(this.lineageSelected));
        this.selLinBtn.style.display = this.cb.onSelectLineage && this.settings.showSelectLineage !== false ? "" : "none";
        const note = this.lineageSelected ? this.lineageNote : null;
        this.selLinBtn.classList.toggle("dl-warn", !!note && this.lineageWarn);
        // Обрізаний межею рівнів ланцюжок — лише пояснення в підказці, без помаранчевої крапки.
        const cutNote = this.lineageSelected && lin && this.cut.any ? UI_TEXT.lineageDepthCut(MAX_DEPTH) : null;
        this.selLinBtn.title = [UI_TEXT.selectLineageHint, note, cutNote].filter(Boolean).join("\n\n");
        this.modBtn.classList.toggle("dl-on", st.modificationsOnly);
        const bg = this.baseGraph;
        this.delBtn.style.display = bg && bg.hasDeleted ? "" : "none";
        this.delBtn.classList.toggle("dl-on", st.showDeleted);
        this.delBtn.setAttribute("aria-pressed", String(st.showDeleted));
        if (bg && bg.hasDeleted && !this.delBtn.title) {
            let dn = 0, de = 0;
            bg.nodes.forEach(n => { if (n.deleted) dn++; });
            bg.edges.forEach(e => { if (e.deleted) de++; });
            this.delBtn.title = UI_TEXT.deletedHint(dn, de);
        }
        this.modBtn.setAttribute("aria-pressed", String(st.modificationsOnly));
        this.modSrcBtn.style.display = st.modificationsOnly ? "" : "none";
        this.modSrcBtn.classList.toggle("dl-on", !!st.modsWithSources);
        this.modSrcBtn.setAttribute("aria-pressed", String(!!st.modsWithSources));
        this.backBtn.disabled = this.history.length === 0;
        this.stats.textContent = lin ? `↑ ${lin.totalUp} · ↓ ${lin.totalDown}` : "";
        this.stats.title = lin ? UI_TEXT.statsHint(lin.totalUp, lin.totalDown) : "";
    }

    // ---------- взаємодія ----------

    private commit(fit = true): void {
        this.render(fit);
        this.cb.onStateChange(this.getState());
    }

    private changeDepth(dir: "up" | "down", delta: number): void {
        const lin = this.lin;
        if (!lin) return;
        const max = Math.min(dir === "up" ? lin.maxUp : lin.maxDown, MAX_DEPTH);
        // Якщо збережена глибина більша за фактичну, перший «−» відраховує від фактичної.
        const cur = Math.min(this.state[dir], max);
        this.state[dir] = Math.max(0, Math.min(max, cur + delta));
        this.state.allLevels = false;
        this.commit();
    }

    private changeFocus(id: string, pushHistory = true): void {
        if (id === this.state.focus) return;
        this.clicks.cancel();
        if (pushHistory && this.state.focus) {
            this.history.push(this.state.focus);
            if (this.history.length > 50) this.history.shift();
        }
        this.state.focus = id;
        this.missingFocus = null;
        this.expandedLevels.clear();
        this.clearExpanded();
        this.commit();
    }

    /**
     * Подвійний клік по об'єкту лише змінює фокус. Увімкнене «Вибрати ланцюжок» лишається ввімкненим
     * (фільтр один раз перераховується для нового ланцюжка під час commit). Якщо кнопку вимкнено, а вузли
     * вибрано, вибір і фільтр знімаються один раз. По об'єкту у фокусі — нічого.
     */
    private focusByDoubleClick(id: string): void {
        if (id === this.state.focus) return;
        if (!this.lineageSelected && this.selected.size) {
            this.selected.clear();
            this.cb.onSelect([]);
            this.applySelectionStyles();
        }
        this.changeFocus(id);
    }

    private toggleSelect(id: string, multi: boolean): void {
        if (this.lineageSelected) {
            this.lineageSelected = false;
            this.lineageSig = "";
            this.lineageNote = null;
            this.updateToolbar();
        }
        if (multi) {
            if (this.selected.has(id)) this.selected.delete(id); else this.selected.add(id);
        } else {
            this.selected = this.selected.size === 1 && this.selected.has(id) ? new Set() : new Set([id]);
        }
        this.cb.onSelect(Array.from(this.selected));
        this.applySelectionStyles();
    }

    /** Перемальовує поточний табличний вигляд (список або матрицю). */
    private renderTables(): void {
        if (!this.lin || !this.graph) return;
        if (this.state.view === "list") {
            this.listView.setData(impactRows(this.graph, this.lin));
        } else if (this.state.view === "matrix") {
            this.matrixView.setData(opsMatrix(this.graph, this.lin, {
                types: this.allTypes() ? null : this.typeFilter,
                schemas: this.schemaSet(),
                maxProcs: MATRIX_MAX_PROCS,
                maxObjects: MATRIX_MAX_OBJECTS,
            }));
        }
    }

    /** Поки ввімкнено «Вибрати ланцюжок», вибір іде слідом за ланцюжком при зміні фокуса чи глибини. */
    private clearExpanded(): void {
        this.expandedNodes.up.clear();
        this.expandedNodes.down.clear();
        this.expandedNodes.side.clear();
        this.expandedNodes.order.clear();
    }

    /** Розгорнути («+N») або згорнути («−») об'єкт у напрямку й запам'ятати порядок розгортань. */
    private toggleExpanded(dir: "up" | "down" | "side", id: string, open: boolean): void {
        const set = this.expandedNodes[dir];
        const key = dir + ":" + id;
        if (open) {
            set.add(id);
            this.expandedNodes.order.set(key, ++this.expandCounter);
        } else {
            set.delete(id);
            this.expandedNodes.order.delete(key);
        }
    }

    /** Виділення вузлів ззовні (фільтр вузлів, відновлений зі звіту) — без повідомлення візуалу. */
    public setSelection(ids: string[]): void {
        this.selected = new Set(ids);
        this.applySelectionStyles();
    }

    /** Пояснення для фокуса поза ланцюжками наповнення в режимі «Тільки модифікації». */
    private modeNote(): string {
        if (!this.state.modificationsOnly || !this.state.focus || inFillChain(this.graph, this.state.focus)) return "";
        return this.state.modsWithSources ? UI_TEXT.notInFillSources : UI_TEXT.notInFill;
    }

    /** Чи увімкнено «Вибрати ланцюжок» (для узгодження з фільтром, збереженим у звіті). */
    public isLineageSelected(): boolean {
        return this.lineageSelected;
    }

    /**
     * Вмикає або вимикає «Вибрати ланцюжок» ззовні: після відкриття звіту із збереженим фільтром
     * або коли фільтр зняли в панелі фільтрів. notify=false — не повідомляти візуал (фільтр уже знято).
     */
    public setLineageSelected(on: boolean, notify = true): void {
        this.lineageSelected = on;
        this.lineageSig = "";
        if (on) {
            this.selected.clear();
            this.applySelectionStyles();
            this.syncLineageSelection();
        } else {
            this.lineageNote = null;
            if (notify && this.cb.onSelectLineage) this.cb.onSelectLineage(null);
        }
        this.updateToolbar();
    }

    /**
     * Пояснення в підказці кнопки «Вибрати ланцюжок» від visual.ts: скільки значень «ІД зв'язку» передано
     * (warn = false) або чому фільтр за ІД неточний — у частини зв'язків немає ІД чи ІД трапляються поза
     * ланцюжком (warn = true, помаранчева крапка). Вибору окремих рядків з 1.29 немає.
     */
    public setLineageNote(note: string | null, warn = true): void {
        if (this.lineageNote === note && this.lineageWarn === warn) return;
        this.lineageNote = note;
        this.lineageWarn = warn;
        this.updateToolbar();
    }

    /** Передати ланцюжок ще раз, навіть якщо він не змінився (наприклад, у даних змінилися ІД зв'язків). */
    public refreshLineageSelection(): void {
        this.lineageSig = "";
        this.syncLineageSelection();
    }

    private syncLineageSelection(): void {
        if (!this.lineageSelected || !this.lin || !this.cb.onSelectLineage) return;
        const ids = Array.from(this.lin.level.keys());
        // Хеш самого набору: розкриття «+N» чи зміна глибини можуть залишити ту саму кількість об'єктів.
        let h = 0x811c9dc5;
        for (const id of ids) {
            for (let i = 0; i < id.length; i++) { h ^= id.charCodeAt(i); h = Math.imul(h, 0x01000193); }
            h ^= 0x7c;
        }
        const sig = this.state.focus + "|" + ids.length + ":" + (h >>> 0) + "|" + this.state.modificationsOnly + "|" + !!this.state.modsWithSources + "|" + this.state.up + "|" + this.state.down + "|" + this.state.allLevels + "|" + this.state.showDeleted;
        if (sig === this.lineageSig) return;
        this.lineageSig = sig;
        this.cb.onSelectLineage(ids, this.state.showDeleted);
    }

    /** Обрані схеми як набір, або null — усі. */
    private schemaSet(): ReadonlySet<string> | null {
        return this.state.schemas.length ? new Set(this.state.schemas) : null;
    }

    private updateSchemaButton(): void {
        const total = this.baseGraph ? schemaCounts(this.activeBase()).length : 0;
        const sel = this.state.schemas;
        this.schemaBtn.textContent = (sel.length ? UI_TEXT.schemaSome(sel, total) : UI_TEXT.schemaAll) + " ▾";
        this.schemaBtn.classList.toggle("dl-on", sel.length > 0);
    }

    private setSchemas(list: string[]): void {
        this.state.schemas = Array.from(new Set(list)).sort((a, b) => a.localeCompare(b));
        this.updateSchemaButton();
        this.fillSchemaList();
        this.commit(false);
    }

    /** Список схем з кількістю об'єктів і прапорцями; фільтр за назвою схеми. */
    private fillSchemaList(): void {
        while (this.schemaList.firstChild) this.schemaList.removeChild(this.schemaList.firstChild);
        if (!this.baseGraph) return;
        const q = this.schemaSearch.value.trim().toLowerCase();
        const sel = new Set(this.state.schemas);
        schemaCounts(this.activeBase())
            .filter(([name]) => !q || (name || UI_TEXT.schemaNone).toLowerCase().indexOf(q) >= 0)
            .forEach(([name, count]) => {
                const row = el("label", "dl-schema-row");
                const cb = el("input");
                cb.type = "checkbox";
                cb.checked = sel.has(name);
                cb.addEventListener("change", () => {
                    const next = new Set(this.state.schemas);
                    if (cb.checked) next.add(name); else next.delete(name);
                    this.setSchemas(Array.from(next));
                });
                row.append(cb, el("span", "dl-schema-name", name || UI_TEXT.schemaNone), el("span", "dl-schema-count", fmtInt(count)));
                this.schemaList.appendChild(row);
            });
    }

    private toggleSchemaPanel(open?: boolean): void {
        const show = open !== undefined ? open : this.schemaPanel.style.display !== "block";
        this.schemaPanel.style.display = show ? "block" : "none";
        if (show) {
            this.schemaSearch.value = "";
            this.fillSchemaList();
            this.schemaSearch.focus();
        }
    }

    private allTypes(): boolean {
        return this.typeFilter.size === 3;
    }

    /** Чи ввів користувач щось своє (а не просто бачить назву поточного фокуса). */
    private isTypedQuery(): boolean {
        const v = this.searchInput.value.trim();
        return v !== "" && v !== (this.state.focus || "");
    }

    /** Показує в полі пошуку обраний об'єкт. force — навіть якщо поле зараз у фокусі. */
    private syncSearchInput(force = false): void {
        if (!force && document.activeElement === this.searchInput) return;
        this.searchInput.value = this.state.focus || "";
        this.searchInput.title = this.state.focus || "";
    }

    private toggleType(t: ObjType): void {
        if (this.typeFilter.has(t)) {
            if (this.typeFilter.size === 1) return; // хоча б один тип лишається увімкненим
            this.typeFilter.delete(t);
        } else {
            this.typeFilter.add(t);
        }
        this.typeChips.forEach((chip, ct) => {
            const on = this.typeFilter.has(ct);
            chip.classList.toggle("dl-on", on);
            chip.setAttribute("aria-pressed", String(on));
            chip.style.background = on ? this.settings.colors[ct] : "";
            chip.style.borderColor = this.settings.colors[ct];
            chip.style.color = on ? readableOn(this.settings.colors[ct]) : this.settings.colors[ct];
        });
        if (this.state.view === "list") this.listView.refresh();
        else if (this.state.view === "matrix") this.renderTables();
        if (this.state.view === "graph") {
            this.searchInput.focus();
            this.searchNow();
        }
    }

    /** Пошук одразу, без паузи (порожнє поле, T / V / P, клік у поле); відкладений скасовується. */
    private searchNow(): void {
        this.searchDelay.cancel();
        this.updateSearch();
    }

    private updateSearch(): void {
        while (this.searchList.firstChild) this.searchList.removeChild(this.searchList.firstChild);
        this.activeHit = -1;
        if (!this.graph) { this.hideSearch(); return; }
        const typed = this.isTypedQuery();
        // Без введеного тексту список показуємо лише як перегляд за обраним типом.
        if (!typed && this.allTypes() && !this.state.schemas.length) { this.hideSearch(); return; }
        const query = typed ? this.searchInput.value : "";
        const types = this.allTypes() ? null : this.typeFilter;
        const res = searchNodes(this.graph, query, types, 25, this.schemaSet());

        const header = typed
            ? UI_TEXT.found(res.total, res.hits.length)
            : UI_TEXT.browse(Array.from(this.typeFilter).map(t => UI_TEXT.typePlural[t]).join(", "), res.total, res.hits.length);
        this.searchList.appendChild(el("div", "dl-search-head", res.total ? header : UI_TEXT.notFound));

        res.hits.forEach(n => {
            const item = el("div", "dl-search-item");
            const badge = el("span", "dl-type-badge", n.type === "U" ? "?" : n.type);
            badge.style.background = this.settings.colors[n.type];
            badge.style.color = readableOn(this.settings.colors[n.type]);
            const name = el("span", "dl-search-name", n.id);
            name.title = n.id;
            const deg = el("span", "dl-search-deg", `↑${n.parents.size} ↓${n.children.size}`);
            item.append(badge, name);
            if (n.deleted) {
                item.classList.add("dl-search-deleted");
                item.appendChild(el("span", "dl-del-pill", UI_TEXT.tipDeleted));
            }
            item.append(deg);
            if (n.id === this.state.focus) item.classList.add("dl-current");
            item.addEventListener("mousedown", e => e.preventDefault());
            item.addEventListener("click", () => {
                this.searchDelay.cancel();
                this.hideSearch();
                this.changeFocus(n.id);
                this.syncSearchInput(true);
                this.searchInput.blur();
            });
            this.searchList.appendChild(item);
        });
        this.searchList.style.display = "block";
    }

    private hideSearch(): void {
        this.searchList.style.display = "none";
    }

    // ---------- pan / zoom ----------

    /**
     * Масштаб і переміщення.
     * Під час жесту (коліщатко, перетягування) граф малюється спрощено: без текстів, підписів,
     * пунктирів і стрілок — це найдорожче в SVG, тож навіть великий граф рухається плавно.
     * Не частіше одного разу на кадр. Через COMMIT_DELAY мс після останньої події повертається
     * повний вигляд. Під час жесту підсвітка й підказки вимкнені.
     */
    private bindPanZoom(): void {
        let dragging = false;
        let moved = false;
        let sx = 0, sy = 0, stx = 0, sty = 0;
        this.svgEl.addEventListener("pointerdown", e => {
            if ((e.target as Element).closest(".dl-node, .dl-pill, .dl-beyond")) return;
            dragging = true;
            moved = false;
            this.hideTip();
            sx = e.clientX; sy = e.clientY; stx = this.tx; sty = this.ty;
            this.svgEl.setPointerCapture(e.pointerId);
        });
        this.svgEl.addEventListener("pointermove", e => {
            if (!dragging) return;
            const dx = e.clientX - sx, dy = e.clientY - sy;
            if (!moved && Math.abs(dx) + Math.abs(dy) <= 3) return;
            moved = true;
            this.tx = stx + dx;
            this.ty = sty + dy;
            this.scheduleLive();
        });
        this.svgEl.addEventListener("pointerup", e => {
            if (!dragging) return;
            dragging = false;
            this.svgEl.releasePointerCapture(e.pointerId);
            if (moved) {
                this.commitTransform();
            } else {
                // Порожнє місце скасовує клік, що чекав, і знімає вибір.
                this.clicks.cancel();
                if (this.selected.size) {
                    this.selected.clear();
                    this.cb.onSelect([]);
                    this.applySelectionStyles();
                }
            }
        });
        this.svgEl.addEventListener("wheel", e => {
            e.preventDefault();
            this.hideTip();
            // Нормалізуємо крок: рядки й сторінки → пікселі; обмежуємо, щоб один ривок не «стрибав».
            const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? (this.canvasEl.clientHeight || 600) : 1;
            const px = Math.max(-300, Math.min(300, e.deltaY * unit));
            const rect = this.canvasEl.getBoundingClientRect();
            this.zoomAt(e.clientX - rect.left, e.clientY - rect.top, Math.exp(-px * this.settings.zoomSpeed));
            this.scheduleLive();
            this.commitLater();
        }, { passive: false });
    }

    /** Масштабує на factor навколо точки (x, y) у координатах полотна. */
    private zoomAt(x: number, y: number, factor: number): void {
        const nk = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, this.k * factor));
        this.tx = x - (x - this.tx) * (nk / this.k);
        this.ty = y - (y - this.ty) * (nk / this.k);
        this.k = nk;
    }

    /** Кнопки − / + : крок у 1,25 раза навколо центру полотна. */
    private zoomButton(factor: number): void {
        this.zoomAt(this.canvasEl.clientWidth / 2, this.canvasEl.clientHeight / 2, factor);
        this.commitTransform();
    }

    /** Застосовує масштаб не частіше одного разу на кадр, у спрощеному вигляді. */
    private scheduleLive(): void {
        if (this.liveFrame) return;
        this.liveFrame = requestAnimationFrame(() => {
            this.liveFrame = 0;
            if (!this.svgEl.classList.contains("dl-moving")) {
                this.highlight(null);
                this.svgEl.classList.add("dl-moving");
            }
            this.viewport.setAttribute("transform", `translate(${this.tx},${this.ty}) scale(${this.k})`);
            this.updateZoomLabel();
        });
    }

    private commitLater(): void {
        if (this.commitTimer) window.clearTimeout(this.commitTimer);
        this.commitTimer = window.setTimeout(() => this.commitTransform(), COMMIT_DELAY);
    }

    /** Переносить трансформацію в сам граф (одне перемальовування) і прибирає CSS-трансформацію. */
    private commitTransform(): void {
        if (this.commitTimer) { window.clearTimeout(this.commitTimer); this.commitTimer = 0; }
        if (this.liveFrame) { cancelAnimationFrame(this.liveFrame); this.liveFrame = 0; }
        this.applyTransform();
    }

    private fit(): void {
        if (!this.layout) return;
        const w = this.canvasEl.clientWidth || this.width;
        const h = this.canvasEl.clientHeight || Math.max(0, this.height - 44);
        const pad = 24;
        const lw = this.layout.width + 40;
        const lh = this.layout.height;
        this.k = Math.max(ZOOM_MIN, Math.min(1, (w - pad * 2) / lw, (h - pad * 2) / lh));
        this.tx = (w - this.layout.width * this.k) / 2;
        this.ty = Math.max(pad, (h - lh * this.k) / 2);
        this.applyTransform();
    }

    private applyTransform(): void {
        this.viewport.setAttribute("transform", `translate(${this.tx},${this.ty}) scale(${this.k})`);
        // Рівень деталізації: за дрібного масштабу тексти нечитабельні, а малювати їх дорого.
        this.svgEl.classList.toggle("dl-lod", this.k < LOD_ZOOM);
        this.svgEl.classList.remove("dl-moving");
        this.updateZoomLabel();
    }

    private updateZoomLabel(): void {
        if (this.zoomLabel) this.zoomLabel.textContent = Math.round(this.k * 100) + "%";
    }

    // ---------- малювання ----------

    /** Колірна група ребра: будь-яка зміна таблиці (insert/update/delete/truncate) — «модифікація». */
    private edgeKey(e: GraphEdge): ColorKey {
        return e.kind === "write" ? "modify" : e.kind;
    }

    private keyColor(key: ColorKey): string {
        return this.settings.colors[key];
    }

    private markerId(key: string): string {
        return `dl-arrow-${key}-${this.uid}`;
    }

    private drawDefs(): void {
        const defs = svg("defs");
        (["modify", "read", "dep", "call"] as ColorKey[]).forEach(key => {
            const m = svg("marker", {
                id: this.markerId(key), viewBox: "0 0 10 10", refX: 9, refY: 5,
                markerWidth: 7, markerHeight: 7, orient: "auto-start-reverse",
            });
            m.appendChild(svg("path", { d: "M0,0 L10,5 L0,10 z", fill: this.keyColor(key) }));
            defs.appendChild(m);
        });
        this.svgEl.insertBefore(defs, this.viewport);
    }

    private drawHeaders(): void {
        const g = svg("g", { class: "dl-headers" });
        this.layout.headers.forEach(h => {
            const label = h.level === 0 ? UI_TEXT.focus : (h.level > 0 ? "+" : "−") + Math.abs(h.level);
            const t = svg("text", {
                x: h.x, y: 14, "text-anchor": "middle",
                "font-size": this.settings.fontSize, fill: this.pal.text2,
            });
            t.textContent = h.level === 0 ? label : `${label}  (${h.count})`;
            g.appendChild(t);
        });
        this.viewport.appendChild(g);
    }

    private drawEdges(): void {
        const L = this.layout;
        const g = svg("g", { class: "dl-edges" });
        const labels = svg("g", { class: "dl-elabels" });
        // Геометрію ребер рахує layout: порти на сторонах вузлів і віртуальні точки довгих ребер.
        for (const r of L.routes) {
            const e = this.graph.edges.get(r.key);
            if (!e) continue;
            this.drawEdgePath(g, labels, e, routePath(r), r.label);
        }
        this.viewport.appendChild(g);
        this.viewport.appendChild(labels);
    }

    private drawEdgePath(g: SVGGElement, labels: SVGGElement, e: GraphEdge, d: string, mid: [number, number]): void {
        const key = this.edgeKey(e);
        const p = svg("path", {
            d, fill: "none", stroke: this.keyColor(key),
            "stroke-width": e.kind === "write" ? 2.2 : e.kind === "call" ? 1.8 : 1.2,
            "marker-end": `url(#${this.markerId(key)})`,
            class: e.deleted ? "dl-edge dl-edge-deleted" : "dl-edge",
            "data-s": e.source, "data-t": e.target,
        });
        if (e.deleted) p.setAttribute("stroke-dasharray", "2 4");
        else if (e.kind === "read") p.setAttribute("stroke-dasharray", "5 4");
        g.appendChild(p);
        // Широка невидима лінія над ребром, щоб на тонке ребро було легко навести курсор.
        // Ширина зони наведення стала на екрані (non-scaling-stroke), тож і на зменшеному графі
        // в ребро легко влучити: ±HIT_HALF px від лінії за будь-якого масштабу.
        const hit = svg("path", {
            d, fill: "none", stroke: "transparent", "stroke-width": HIT_HALF * 2,
            "vector-effect": "non-scaling-stroke", class: "dl-edge-hit", "data-k": e.source + "\u0001" + e.target,
        });
        g.appendChild(hit);
        this.edgePaths.set(e.source + "\u0001" + e.target, p);
        this.bindTip(hit, (x, y) => this.edgesTipAt(x, y, e),
            () => p.classList.add("dl-edge-hover"),
            () => { p.classList.remove("dl-edge-hover"); this.clearEdgeHover(); });
        // Підпис операцій — лише для ребер модифікації (читання і так видно з пунктиру).
        if (this.settings.showOpLabels && (e.ops & WRITE_OPS)) {
            const lg = this.opLabel(e.ops & ~OP.C, key, mid[0], mid[1], e.source, e.target);
            this.edgeLabels.set(e.source + "\u0001" + e.target, lg);
            this.bindTip(lg, () => this.edgeTip(e), () => p.classList.add("dl-edge-hover"), () => p.classList.remove("dl-edge-hover"));
            labels.appendChild(lg);
        }
    }

    private opLabel(ops: number, key: string, x: number, y: number, src: string, tgt: string): SVGGElement {
        const parts = opsLabel(ops).split("·");
        const text = parts.join("·");
        const w = text.length * 6.4 + 10;
        const lg = svg("g", { class: "dl-elabel", transform: `translate(${x},${y})`, "data-s": src, "data-t": tgt });
        lg.appendChild(svg("rect", {
            x: -w / 2, y: -8, width: w, height: 16, rx: 8, fill: this.pal.chipBg,
            stroke: this.keyColor(key as ColorKey),
        }));
        const t = svg("text", { "text-anchor": "middle", y: 4, "font-size": 10, "font-weight": 600, fill: this.pal.text2 });
        parts.forEach((part, i) => {
            if (i > 0) {
                const dot = svg("tspan");
                dot.textContent = "·";
                t.appendChild(dot);
            }
            const ts = svg("tspan");
            ts.textContent = part;
            ts.setAttribute("fill", this.keyColor(letterColorKey(part)));
            t.appendChild(ts);
        });
        lg.appendChild(t);
        return lg;
    }

    // ---------- підказка ----------

    /** Підключає підказку до елемента: з невеликою затримкою, слідує за курсором. */
    private bindTip(target: Element, build: (x: number, y: number) => HTMLElement, onEnter?: () => void, onLeave?: () => void): void {
        // Остання позиція курсора: підказка будується там, де курсор зупинився, а не де увійшов.
        let x = 0, y = 0;
        target.addEventListener("mouseenter", (ev: MouseEvent) => {
            if (onEnter) onEnter();
            this.clearTipTimer();
            x = ev.clientX; y = ev.clientY;
            this.tipTimer = window.setTimeout(() => {
                this.tipTimer = null;
                while (this.tip.firstChild) this.tip.removeChild(this.tip.firstChild);
                const content = build(x, y);
                this.tip.classList.toggle("dl-tip-w", content.classList.contains("dl-tip-wide"));
                this.tip.appendChild(content);
                this.tip.style.display = "block";
                this.placeTip(x, y);
            }, 120);
        });
        target.addEventListener("mousemove", (ev: MouseEvent) => {
            x = ev.clientX; y = ev.clientY;
            if (this.tip.style.display === "block") this.placeTip(x, y);
        });
        target.addEventListener("mouseleave", () => {
            if (onLeave) onLeave();
            this.hideTip();
        });
    }

    private placeTip(clientX: number, clientY: number): void {
        const r = this.root.getBoundingClientRect();
        const w = this.tip.offsetWidth, h = this.tip.offsetHeight;
        const gap = 14;
        let x = clientX - r.left + gap;
        let y = clientY - r.top + gap;
        if (x + w > r.width - 4) x = clientX - r.left - w - gap;
        if (y + h > r.height - 4) y = clientY - r.top - h - gap;
        this.tip.style.left = Math.max(4, x) + "px";
        this.tip.style.top = Math.max(4, y) + "px";
    }

    private clearTipTimer(): void {
        if (this.tipTimer !== null) {
            window.clearTimeout(this.tipTimer);
            this.tipTimer = null;
        }
    }

    private hideTip(): void {
        this.clearTipTimer();
        if (this.tip) this.tip.style.display = "none";
    }

    private badge(t: ObjType, cls = "dl-type-badge"): HTMLSpanElement {
        const b = el("span", cls, t === "U" ? "?" : t);
        b.style.background = this.settings.colors[t];
        b.style.color = readableOn(this.settings.colors[t]);
        return b;
    }

    /** Рядок «прямі 5 · 3 T · 1 V · 1 P». */
    private countRow(label: string, c: TypeCounts, extra?: string): HTMLDivElement {
        const row = el("div", "dl-tip-row");
        row.append(el("span", "dl-tip-rowlabel", label), el("span", "dl-tip-total", String(c.total)));
        const chips = el("span", "dl-tip-chips");
        if (!c.total) {
            chips.appendChild(el("span", "dl-tip-muted", UI_TEXT.tipNone));
        } else {
            (["T", "V", "P", "U"] as ObjType[]).forEach(t => {
                if (!c[t]) return;
                const chip = el("span", "dl-tip-chip");
                chip.title = UI_TEXT.typePlural[t];
                chip.append(this.badge(t, "dl-type-badge dl-badge-sm"), el("span", undefined, String(c[t])));
                chips.appendChild(chip);
            });
        }
        row.appendChild(chips);
        if (extra) row.appendChild(el("span", "dl-tip-muted dl-tip-extra", extra));
        return row;
    }

    private countSection(title: string, arrow: string, direct: TypeCounts, all: TypeCounts, depth: number): HTMLDivElement {
        const sec = el("div", "dl-tip-sec");
        sec.appendChild(el("div", "dl-tip-sectitle", `${arrow} ${title}`));
        sec.appendChild(this.countRow(UI_TEXT.tipDirect, direct));
        if (all.total !== direct.total || depth > 1) {
            sec.appendChild(this.countRow(UI_TEXT.tipAll, all, depth ? UI_TEXT.tipLevels(depth) : undefined));
        }
        return sec;
    }

    private nodeTip(n: GraphNode): HTMLElement {
        const box = el("div");
        const head = el("div", "dl-tip-head");
        const titles = el("div", "dl-tip-titles");
        titles.append(el("div", "dl-tip-name", n.name), el("div", "dl-tip-muted",
            UI_TEXT.typeName[n.type] + (n.schema ? ` · ${n.schema}` : "")));
        head.append(this.badge(n.type, "dl-type-badge dl-badge-lg"), titles);
        if (n.id === this.state.focus) head.appendChild(el("span", "dl-tip-pill", UI_TEXT.tipFocus));
        if (n.deleted) head.appendChild(el("span", "dl-tip-pill dl-tip-pill-del", UI_TEXT.tipDeleted));
        const sideHost = this.lin && this.lin.side.get(n.id);
        if (sideHost) head.appendChild(el("span", "dl-tip-pill dl-tip-pill-side", UI_TEXT.sidePill));
        box.appendChild(head);
        if (sideHost) box.appendChild(el("div", "dl-tip-note", UI_TEXT.tipSideNode(sideHost)));

        let st = this.statsCache.get(n.id);
        if (!st) {
            st = nodeStats(this.graph, n.id);
            this.statsCache.set(n.id, st);
        }
        if (n.sizeMb !== undefined) {
            const sec = el("div", "dl-tip-sec");
            const row = el("div", "dl-tip-row");
            row.append(el("span", "dl-tip-rowlabel", UI_TEXT.tipSize), el("span", "dl-tip-total", fmtSize(n.sizeMb)));
            if (n.sizeMb >= 1024) row.appendChild(el("span", "dl-tip-muted", `${fmtInt(n.sizeMb)} МБ`));
            sec.appendChild(row);
            box.appendChild(sec);
        }
        box.appendChild(this.countSection(UI_TEXT.tipUp, "↑", st.directUp, st.allUp, st.depthUp));
        box.appendChild(this.countSection(UI_TEXT.tipDown, "↓", st.directDown, st.allDown, st.depthDown));

        // Модифікації: хто змінює цю таблицю / що змінює ця процедура.
        const writers: [string, number, number | undefined][] = [];
        const written: [string, number, number | undefined][] = [];
        n.parents.forEach(p => {
            const e = this.graph.edges.get(edgeKey(p, n.id));
            if (e && e.kind === "write") writers.push([p, e.ops, e.modified]);
        });
        n.children.forEach(c => {
            const e = this.graph.edges.get(edgeKey(n.id, c));
            if (e && e.kind === "write") written.push([c, e.ops, e.modified]);
        });
        // Найсвіжіші модифікації — першими.
        const byDate = (a: [string, number, number | undefined], b: [string, number, number | undefined]): number =>
            (b[2] ?? -Infinity) - (a[2] ?? -Infinity) || a[0].localeCompare(b[0]);
        writers.sort(byDate);
        written.sort(byDate);
        const opsSection = (title: string, list: [string, number, number | undefined][]): void => {
            if (!list.length) return;
            const sec = el("div", "dl-tip-sec");
            sec.appendChild(el("div", "dl-tip-sectitle", title));
            list.slice(0, 5).forEach(([id, ops, mod]) => {
                const other = this.graph.nodes.get(id);
                const row = el("div", "dl-tip-item");
                const name = el("span", "dl-tip-itemname", other.id);
                row.append(this.badge(other.type, "dl-type-badge dl-badge-sm"), name);
                const lbl = opsLabel(ops & ~OP.C);
                if (lbl) {
                    const pill = el("span", "dl-tip-ops", lbl);
                    pill.style.borderColor = this.settings.colors.modify;
                    pill.style.color = this.settings.colors.modify;
                    row.appendChild(pill);
                }
                if (mod !== undefined) {
                    const d = el("span", "dl-tip-date", fmtDate(mod));
                    d.title = fmtAgo(mod);
                    row.appendChild(d);
                }
                sec.appendChild(row);
            });
            if (list.length > 5) sec.appendChild(el("div", "dl-tip-muted dl-tip-more", UI_TEXT.tipMore(list.length - 5)));
            box.appendChild(sec);
        };
        opsSection(UI_TEXT.tipModifiedBy, writers);
        opsSection(UI_TEXT.tipModifies, written);

        if (this.state.modificationsOnly) {
            box.appendChild(el("div", "dl-tip-note", this.state.modsWithSources ? UI_TEXT.tipModeSources : UI_TEXT.tipMode));
        }
        box.appendChild(el("div", "dl-tip-foot", UI_TEXT.tipHint));
        return box;
    }

    private clearEdgeHover(): void {
        this.hoverEdges.forEach(p => p.classList.remove("dl-edge-hover"));
        this.hoverEdges = [];
    }

    /**
     * Підказка для точки на ребрі. У спільних стовбурах і біля портів кілька ребер лежать
     * одне на одному — тоді підказка перелічує всі ребра під курсором і підсвічує їх.
     */
    private edgesTipAt(x: number, y: number, fallback: GraphEdge): HTMLElement {
        const keys: string[] = [];
        for (const elx of document.elementsFromPoint(x, y)) {
            const k = elx.getAttribute && elx.getAttribute("data-k");
            if (k && elx.classList.contains("dl-edge-hit") && keys.indexOf(k) < 0) keys.push(k);
        }
        const edges = keys.map(k => this.graph.edges.get(k)).filter(Boolean);
        if (edges.length <= 1) return this.edgeTip(edges[0] || fallback);
        this.clearEdgeHover();
        keys.forEach(k => {
            const p = this.edgePaths.get(k);
            if (p) { p.classList.add("dl-edge-hover"); this.hoverEdges.push(p); }
        });
        const box = el("div", "dl-tip-wide");
        box.appendChild(el("div", "dl-tip-sectitle", UI_TEXT.tipManyEdges(edges.length)));
        edges.slice(0, 6).forEach((e, i) => {
            const sec = el("div", i ? "dl-tip-sec dl-tip-compact" : "dl-tip-compact");
            const pair = el("div", "dl-tip-item");
            const src = this.graph.nodes.get(e.source), tgt = this.graph.nodes.get(e.target);
            pair.classList.add("dl-etip-pair");
            pair.append(this.badge(src.type, "dl-type-badge dl-badge-sm"), this.breakable(src.id, "dl-etip-id"),
                el("span", "dl-tip-muted", "→"), this.badge(tgt.type, "dl-type-badge dl-badge-sm"), this.breakable(tgt.id, "dl-etip-id"));
            const kind = el("span", "dl-tip-kind", UI_TEXT.kindName[e.kind] + (e.ops & WRITE_OPS ? " " + opsLabel(e.ops & ~OP.C) : "")
                + (e.deleted ? " · " + UI_TEXT.tipDeleted : ""));
            kind.style.borderColor = this.keyColor(this.edgeKey(e));
            kind.style.color = this.keyColor(this.edgeKey(e));
            sec.append(pair, kind);
            box.appendChild(sec);
        });
        if (edges.length > 6) box.appendChild(el("div", "dl-tip-muted dl-tip-more", UI_TEXT.tipMore(edges.length - 6)));
        return box;
    }

    /** Картка кінця зв'язку: повна назва (переноситься, не обрізається), тип, схема, розмір, рівень. */
    private edgeEnd(id: string, role: string): HTMLDivElement {
        const n = this.graph.nodes.get(id);
        const card = el("div", "dl-etip-end");
        const top = el("div", "dl-etip-endtop");
        top.appendChild(el("span", "dl-etip-role", role));
        const lv = this.lin ? this.lin.level.get(id) : undefined;
        if (lv !== undefined) top.appendChild(el("span", lv === 0 ? "dl-etip-level dl-etip-focus" : "dl-etip-level", UI_TEXT.eLevel(lv)));
        const name = el("div", "dl-etip-name");
        name.append(this.badge(n.type, "dl-type-badge dl-badge-sm"), this.breakable(n.id, "dl-etip-id"));
        const meta: string[] = [UI_TEXT.typeName[n.type]];
        if (n.schema) meta.push(n.schema);
        if (n.sizeMb !== undefined) meta.push(fmtSize(n.sizeMb));
        const sub = el("div", "dl-etip-meta", meta.join(" · "));
        if (n.deleted) sub.appendChild(el("span", "dl-del-pill", UI_TEXT.tipDeleted));
        card.append(top, name, sub);
        return card;
    }

    /** Назва з місцями переносу після «.» і «_», щоб довгі імена ламались по частинах, а не посеред слова. */
    private breakable(text: string, cls: string, tag: "span" | "strong" = "span"): HTMLElement {
        const e = el(tag, cls);
        text.split(/(?<=[._])/).forEach((part, i) => {
            if (i) e.appendChild(document.createElement("wbr"));
            e.appendChild(document.createTextNode(part));
        });
        return e;
    }

    /** Розшифровка LineageType: «TP — таблиця → процедура». */
    private lineageText(code: string): string {
        return code.split(",").map(c => {
            const a = UI_TEXT.eLetters[c[0]], b = UI_TEXT.eLetters[c[1]];
            return a && b ? `${c} — ${a} → ${b}` : c;
        }).join("; ");
    }

    private edgeTip(e: GraphEdge): HTMLElement {
        const box = el("div", "dl-tip-wide");
        const color = this.keyColor(this.edgeKey(e));
        const src = this.graph.nodes.get(e.source), tgt = this.graph.nodes.get(e.target);

        // Заголовок: тип зв'язку і речення простою мовою.
        const head = el("div", "dl-etip-head");
        const kind = el("span", "dl-tip-kind", UI_TEXT.kindName[e.kind]);
        kind.style.borderColor = color;
        kind.style.color = color;
        head.appendChild(kind);
        box.appendChild(head);
        const alsoRead = e.kind === "write" && !!(e.ops & OP.S);
        const parts = e.kind === "write" ? UI_TEXT.eSentence.write(src.name, tgt.name, alsoRead)
            : e.kind === "read" ? UI_TEXT.eSentence.read(src.name, tgt.name)
                : e.kind === "dep" ? UI_TEXT.eSentence.dep(src.name, tgt.name)
                    : UI_TEXT.eSentence.call(src.name, tgt.name, !!this.graph.callsReversed);
        const sentence = el("div", "dl-etip-sentence");
        sentence.append(this.breakable(parts[0], "", "strong"), document.createTextNode(parts[1]), this.breakable(parts[2], "", "strong"));
        box.appendChild(sentence);

        // Кінці зв'язку зі стрілкою кольору зв'язку.
        const arrow = el("div", "dl-etip-arrow");
        const line = el("span", "dl-etip-line");
        line.style.background = color;
        const head2 = el("span", "dl-etip-arrowhead", "▼");
        head2.style.color = color;
        arrow.append(line, head2);
        box.append(this.edgeEnd(e.source, UI_TEXT.eSource), arrow, this.edgeEnd(e.target, UI_TEXT.eTarget));

        // Операції — кожна окремим чипом з розшифровкою.
        const opsSec = el("div", "dl-tip-sec");
        opsSec.appendChild(el("div", "dl-tip-sectitle", UI_TEXT.eOps));
        const chips = el("div", "dl-etip-ops");
        const ops = e.ops;
        OP_ORDER.forEach(([bit, short]) => {
            if (!(ops & bit)) return;
            const c = el("span", "dl-etip-op");
            const col = bit === OP.S ? this.settings.colors.read : bit === OP.C ? this.settings.colors.call : this.settings.colors.modify;
            c.style.borderColor = col;
            const code = el("b", undefined, short);
            code.style.color = col;
            c.append(code, el("span", undefined, UI_TEXT.eOpWord[short]));
            chips.appendChild(c);
        });
        if (e.kind === "write" && !(ops & WRITE_OPS)) {
            const c = el("span", "dl-etip-op");
            c.style.borderColor = this.settings.colors.modify;
            const code = el("b", undefined, "M");
            code.style.color = this.settings.colors.modify;
            c.append(code, el("span", undefined, UI_TEXT.eOpsWriteNoFlags));
            chips.appendChild(c);
        }
        if (chips.childNodes.length) opsSec.appendChild(chips);
        else opsSec.appendChild(el("div", "dl-tip-muted", UI_TEXT.eOpsNone));
        box.appendChild(opsSec);

        // Дані: дата зміни, LineageType з розшифровкою, примітки про розворот і злиття.
        const data = el("div", "dl-tip-sec");
        if (e.modified !== undefined) {
            const m = el("div", "dl-tip-row");
            m.append(el("span", "dl-tip-rowlabel", UI_TEXT.tipModified), el("span", "dl-strong", fmtDate(e.modified)),
                el("span", "dl-tip-muted", fmtAgo(e.modified)));
            data.appendChild(m);
        }
        if (e.lineageType) {
            const lt = el("div", "dl-tip-row");
            lt.append(el("span", "dl-tip-rowlabel", "LineageType"), el("span", undefined, this.lineageText(e.lineageType)));
            data.appendChild(lt);
        }
        // Запис розвернуто, якщо зв'язок іде від процедури, а в даних був рядок «об'єкт → процедура».
        const flippedCode = e.kind === "write" && src.type === "P" && tgt.type !== "P"
            ? e.lineageType.split(",").find(c => c[1] === "P" && c[0] !== "P") : undefined;
        if (flippedCode) data.appendChild(el("div", "dl-tip-note", UI_TEXT.eFlipped(tgt.id, src.id, flippedCode)));
        if (alsoRead) data.appendChild(el("div", "dl-tip-note", UI_TEXT.eAlsoReads));
        if (e.kind === "call" && this.graph.callsReversed) data.appendChild(el("div", "dl-tip-note", UI_TEXT.eCallsReversed));
        if (e.deleted) data.appendChild(el("div", "dl-tip-deleted", UI_TEXT.tipDeletedEdge));
        if (data.childNodes.length) box.appendChild(data);
        box.appendChild(el("div", "dl-tip-foot", UI_TEXT.eFoot));
        return box;
    }

    /** Підказка бейджа бічних входів: пояснення і назви джерел (до 8). */
    private sideTip(id: string, count: number): HTMLElement {
        const box = el("div", "dl-tip-simple");
        box.appendChild(el("div", undefined, UI_TEXT.tipSide(count)));
        const n = this.graph.nodes.get(id);
        const names = n ? Array.from(n.parents).filter(p => !this.lin.level.has(p)).sort() : [];
        names.slice(0, 8).forEach(p => {
            const it = el("div", "dl-tip-item");
            it.append(this.badge(this.graph.nodes.get(p).type, "dl-type-badge dl-badge-sm"), el("span", "dl-tip-itemname", p));
            box.appendChild(it);
        });
        if (names.length > 8) box.appendChild(el("div", "dl-tip-muted", `… +${names.length - 8}`));
        return box;
    }

    private simpleTip(text: string): HTMLElement {
        return el("div", "dl-tip-simple", text);
    }

    private fitText(text: string, maxW: number, size: number, bold: boolean): string {
        const ctx = this.measureCtx;
        if (!ctx) return text.length * size * 0.55 > maxW ? text.slice(0, Math.floor(maxW / (size * 0.55)) - 1) + "…" : text;
        ctx.font = `${bold ? 600 : 400} ${size}px ${FONT}`;
        if (ctx.measureText(text).width <= maxW) return text;
        let lo = 0, hi = text.length;
        while (lo < hi) {
            const mid = (lo + hi + 1) >> 1;
            if (ctx.measureText(text.slice(0, mid) + "…").width <= maxW) lo = mid; else hi = mid - 1;
        }
        return text.slice(0, lo) + "…";
    }

    private drawNodes(): void {
        const s = this.settings;
        const c = s.colors;
        const W = s.nodeWidth, H = s.nodeHeight;
        const g = svg("g", { class: "dl-nodes" });
        const badgeW = 22;
        const schemasSelected = new Set(this.state.schemas);

        this.layout.nodes.forEach(p => {
            const n = this.graph.nodes.get(p.id);
            const isFocus = p.level === 0;
            const color = c[n.type];
            const rx = n.type === "V" ? 10 : 3;
            const ng = svg("g", { class: "dl-node", transform: `translate(${p.x},${p.y})`, "data-id": n.id });
            this.nodeEls.set(n.id, ng);
            if (n.deleted) ng.classList.add("dl-deleted");
            if (schemasSelected.size && p.level !== 0 && !schemasSelected.has(n.schema)) ng.classList.add("dl-out"); // фокус не приглушується

            ng.appendChild(svg("rect", { width: W, height: H, rx, fill: this.pal.nodeBg }));
            ng.appendChild(svg("rect", { width: W, height: H, rx, fill: color, "fill-opacity": isFocus ? this.pal.focusTint : this.pal.nodeTint }));
            ng.appendChild(svg("rect", {
                class: "dl-node-border", width: W, height: H, rx, fill: "none",
                stroke: isFocus ? c.focus : color, "stroke-width": isFocus ? 2.5 : 1,
            }));
            // бейдж типу
            ng.appendChild(svg("rect", { x: 4, y: (H - 18) / 2, width: badgeW - 4, height: 18, rx: 3, fill: color }));
            const bt = svg("text", {
                class: "dl-type-letter",
                x: 4 + (badgeW - 4) / 2, y: H / 2 + 4, "text-anchor": "middle",
                "font-size": 11, "font-weight": 600, fill: readableOn(color),
            });
            bt.textContent = n.type === "U" ? "?" : n.type;
            ng.appendChild(bt);

            const textX = badgeW + 8;
            const textW = W - textX - 8;
            const sizeLabel = s.showSize && n.sizeMb !== undefined ? fmtSize(n.sizeMb) : "";
            const subLine = [s.showSchema ? n.schema : "", sizeLabel].filter(Boolean).join(" · ");
            const twoLines = !!subLine && H >= s.fontSize * 2 + 10;
            const nameT = svg("text", {
                x: textX, y: twoLines ? H / 2 - 2 : H / 2 + s.fontSize * 0.35,
                "font-size": s.fontSize, "font-weight": 600, fill: this.pal.text,
            });
            nameT.textContent = this.fitText(n.name, textW, s.fontSize, true);
            ng.appendChild(nameT);
            if (twoLines) {
                const schT = svg("text", {
                    x: textX, y: H / 2 + s.fontSize - 1, "font-size": s.fontSize - 2, fill: this.pal.text2,
                });
                schT.textContent = this.fitText(subLine, textW, s.fontSize - 2, false);
                ng.appendChild(schT);
            }

            ng.setAttribute("aria-label", `${n.id}, ${UI_TEXT.typeName[n.type]}`);

            ng.addEventListener("click", e => this.clicks.click(n.id, e.ctrlKey || e.metaKey));
            ng.addEventListener("dblclick", e => { e.stopPropagation(); this.clicks.dblclick(n.id); });
            this.bindTip(ng, () => this.nodeTip(n), () => this.highlight(n.id), () => this.highlight(null));
            g.appendChild(ng);

            // Бейджі біля об'єкта: ліворуч — джерела, праворуч — залежні. «+N» — розгорнути далі лише цей
            // об'єкт у цьому напрямку; «−» — згорнути. Вузол з циклу (і джерело, і залежний) може мати обидва.
            for (const dir of ["up", "down"] as LineageDir[]) {
                const up = dir === "up";
                const hidden = (up ? this.lin.hiddenUp : this.lin.hiddenDown).get(n.id) || 0;
                const expanded = !hidden && (up ? this.lin.expandedUp : this.lin.expandedDown).has(n.id);
                if (!hidden && !expanded) continue;
                // На жорсткій межі рівнів «+N» не розгортає, а пропонує зробити об'єкт фокусом.
                const lv = dirLevel(this.lin, n.id, dir);
                const atLimit = !!hidden && lv !== undefined && Math.abs(lv) >= MAX_DEPTH;
                const cross = p.level !== 0 && (p.level < 0) !== up;
                const cx = up ? p.x - 14 : p.x + W + 14;
                const bg = svg("g", {
                    class: "dl-beyond" + (expanded ? " dl-collapse" : "") + (atLimit ? " dl-limit" : ""),
                    transform: `translate(${cx},${p.y + H / 2})`,
                    "data-dir": dir,
                });
                const label = expanded ? "−" : `+${hidden}`;
                const bw = Math.max(22, label.length * 7 + 8);
                bg.appendChild(svg("rect", {
                    x: -bw / 2, y: -9, width: bw, height: 18, rx: 9,
                    fill: this.pal.chipBg, stroke: this.pal.chipStroke, "stroke-dasharray": expanded ? "" : "3 2",
                }));
                const bt2 = svg("text", { "text-anchor": "middle", y: 4, "font-size": expanded ? 13 : 11, fill: this.pal.text2 });
                bt2.textContent = label;
                bg.appendChild(bt2);
                this.bindTip(bg, () => this.simpleTip((expanded ? UI_TEXT.tipCollapseNode(up)
                    : atLimit ? UI_TEXT.tipAtLimit(hidden, MAX_DEPTH) : UI_TEXT.tipBeyond(hidden, up))
                    + (cross ? UI_TEXT.tipCycle(up) : "")));
                bg.addEventListener("click", e => {
                    e.stopPropagation();
                    if (atLimit) { this.changeFocus(n.id); return; }
                    this.toggleExpanded(up ? "up" : "down", n.id, !expanded);
                    this.render(false);
                });
                g.appendChild(bg);
            }

            // Бічні входи об'єкта праворуч: «+N» ліворуч від вузла, суцільна рамка (на відміну від пунктирного «ще далі»).
            const sideHidden = this.lin.hiddenSide.get(n.id) || 0;
            const sideOpen = !sideHidden && this.lin.expandedSide.has(n.id);
            if (sideHidden || sideOpen) {
                const sg = svg("g", {
                    class: "dl-beyond dl-side" + (sideOpen ? " dl-collapse" : ""),
                    // Угорі ліворуч, а не посередині: посередині лівого боку входять ребра ланцюжка.
                    transform: `translate(${p.x - 14},${p.y + 9})`,
                    "data-dir": "side",
                });
                const label = sideOpen ? "−" : `+${sideHidden}`;
                const bw = Math.max(22, label.length * 7 + 8);
                sg.appendChild(svg("rect", {
                    x: -bw / 2, y: -9, width: bw, height: 18, rx: 4,
                    fill: this.pal.chipBg, stroke: this.pal.chipStroke,
                }));
                const st = svg("text", { "text-anchor": "middle", y: 4, "font-size": sideOpen ? 13 : 11, fill: this.pal.text2 });
                st.textContent = label;
                sg.appendChild(st);
                this.bindTip(sg, () => sideOpen ? this.simpleTip(UI_TEXT.tipSideCollapse) : this.sideTip(n.id, sideHidden));
                sg.addEventListener("click", e => {
                    e.stopPropagation();
                    this.toggleExpanded("side", n.id, !sideOpen);
                    this.render(false);
                });
                g.appendChild(sg);
            }
        });
        this.viewport.appendChild(g);
        this.applySelectionStyles();
    }

    private drawPills(): void {
        const g = svg("g", { class: "dl-pills" });
        this.layout.pills.forEach(p => {
            const label = p.expanded
                ? (p.hidden > 0 ? UI_TEXT.collapseOver(p.hidden) : UI_TEXT.collapse)
                : UI_TEXT.more(p.hidden);
            const w = Math.max(70, label.length * 7 + 20);
            const pg = svg("g", { class: "dl-pill", transform: `translate(${p.x},${p.y})` });
            pg.appendChild(svg("rect", {
                x: -w / 2, y: -12, width: w, height: 24, rx: 12,
                fill: this.pal.chipBg, stroke: this.pal.chipStroke, "stroke-dasharray": "3 2",
            }));
            const t = svg("text", { "text-anchor": "middle", y: 4, "font-size": 12, fill: this.pal.text2 });
            t.textContent = label;
            pg.appendChild(t);
            this.bindTip(pg, () => this.simpleTip(p.expanded ? UI_TEXT.tipPillCollapse : UI_TEXT.tipPillMore));
            pg.addEventListener("click", () => {
                if (this.expandedLevels.has(p.level)) this.expandedLevels.delete(p.level);
                else this.expandedLevels.add(p.level);
                this.render(false);
            });
            g.appendChild(pg);
        });
        this.viewport.appendChild(g);
    }

    private drawLegend(): void {
        const lg = this.legend;
        while (lg.firstChild) lg.removeChild(lg.firstChild);
        const s = this.settings;
        lg.style.display = s.showLegend && this.layout ? "flex" : "none";
        if (!s.showLegend) return;
        (["T", "V", "P"] as ObjType[]).forEach(t => {
            const item = el("span", "dl-legend-item");
            const b = el("span", "dl-type-badge", t);
            b.style.background = s.colors[t];
            b.style.color = readableOn(s.colors[t]);
            item.append(b, el("span", undefined, UI_TEXT.typeName[t]));
            lg.appendChild(item);
        });
        const line = (color: string, width: number, dash: string, label: string): void => {
            const item = el("span", "dl-legend-item");
            const sv = svg("svg", { width: 26, height: 10 });
            const ln = svg("line", { x1: 1, y1: 5, x2: 25, y2: 5, stroke: color, "stroke-width": width });
            if (dash) ln.setAttribute("stroke-dasharray", dash);
            sv.appendChild(ln);
            item.append(sv as unknown as HTMLElement, el("span", undefined, label));
            lg.appendChild(item);
        };
        // У легенді — лише ті кольори, що справді є серед ребер.
        if (!this.legendKeys) {
            this.legendKeys = new Set<string>();
            this.graph.edges.forEach(e => this.legendKeys.add(this.edgeKey(e)));
        }
        const keys = this.legendKeys;
        if (keys.has("modify")) line(s.colors.modify, 2.2, "", UI_TEXT.legend.modify);
        if (keys.has("read")) line(s.colors.read, 1.2, "5 4", UI_TEXT.legend.read);
        if (keys.has("dep")) line(s.colors.dep, 1.2, "", UI_TEXT.legend.dep);
        if (keys.has("call")) line(s.colors.call, 1.8, "", UI_TEXT.legend.call);
        let anyDeleted = false;
        if (this.state.showDeleted && this.layout) this.layout.nodes.forEach((_, id) => { if (this.graph.nodes.get(id).deleted) anyDeleted = true; });
        if (this.state.showDeleted && !anyDeleted) this.graph.edges.forEach(e => { if (e.deleted) anyDeleted = true; });
        if (anyDeleted) {
            const item = el("span", "dl-legend-item");
            item.append(el("span", "dl-legend-del"), el("span", undefined, UI_TEXT.legendDeleted));
            lg.appendChild(item);
        }
        if (this.state.schemas.length) {
            const item = el("span", "dl-legend-item");
            const sw = el("span", "dl-legend-out");
            item.append(sw, el("span", undefined, UI_TEXT.legendOut));
            lg.appendChild(item);
        }
        if (this.graph.hasOps) {
            const item = el("span", "dl-legend-item dl-legend-ops");
            item.textContent = "S select · I insert · U update · D delete · TR truncate";
            lg.appendChild(item);
        }
    }

    private applySelectionStyles(): void {
        const has = this.selected.size > 0;
        this.viewport.querySelectorAll<SVGGElement>(".dl-node").forEach(ng => {
            const id = ng.getAttribute("data-id");
            ng.classList.toggle("dl-selected", this.selected.has(id));
            ng.classList.toggle("dl-unselected", has && !this.selected.has(id));
        });
        // Список і матриця оновлюють виділення після застосування кліку, а не в обробнику click.
        if (this.state.view === "list") this.listView.updateSelection();
        else if (this.state.view === "matrix") this.matrixView.updateSelection();
    }

    /** Підсвічує всі видимі ланцюжки, що проходять через вузол. */
    /**
     * Підсвітка ланцюжків через вузол. Приглушення — одним класом на контейнері (dl-hl), а
     * класом dl-lit позначаються лише підсвічені елементи. Так не доводиться змінювати тисячі
     * елементів на великому графі (раніше це займало до секунди й більше).
     */
    private highlight(id: string | null): void {
        this.litEls.forEach(e => e.classList.remove("dl-lit"));
        this.litEls = [];
        if (!id || !this.layout) {
            this.viewport.classList.remove("dl-hl");
            return;
        }
        const L = this.layout;
        const lv = (x: string): number => L.nodes.get(x).level;
        /**
         * Обхід за напрямком малюнка: прямі сусіди підсвічуються завжди, але далі ланцюжок
         * вгору йде лише вліво (або в межах колонки), вниз — лише вправо. Інакше в циклі
         * (процедура модифікує таблицю, з якої сама ж наповнюється) підсвітиться весь граф.
         */
        const walk = (dir: "parents" | "children"): Set<string> => {
            const forward = (from: string, to: string): boolean =>
                dir === "parents" ? lv(to) <= lv(from) : lv(to) >= lv(from);
            const res = new Set<string>([id]);
            const stack: string[] = [];
            this.graph.nodes.get(id)[dir].forEach(m => {
                if (!L.nodes.has(m)) return;
                res.add(m);
                if (forward(id, m)) stack.push(m);
            });
            while (stack.length) {
                const cur = stack.pop();
                this.graph.nodes.get(cur)[dir].forEach(m => {
                    if (!L.nodes.has(m) || res.has(m) || !forward(cur, m)) return;
                    res.add(m);
                    stack.push(m);
                });
            }
            return res;
        };
        const ancestors = walk("parents");
        const descendants = walk("children");
        const lit = (e: Element | undefined): void => {
            if (e) { e.classList.add("dl-lit"); this.litEls.push(e); }
        };
        new Set([...ancestors, ...descendants]).forEach(n => lit(this.nodeEls.get(n)));
        const litEdges = (set: Set<string>): void => set.forEach(u => {
            this.graph.nodes.get(u).children.forEach(v => {
                if (!set.has(v)) return;
                const k = u + "\u0001" + v;
                lit(this.edgePaths.get(k));
                lit(this.edgeLabels.get(k));
            });
        });
        litEdges(ancestors);
        litEdges(descendants);
        this.viewport.classList.add("dl-hl");
    }
}
