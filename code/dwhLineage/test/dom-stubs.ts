/**
 * Заглушки для того, чого jsdom не вміє. Підключаються лише в jsdom-тестах (import "./dom-stubs").
 * Усе в одному місці, щоб було видно, які браузерні можливості тести підміняють:
 * - вимірювання тексту (canvas measureText, SVG getBBox / getComputedTextLength) — ширина ≈ 6.5 px на символ;
 * - розміри елементів (clientWidth / clientHeight / offsetWidth / offsetHeight) — jsdom завжди дає 0;
 * - setPointerCapture / releasePointerCapture, elementsFromPoint, scrollIntoView;
 * - requestAnimationFrame — синхронно через setTimeout(0).
 * Розкладку й геометрію ці тести не перевіряють: для цього є layout.test.ts і сторінка demo/host.
 */

const CHAR_W = 6.5;

const g = globalThis as any;

if (typeof window !== "undefined") {
    // Вимірювання тексту через canvas.
    (HTMLCanvasElement.prototype as any).getContext = function () {
        return { font: "", measureText: (t: string) => ({ width: String(t).length * CHAR_W }) };
    };
    const svgProto = (window as any).SVGElement.prototype;
    if (!svgProto.getBBox) {
        svgProto.getBBox = function () {
            return { x: 0, y: 0, width: (this.textContent || "").length * CHAR_W, height: 14 };
        };
    }
    if (!svgProto.getComputedTextLength) svgProto.getComputedTextLength = function () { return (this.textContent || "").length * CHAR_W; };

    const elProto = Element.prototype as any;
    elProto.setPointerCapture = elProto.setPointerCapture || function () { /* немає в jsdom */ };
    elProto.releasePointerCapture = elProto.releasePointerCapture || function () { /* немає в jsdom */ };
    elProto.hasPointerCapture = elProto.hasPointerCapture || function () { return false; };
    elProto.scrollIntoView = elProto.scrollIntoView || function () { /* немає в jsdom */ };
    if (!(document as any).elementsFromPoint) (document as any).elementsFromPoint = () => [];

    // Розміри: беремо з inline-стилю width/height, якщо є, інакше 0 (як у jsdom).
    const sizeFrom = (el: HTMLElement, prop: "width" | "height"): number => {
        const v = parseFloat(el.style && el.style[prop]);
        return isFinite(v) ? v : 0;
    };
    for (const [name, prop] of [["clientWidth", "width"], ["offsetWidth", "width"], ["clientHeight", "height"], ["offsetHeight", "height"]] as const) {
        Object.defineProperty(HTMLElement.prototype, name, { configurable: true, get() { return sizeFrom(this, prop); } });
    }

    if (!g.requestAnimationFrame) {
        g.requestAnimationFrame = (cb: (t: number) => void) => setTimeout(() => cb(Date.now()), 0);
        g.cancelAnimationFrame = (id: number) => clearTimeout(id);
    }
}

export {};
