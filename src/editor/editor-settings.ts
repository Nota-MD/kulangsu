import { setStrictMode } from "../parse/strict.ts";
import {
  setMathLineBreaks, setMathNumbering, setMathOutput,
  type MathNumbering, type MathOutput,
} from "../render/math-render.ts";
import { documentProfileFromBlocks } from "../model/document-profile.ts";
import type {
  SmartDashStyle, SmartQuoteStyle,
} from "./smart-punctuation.ts";
import type { SmartRenderOptions } from "../text/smart-render.ts";
import { setMarkdownFeatures } from "../parse/features.ts";
import {
  setMarkdownStyle, type BulletMark, type HeadingStyle, type OrderedMark,
} from "./markdown-style.ts";

export type SmartPunctuationMode = "off" | "render" | "input";

export interface EditorSettingsOptions {
  codeLineWrap?: boolean;
  codeIndentSize?: number;
  defaultCodeLanguage?: string;
  smartQuotes?: boolean;
  smartDashes?: boolean;
  smartDoubleQuoteStyle?: SmartQuoteStyle;
  smartSingleQuoteStyle?: SmartQuoteStyle;
  smartDashStyle?: SmartDashStyle;
  smartPunctuationMode?: SmartPunctuationMode;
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
  headingStyle?: HeadingStyle;
  bulletMark?: BulletMark;
  orderedMark?: OrderedMark;
  focusScope?: "paragraph" | "sentence";
  focusMode?: boolean;
  typewriterMode?: boolean;
  spellcheck?: boolean;
  preserveLineBreaks?: boolean;
  preserveWhitespace?: boolean;
  strictMode?: boolean;
  mathNumbering?: MathNumbering;
  mathLineBreaks?: boolean;
  mathOutput?: MathOutput;
  knuthPlass?: boolean;
}

export class EditorSettings {
  defaultCodeLanguage: string;
  smartQuotes: boolean;
  smartDashes: boolean;
  smartDoubleQuoteStyle: SmartQuoteStyle;
  smartSingleQuoteStyle: SmartQuoteStyle;
  smartDashStyle: SmartDashStyle;
  smartPunctuationMode: SmartPunctuationMode;
  autoCorrect: boolean;
  autoPair: boolean;
  htmlTagAutocomplete: boolean;
  inlineMath: boolean;
  subscript: boolean;
  superscript: boolean;
  highlight: boolean;
  githubAlerts: boolean;
  diagrams: boolean;
  autolink: boolean;
  tagfilter: boolean;
  latexDelimiters: boolean;
  codeBlockMath: boolean;
  legacyInlineMath: boolean;
  codeLanguagePicker: boolean;
  autoCodeLanguage: "never" | "on-markdown-insert";
  firstLineIndent: boolean;
  headingStyle: HeadingStyle;
  bulletMark: BulletMark;
  orderedMark: OrderedMark;
  focusScope: "paragraph" | "sentence";
  private lastCodeLanguage: string;
  mathOutput: MathOutput;
  knuthPlass: boolean;
  focusMode: boolean;
  typewriterMode: boolean;
  spellcheck: boolean;
  preserveLineBreaks: boolean;
  preserveWhitespace: boolean;
  strictMode: boolean;
  private lineWrap: boolean;
  private indent: number;
  private readonly root: HTMLElement;

  constructor(root: HTMLElement, options: EditorSettingsOptions) {
    this.root = root;
    this.lineWrap = options.codeLineWrap ?? true;
    this.indent = 4;
    this.defaultCodeLanguage = "";
    this.smartQuotes = false;
    this.smartDashes = false;
    this.smartDoubleQuoteStyle = "curly";
    this.smartSingleQuoteStyle = "curly";
    this.smartDashStyle = "en-em";
    this.smartPunctuationMode = "input";
    this.autoCorrect = true;
    this.autoPair = true;
    this.htmlTagAutocomplete = true;
    this.inlineMath = true;
    this.subscript = true;
    this.superscript = true;
    this.highlight = true;
    this.githubAlerts = true;
    this.diagrams = true;
    this.autolink = true;
    this.tagfilter = false;
    this.latexDelimiters = true;
    this.codeBlockMath = true;
    this.legacyInlineMath = false;
    this.codeLanguagePicker = true;
    this.autoCodeLanguage = "never";
    this.firstLineIndent = false;
    this.headingStyle = "atx";
    this.bulletMark = "-";
    this.orderedMark = ".";
    this.focusScope = "paragraph";
    this.lastCodeLanguage = "";
    this.mathOutput = "svg";
    this.knuthPlass = true;
    this.focusMode = false;
    this.typewriterMode = false;
    this.spellcheck = false;
    this.preserveLineBreaks = true;
    this.preserveWhitespace = true;
    this.strictMode = true;
    this.update(options, true);
    setStrictMode(this.strictMode);
  }

