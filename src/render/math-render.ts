import { setShadowContent } from "../styles/page-style.ts";
import { mathjax } from "@mathjax/src/js/mathjax.js";
import { liteAdaptor } from "@mathjax/src/js/adaptors/liteAdaptor.js";
import { RegisterHTMLHandler } from "@mathjax/src/js/handlers/html.js";
import { TeX } from "@mathjax/src/js/input/tex.js";
import { SVG } from "@mathjax/src/js/output/svg.js";

import "@mathjax/src/js/input/tex/action/ActionConfiguration.js";
import "@mathjax/src/js/input/tex/ams/AmsConfiguration.js";
import "@mathjax/src/js/input/tex/amscd/AmsCdConfiguration.js";
import "@mathjax/src/js/input/tex/bbox/BboxConfiguration.js";
import "@mathjax/src/js/input/tex/boldsymbol/BoldsymbolConfiguration.js";
import "@mathjax/src/js/input/tex/braket/BraketConfiguration.js";
import "@mathjax/src/js/input/tex/bussproofs/BussproofsConfiguration.js";
import "@mathjax/src/js/input/tex/cancel/CancelConfiguration.js";
import "@mathjax/src/js/input/tex/cases/CasesConfiguration.js";
import "@mathjax/src/js/input/tex/centernot/CenternotConfiguration.js";
import "@mathjax/src/js/input/tex/color/ColorConfiguration.js";
import "@mathjax/src/js/input/tex/colortbl/ColortblConfiguration.js";
import "@mathjax/src/js/input/tex/configmacros/ConfigMacrosConfiguration.js";
import "@mathjax/src/js/input/tex/empheq/EmpheqConfiguration.js";
import "@mathjax/src/js/input/tex/enclose/EncloseConfiguration.js";
import "@mathjax/src/js/input/tex/extpfeil/ExtpfeilConfiguration.js";
import "@mathjax/src/js/input/tex/gensymb/GensymbConfiguration.js";
import "@mathjax/src/js/input/tex/mathtools/MathtoolsConfiguration.js";
import "@mathjax/src/js/input/tex/mhchem/MhchemConfiguration.js";
import "@mathjax/src/js/input/tex/newcommand/NewcommandConfiguration.js";
import "@mathjax/src/js/input/tex/noundefined/NoUndefinedConfiguration.js";
import "@mathjax/src/js/input/tex/physics/PhysicsConfiguration.js";
import "@mathjax/src/js/input/tex/setoptions/SetOptionsConfiguration.js";
import "@mathjax/src/js/input/tex/tagformat/TagFormatConfiguration.js";
import "@mathjax/src/js/input/tex/textcomp/TextcompConfiguration.js";
import "@mathjax/src/js/input/tex/textmacros/TextMacrosConfiguration.js";
import "@mathjax/src/js/input/tex/unicode/UnicodeConfiguration.js";
import "@mathjax/src/js/input/tex/units/UnitsConfiguration.js";
import "@mathjax/src/js/input/tex/upgreek/UpgreekConfiguration.js";
import "@mathjax/src/js/input/tex/verb/VerbConfiguration.js";

const packages = [
  "base", "action", "ams", "amscd", "bbox", "boldsymbol", "braket",
  "bussproofs", "cancel", "cases", "centernot", "color", "colortbl",
  "configmacros", "empheq", "enclose", "extpfeil", "gensymb", "mathtools",
  "mhchem", "newcommand", "noundefined", "physics", "setoptions",
  "tagformat", "textcomp", "textmacros", "unicode", "units", "upgreek",
  "verb",
];

const adaptor = liteAdaptor();
RegisterHTMLHandler(adaptor);

export type MathNumbering = "none" | "ams" | "all";
export type MathOutput = "svg" | "mathml";

let mathNumbering: MathNumbering = "none";
let mathLineBreaks = false;
let mathOutput: MathOutput = "svg";
const engines = new Map<MathNumbering, ReturnType<typeof mathjax.document>>();
const texInputs = new Map<MathNumbering, TeX<unknown, unknown, unknown>>();

