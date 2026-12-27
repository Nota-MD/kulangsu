const SYMBOLS: Record<string, string> = {
  times: "\u00d7", div: "\u00f7", cdot: "\u00b7", pm: "\u00b1",
  mp: "\u2213", leq: "\u2264", le: "\u2264", geq: "\u2265", ge: "\u2265",
  neq: "\u2260", ne: "\u2260", approx: "\u2248", equiv: "\u2261",
  sim: "\u223c", propto: "\u221d", infty: "\u221e", partial: "\u2202",
  nabla: "\u2207", sum: "\u2211", prod: "\u220f", int: "\u222b",
  oint: "\u222e", to: "\u2192", rightarrow: "\u2192", leftarrow: "\u2190",
  leftrightarrow: "\u2194", Rightarrow: "\u21d2", Leftarrow: "\u21d0",
  Leftrightarrow: "\u21d4", in: "\u2208", notin: "\u2209", subset: "\u2282",
  subseteq: "\u2286", supset: "\u2283", cup: "\u222a", cap: "\u2229",
  forall: "\u2200", exists: "\u2203", emptyset: "\u2205", varnothing: "\u2205",
  ldots: "\u2026", dots: "\u2026", cdots: "\u22ef", alpha: "\u03b1",
  beta: "\u03b2", gamma: "\u03b3", delta: "\u03b4", epsilon: "\u03b5",
  varepsilon: "\u03b5", zeta: "\u03b6", eta: "\u03b7", theta: "\u03b8",
  vartheta: "\u03d1", iota: "\u03b9", kappa: "\u03ba", lambda: "\u03bb",
  mu: "\u03bc", nu: "\u03bd", xi: "\u03be", pi: "\u03c0", rho: "\u03c1",
  sigma: "\u03c3", tau: "\u03c4", upsilon: "\u03c5", phi: "\u03c6",
  varphi: "\u03c6", chi: "\u03c7", psi: "\u03c8", omega: "\u03c9",
  Gamma: "\u0393", Delta: "\u0394", Theta: "\u0398", Lambda: "\u039b",
  Xi: "\u039e", Pi: "\u03a0", Sigma: "\u03a3", Phi: "\u03a6",
  Psi: "\u03a8", Omega: "\u03a9", quad: "  ", qquad: "    ",
  lbrace: "{", rbrace: "}", langle: "\u27e8", rangle: "\u27e9",
  leqslant: "\u2264", geqslant: "\u2265", mid: "|", Vert: "\u2016",
  vert: "|", angle: "\u2220", triangle: "\u25b3", prime: "\u2032",
  circ: "\u2218", degree: "\u00b0",
};

const FUNCTIONS = new Set([
  "sin", "cos", "tan", "cot", "sec", "csc", "arcsin", "arccos", "arctan",
  "sinh", "cosh", "tanh", "log", "ln", "exp", "lim", "max", "min", "det",
  "gcd", "sup", "inf", "dim", "ker", "deg", "arg",
]);

interface Group {
  content: string;
  next: number;
}

function readGroup(source: string, start: number): Group | null {
  let index = start;
  while (index < source.length && /\s/.test(source[index]!)) index += 1;
  if (index >= source.length) return null;
  if (source[index] !== "{") {
    return { content: source[index]!, next: index + 1 };
  }
  let depth = 1;
  index += 1;
  const begin = index;
  while (index < source.length && depth > 0) {
    if (source[index] === "\\") {
      index += 2;
      continue;
    }
    if (source[index] === "{") depth += 1;
    if (source[index] === "}") depth -= 1;
    if (depth === 0) break;
    index += 1;
  }
  return { content: source.slice(begin, index), next: index + 1 };
}

function typstString(value: string): string {
  return JSON.stringify(value);
}

function readArg(
  source: string,
  start: number,
): { content: string; next: number } | null {
  return readGroup(source, start);
}
function convertEnvironments(source: string): string {
  const matrix = /\\begin\{(pmatrix|bmatrix|matrix|vmatrix|cases|aligned|array)\}(?:\{[^}]*\})?([\s\S]*?)\\end\{\1\}/g;
  let output = source.replace(matrix, (_match, name: string, body: string) => {
    const rows = body.split(/\\\\/).map((row) => row.trim()).filter(Boolean);
    const converted = rows.map((row) =>
      row.split("&").map((cell) => latexMathToTypst(cell.trim())).join(", "),
    );
    if (name === "cases") return `cases(${converted.join("; ")})`;
    if (name === "aligned") return converted.join(" \\\\ ");
    return `mat(${converted.join("; ")})`;
  });
    output = output.replace(
    /\\begin\{(align\*?|gather\*?|equation\*?|multline\*?|split)\}([\s\S]*?)\\end\{\1\}/g,
    (_match, _name: string, body: string) => {
      const rows = body.split(/\\\\/).map((row) => row.replace(/&/g, "").trim());
      return rows.map((row) => latexMathToTypst(row)).join(" \\\\ ");
    },
  );
  return output;
}

