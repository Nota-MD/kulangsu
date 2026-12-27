import { vscodeIconDataUri } from "./vscode-icon.ts";

const CODE_LANGUAGES = [
  "1c", "abap", "abnf", "accesslog", "actionscript", "ada", "angelscript",
  "apache", "applescript", "apl", "arcade", "arduino", "armasm", "asciidoc",
  "asn.1", "asp", "asp.net", "aspectj", "aspx", "assembly", "autohotkey",
  "autoit", "avrasm", "awk", "axapta", "bash", "basic", "bat", "batch", "bhdl",
  "bnf", "brainfuck", "c", "c#", "c++", "cal", "capnproto", "cassandra", "cc",
  "ceylon", "clike", "clean", "clojure", "clojure-repl", "cmake", "cobol",
  "coffeescript", "commonlisp", "coq", "cos", "cpp", "cql", "crmsh", "crystal",
  "csharp", "csp", "css", "csv", "cuda", "cypher", "cython", "d", "dart",
  "delphi", "diff", "django", "dns", "docker", "dockerfile", "dos", "dsconfig",
  "dtd", "dts", "dust", "dylan", "ebnf", "ejs", "elixir", "elm", "embeddedjs",
  "erb", "erlang", "erlang-repl", "excel", "excel-formula", "fix", "flix",
  "flow", "flowchart", "fortran", "forth", "fsharp", "gams", "gas", "gauss", "gcode", "gfm",
  "gherkin", "git", "glsl", "gml", "go", "golang", "golo", "gradle", "graphql",
  "groovy", "haml", "handlebars", "haskell", "haxe", "hive", "hsp", "htaccess",
  "html", "htmlmixed", "http", "hxml", "hy", "idl", "inform7", "ini", "irpf90",
  "jade", "java", "javascript", "jboss-cli", "jinja2", "js", "json", "json5",
  "jsp", "jsx", "julia", "kotlin", "latex", "ldif", "leaf", "less", "lisp",
  "livecodeserver", "livescript", "llvm", "lsl", "lua", "makefile", "mariadb",
  "markdown", "mathematica", "matlab", "maxima", "mbox", "md", "mel", "mercury",
  "mermaid", "mipsasm", "mizar", "mojolicious", "monkey", "moonscript", "mssql",
  "mysql", "n1ql", "nginx", "nim", "nix", "nsis", "obj-c", "objc",
  "objective-c", "objectivec", "ocaml", "octave", "openscad", "oxygene", "oz",
  "parser3", "pascal", "peg.js", "perl", "pgp", "pgsql", "php", "php+html",
  "plain", "plaintext", "plsql", "pony", "postgresql", "powershell", "processing",
  "profile", "prolog", "properties", "protobuf", "pseudocode", "pug", "puppet",
  "purebasic", "py", "python", "q", "qml", "r", "react", "reasonml", "rlang",
  "restructuredtext", "rib", "roboconf", "routeros", "rst", "rsl", "ruby",
  "ruleslanguage", "rust", "sas", "sass", "scala", "scheme", "scilab", "scss",
  "sequence", "sh", "shell", "smali", "smalltalk", "smarty", "sml", "solidity", "spreadsheet",
  "sqf", "sql", "squirrel", "stan", "stata", "step21", "stex", "stylus",
  "subunit", "svelte", "swift", "systemverilog", "taggerscript", "tap", "tcl",
  "tex", "text", "thrift", "tiddlywiki", "tiki", "toml", "tp", "ts", "tsx",
  "turtle", "twig", "typescript", "v", "vala", "vb", "vbnet", "vbscript",
  "vbscript-html", "velocity", "verilog", "vhdl", "vim", "vue", "vue.js",
  "web-idl", "xml", "xquery", "yacas", "yaml", "yara", "zig", "zephir",
];

export function matchCodeLanguages(query: string): string[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  return CODE_LANGUAGES.filter((name) =>
    name.toLowerCase().startsWith(needle),
  ).sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
}

export function allCodeLanguages(): string[] {
  return CODE_LANGUAGES.slice().sort((a, b) =>
    a.toLowerCase().localeCompare(b.toLowerCase()),
  );
}

export class LanguageSuggestPopup {
  private element: HTMLElement | null = null;
  private list: HTMLUListElement | null = null;
  private items: string[] = [];
  private active = -1;
  private query = "";
  private onPick: ((language: string) => void) | null = null;
  private readonly outside = (event: Event): void => {
    if (!this.element) return;
    if (event.target instanceof Node && this.element.contains(event.target)) return;
    if (this.element.classList.contains("ty-show")) this.hide();
  };

