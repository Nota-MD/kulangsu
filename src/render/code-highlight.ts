import { refractor } from "refractor";
import "refractor/all";

interface HastText {
  type: "text";
  value: string;
}

interface HastElement {
  type: "element";
  tagName: string;
  properties?: { className?: unknown };
  children?: HastNode[];
}

type HastNode = HastText | HastElement;

const LANGUAGE_ALIASES: Record<string, string> = {
  "c++": "cpp",
  cc: "cpp",
  "c#": "csharp",
  cs: "csharp",
  dotnet: "csharp",
  shell: "bash",
  sh: "bash",
  zsh: "bash",
  console: "shell-session",
  py: "python",
  rb: "ruby",
  rs: "rust",
  yml: "yaml",
  md: "markdown",
  gfm: "markdown",
  tex: "latex",
  stex: "latex",
  ps1: "powershell",
  pwsh: "powershell",
  batch: "bat",
  dockerfile: "docker",
  golang: "go",
  kt: "kotlin",
  objc: "objectivec",
  "objective-c": "objectivec",
  "obj-c": "objectivec",
  proto: "protobuf",
  vbnet: "vbnet",
  vbscript: "vb",
  "f#": "fsharp",
  fs: "fsharp",
  hs: "haskell",
  ex: "elixir",
  exs: "elixir",
  erl: "erlang",
  clj: "clojure",
  ml: "ocaml",
  pl: "perl",
  asm: "nasm",
  assembly: "nasm",
  gas: "nasm",
  clike: "c",
  commonlisp: "lisp",
  cython: "python",
  dtd: "xml",
  "xml-dtd": "xml",
  embeddedjs: "ejs",
  htaccess: "apacheconf",
  hive: "sql",
  htmlmixed: "html",
  jsp: "java",
  "text/javascript": "javascript",
  react: "jsx",
  mariadb: "sql",
  mssql: "sql",
  mysql: "sql",
  postgresql: "sql",
  octave: "matlab",
  "php+html": "php",
  rlang: "r",
  "r-lang": "r",
  spreadsheet: "excel-formula",
  svelte: "html",
  systemverilog: "verilog",
  tiddlywiki: "wiki",
  tiki: "wiki",
  tikiwiki: "wiki",
  "tiki-wiki": "wiki",
  vue: "html",
  "vue.js": "html",
  "vue-template": "html",
  idl: "avro-idl",
  hxml: "xml",
  "peg.js": "javascript",
  pgp: "plaintext",
  asciiarmor: "plaintext",
  "pgp-keys": "plaintext",
  "asn.1": "plaintext",
  asp: "aspnet",
  aspx: "aspnet",
  "asp.net": "aspnet",
  bhdl: "plaintext",
  ceylon: "plaintext",
  cql: "sql",
  cassandra: "sql",
  dylan: "plaintext",
  forth: "plaintext",
  mbox: "plaintext",
  pseudocode: "plaintext",
  rst: "plaintext",
  restructuredtext: "plaintext",
  yacas: "plaintext",
  yara: "plaintext",
};

const CLASS_MAP: Record<string, string[]> = {
  keyword: ["cm-keyword"],
  "control-flow": ["cm-keyword"],
  operator: ["cm-operator"],
  punctuation: [],
  bracket: ["cm-bracket"],
  builtin: ["cm-type"],
  "class-name": ["cm-def"],
  function: ["cm-def"],
  "function-variable": ["cm-def"],
  variable: ["cm-variable"],
  parameter: ["cm-def"],
  property: ["cm-property"],
  "property-access": ["cm-property"],
  "maybe-class-name": ["cm-type"],
  number: ["cm-number"],
  boolean: ["cm-atom"],
  constant: ["cm-atom"],
  symbol: ["cm-atom"],
  atom: ["cm-atom"],
  string: ["cm-string"],
  char: ["cm-string"],
  "attr-value": ["cm-string"],
  "template-string": ["cm-string"],
  regex: ["cm-string-2"],
  "string-2": ["cm-string-2"],
  comment: ["cm-comment"],
  prolog: ["cm-comment"],
  doctype: ["cm-meta"],
  cdata: ["cm-comment"],
  meta: ["cm-meta"],
  tag: ["cm-tag"],
  "attr-name": ["cm-attribute"],
  "selector": ["cm-tag"],
  "attribute": ["cm-attribute"],
  qualifier: ["cm-qualifier"],
  namespace: ["cm-qualifier"],
  important: ["cm-atom"],
  bold: ["cm-strong"],
  italic: ["cm-em"],
  url: ["cm-link"],
  link: ["cm-link"],
  header: ["cm-header"],
  title: ["cm-def"],
  inserted: ["cm-positive"],
  deleted: ["cm-negative"],
  error: ["cm-error"],
};

