import type { BlockNode } from "../model/types.ts";

export type FrontMatterMap = Record<string, string>;

function unquote(value: string): string {
  const trimmed = value.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function leadingSpaces(line: string): number {
  const match = /^[ \t]*/.exec(line);
  return match ? match[0].length : 0;
}

function findKeyColon(content: string): number {
  for (let index = 0; index < content.length; index += 1) {
    if (content[index] !== ":") continue;
    const next = content[index + 1];
    if (next === undefined || /\s/.test(next)) return index;
  }
  return -1;
}

function nextContentIndent(
  lines: string[],
  start: number,
  end: number,
): number | null {
  for (let index = start; index < end; index += 1) {
    const line = lines[index]!;
    if (line.trim() === "" || line.trimStart().startsWith("#")) continue;
    return leadingSpaces(line);
  }
  return null;
}

function collectBlockScalar(
  lines: string[],
  start: number,
  end: number,
  parentIndent: number,
  folded: boolean,
): { value: string; next: number } {
  const collected: string[] = [];
  let index = start;
  while (index < end) {
    const line = lines[index]!;
    if (line.trim() !== "" && leadingSpaces(line) <= parentIndent) break;
    collected.push(line);
    index += 1;
  }
  let indent = Number.POSITIVE_INFINITY;
  for (const line of collected) {
    if (line.trim() === "") continue;
    indent = Math.min(indent, leadingSpaces(line));
  }
  const stripped = collected.map((line) =>
    Number.isFinite(indent) ? line.slice(indent) : line,
  );
  const value = folded
    ? stripped.join(" ").replace(/\s+/g, " ").trim()
    : stripped.join("\n").replace(/\n+$/, "");
  return { value, next: index };
}

function parseMapping(
  lines: string[],
  start: number,
  end: number,
  indent: number,
  prefix: string,
  target: FrontMatterMap,
): number {
  let index = start;
  while (index < end) {
    const line = lines[index]!;
    const trimmed = line.trim();
    if (trimmed === "" || trimmed.startsWith("#")) {
      index += 1;
      continue;
    }
    const currentIndent = leadingSpaces(line);
    if (currentIndent < indent) break;
    if (currentIndent > indent) {
      index += 1;
      continue;
    }
    const content = line.slice(indent);
    if (content.startsWith("- ")) {
      index += 1;
      continue;
    }
    const colon = findKeyColon(content);
    if (colon < 0) {
      index += 1;
      continue;
    }
    const keyRaw = unquote(content.slice(0, colon));
    const key = keyRaw.trim().toLowerCase();
    if (!key) {
      index += 1;
      continue;
    }
    const fullKey = prefix ? `${prefix}.${key}` : key;
    const valueRaw = content.slice(colon + 1).trim();
    if (valueRaw === "") {
      const childIndent = nextContentIndent(lines, index + 1, end);
      if (childIndent !== null && childIndent > indent) {
        index = parseMapping(
          lines,
          index + 1,
          end,
          childIndent,
          fullKey,
          target,
        );
        continue;
      }
      if (!(fullKey in target)) target[fullKey] = "";
      index += 1;
      continue;
    }
    if (/^[|>][-+]?$/.test(valueRaw)) {
      const scalar = collectBlockScalar(
        lines,
        index + 1,
        end,
        indent,
        valueRaw.startsWith(">"),
      );
      target[fullKey] = scalar.value;
      index = scalar.next;
      continue;
    }
    target[fullKey] = unquote(valueRaw);
    index += 1;
  }
  return index;
}

export function parseFrontMatter(blocks: BlockNode[]): FrontMatterMap {
  const first = blocks.find((block) => block.type === "frontMatter");
  if (!first) return {};
  const lines = first.source.split("\n");
  if (lines.length < 3) return {};
  const end = lines.length - 1;
  const result: FrontMatterMap = {};
  const firstIndent = nextContentIndent(lines, 1, end) ?? 0;
  parseMapping(lines, 1, end, firstIndent, "", result);
  return result;
}
