export type SmartQuoteStyle = "curly" | "straight";
export type SmartDashStyle = "en-em" | "em";

export interface SmartRenderOptions {
  quotes?: boolean;
  dashes?: boolean;
  doubleQuoteStyle?: SmartQuoteStyle;
  singleQuoteStyle?: SmartQuoteStyle;
  dashStyle?: SmartDashStyle;
}

export interface SmartMatch {
  start: number;
  end: number;
  text: string;
}

const SKIP_TAGS = new Set([
  "CODE", "PRE", "KBD", "SCRIPT", "STYLE", "SVG", "MATH", "TEXTAREA", "INPUT",
]);
const BLOCK_TAGS = new Set([
  "P", "DIV", "H1", "H2", "H3", "H4", "H5", "H6", "LI", "UL", "OL",
  "BLOCKQUOTE", "TABLE", "TR", "TD", "TH", "DL", "DT", "DD", "SECTION",
  "FIGURE", "FIGCAPTION", "NAV",
]);
const SKIP_CLASSES = [
  "ne-math-host", "ne-diagram-host", "ne-mermaid-host", "ne-code",
  "ne-meta", "ne-escape", "ne-inlineMath",
];

function isOpening(previous: string): boolean {
  if (!previous) return true;
  return /[\s([{<\u2014\u2013\u201c\u2018]/u.test(previous);
}

export function scanSmartMatches(
  text: string,
  options: SmartRenderOptions,
  previous = "",
): { matches: SmartMatch[]; previous: string } {
  const matches: SmartMatch[] = [];
  let prev = previous;
  let index = 0;
  while (index < text.length) {
    const char = text[index]!;
    if (options.dashes && char === "-" && text[index + 1] === "-") {
      let run = 0;
      while (text[index + run] === "-") run += 1;
      if (run <= 3) {
        const replacement = run >= 3 || options.dashStyle === "em"
          ? "\u2014"
          : "\u2013";
        matches.push({ start: index, end: index + run, text: replacement });
        prev = replacement;
        index += run;
        continue;
      }
      prev = "-";
      index += run;
      continue;
    }
    if (options.dashes && char === "." && text.startsWith("...", index)) {
      matches.push({ start: index, end: index + 3, text: "\u2026" });
      prev = "\u2026";
      index += 3;
      continue;
    }
    if (options.quotes && (char === '"' || char === "'")) {
      const double = char === '"';
      const style = double
        ? (options.doubleQuoteStyle ?? "curly")
        : (options.singleQuoteStyle ?? "curly");
      if (style !== "straight") {
        const opening = isOpening(prev);
        const replacement = double
          ? (opening ? "\u201c" : "\u201d")
          : (opening ? "\u2018" : "\u2019");
        matches.push({ start: index, end: index + 1, text: replacement });
        prev = char;
        index += 1;
        continue;
      }
    }
    prev = char;
    index += 1;
  }
  return { matches, previous: prev };
}

export function transformSmartText(
  text: string,
  options: SmartRenderOptions,
  previous = "",
): { text: string; previous: string } {
  const result = scanSmartMatches(text, options, previous);
  if (result.matches.length === 0) {
    return { text, previous: result.previous };
  }
  let output = "";
  let cursor = 0;
  for (const match of result.matches) {
    output += text.slice(cursor, match.start) + match.text;
    cursor = match.end;
  }
  output += text.slice(cursor);
  return { text: output, previous: result.previous };
}

function shouldSkip(element: Element): boolean {
  if (SKIP_TAGS.has(element.tagName)) return true;
  const className = typeof element.className === "string"
    ? element.className
    : element.getAttribute("class") ?? "";
  if (!className) return false;
  const classes = className.split(/\s+/);
  return SKIP_CLASSES.some((item) => classes.includes(item));
}

export function applySmartRender(
  root: HTMLElement,
  options: SmartRenderOptions,
): void {
  if (!options.quotes && !options.dashes) return;
  let previous = "";
  const visit = (node: Node): void => {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = (node as Text).data;
      if (!text) return;
      const result = transformSmartText(text, options, previous);
      previous = result.previous;
      if (result.text !== text) (node as Text).data = result.text;
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const element = node as Element;
    if (shouldSkip(element)) {
      const text = element.textContent ?? "";
      if (text) previous = text[text.length - 1] ?? previous;
      return;
    }
    if (BLOCK_TAGS.has(element.tagName)) previous = "\n";
    for (const child of Array.from(node.childNodes)) visit(child);
  };
  for (const child of Array.from(root.childNodes)) visit(child);
}
