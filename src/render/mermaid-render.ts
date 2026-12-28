import { setShadowContent } from "../styles/page-style.ts";
let mermaidReady: Promise<typeof import("mermaid").default> | null = null;
let renderChain: Promise<unknown> = Promise.resolve();
let renderSequence = 0;

const cache = new Map<string, string>();
const cacheLimit = 120;

const shadowStyle = `
:host { display: block; width: 100%; overflow-x: auto; padding: 6px 0; }
svg { display: block; max-width: 100%; height: auto; margin: 0 auto; }
:host(.ne-in-text-selection) svg { background: var(--select-text-bg-color, #b5d6fc); }
.ne-mermaid-error { margin: 0; color: #c62828; font: 13px/1.5 monospace; white-space: pre-wrap; }
.ne-mermaid-loading { color: #6b7280; font: 13px/1.5 system-ui, sans-serif; }
`;

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

interface MermaidStyleConfig {
  key: string;
  theme: string;
  fontFamily: string;
  sequenceNumbers: boolean;
  flowCurve: string;
  ganttLeftPadding: number;
}

function readStyleVar(name: string): string {
  if (typeof getComputedStyle !== "function") return "";
  const target = document.body ?? document.documentElement;
  if (!target) return "";
  return getComputedStyle(target).getPropertyValue(name).trim();
}

function readMermaidStyleConfig(): MermaidStyleConfig {
  const rawTheme = readStyleVar("--mermaid-theme").replace(/^['"]|['"]$/g, "");
  const allowed = new Set(["default", "base", "dark", "forest", "neutral", "night"]);
  const theme = allowed.has(rawTheme) ? rawTheme : "default";
  const fontFamily = readStyleVar("--mermaid-font-family") ||
    '"trebuchet ms", verdana, arial, sans-serif';
  const numbersRaw = readStyleVar("--mermaid-sequence-numbers")
    .replace(/^['"]|['"]$/g, "")
    .toLowerCase();
  const sequenceNumbers = numbersRaw === "on" || numbersRaw === "true";
  const curveRaw = readStyleVar("--mermaid-flowchart-curve")
    .replace(/^['"]|['"]$/g, "");
  const flowCurve = curveRaw || "linear";
  const paddingRaw = readStyleVar("--mermaid--gantt-left-padding") ||
    readStyleVar("--mermaid-gantt-left-padding");
  const parsedPadding = Number.parseInt(paddingRaw, 10);
  const ganttLeftPadding = Number.isFinite(parsedPadding) ? parsedPadding : 75;
  return {
    key: JSON.stringify([
      theme, fontFamily, sequenceNumbers, flowCurve, ganttLeftPadding,
    ]),
    theme,
    fontFamily,
    sequenceNumbers,
    flowCurve,
    ganttLeftPadding,
  };
}

let mermaidConfigKey = "";

async function loadMermaid(): Promise<typeof import("mermaid").default> {
  if (!mermaidReady) {
    mermaidReady = import("mermaid").then((module) => {
      const mermaid = module.default;
      return mermaid;
    });
  }
  return mermaidReady;
}

function cleanMermaidNodes(id: string): void {
  for (const candidate of [`d${id}`, `i${id}`, id]) {
    document.getElementById(candidate)?.remove();
  }
}

export async function renderMermaid(
  source: string,
): Promise<{ html: string; error: boolean }> {
  const style = readMermaidStyleConfig();
  const key = `${style.key}\n${source}`;
  const cached = cache.get(key);
  if (cached !== undefined) {
    return { html: cached, error: cached.includes("ne-mermaid-error") };
  }
  const task = renderChain.then(async () => {
    const mermaid = await loadMermaid();
    if (mermaidConfigKey !== style.key) {
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: "strict",
        theme: style.theme as "default",
        fontFamily: style.fontFamily,
        sequence: { showSequenceNumbers: style.sequenceNumbers },
        flowchart: { curve: style.flowCurve as "linear" },
        gantt: { leftPadding: style.ganttLeftPadding },
      });
      mermaidConfigKey = style.key;
    }
    const id = `kulangsu-mermaid-${++renderSequence}`;
    try {
      const { svg } = await mermaid.render(id, source);
      cleanMermaidNodes(id);
      return { html: svg, error: false };
    } catch (cause) {
      cleanMermaidNodes(id);
      const message = cause instanceof Error ? cause.message : String(cause);
      return {
        html: `<pre class="ne-mermaid-error">${escapeHtml(message)}</pre>`,
        error: true,
      };
    }
  });
  renderChain = task.then(
    () => undefined,
    () => undefined,
  );
  const result = await task;
  cache.set(key, result.html);
  if (cache.size > cacheLimit) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  return result;
}

function shadowFor(host: HTMLElement): ShadowRoot {
  return host.shadowRoot ?? host.attachShadow({ mode: "open" });
}

const pendingMermaid = new WeakMap<HTMLElement, number>();
const mermaidHosts = new Map<HTMLElement, string>();
export const MERMAID_RENDER_DELAY_MS = 200;

export function resetMermaidCache(): void {
  cache.clear();
  mermaidConfigKey = "";
}

export function refreshMermaidHosts(): void {
  for (const [host, source] of Array.from(mermaidHosts.entries())) {
    if (!host.isConnected) {
      mermaidHosts.delete(host);
      continue;
    }
    const pending = pendingMermaid.get(host);
    if (pending !== undefined) {
      window.clearTimeout(pending);
      pendingMermaid.delete(host);
    }
    const shadow = shadowFor(host);
    setShadowContent(shadow, shadowStyle, '<div class="ne-mermaid-loading">Rendering diagram...</div>');
    startMermaidRender(host, source, shadow);
  }
}

function startMermaidRender(
  host: HTMLElement,
  source: string,
  shadow: ShadowRoot,
): void {
  void renderMermaid(source).then((result) => {
    if (!host.isConnected) return;
    if (host.getAttribute("data-mermaid-source") !== source) return;
    setShadowContent(shadow, shadowStyle, result.html);
    if (result.error) host.setAttribute("data-mermaid-error", "true");
    else host.removeAttribute("data-mermaid-error");
  });
}

export function attachMermaidHost(host: HTMLElement, source: string): void {
  host.classList.add("ne-mermaid-host", "ne-diagram-host");
  mermaidHosts.set(host, source);
  host.setAttribute("contenteditable", "false");
  host.setAttribute("data-mermaid-source", source);
  const pending = pendingMermaid.get(host);
  if (pending !== undefined) window.clearTimeout(pending);
  const shadow = shadowFor(host);
  setShadowContent(shadow, shadowStyle, '<div class="ne-mermaid-loading">Rendering diagram...</div>');
  if (cache.has(source)) {
    pendingMermaid.delete(host);
    startMermaidRender(host, source, shadow);
    return;
  }
  const timer = window.setTimeout(() => {
    pendingMermaid.delete(host);
    if (!host.isConnected) return;
    startMermaidRender(host, source, shadow);
  }, MERMAID_RENDER_DELAY_MS);
  pendingMermaid.set(host, timer);
}