function texFor(mode: MathNumbering): TeX<unknown, unknown, unknown> {
  const existing = texInputs.get(mode);
  if (existing) return existing;
  const input = new TeX<unknown, unknown, unknown>({ packages, tags: mode });
  texInputs.set(mode, input);
  return input;
}

function engineFor(mode: MathNumbering): ReturnType<typeof mathjax.document> {
  const existing = engines.get(mode);
  if (existing) return existing;
  const texInput = texFor(mode);
  const svgOutput = new SVG({ fontCache: "none" });
  const created = mathjax.document("", {
    InputJax: texInput as TeX<unknown, unknown, unknown>,
    OutputJax: svgOutput,
  });
  engines.set(mode, created);
  return created;
}

export function setMathOutput(output: MathOutput): void {
  if (mathOutput === output) return;
  mathOutput = output;
  cache.clear();
  refreshHosts();
}

export interface MathRenderResult {
  html: string;
  error: boolean;
}

const cache = new Map<string, MathRenderResult>();
const cacheLimit = 400;

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function needsDisplayLines(source: string): boolean {
  if (!mathLineBreaks) return false;
  if (!/(\\\\|\\newline)/.test(source)) return false;
  return !/^\s*\\displaylines\b/.test(source);
}

function prepareSource(source: string, display: boolean): string {
  if (display && needsDisplayLines(source)) {
    return `\\displaylines{${source}}`;
  }
  return source;
}

function cacheKey(source: string, display: boolean): string {
  return `${mathOutput}|${mathNumbering}|${mathLineBreaks ? "1" : "0"}${display ? "D" : "I"}\n${source}`;
}

interface MmlNodeLike {
  kind: string;
  childNodes?: MmlNodeLike[];
  attributes?: { getAllAttributes?: () => Record<string, unknown> };
  getText?: () => string;
  isKind?: (kind: string) => boolean;
  getXML?: () => unknown;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function serializeMml(node: MmlNodeLike): string {
  if (node.isKind?.("text") || node.kind === "text") {
    return escapeXml(node.getText?.() ?? "");
  }
  const kind = node.kind;
  if (kind === "inferredMrow") {
    return (node.childNodes ?? []).map(serializeMml).join("");
  }
  if (kind === "XML") {
    try {
      return adaptor.outerHTML(node.getXML?.() as never);
    } catch {
      return "";
    }
  }
  let attrs = "";
  const all = node.attributes?.getAllAttributes?.() ?? {};
  for (const [name, value] of Object.entries(all)) {
    if (name.startsWith("data-") || name === "display") continue;
    if (value === undefined || value === null || value === "") continue;
    attrs += ` ${name}="${escapeXml(String(value))}"`;
  }
  const body = (node.childNodes ?? []).map(serializeMml).join("");
  return `<${kind}${attrs}>${body}</${kind}>`;
}

function renderMathMl(source: string, display: boolean): string {
  const tex = texFor(mathNumbering);
  const node = tex.compile(
    { math: source, display, inputData: {} } as never,
    engineFor(mathNumbering) as never,
  ) as unknown as MmlNodeLike;
  const inner = (node.childNodes ?? []).map(serializeMml).join("");
  return `<math xmlns="http://www.w3.org/1998/Math/MathML" display="${display ? "block" : "inline"}">${inner}</math>`;
}

export function hasCachedMath(source: string, display: boolean): boolean {
  return !source.trim() || cache.has(cacheKey(source, display));
}

export function renderMath(source: string, display: boolean): MathRenderResult {
  if (!source.trim()) return { html: "", error: false };
  const key = cacheKey(source, display);
  const cached = cache.get(key);
  if (cached) return cached;
  let result: MathRenderResult;
  try {
    const input = prepareSource(source, display);
    let html: string;
    if (mathOutput === "mathml") {
      html = renderMathMl(input, display);
    } else {
      const node = engineFor(mathNumbering).convert(input, { display });
      html = adaptor.outerHTML(node as never);
    }
    const error = html.includes("data-mjx-error") || html.includes("<merror");
    result = { html, error };
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause);
    result = {
      html: `<span class="ne-math-error">${escapeHtml(message)}</span>`,
      error: true,
    };
  }
  cache.set(key, result);
  if (cache.size > cacheLimit) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  return result;
}