  get indentSize(): number {
    return this.indent;
  }

  rememberCodeLanguage(language: string): void {
    const clean = language.trim();
    if (clean) this.lastCodeLanguage = clean;
  }

  defaultLanguageForNewCode(): string {
    if (this.defaultCodeLanguage) return this.defaultCodeLanguage;
    return this.autoCodeLanguage === "on-markdown-insert"
      ? this.lastCodeLanguage
      : "";
  }

  smartInputQuotes(): boolean {
    return this.smartPunctuationMode === "input" && this.smartQuotes;
  }

  smartInputDashes(): boolean {
    return this.smartPunctuationMode === "input" && this.smartDashes;
  }

  smartRenderConfig(): SmartRenderOptions | null {
    if (this.smartPunctuationMode !== "render") return null;
    if (!this.smartQuotes && !this.smartDashes) return null;
    return {
      quotes: this.smartQuotes,
      dashes: this.smartDashes,
      doubleQuoteStyle: this.smartDoubleQuoteStyle,
      singleQuoteStyle: this.smartSingleQuoteStyle,
      dashStyle: this.smartDashStyle,
    };
  }

  smartExportOptions(): {
    renderSmartQuotes?: boolean;
    renderSmartDashes?: boolean;
    smartDoubleQuoteStyle?: SmartQuoteStyle;
    smartSingleQuoteStyle?: SmartQuoteStyle;
    smartDashStyle?: SmartDashStyle;
  } {
    const config = this.smartRenderConfig();
    if (!config) return {};
    return {
      renderSmartQuotes: Boolean(config.quotes),
      renderSmartDashes: Boolean(config.dashes),
      smartDoubleQuoteStyle: config.doubleQuoteStyle,
      smartSingleQuoteStyle: config.singleQuoteStyle,
      smartDashStyle: config.dashStyle,
    };
  }

  setLineWrap(enabled: boolean): void {
    this.lineWrap = enabled;
    this.root.classList.toggle("fences-no-line-wrapping", !enabled);
  }

  setIndentSize(size: number): void {
    this.indent = Math.max(1, Math.min(16, Math.floor(size)));
    this.root.style.setProperty("--ne-code-indent", String(this.indent));
  }

