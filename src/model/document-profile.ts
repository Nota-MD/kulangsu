import type { BlockNode } from "./types.ts";
import { parseFrontMatter, type FrontMatterMap } from "../parse/front-matter.ts";
import { parseDocument } from "../parse/block-parser.ts";
import type { ImageRoot } from "../render/root-url.ts";

export type KulangsuMathNumbering = "none" | "ams" | "all";

export interface KulangsuEditorProfile {
  codeLineWrap?: boolean;
  codeIndentSize?: number;
  defaultCodeLanguage?: string;
  smartQuotes?: boolean;
  smartDashes?: boolean;
  smartDoubleQuoteStyle?: "curly" | "straight";
  smartSingleQuoteStyle?: "curly" | "straight";
  smartDashStyle?: "en-em" | "em";
  smartPunctuationMode?: "off" | "render" | "input";
  autoCorrect?: boolean;
  autoPair?: boolean;
  htmlTagAutocomplete?: boolean;
  inlineMath?: boolean;
  subscript?: boolean;
  superscript?: boolean;
  highlight?: boolean;
  githubAlerts?: boolean;
  diagrams?: boolean;
  autolink?: boolean;
  tagfilter?: boolean;
  latexDelimiters?: boolean;
  codeBlockMath?: boolean;
  legacyInlineMath?: boolean;
  codeLanguagePicker?: boolean;
  autoCodeLanguage?: "never" | "on-markdown-insert";
  firstLineIndent?: boolean;
  headingStyle?: "atx" | "setext";
  bulletMark?: "-" | "*" | "+";
  orderedMark?: "." | ")";
  focusScope?: "paragraph" | "sentence";
  mathOutput?: "svg" | "mathml";
  focusMode?: boolean;
  typewriterMode?: boolean;
  spellcheck?: boolean;
  preserveLineBreaks?: boolean;
  preserveWhitespace?: boolean;
  strictMode?: boolean;
  mathNumbering?: KulangsuMathNumbering;
  mathLineBreaks?: boolean;
  knuthPlass?: boolean;
}

export type KulangsuExportPreset =
  | "html"
  | "html-no-styles"
  | "print"
  | "pdf"
  | "latex"
  | "typst"
  | "pdf-latex"
  | "pdf-typst"
  | "docx"
  | "rtf"
  | "epub"
  | "odt"
  | "opml"
  | "mediawiki"
  | "rst"
  | "textile"
  | "revealjs"
  | "markdown"
  | "gfm"
  | "commonmark"
  | "org"
  | "plain"
  | "man";

export interface KulangsuPandocProfile {
  template?: string;
  csl?: string;
  bibliography?: string;
  pdfEngine?: string;
  resourcePath?: string[];
  filters?: string[];
  toc?: boolean;
  numberSections?: boolean;
  highlightStyle?: string;
  wrap?: "auto" | "none" | "preserve";
  extraArgs?: string[];
  diagrams?: "keep" | "text" | "omit";
  emoji?: boolean;
  htmlImages?: boolean;
  kbd?: boolean;
  codeBlockMath?: boolean;
  alerts?: boolean;
  rowHeaders?: boolean;
}

export interface KulangsuExportProfile {
  profile?: KulangsuExportPreset;
  printCss?: string;
  pageSize?: string;
  pageMargin?: string;
  appendHead?: string;
  appendBody?: string;
  appendHeadExtra?: string;
  appendBodyExtra?: string;
  themeCss?: string;
  includeOutline?: boolean;
  preserveLineBreaks?: boolean;
  smartQuotesRender?: boolean;
  smartDashesRender?: boolean;
  pandoc?: KulangsuPandocProfile;
}

export interface KulangsuAssetsProfile {
  copyTo?: string;
  upload?: boolean;
}

export interface KulangsuDocumentProfile {
  version: string;
  title: string;
  rootUrl: string;
  imageRoots: ImageRoot[];
  assets: KulangsuAssetsProfile;
  variables: Record<string, string>;
  editor: KulangsuEditorProfile;
  exportSettings: KulangsuExportProfile;
  useskulangsu: boolean;
}

function pick(map: FrontMatterMap, keys: string[]): string | undefined {
  for (const key of keys) {
    const value = map[key.toLowerCase()];
    if (value !== undefined && value !== "") return value;
  }
  return undefined;
}

function parseBool(value: string | undefined): boolean | undefined {
  if (value === undefined) return undefined;
  const lower = value.trim().toLowerCase();
  if (["true", "on", "yes", "1"].includes(lower)) return true;
  if (["false", "off", "no", "0"].includes(lower)) return false;
  return undefined;
}