const shadowStyle = `
:host { display: inline-block; max-width: 100%; vertical-align: baseline; }
:host([data-display="true"]) { display: block; width: 100%; text-align: center; }
mjx-container { display: inline-block; max-width: 100%; margin: 0 !important; }
mjx-container[display="true"] { display: block; }
mjx-container svg { display: inline-block; max-width: 100%; height: auto; vertical-align: baseline; background: transparent; }
:host([data-display="true"].ne-in-text-selection) mjx-container svg, :host([data-display="true"].ne-in-text-selection) math { background: var(--select-text-bg-color, #b5d6fc); }
math { display: inline-block; max-width: 100%; vertical-align: baseline; }
:host([data-display="true"]) math { display: block; }
g[data-mml-node="merror"] > rect[data-background] { fill: #fff176; stroke: none; }
g[data-mml-node="merror"] > g, g[data-mml-node="merror"] { fill: #c62828; }
merror { color: #c62828; background: #fff176; }
`;

const pendingMath = new WeakMap<HTMLElement, number>();
const mathHosts = new Map<HTMLElement, { source: string; display: boolean }>();
export const MATH_RENDER_DELAY_MS = 100;

function paintMathHost(host: HTMLElement, source: string, display: boolean): void {
  const shadow =
    host.shadowRoot ?? host.attachShadow({ mode: "open" });
  const result = renderMath(source, display);
  setShadowContent(shadow, shadowStyle, result.html);
  if (result.error) host.setAttribute("data-math-error", "true");
  else host.removeAttribute("data-math-error");
  host.dispatchEvent(new CustomEvent("ne-math-rendered", { bubbles: true, composed: true }));
}

function refreshHosts(): void {
  for (const [host, item] of Array.from(mathHosts.entries())) {
    if (!host.isConnected) {
      mathHosts.delete(host);
      continue;
    }
    const pending = pendingMath.get(host);
    if (pending !== undefined) {
      window.clearTimeout(pending);
      pendingMath.delete(host);
    }
    paintMathHost(host, item.source, item.display);
  }
}

function resetMathState(): void {
  engines.clear();
  cache.clear();
}

export function setMathNumbering(mode: MathNumbering): void {
  if (mathNumbering === mode) return;
  mathNumbering = mode;
  resetMathState();
  refreshHosts();
}

export function setMathLineBreaks(enabled: boolean): void {
  if (mathLineBreaks === enabled) return;
  mathLineBreaks = enabled;
  resetMathState();
  refreshHosts();
}

export function refreshMath(): void {
  resetMathState();
  refreshHosts();
}

export function attachMathHost(
  host: HTMLElement,
  source: string,
  display: boolean,
): void {
  host.classList.add("ne-math-host");
  host.setAttribute("contenteditable", "false");
  host.setAttribute("data-display", String(display));
  mathHosts.set(host, { source, display });
  const pending = pendingMath.get(host);
  if (pending !== undefined) window.clearTimeout(pending);
  const shadow = host.shadowRoot ?? host.attachShadow({ mode: "open" });
  if (hasCachedMath(source, display)) {
    pendingMath.delete(host);
    paintMathHost(host, source, display);
    return;
  }
  setShadowContent(shadow, shadowStyle);
  const timer = window.setTimeout(() => {
    pendingMath.delete(host);
    if (!host.isConnected) return;
    const latest = mathHosts.get(host);
    if (latest) paintMathHost(host, latest.source, latest.display);
  }, MATH_RENDER_DELAY_MS);
  pendingMath.set(host, timer);
}
