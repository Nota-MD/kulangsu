import { isBreakableSpace, isCjkGrapheme } from "./rules.ts";
import {
  isKpAtom,
  isKpHidden,
  KP_SKIP_SELECTOR,
} from "./dom.ts";
import type { KpAlignment, KpUnit } from "./types.ts";

export interface MeasuredParagraph {
  readonly units: readonly KpUnit[];
  readonly contentWidth: number;
  readonly firstIndent: number;
  readonly alignment: KpAlignment;
  readonly signature: string;
  readonly text: string;
}

interface Grapheme {
  readonly text: string;
  readonly index: number;
}

let segmenter: Intl.Segmenter | null = null;
let measureContext: CanvasRenderingContext2D | null | undefined;
const widthCache = new Map<string, number>();

function graphemes(text: string): Grapheme[] {
  if (typeof Intl.Segmenter === "function") {
    segmenter ??= new Intl.Segmenter(undefined, { granularity: "grapheme" });
    return Array.from(segmenter.segment(text), (part) => ({
      text: part.segment,
      index: part.index,
    }));
  }
  const result: Grapheme[] = [];
  let index = 0;
  for (const character of Array.from(text)) {
    result.push({ text: character, index });
    index += character.length;
  }
  return result;
}

function context(): CanvasRenderingContext2D | null {
  if (measureContext !== undefined) return measureContext;
  if (typeof document === "undefined") {
    measureContext = null;
    return null;
  }
  measureContext = document.createElement("canvas").getContext("2d");
  return measureContext;
}

function styleKey(style: CSSStyleDeclaration): string {
  return [
    style.fontStyle,
    style.fontWeight,
    style.fontSize,
    style.fontFamily,
    style.letterSpacing,
    style.fontKerning,
    style.fontVariantLigatures,
  ].join("|");
}