export function latexMathToTypst(source: string): string {
  let text = source;
  text = text.replace(/\\label\{[^}]*\}/g, "");
  text = text.replace(/\\tag\*?\{[^}]*\}/g, "");
  text = convertEnvironments(text);
  let output = "";
  let index = 0;
  while (index < text.length) {
    const char = text[index]!;
    if (char === "\\") {
      const rest = text.slice(index);
      const letter = /^\\([A-Za-z]+)/.exec(rest);
      if (letter) {
        const command = letter[1]!;
        const consumedEnd = index + letter[0].length;
        let cursor = consumedEnd;
        if (command === "frac" || command === "dfrac" || command === "tfrac") {
          const first = readArg(text, cursor);
          const second = first ? readArg(text, first.next) : null;
          if (first && second) {
            output += `(${latexMathToTypst(first.content)})/(${latexMathToTypst(second.content)})`;
            index = second.next;
            continue;
          }
        }
        if (command === "sqrt") {
          let probe = cursor;
          while (probe < text.length && /\s/.test(text[probe]!)) probe += 1;
          let degree: string | null = null;
          if (text[probe] === "[") {
            const close = text.indexOf("]", probe + 1);
            if (close > probe) {
              degree = text.slice(probe + 1, close);
              probe = close + 1;
            }
          }
          const group = readArg(text, probe);
          if (group) {
            const inner = latexMathToTypst(group.content);
            output += degree === null
              ? `sqrt(${inner})`
              : `root(${latexMathToTypst(degree)}, ${inner})`;
            index = group.next;
            continue;
          }
        }
        if (command === "binom" || command === "dbinom" || command === "tbinom") {
          const first = readArg(text, cursor);
          const second = first ? readArg(text, first.next) : null;
          if (first && second) {
            output += `binom(${latexMathToTypst(first.content)}, ${latexMathToTypst(second.content)})`;
            index = second.next;
            continue;
          }
        }
        if (command === "text" || command === "mbox" || command === "operatorname") {
          const group = readArg(text, cursor);
          if (group) {
            output += typstString(group.content);
            index = group.next;
            continue;
          }
        }
        const wrappers: Record<string, string> = {
          mathrm: "upright", mathbf: "bold", boldsymbol: "bold",
          mathit: "italic", mathcal: "cal", mathbb: "bb", mathfrak: "frak",
          mathsf: "sans", overline: "overline", underline: "underline",
          vec: "arrow", hat: "hat", widetilde: "tilde", tilde: "tilde",
          bar: "overline",
        };
        if (wrappers[command]) {
          const group = readArg(text, cursor);
          if (group) {
            output += `${wrappers[command]}(${latexMathToTypst(group.content)})`;
            index = group.next;
            continue;
          }
        }
        if (command === "left" || command === "right" || command === "big" ||
          command === "Big" || command === "bigg" || command === "Bigg" ||
          command === "displaystyle" || command === "textstyle" ||
          command === "limits" || command === "nolimits") {
          if (command === "left" || command === "right") {
            while (cursor < text.length && /\s/.test(text[cursor]!)) cursor += 1;
            const delimiter = text[cursor] ?? "";
            if (delimiter !== ".") output += delimiter;
            cursor = delimiter === "." ? cursor + 1 : cursor + 1;
          }
          index = cursor;
          continue;
        }
        if (SYMBOLS[command] !== undefined) {
          output += SYMBOLS[command];
          index = consumedEnd;
          continue;
        }
        if (FUNCTIONS.has(command)) {
          output += command;
          index = consumedEnd;
          continue;
        }
        if (command === "begin" || command === "end") {
          const group = readArg(text, cursor);
          if (group) {
            index = group.next;
            continue;
          }
        }
        output += command;
        index = consumedEnd;
        continue;
      }
      const next = text[index + 1] ?? "";
      if (next === "\\") {
        output += " \\\\ ";
      } else if ([",", ";", ":", " ", "!"].includes(next)) {
        if (next !== "!") output += " ";
      } else if (next === "{" || next === "}" || next === "%" || next === "$" || next === "#") {
        output += next;
      } else {
        output += next;
      }
      index += 2;
      continue;
    }
    if (char === "{") {
      const group = readGroup(text, index)!;
      output += `(${latexMathToTypst(group.content)})`;
      index = group.next;
      continue;
    }
    if (char === "}") {
      output += ")";
      index += 1;
      continue;
    }
    if (char === "^" || char === "_") {
      const next = text[index + 1];
      if (next === "{") {
        const group = readGroup(text, index + 1)!;
        output += `${char}(${latexMathToTypst(group.content)})`;
        index = group.next;
        continue;
      }
      if (next !== undefined) {
        output += `${char}${next}`;
        index += 2;
        continue;
      }
    }
    if (char === "&" || char === "~") {
      output += " ";
      index += 1;
      continue;
    }
    output += char;
    index += 1;
  }
  return output.replace(/\s+/g, " ").trim();
}