  private ensure(): void {
    if (this.element) return;
    const container = document.createElement("div");
    container.id = "ne-auto-suggest";
    container.className = "auto-suggest-container";
    const list = document.createElement("ul");
    list.className = "auto-suggest-for-fences";
    container.append(list);
    container.addEventListener("mousedown", (event) => event.preventDefault());
    container.addEventListener("click", (event) => {
      const target = event.target instanceof Element ? event.target : null;
      const item = target?.closest<HTMLElement>("li[data-content]");
      const language = item?.getAttribute("data-content");
      if (!language) return;
      event.preventDefault();
      event.stopPropagation();
      this.pick(language);
    });
    document.body.append(container);
    document.addEventListener("mousedown", this.outside, true);
    this.element = container;
    this.list = list;
  }

  isShown(): boolean {
    return Boolean(this.element?.classList.contains("ty-show"));
  }

  show(
    items: string[],
    query: string,
    anchor: DOMRect | null,
    onPick: (language: string) => void,
    options: { minWidth?: number } = {},
  ): void {
    if (items.length === 0) {
      this.hide();
      return;
    }
    this.ensure();
    if (this.query !== query) {
      this.query = query;
      this.active = this.active >= 0 ? 0 : -1;
    }
    this.items = items;
    this.onPick = onPick;
    const list = this.list!;
    const element = this.element!;
    list.replaceChildren();
    items.forEach((name, index) => {
      const item = document.createElement("li");
      item.setAttribute("data-content", name);
      if (index === this.active) item.classList.add("active");
      const icon = document.createElement("i");
      icon.className = "ne-lang-icon";
      icon.setAttribute("aria-hidden", "true");
      const uri = vscodeIconDataUri(name);
      if (uri) icon.style.backgroundImage = `url("${uri}")`;
      const label = document.createElement("span");
      label.textContent = name;
      item.append(icon, label);
      list.append(item);
    });
    element.style.maxHeight = "";
    element.style.minWidth = options.minWidth ? `${options.minWidth}px` : "";
    element.classList.add("ty-show");
    const rect = anchor;
    const width = Math.max(options.minWidth ?? 0, element.offsetWidth);
    const left = rect
      ? Math.max(8, Math.min(rect.left, window.innerWidth - width - 8))
      : 8;
    const top = rect ? rect.bottom + 6 : 8;
    element.style.left = `${left}px`;
    element.style.top = `${top}px`;
  }

  hide(): void {
    if (this.element) this.element.classList.remove("ty-show");
    this.items = [];
    this.active = -1;
    this.query = "";
    this.onPick = null;
  }

  private updateActive(): void {
    if (!this.list) return;
    const children = Array.from(this.list.children);
    children.forEach((child, index) => {
      child.classList.toggle("active", index === this.active);
    });
    if (this.active >= 0) {
      const activeItem = children[this.active];
      if (activeItem instanceof HTMLElement) activeItem.scrollIntoView({ block: "nearest" });
    }
  }

  private pick(language: string): void {
    const callback = this.onPick;
    this.hide();
    callback?.(language);
  }

  handleKeyDown(event: KeyboardEvent): boolean {
    if (!this.isShown() || this.items.length === 0) return false;
    const count = this.items.length;
    if (
      event.shiftKey &&
      ["ArrowDown", "ArrowUp", "PageDown", "PageUp", "Home", "End"].includes(
        event.key,
      )
    ) {
      this.hide();
      return false;
    }
    if (event.key === "ArrowDown") {
      this.active = this.active < 0 ? 0 : Math.min(this.active + 1, count - 1);
      this.updateActive();
      event.preventDefault();
      return true;
    }
    if (event.key === "ArrowUp") {
      if (this.active < 0) return false;
      this.active = Math.max(this.active - 1, 0);
      this.updateActive();
      event.preventDefault();
      return true;
    }
    if (event.key === "PageDown" || event.key === "PageUp") {
      const delta = event.key === "PageDown" ? 5 : -5;
      this.active = this.active < 0
        ? 0
        : Math.max(0, Math.min(this.active + delta, count - 1));
      this.updateActive();
      event.preventDefault();
      return true;
    }
    if (event.key === "Home" || event.key === "End") {
      this.active = event.key === "Home" ? 0 : count - 1;
      this.updateActive();
      event.preventDefault();
      return true;
    }
    if (event.key === "Enter") {
      if (this.active >= 0) {
        event.preventDefault();
        this.pick(this.items[this.active]!);
        return true;
      }
      this.hide();
      return false;
    }
    if (event.key === "Escape") {
      this.hide();
      event.preventDefault();
      return true;
    }
    return false;
  }

  destroy(): void {
    document.removeEventListener("mousedown", this.outside, true);
    this.element?.remove();
    this.element = null;
    this.list = null;
  }
}
