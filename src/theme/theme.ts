import { invalidateThemeCssCache, refreshHtmlHosts } from "../render/html-render.ts";
import { refreshMermaidHosts, resetMermaidCache } from "../render/mermaid-render.ts";
import { refreshSequenceHosts } from "../render/sequence-render.ts";
import { refreshFlowHosts } from "../render/flow-render.ts";

const STYLE_ID = "kulangsu-theme-style";
const LINK_ID = "kulangsu-theme-link";
const USER_STYLE_ID = "kulangsu-user-style";

function styleElement(): HTMLStyleElement {
  const existing = document.getElementById(STYLE_ID);
  if (existing instanceof HTMLStyleElement) return existing;
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.setAttribute("data-kulangsu-theme", "true");
  document.head.append(style);
  return style;
}

function removeLink(): void {
  document.getElementById(LINK_ID)?.remove();
}

function removeStyle(): void {
  document.getElementById(STYLE_ID)?.remove();
}

function userStyleElement(): HTMLStyleElement {
  const existing = document.getElementById(USER_STYLE_ID);
  if (existing instanceof HTMLStyleElement) return existing;
  const style = document.createElement("style");
  style.id = USER_STYLE_ID;
  style.setAttribute("data-kulangsu-user-css", "true");
  document.head.append(style);
  return style;
}

function moveUserStyleToEnd(): void {
  const style = document.getElementById(USER_STYLE_ID);
  if (style) document.head.append(style);
}

function afterThemeChange(): void {
  invalidateThemeCssCache();
  refreshHtmlHosts();
  resetMermaidCache();
  refreshMermaidHosts();
  refreshSequenceHosts();
  refreshFlowHosts();
}

export function applyThemeCss(css: string): void {
  removeLink();
  removeStyle();
  if (!css) {
    afterThemeChange();
    return;
  }
  const style = styleElement();
  style.textContent = css;
  moveUserStyleToEnd();
  afterThemeChange();
}

export function applyThemeUrl(url: string): Promise<void> {
  removeStyle();
  removeLink();
  return new Promise((resolve, reject) => {
    const link = document.createElement("link");
    link.id = LINK_ID;
    link.rel = "stylesheet";
    link.setAttribute("data-kulangsu-theme", "true");
    link.href = url;
    const done = (failed: boolean) => {
      link.onload = null;
      link.onerror = null;
      if (failed) {
        link.remove();
        reject(new Error(`Failed to load theme: ${url}`));
        return;
      }
      moveUserStyleToEnd();
      afterThemeChange();
      resolve();
    };
    link.onload = () => done(false);
    link.onerror = () => done(true);
    document.head.append(link);
  });
}

export function applyUserCss(baseUserCss = "", themeUserCss = ""): void {
  const style = userStyleElement();
  style.textContent = `${baseUserCss}\n${themeUserCss}`;
  document.head.append(style);
  afterThemeChange();
}

export function clearUserCss(): void {
  document.getElementById(USER_STYLE_ID)?.remove();
  afterThemeChange();
}

export async function activeThemeCss(): Promise<string> {
  const style = document.getElementById(STYLE_ID);
  if (style instanceof HTMLStyleElement) return style.textContent ?? "";
  const link = document.getElementById(LINK_ID);
  if (link instanceof HTMLLinkElement && link.href) {
    try {
      const response = await fetch(link.href);
      if (response.ok) return await response.text();
    } catch {
      return "";
    }
  }
  return "";
}

export function clearTheme(): void {
  removeStyle();
  removeLink();
  afterThemeChange();
}
