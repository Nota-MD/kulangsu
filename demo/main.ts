import {
  activeThemeCss,
  applyThemeCss,
  applyThemeUrl,
  applyUserCss,
  clearTheme,
  clearUserCss,
  countMarkdown,
  createEditor,
  exportHtml,
  exportLatex,
  exportMarkdownDocument,
  exportTypst,
  exportWithPandoc,
  findMatches,
  replaceAllMatches,
} from "../src/index.ts";

declare global {
  interface Window {
    __kulangsu?: {
      editor: ReturnType<typeof createEditor>;
      createEditor: typeof createEditor;
      theme: {
        applyCss: typeof applyThemeCss;
        applyUrl: typeof applyThemeUrl;
        applyUser: typeof applyUserCss;
        clear: typeof clearTheme;
        clearUser: typeof clearUserCss;
        activeCss: typeof activeThemeCss;
      };
      exportHtml: typeof exportHtml;
      exportLatex: typeof exportLatex;
      exportTypst: typeof exportTypst;
      exportMarkdownDocument: typeof exportMarkdownDocument;
      exportWithPandoc: typeof exportWithPandoc;
      countMarkdown: typeof countMarkdown;
      findMatches: typeof findMatches;
      replaceAllMatches: typeof replaceAllMatches;
    };
    __kulangsuPickImage?: () => Promise<{ src: string; alt?: string } | null>;
    __kulangsuSaveImage?: (
      file: File,
      origin: "paste" | "drop",
      context?: { copyTo?: string; rootUrl?: string },
    ) => Promise<{ src: string; alt?: string } | null>;
    __kulangsuPickImages?: () => Promise<Array<{ src: string; alt?: string }>>;
    __kulangsuImageAction?: (
      action: string,
      image: {
        src: string;
        alt: string;
        title?: string;
        syntax?: string;
        ref?: string;
        absolutePath?: string;
        resolvedSrc?: string;
        documentDir?: string;
        rootUrl?: string;
      },
    ) => Promise<{ src: string; alt?: string } | boolean | null>;
    __kulangsuPlaceImage?: (
      source: unknown,
      origin: string,
      context: unknown,
    ) => Promise<{ src: string; alt?: string } | null>;
    __kulangsuResolveImage?: (request: unknown) => string | Promise<string>;
    __kulangsuImageMenu?: (menu: unknown) => void;
  }
}

const root = document.querySelector<HTMLElement>("#editor");
const debug = document.querySelector<HTMLElement>("#debug");
if (!root) throw new Error("Missing #editor");
const showDebug = new URLSearchParams(location.search).has("debug");
if (debug && showDebug) debug.hidden = false;

const editor = createEditor({
  root,
  initialMarkdown: [
    "# kulangsu Editor",
    "",
    "Type **Markdown** directly. Select *formatted* text to reveal its source.",
    "",
    "- Use `code`, [links](https://example.com), and $x^2$ math.",
    "- Lists continue automatically and Tab indents them.",
    "",
    "| Syntax | State |",
    "| :--- | :---: |",
    "| **GFM** | ready |",
    "",
    "```mermaid",
    "graph LR",
    "  A[Source] --> B[Render]",
    "```",
    "",
    "> Click an image or its source button to edit it inline.",
    "",
    "![]()",
  ].join("\n"),
  host: {
    documentDir: new URLSearchParams(location.search).get("documentDir") ?? undefined,
    resolveImageUrl: (request) => {
      if (window.__kulangsuResolveImage) {
        return Promise.resolve(window.__kulangsuResolveImage(request));
      }
      return "";
    },
    placeImage: async (source, origin, context) => {
      if (window.__kulangsuPlaceImage) {
        return window.__kulangsuPlaceImage(source, origin, context);
      }
      return null;
    },
    saveImageFile: async (file, origin, context) => {
      if (window.__kulangsuSaveImage) return window.__kulangsuSaveImage(file, origin, context);
      return new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = () =>
          resolve({
            src: String(reader.result),
            alt: file.name.replace(/\.[^.]+$/, "") || origin,
          });
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(file);
      });
    },
    pickImages: async () => {
      if (window.__kulangsuPickImages) return window.__kulangsuPickImages();
      return [];
    },
    uploadImage: async (image) => {
      if (window.__kulangsuImageAction) {
        const result = await window.__kulangsuImageAction("upload", image);
        return result && typeof result === "object" ? result : null;
      }
      return null;
    },
    moveImage: async (image) => {
      if (window.__kulangsuImageAction) {
        const result = await window.__kulangsuImageAction("move", image);
        return result && typeof result === "object" ? result : null;
      }
      return null;
    },
    copyImage: async (image) => {
      if (window.__kulangsuImageAction) {
        const result = await window.__kulangsuImageAction("copy", image);
        return result && typeof result === "object" ? result : null;
      }
      return null;
    },
    renameImage: async (image) => {
      if (window.__kulangsuImageAction) {
        const result = await window.__kulangsuImageAction("rename", image);
        return result && typeof result === "object" ? result : null;
      }
      return null;
    },
    deleteImage: async (image) => {
      if (window.__kulangsuImageAction) {
        const result = await window.__kulangsuImageAction("delete", image);
        return Boolean(result);
      }
      return true;
    },
    deleteImageFile: async (image) => {
      if (window.__kulangsuImageAction) {
        const result = await window.__kulangsuImageAction("delete-file", image);
        return Boolean(result);
      }
      return Boolean(image.absolutePath);
    },
    copyImageContent: async (image) => {
      if (window.__kulangsuImageAction) {
        return Boolean(await window.__kulangsuImageAction("copy-content", image));
      }
      return false;
    },
    revealImage: async (image) => {
      if (window.__kulangsuImageAction) {
        return Boolean(await window.__kulangsuImageAction("reveal", image));
      }
      return false;
    },
    openImage: async (image) => {
      if (window.__kulangsuImageAction) {
        return Boolean(await window.__kulangsuImageAction("open", image));
      }
      return false;
    },
    pickImage: async () => {
      if (window.__kulangsuPickImage) return window.__kulangsuPickImage();
      return new Promise((resolve) => {
        const input = document.createElement("input");
        input.type = "file";
        input.accept = "image/*";
        input.onchange = () => {
          const file = input.files?.[0];
          if (!file) {
            resolve(null);
            return;
          }
          const reader = new FileReader();
          reader.onload = () =>
            resolve({
              src: String(reader.result),
              alt: file.name.replace(/\.[^.]+$/, ""),
            });
          reader.onerror = () => resolve(null);
          reader.readAsDataURL(file);
        };
        input.click();
      });
    },
  },
  onChange: (markdown) => {
    if (debug && showDebug) debug.textContent = markdown;
  },
});

window.__kulangsu = {
  editor,
  createEditor,
  theme: {
    applyCss: applyThemeCss,
    applyUrl: applyThemeUrl,
    applyUser: applyUserCss,
    clear: clearTheme,
    clearUser: clearUserCss,
    activeCss: activeThemeCss,
  },
  exportHtml,
  exportLatex,
  exportTypst,
  exportMarkdownDocument,
  exportWithPandoc,
  countMarkdown,
  findMatches,
  replaceAllMatches,
};
const params = new URLSearchParams(location.search);
const theme = params.get("theme");
if (theme) {
  void applyThemeUrl(new URL(theme, location.href).href).catch(() => undefined);
}
if (debug && showDebug) debug.textContent = editor.getMarkdown();
