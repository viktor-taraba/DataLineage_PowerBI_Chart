"use strict";

/** Маленькі помічники DOM без innerHTML: тексти користувача ніколи не стають розміткою. */

export function h<K extends keyof HTMLElementTagNameMap>(
    tag: K, cls?: string, ...children: (Node | string | null | undefined | false)[]
): HTMLElementTagNameMap[K] {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    children.forEach(c => { if (c !== null && c !== undefined && c !== false) e.append(c); });
    return e;
}

const SVG_NS = "http://www.w3.org/2000/svg";

export function s(tag: string, attrs: Record<string, string | number> = {}, text?: string): SVGElement {
    const e = document.createElementNS(SVG_NS, tag);
    Object.keys(attrs).forEach(k => e.setAttribute(k, String(attrs[k])));
    if (text !== undefined) e.textContent = text;
    return e;
}

export function clear(e: Element): void {
    while (e.firstChild) e.removeChild(e.firstChild);
}

/** Розмітка текстів довідки: **жирний**, *курсив*, `код`, перенесення рядка. */
export function rich(text: string): DocumentFragment {
    const frag = document.createDocumentFragment();
    text.split("\n").forEach((line, li) => {
        if (li > 0) frag.appendChild(document.createElement("br"));
        line.split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*\s][^*]*\*)/).forEach(part => {
            if (!part) return;
            if (part.startsWith("**") && part.endsWith("**") && part.length > 4) frag.appendChild(h("strong", undefined, part.slice(2, -2)));
            else if (part.startsWith("`") && part.endsWith("`") && part.length > 2) frag.appendChild(h("code", undefined, part.slice(1, -1)));
            else if (part.startsWith("*") && part.endsWith("*") && part.length > 2) frag.appendChild(h("em", undefined, part.slice(1, -1)));
            else frag.appendChild(document.createTextNode(part));
        });
    });
    return frag;
}

/** Простий текст без розмітки — для пошуку по розділах. */
export function plain(text: string): string {
    return text.replace(/\*\*|`|\*/g, "");
}