function fontFor(style: CSSStyleDeclaration): string {
  return `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
}

export function measureKpText(
  text: string,
  font: string | undefined,
  letterSpacing: number | undefined,
): number | null {
  if (!font) return null;
  const spacing = letterSpacing ?? 0;
  const key = `${font}|${spacing}|${text}`;
  const cached = widthCache.get(key);
  if (cached !== undefined) return cached;
  const canvas = context();
  if (!canvas) return null;
  canvas.font = font;
  const width = canvas.measureText(text).width +
    spacing * Array.from(text).length;
  widthCache.set(key, width);
  if (widthCache.size > 8192) {
    const first = widthCache.keys().next().value;
    if (first !== undefined) widthCache.delete(first);
  }
  return width;
}

function firstLineIndent(style: CSSStyleDeclaration, width: number): number {
  const raw = style.textIndent.trim();
  if (!raw || raw === "none") return 0;
  const value = Number.parseFloat(raw);
  if (!Number.isFinite(value)) return 0;
  const pixels = raw.endsWith("%") ? (width * value) / 100 : value;
  return Math.max(0, Math.min(pixels, width * 0.5));
}

export function measureParagraphElement(
  dom: HTMLElement,
  widthOverride?: number,
): MeasuredParagraph | null {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return null;
  }
  if (dom.querySelector(".ne-expanded")) return null;
  const style = getComputedStyle(dom);
  const align = style.textAlign;
  if (align !== "left" && align !== "start" && align !== "justify") return null;

  const rect = dom.getBoundingClientRect();
  const padding =
    (Number.parseFloat(style.paddingLeft) || 0) +
    (Number.parseFloat(style.paddingRight) || 0);
  const border =
    (Number.parseFloat(style.borderLeftWidth) || 0) +
    (Number.parseFloat(style.borderRightWidth) || 0);
  const measuredWidth = rect.width - padding - border;
  const contentWidth =
    widthOverride !== undefined && Number.isFinite(widthOverride)
      ? Math.max(0, widthOverride)
      : measuredWidth;
  if (!Number.isFinite(contentWidth) || contentWidth < 40) return null;

  const canvas = context();
  if (!canvas) return null;

  const units: KpUnit[] = [];
  let offset = 0;
  let visibleText = "";
  let valid = true;

  const walk = (parent: Node): void => {
    for (const child of Array.from(parent.childNodes)) {
      if (!valid) return;
      if (child.nodeType === Node.TEXT_NODE) {
        const node = child as Text;
        const content = node.data;
        if (!content) continue;
        const parentElement =
          node.parentElement instanceof HTMLElement ? node.parentElement : dom;
        const childStyle = getComputedStyle(parentElement);
        const font = fontFor(childStyle);
        canvas.font = font;
        const letterSpacing =
          Number.parseFloat(childStyle.letterSpacing) || 0;
        const fontSize = Number.parseFloat(childStyle.fontSize) || 16;
        const childKey = styleKey(childStyle);
        for (const grapheme of graphemes(content)) {
          const width = Math.max(
            0,
            canvas.measureText(grapheme.text).width + letterSpacing,
          );
          const from = offset + grapheme.index;
          units.push({
            text: grapheme.text,
            from,
            to: from + grapheme.text.length,
            width,
            fontSize,
            font,
            letterSpacing,
            cjk: isCjkGrapheme(grapheme.text),
            whiteSpace: isBreakableSpace(grapheme.text),
            styleKey: childKey,
          });
        }
        offset += content.length;
        visibleText += content;
        continue;
      }
      if (child.nodeType !== Node.ELEMENT_NODE) continue;
      const element = child as Element;
      if (element.matches(KP_SKIP_SELECTOR)) continue;
      if (element.tagName === "BR") {
        const brStyle = getComputedStyle(element);
        if (brStyle.display === "none" || brStyle.visibility === "hidden") {
          continue;
        }
        units.push({
          text: "",
          from: offset,
          to: offset,
          width: 0,
          fontSize: parseFloat(style.fontSize) || 16,
          cjk: false,
          whiteSpace: false,
          styleKey: "break",
          forcedBreak: true,
        });
        continue;
      }
      if (isKpAtom(element)) {
        if (isKpHidden(element)) continue;
        const atomRect = element.getBoundingClientRect();
        if (atomRect.width > 0.5) {
          const atomStyle = getComputedStyle(element);
          const marginLeft = Number.parseFloat(atomStyle.marginLeft) || 0;
          const marginRight = Number.parseFloat(atomStyle.marginRight) || 0;
          if (marginLeft > 0.2) {
            units.push({
              text: "", from: offset, to: offset, width: marginLeft,
              fontSize: parseFloat(atomStyle.fontSize) || 16,
              cjk: false, whiteSpace: false, styleKey: "atom",
              atomic: true,
            });
          }
          units.push({
            text: "",
            from: offset,
            to: offset,
            width: atomRect.width,
            fontSize: parseFloat(atomStyle.fontSize) ||
              parseFloat(style.fontSize) || 16,
            cjk: false,
            whiteSpace: false,
            styleKey: "atom",
            atomic: true,
            element: element as HTMLElement | SVGElement,
          });
          if (marginRight > 0.2) {
            units.push({
              text: "", from: offset, to: offset, width: marginRight,
              fontSize: parseFloat(atomStyle.fontSize) || 16,
              cjk: false, whiteSpace: false, styleKey: "atom",
              atomic: true,
            });
          }
        }
        continue;
      }
      if (isKpHidden(element)) continue;
      const elementStyle = getComputedStyle(element);
      const paddingLeft = (Number.parseFloat(elementStyle.paddingLeft) || 0) +
        (Number.parseFloat(elementStyle.borderLeftWidth) || 0) +
        (Number.parseFloat(elementStyle.marginLeft) || 0);
      const paddingRight = (Number.parseFloat(elementStyle.paddingRight) || 0) +
        (Number.parseFloat(elementStyle.borderRightWidth) || 0) +
        (Number.parseFloat(elementStyle.marginRight) || 0);
      if (paddingLeft > 0.2) {
        units.push({
          text: "", from: offset, to: offset, width: paddingLeft,
          fontSize: parseFloat(elementStyle.fontSize) || 16,
          cjk: false, whiteSpace: false, styleKey: "pad",
          atomic: true,
        });
      }
      walk(element);
      if (paddingRight > 0.2) {
        units.push({
          text: "", from: offset, to: offset, width: paddingRight,
          fontSize: parseFloat(elementStyle.fontSize) || 16,
          cjk: false, whiteSpace: false, styleKey: "pad",
          atomic: true,
        });
      }
      if (offset > 6000) {
        valid = false;
        return;
      }
    }
  };
  walk(dom);
  if (!valid) return null;
  if (!visibleText || visibleText.length > 6000) return null;
  if (/[\t\n\r]/u.test(visibleText)) return null;
  if (/^\s|\s$/u.test(visibleText)) return null;

  const firstIndent = firstLineIndent(style, contentWidth);
  const alignment: KpAlignment = align === "justify" ? "justify" : "ragged";
  const signature = [
    visibleText,
    contentWidth,
    firstIndent,
    alignment,
    styleKey(style),
    dom.className,
    dom.getAttribute("data-ne-quote") ?? "",
    dom.getAttribute("data-ne-indent") ?? "",
  ].join("|");
  return {
    units,
    contentWidth,
    firstIndent,
    alignment,
    signature,
    text: visibleText,
  };
}