function safeTokenClass(value: string): string {
  return `token-${value.toLowerCase().replace(/[^a-z0-9_-]/g, "-")}`;
}

function resolveLanguage(lang: string): string {
  const raw = lang.trim().toLowerCase().replace(/^language-/, "");
  if (!raw) return "";
  if (refractor.registered(raw)) return raw;
  const aliased = LANGUAGE_ALIASES[raw];
  if (aliased && refractor.registered(aliased)) return aliased;
  return "";
}

function classesFor(properties: HastElement["properties"]): string[] {
  const raw = properties?.className;
  const names = Array.isArray(raw) ? raw : typeof raw === "string" ? raw.split(/\s+/) : [];
  const out = new Set<string>(["token"]);
  for (const value of names) {
    if (typeof value !== "string" || !value) continue;
    if (value === "token") continue;
    const mapped = CLASS_MAP[value];
    if (mapped) {
      for (const cls of mapped) out.add(cls);
    } else {
      out.add(safeTokenClass(value));
    }
  }
  return Array.from(out);
}

function rawText(node: HastNode): string {
  if (node.type === "text") return (node as HastText).value;
  return ((node as HastElement).children ?? []).map(rawText).join("");
}

interface FlatSegment {
  text: string;
  stack: string[];
}

function flattenHast(node: HastNode, stack: string[], out: FlatSegment[]): void {
  if (node.type === "text") {
    const text = node as HastText;
    if (text.value) out.push({ text: text.value, stack: stack.slice() });
    return;
  }
  const element = node as HastElement;
  const tokenNames = Array.isArray(element.properties?.className)
    ? (element.properties!.className as unknown[])
    : [];
  const plainColon = tokenNames.includes("operator") && rawText(element) === ":";
  const className = plainColon
    ? "token"
    : classesFor(element.properties).join(" ");
  stack.push(className);
  for (const child of element.children ?? []) flattenHast(child, stack, out);
  stack.pop();
}

function appendStacked(
  doc: Document,
  parent: Node,
  text: string,
  stack: string[],
): void {
  if (stack.length === 0) {
    parent.appendChild(doc.createTextNode(text));
    return;
  }
  let target = parent;
  for (const className of stack) {
    const span = doc.createElement("span");
    span.className = className;
    target.appendChild(span);
    target = span;
  }
  target.appendChild(doc.createTextNode(text));
}

function codeSegments(code: string, lang: string): FlatSegment[] {
  const language = resolveLanguage(lang);
  if (language) {
    try {
      const tree = refractor.highlight(code, language) as unknown as HastNode;
      const segments: FlatSegment[] = [];
      flattenHast(tree, [], segments);
      return segments;
    } catch {
      // Fall back to plain text below.
    }
  }
  return code ? [{ text: code, stack: [] }] : [];
}

export interface HighlightSegment {
  text: string;
  className: string;
}

export function highlightCodeSegments(
  code: string,
  lang: string,
): HighlightSegment[] {
  return codeSegments(code, lang).map((segment) => ({
    text: segment.text,
    className: segment.stack.join(" ").trim(),
  }));
}

export function highlightCodeLines(
  doc: Document,
  code: string,
  lang: string,
): DocumentFragment[] {
  const lines: DocumentFragment[] = [doc.createDocumentFragment()];
  for (const segment of codeSegments(code, lang)) {
    const parts = segment.text.split("\n");
    for (let index = 0; index < parts.length; index += 1) {
      if (index > 0) lines.push(doc.createDocumentFragment());
      const part = parts[index]!;
      if (part) {
        appendStacked(doc, lines[lines.length - 1]!, part, segment.stack);
      }
    }
  }
  return lines;
}

export interface FenceNumberOptions {
  lineNumbers: boolean;
  startFrom: number;
}

export function parseFenceNumberOptions(info: string): FenceNumberOptions {
  const result: FenceNumberOptions = { lineNumbers: false, startFrom: 1 };
  const match = /\{([^{}]*)\}/.exec(info);
  if (!match) return result;
  for (const token of match[1]!.trim().split(/\s+/)) {
    if (!token) continue;
    if (/^\.number(?:l|L|-)ines$/i.test(token)) {
      result.lineNumbers = true;
      continue;
    }
    const start = /^startFrom=['"]?(\d+)['"]?$/i.exec(token);
    if (start) {
      const value = Number(start[1]);
      if (Number.isFinite(value) && value > 0) result.startFrom = Math.floor(value);
    }
  }
  return result;
}

export function registeredCodeLanguage(lang: string): boolean {
  return resolveLanguage(lang) !== "";
}