function parsePositiveInt(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const parsed = Number.parseInt(value.trim(), 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return undefined;
  return Math.min(16, parsed);
}

function parseQuoteStyle(
  value: string | undefined,
): "curly" | "straight" | undefined {
  if (value === undefined) return undefined;
  const lower = value.trim().toLowerCase();
  if (lower === "curly" || lower === "smart" || lower === "typographic") return "curly";
  if (lower === "straight" || lower === "plain" || lower === "ascii") return "straight";
  return undefined;
}

function parseDashStyle(
  value: string | undefined,
): "en-em" | "em" | undefined {
  if (value === undefined) return undefined;
  const lower = value.trim().toLowerCase();
  if (lower === "en-em" || lower === "en_em" || lower === "enem") return "en-em";
  if (lower === "em" || lower === "em-only" || lower === "em_only") return "em";
  return undefined;
}

function parseMathNumbering(
  value: string | undefined,
): KulangsuMathNumbering | undefined {
  if (value === undefined) return undefined;
  const lower = value.trim().toLowerCase();
  if (lower === "none" || lower === "off") return "none";
  if (lower === "ams") return "ams";
  if (lower === "all" || lower === "on") return "all";
  return undefined;
}

function prefixedKeys(name: string, extra: string[] = []): string[] {
  return [
    ...extra.map((key) => `kulangsu.${key}`),
    `kulangsu.editor.${name}`,
    `kulangsu.${name}`,
    `kulangsu-${name}`,
  ];
}

function parseImageRoots(map: FrontMatterMap): ImageRoot[] {
  const roots: ImageRoot[] = [];
  const nested = /^kulangsu\.image-roots\.(.+)$/;
  for (const [key, value] of Object.entries(map)) {
    const match = nested.exec(key);
    if (!match || !value) continue;
    let prefix = match[1]!.trim();
    if (!prefix.startsWith("/")) prefix = `/${prefix}`;
    roots.push({ prefix, base: value.trim() });
  }
  const flat = pick(map, ["kulangsu-image-roots", "kulangsu.image-roots"]);
  if (flat) {
    for (const entry of flat.split(/[;\n]+/)) {
      const separator = entry.indexOf("=");
      if (separator <= 0) continue;
      let prefix = entry.slice(0, separator).trim();
      const base = entry.slice(separator + 1).trim();
      if (!prefix || !base) continue;
      if (!prefix.startsWith("/")) prefix = `/${prefix}`;
      roots.push({ prefix, base });
    }
  }
  const unique = new Map<string, ImageRoot>();
  for (const root of roots) unique.set(root.prefix, root);
  return Array.from(unique.values()).sort(
    (left, right) => right.prefix.length - left.prefix.length,
  );
}

function parseAssetsProfile(map: FrontMatterMap): KulangsuAssetsProfile {
  const assets: KulangsuAssetsProfile = {};
  const copyTo = pick(map, [
    "kulangsu.assets.copy-to",
    "kulangsu-copy-images-to",
    "typora-copy-images-to",
  ]);
  if (copyTo !== undefined) assets.copyTo = copyTo;
  const upload = parseBool(pick(map, [
    "kulangsu.assets.upload",
    "kulangsu-upload-images",
  ]));
  if (upload !== undefined) assets.upload = upload;
  return assets;
}

function parseEditorProfile(map: FrontMatterMap): KulangsuEditorProfile {
  const editor: KulangsuEditorProfile = {};
  const codeLineWrap = parseBool(pick(map, prefixedKeys("code-line-wrap")));
  if (codeLineWrap !== undefined) editor.codeLineWrap = codeLineWrap;
  const codeIndentSize = parsePositiveInt(
    pick(map, prefixedKeys("code-indent", ["code-indent-size"])),
  );
  if (codeIndentSize !== undefined) editor.codeIndentSize = codeIndentSize;
  const defaultCodeLanguage = pick(
    map,
    prefixedKeys("default-code-language"),
  );
  if (defaultCodeLanguage !== undefined) editor.defaultCodeLanguage = defaultCodeLanguage;
  const smartQuotes = parseBool(pick(map, prefixedKeys("smart-quotes")));
  if (smartQuotes !== undefined) editor.smartQuotes = smartQuotes;
  const smartDashes = parseBool(pick(map, prefixedKeys("smart-dashes")));
  if (smartDashes !== undefined) editor.smartDashes = smartDashes;
  const doubleQuoteStyle = parseQuoteStyle(
    pick(map, prefixedKeys("smart-quotes-double", ["smart-quote-double"])),
  );
  if (doubleQuoteStyle !== undefined) {
    editor.smartDoubleQuoteStyle = doubleQuoteStyle;
  }
  const singleQuoteStyle = parseQuoteStyle(
    pick(map, prefixedKeys("smart-quotes-single", ["smart-quote-single"])),
  );
  if (singleQuoteStyle !== undefined) {
    editor.smartSingleQuoteStyle = singleQuoteStyle;
  }
  const dashStyle = parseDashStyle(
    pick(map, prefixedKeys("dash-style", ["smart-dash-style"])),
  );
  if (dashStyle !== undefined) editor.smartDashStyle = dashStyle;
  const focusMode = parseBool(pick(map, prefixedKeys("focus-mode")));
  if (focusMode !== undefined) editor.focusMode = focusMode;
  const typewriterMode = parseBool(pick(map, prefixedKeys("typewriter-mode")));
  if (typewriterMode !== undefined) editor.typewriterMode = typewriterMode;
  const spellcheck = parseBool(pick(map, prefixedKeys("spellcheck")));
  if (spellcheck !== undefined) editor.spellcheck = spellcheck;
  const preserveLineBreaks = parseBool(
    pick(map, prefixedKeys("preserve-line-breaks")),
  );
  if (preserveLineBreaks !== undefined) editor.preserveLineBreaks = preserveLineBreaks;
  const preserveWhitespace = parseBool(
    pick(map, prefixedKeys("preserve-whitespace")),
  );
  if (preserveWhitespace !== undefined) editor.preserveWhitespace = preserveWhitespace;
  const strictMode = parseBool(pick(map, prefixedKeys("strict-mode")));
  if (strictMode !== undefined) editor.strictMode = strictMode;
  const smartPunctuationMode = pick(map, prefixedKeys(
    "smart-punctuation-mode", ["smart-punctuation"],
  ))?.toLowerCase();
  if (
    smartPunctuationMode === "off" || smartPunctuationMode === "render" ||
    smartPunctuationMode === "input"
  ) {
    editor.smartPunctuationMode = smartPunctuationMode;
  }
  for (const [name, field] of [
    ["auto-correct", "autoCorrect"],
    ["auto-pair", "autoPair"],
    ["html-tag-autocomplete", "htmlTagAutocomplete"],
    ["inline-math", "inlineMath"],
    ["subscript", "subscript"],
    ["superscript", "superscript"],
    ["highlight", "highlight"],
    ["github-alerts", "githubAlerts"],
    ["diagrams", "diagrams"],
    ["autolink", "autolink"],
    ["tagfilter", "tagfilter"],
    ["latex-delimiters", "latexDelimiters"],
    ["code-block-math", "codeBlockMath"],
    ["legacy-inline-math", "legacyInlineMath"],
    ["inline-math-compatible", "legacyInlineMath"],
    ["code-language-picker", "codeLanguagePicker"],
    ["first-line-indent", "firstLineIndent"],
    ["knuth-plass", "knuthPlass"],
  ] as const) {
    const parsed = parseBool(pick(map, prefixedKeys(name)));
    if (parsed !== undefined) editor[field] = parsed;
  }
  const headingStyle = pick(map, prefixedKeys("heading-style"))?.toLowerCase();
  if (headingStyle === "atx" || headingStyle === "setext") {
    editor.headingStyle = headingStyle;
  }
  const bulletMark = pick(map, prefixedKeys("bullet-mark"));
  if (bulletMark === "-" || bulletMark === "*" || bulletMark === "+") {
    editor.bulletMark = bulletMark;
  }
  const orderedMark = pick(map, prefixedKeys("ordered-mark"));
  if (orderedMark === "." || orderedMark === ")") editor.orderedMark = orderedMark;
  const mathOutput = pick(map, prefixedKeys("math-output"))?.toLowerCase();
  if (mathOutput === "svg" || mathOutput === "mathml") {
    editor.mathOutput = mathOutput;
  }
  const focusScope = pick(map, prefixedKeys("focus-scope"))?.toLowerCase();
  if (focusScope === "paragraph" || focusScope === "sentence") {
    editor.focusScope = focusScope;
  }
  const autoCodeLanguage = pick(map, prefixedKeys("auto-code-language"))?.toLowerCase();
  if (autoCodeLanguage === "never" || autoCodeLanguage === "on-markdown-insert") {
    editor.autoCodeLanguage = autoCodeLanguage;
  }
  const mathNumbering = parseMathNumbering(
    pick(map, prefixedKeys("math-numbering")),
  );
  if (mathNumbering !== undefined) editor.mathNumbering = mathNumbering;
  const mathLineBreaks = parseBool(pick(map, prefixedKeys("math-line-breaks")));
  if (mathLineBreaks !== undefined) editor.mathLineBreaks = mathLineBreaks;
  return editor;
}

function splitValues(value: string | undefined): string[] | undefined {
  if (value === undefined) return undefined;
  const items = value
    .split(/[;\n]+/)
    .map((item) => item.trim())
    .filter(Boolean);
  return items.length > 0 ? items : undefined;
}

function splitArgs(value: string | undefined): string[] | undefined {
  if (value === undefined) return undefined;
  const items: string[] = [];
  let current = "";
  let quote = "";
  for (let index = 0; index < value.length; index += 1) {
    const char = value[index]!;
    if (quote) {
      if (char === quote) quote = "";
      else current += char;
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      continue;
    }
    if (/\s/.test(char)) {
      if (current) {
        items.push(current);
        current = "";
      }
      continue;
    }
    current += char;
  }
  if (current) items.push(current);
  return items.length > 0 ? items : undefined;
}

function parsePandocProfile(map: FrontMatterMap): KulangsuPandocProfile {
  const pandoc: KulangsuPandocProfile = {};
  const key = (name: string, ...extras: string[]): string | undefined =>
    pick(map, [
      ...extras.map((item) => `kulangsu.${item}`),
      `kulangsu.export.pandoc.${name}`,
      `kulangsu.pandoc.${name}`,
      `kulangsu-export-pandoc-${name}`,
      `kulangsu-pandoc-${name}`,
    ]);
  const template = key("template");
  if (template !== undefined) pandoc.template = template;
  const csl = key("csl");
  if (csl !== undefined) pandoc.csl = csl;
  const bibliography = key("bibliography");
  if (bibliography !== undefined) pandoc.bibliography = bibliography;
  const pdfEngine = key("pdf-engine", "pandoc.pdf-engine");
  if (pdfEngine !== undefined) pandoc.pdfEngine = pdfEngine;
  const resourcePath = splitValues(key("resource-path"));
  if (resourcePath) pandoc.resourcePath = resourcePath;
  const filters = splitValues(key("filters", "filter"));
  if (filters) pandoc.filters = filters;
  const highlightStyle = key("highlight-style");
  if (highlightStyle !== undefined) pandoc.highlightStyle = highlightStyle;
  const extraArgs = splitArgs(key("extra-args", "pandoc.args", "pandoc-args"));
  if (extraArgs) pandoc.extraArgs = extraArgs;
  const wrap = key("wrap")?.toLowerCase();
  if (wrap === "auto" || wrap === "none" || wrap === "preserve") {
    pandoc.wrap = wrap;
  }
  const diagrams = key("diagrams")?.toLowerCase();
  if (diagrams === "keep" || diagrams === "text" || diagrams === "omit") {
    pandoc.diagrams = diagrams;
  }
  for (const [name, field] of [
    ["toc", "toc"],
    ["number-sections", "numberSections"],
    ["emoji", "emoji"],
    ["html-images", "htmlImages"],
    ["kbd", "kbd"],
    ["code-block-math", "codeBlockMath"],
    ["alerts", "alerts"],
    ["row-headers", "rowHeaders"],
  ] as const) {
    const parsed = parseBool(key(name));
    if (parsed !== undefined) pandoc[field] = parsed;
  }
  if (Object.keys(pandoc).length === 0) return {};
  return pandoc;
}

function parseExportProfile(map: FrontMatterMap): KulangsuExportProfile {
  const settings: KulangsuExportProfile = {};
  const presetRaw = pick(map, [
    "kulangsu.export.profile",
    "kulangsu-export-profile",
  ])?.toLowerCase();
  const formats: KulangsuExportPreset[] = [
    "html", "html-no-styles", "print", "pdf",
    "latex", "typst", "pdf-latex", "pdf-typst",
    "docx", "rtf", "epub", "odt", "opml", "mediawiki", "rst",
    "textile", "revealjs", "markdown", "gfm", "commonmark", "org",
    "plain", "man",
  ];
  if (formats.includes(presetRaw as KulangsuExportPreset)) {
    settings.profile = presetRaw as KulangsuExportPreset;
  }
  const printCss = pick(map, [
    "kulangsu.export.print-css",
    "kulangsu-export-print-css",
  ]);
  if (printCss !== undefined) settings.printCss = printCss;
  const pageSize = pick(map, [
    "kulangsu.export.page-size",
    "kulangsu-export-page-size",
  ]);
  if (pageSize !== undefined) settings.pageSize = pageSize;
  const pageMargin = pick(map, [
    "kulangsu.export.page-margin",
    "kulangsu-export-page-margin",
  ]);
  if (pageMargin !== undefined) settings.pageMargin = pageMargin;
  const appendHead = pick(map, [
    "kulangsu.export.append-head",
    "kulangsu.append-head",
    "kulangsu-export-append-head",
    "kulangsu-append-head",
  ]);
  if (appendHead !== undefined) settings.appendHead = appendHead;
  const appendBody = pick(map, [
    "kulangsu.export.append-body",
    "kulangsu.append-body",
    "kulangsu-export-append-body",
    "kulangsu-append-body",
  ]);
  if (appendBody !== undefined) settings.appendBody = appendBody;
  const appendHeadExtra = pick(map, [
    "kulangsu.export.append-head-extra",
    "kulangsu-export-append-head-extra",
  ]);
  if (appendHeadExtra !== undefined) settings.appendHeadExtra = appendHeadExtra;
  const appendBodyExtra = pick(map, [
    "kulangsu.export.append-body-extra",
    "kulangsu-export-append-body-extra",
  ]);
  if (appendBodyExtra !== undefined) settings.appendBodyExtra = appendBodyExtra;
  const themeCss = pick(map, [
    "kulangsu.export.theme-css",
    "kulangsu.theme-css",
    "kulangsu-export-theme-css",
    "kulangsu-theme-css",
  ]);
  if (themeCss !== undefined) settings.themeCss = themeCss;
  const includeOutline = parseBool(
    pick(map, [
      "kulangsu.export.include-outline",
      "kulangsu.include-outline",
      "kulangsu-export-include-outline",
      "kulangsu-include-outline",
    ]),
  );
  if (includeOutline !== undefined) settings.includeOutline = includeOutline;
  const preserveLineBreaks = parseBool(
    pick(map, [
      "kulangsu.export.preserve-line-breaks",
      "kulangsu.preserve-line-breaks",
      "kulangsu-export-preserve-line-breaks",
      "kulangsu-preserve-line-breaks",
    ]),
  );
  if (preserveLineBreaks !== undefined) {
    settings.preserveLineBreaks = preserveLineBreaks;
  }
  const smartQuotesRender = parseBool(pick(map, [
    "kulangsu.export.smart-quotes-render",
    "kulangsu-export-smart-quotes-render",
  ]));
  if (smartQuotesRender !== undefined) settings.smartQuotesRender = smartQuotesRender;
  const smartDashesRender = parseBool(pick(map, [
    "kulangsu.export.smart-dashes-render",
    "kulangsu-export-smart-dashes-render",
  ]));
  if (smartDashesRender !== undefined) settings.smartDashesRender = smartDashesRender;
  settings.pandoc = parsePandocProfile(map);
  return settings;
}

export function documentProfileFromBlocks(
  blocks: BlockNode[],
): KulangsuDocumentProfile {
  const map = parseFrontMatter(blocks);
  const useskulangsu = Object.keys(map).some(
    (key) => key.startsWith("kulangsu.") || key.startsWith("kulangsu-"),
  );
  const rootUrl =
    pick(map, [
      "kulangsu.root-url",
      "kulangsu-root-url",
      "kulangsu-rooturl",
      "typora-root-url",
    ]) ?? "";
  const variables: Record<string, string> = {};
  for (const [key, value] of Object.entries(map)) {
    const match = /^kulangsu\.(?:variables|vars)\.(.+)$/.exec(key);
    if (match && value) variables[match[1]!] = value;
  }
  return {
    version: pick(map, ["kulangsu.version", "kulangsu-version"]) ?? "1",
    title: pick(map, ["kulangsu.title", "kulangsu-name"]) ?? "",
    rootUrl,
    imageRoots: parseImageRoots(map),
    assets: parseAssetsProfile(map),
    variables,
    editor: parseEditorProfile(map),
    exportSettings: parseExportProfile(map),
    useskulangsu,
  };
}

export function documentProfileFromMarkdown(
  markdown: string,
): KulangsuDocumentProfile {
  return documentProfileFromBlocks(parseDocument(markdown).blocks);
}
