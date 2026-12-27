import iconData from "@iconify-json/vscode-icons/icons.json" with { type: "json" };
import { getIconForFile } from "vscode-icons-js";

const EXTENSIONS: Record<string, string> = {
  actionscript: "as",
  angular: "ts",
  apache: "conf",
  applescript: "applescript",
  arduino: "ino",
  asciidoc: "adoc",
  asm: "asm",
  assembly: "asm",
  awk: "awk",
  bash: "sh",
  basic: "bas",
  bat: "bat",
  batch: "bat",
  c: "c",
  "c#": "cs",
  "c++": "cpp",
  clojure: "clj",
  cmake: "cmake",
  css: "css",
  csv: "csv",
  cuda: "cu",
  dart: "dart",
  diff: "diff",
  django: "py",
  docker: "dockerfile",
  dockerfile: "dockerfile",
  elixir: "ex",
  elm: "elm",
  erb: "erb",
  erlang: "erl",
  fortran: "f",
  fsharp: "fs",
  gherkin: "feature",
  git: "git",
  go: "go",
  golang: "go",
  graphql: "gql",
  groovy: "groovy",
  haskell: "hs",
  haxe: "hx",
  html: "html",
  http: "http",
  ini: "ini",
  jade: "pug",
  java: "java",
  javascript: "js",
  js: "js",
  json: "json",
  json5: "json5",
  jsx: "jsx",
  julia: "jl",
  kotlin: "kt",
  latex: "tex",
  less: "less",
  lisp: "lisp",
  lua: "lua",
  makefile: "mk",
  markdown: "md",
  matlab: "mat",
  md: "md",
  nginx: "conf",
  nim: "nim",
  nix: "nix",
  objc: "m",
  "objective-c": "m",
  objectivec: "m",
  ocaml: "ml",
  pascal: "pas",
  perl: "pl",
  php: "php",
  plaintext: "txt",
  powershell: "ps1",
  properties: "properties",
  protobuf: "proto",
  pug: "pug",
  python: "py",
  py: "py",
  r: "r",
  ruby: "rb",
  rust: "rs",
  sass: "sass",
  scala: "scala",
  scheme: "scm",
  scss: "scss",
  shell: "sh",
  solidity: "sol",
  sql: "sql",
  swift: "swift",
  toml: "toml",
  ts: "ts",
  tsx: "tsx",
  typescript: "ts",
  vb: "vb",
  vbnet: "vb",
  verilog: "v",
  vhdl: "vhdl",
  vim: "vim",
  vue: "vue",
  xml: "xml",
  yaml: "yaml",
  zig: "zig",
};

const DIRECT_ICONS: Record<string, string> = {
  asm: "file-type-assembly",
  assembly: "file-type-assembly",
  fortran: "file-type-fortran",
  gherkin: "file-type-cucumber",
  git: "file-type-git",
  haxe: "file-type-haxe",
  ini: "file-type-light-ini",
  jade: "file-type-pug",
  pug: "file-type-pug",
  mermaid: "file-type-mermaid",
  objc: "file-type-objectivec",
  "objective-c": "file-type-objectivec",
  objectivec: "file-type-objectivec",
  protobuf: "file-type-protobuf",
};

const ICON_CACHE = new Map<string, string>();

function fallbackIconDataUri(language: string): string {
  const raw = language.trim().charAt(0).toUpperCase() || "?";
  const initial = raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect x="3" y="3" width="26" height="26" rx="4" fill="none" stroke="#8b949e" stroke-width="2"/><text x="16" y="22" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="17" font-weight="700" fill="#8b949e">${initial}</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

export function vscodeIconDataUri(language: string): string {
  if (ICON_CACHE.has(language)) return ICON_CACHE.get(language)!;
  const key = language.toLowerCase();
  const ext = EXTENSIONS[key] ?? key;
  const file = getIconForFile(`file.${ext}`) ?? "";
  let name =
    file && file !== "default_file.svg"
      ? file.replace(/\.svg$/i, "").replace(/_/g, "-")
      : "";
  const icons = iconData.icons as Record<string, { body: string; width?: number; height?: number }>;
  if (!name || !icons[name]) {
    const normalized = key.replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    const direct = DIRECT_ICONS[key] ?? `file-type-${normalized}`;
    name = icons[direct] ? direct : "";
  }
  const icon = name ? icons[name] : undefined;
  if (!icon) {
    const fallback = fallbackIconDataUri(language);
    ICON_CACHE.set(language, fallback);
    return fallback;
  }
  const width = icon.width ?? iconData.width ?? 32;
  const height = icon.height ?? iconData.height ?? 32;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}">${icon.body}</svg>`;
  const uri = `data:image/svg+xml,${encodeURIComponent(svg)}`;
  ICON_CACHE.set(language, uri);
  return uri;
}