  update(options: Partial<EditorSettingsOptions>, initial = false): void {
    if (options.codeLineWrap !== undefined) {
      this.lineWrap = options.codeLineWrap;
    }
    if (options.codeIndentSize !== undefined) {
      this.setIndentSize(options.codeIndentSize);
    } else if (initial) {
      this.setIndentSize(4);
    }
    if (options.defaultCodeLanguage !== undefined) {
      this.defaultCodeLanguage = options.defaultCodeLanguage;
    }
    if (options.smartQuotes !== undefined) this.smartQuotes = options.smartQuotes;
    if (options.smartDashes !== undefined) this.smartDashes = options.smartDashes;
    if (options.smartDoubleQuoteStyle !== undefined) {
      this.smartDoubleQuoteStyle = options.smartDoubleQuoteStyle;
    }
    if (options.smartSingleQuoteStyle !== undefined) {
      this.smartSingleQuoteStyle = options.smartSingleQuoteStyle;
    }
    if (options.smartDashStyle !== undefined) this.smartDashStyle = options.smartDashStyle;
    if (options.smartPunctuationMode !== undefined) {
      this.smartPunctuationMode = options.smartPunctuationMode;
    }
    if (options.autoCorrect !== undefined) this.autoCorrect = options.autoCorrect;
    if (options.autoPair !== undefined) this.autoPair = options.autoPair;
    if (options.htmlTagAutocomplete !== undefined) {
      this.htmlTagAutocomplete = options.htmlTagAutocomplete;
    }
    if (options.inlineMath !== undefined) this.inlineMath = options.inlineMath;
    if (options.subscript !== undefined) this.subscript = options.subscript;
    if (options.superscript !== undefined) this.superscript = options.superscript;
    if (options.highlight !== undefined) this.highlight = options.highlight;
    if (options.githubAlerts !== undefined) this.githubAlerts = options.githubAlerts;
    if (options.diagrams !== undefined) this.diagrams = options.diagrams;
    if (options.autolink !== undefined) this.autolink = options.autolink;
    if (options.tagfilter !== undefined) this.tagfilter = options.tagfilter;
    if (options.latexDelimiters !== undefined) {
      this.latexDelimiters = options.latexDelimiters;
    }
    if (options.codeBlockMath !== undefined) this.codeBlockMath = options.codeBlockMath;
    if (options.legacyInlineMath !== undefined) {
      this.legacyInlineMath = options.legacyInlineMath;
    }
    if (options.codeLanguagePicker !== undefined) {
      this.codeLanguagePicker = options.codeLanguagePicker;
    }
    if (options.autoCodeLanguage !== undefined) {
      this.autoCodeLanguage = options.autoCodeLanguage;
    }
    if (options.firstLineIndent !== undefined) {
      this.firstLineIndent = options.firstLineIndent;
    }
    if (options.focusScope !== undefined) this.focusScope = options.focusScope;
    if (options.headingStyle !== undefined) this.headingStyle = options.headingStyle;
    if (options.bulletMark !== undefined) this.bulletMark = options.bulletMark;
    if (options.orderedMark !== undefined) this.orderedMark = options.orderedMark;
    setMarkdownStyle({
      heading: this.headingStyle,
      bullet: this.bulletMark,
      ordered: this.orderedMark,
    });
    setMarkdownFeatures({
      autolink: this.autolink,
      tagfilter: this.tagfilter,
      inlineMath: this.inlineMath,
      subscript: this.subscript,
      superscript: this.superscript,
      highlight: this.highlight,
      githubAlerts: this.githubAlerts,
      diagrams: this.diagrams,
      latexDelimiters: this.latexDelimiters,
      codeBlockMath: this.codeBlockMath,
      legacyInlineMath: this.legacyInlineMath,
    });
    if (options.focusMode !== undefined) this.focusMode = options.focusMode;
    if (options.typewriterMode !== undefined) this.typewriterMode = options.typewriterMode;
    if (options.spellcheck !== undefined) this.spellcheck = options.spellcheck;
    if (options.preserveLineBreaks !== undefined) {
      this.preserveLineBreaks = options.preserveLineBreaks;
    }
    if (options.preserveWhitespace !== undefined) {
      this.preserveWhitespace = options.preserveWhitespace;
    }
    if (options.strictMode !== undefined) {
      this.strictMode = options.strictMode;
      setStrictMode(this.strictMode);
    }
    if (options.knuthPlass !== undefined) this.knuthPlass = options.knuthPlass;
    if (options.mathNumbering !== undefined) setMathNumbering(options.mathNumbering);
    if (options.mathLineBreaks !== undefined) setMathLineBreaks(options.mathLineBreaks);
    if (options.mathOutput !== undefined) {
      this.mathOutput = options.mathOutput;
      setMathOutput(this.mathOutput);
    }
    this.root.classList.toggle("fences-no-line-wrapping", !this.lineWrap);
    this.root.classList.toggle("ne-ignore-line-breaks", !this.preserveLineBreaks);
    this.root.classList.toggle("ne-collapse-whitespace", !this.preserveWhitespace);
    this.root.classList.toggle("ne-focus-mode", this.focusMode);
    this.root.ownerDocument.body?.classList.toggle("on-focus-mode", this.focusMode);
    this.root.classList.toggle("ne-first-line-indent", this.firstLineIndent);
    this.root.setAttribute("data-focus-scope", this.focusScope);
    this.root.setAttribute("spellcheck", String(this.spellcheck));
  }
}

const PROFILE_KEYS: Array<keyof EditorSettingsOptions> = [
  "codeLineWrap", "codeIndentSize", "defaultCodeLanguage", "smartQuotes",
  "smartDashes", "smartDoubleQuoteStyle", "smartSingleQuoteStyle", "smartDashStyle",
  "smartPunctuationMode", "autoCorrect", "autoPair", "htmlTagAutocomplete",
  "inlineMath", "subscript",
  "superscript", "highlight", "githubAlerts", "diagrams", "autolink", "tagfilter",
  "latexDelimiters", "codeBlockMath", "legacyInlineMath", "codeLanguagePicker",
  "autoCodeLanguage", "firstLineIndent", "headingStyle", "bulletMark",
  "orderedMark", "focusScope", "focusMode", "mathOutput", "typewriterMode", "spellcheck",
  "preserveLineBreaks", "preserveWhitespace", "strictMode",
  "mathNumbering", "mathLineBreaks", "knuthPlass",
];

export function resolveEditorSettings(
  blocks: import("../model/types.ts").BlockNode[],
  options: EditorSettingsOptions & { applyDocumentSettings?: boolean },
): EditorSettingsOptions {
  if (options.applyDocumentSettings === false) return { ...options };
  const profile = documentProfileFromBlocks(blocks);
  const merged: EditorSettingsOptions = { ...options };
  const target = merged as Record<string, unknown>;
  const source = profile.editor as Record<string, unknown>;
  for (const key of PROFILE_KEYS) {
    if (merged[key] === undefined && source[key] !== undefined) {
      target[key] = source[key];
    }
  }
  return merged;
}
