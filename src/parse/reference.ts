import { markdownFeatures } from "./features.ts";
import type { BlockNode } from "../model/types.ts";
import { stripQuoteMarkers } from "../model/prefix.ts";
import { scanLinkDefinitionLines } from "./link-definition.ts";

export interface LinkDefinition {
  href: string;
  title?: string;
}

export type LinkDefinitions = Map<string, LinkDefinition>;

export interface FootnoteDefinition {
  label: string;
  body: string;
}

export function normalizeReferenceLabel(label: string): string {
  return label
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase()
    .replace(/\u00df/g, "ss");
}

export function parseLinkDefinitionLine(line: string): LinkDefinition | null {
  const scanned = scanLinkDefinitionLines([line], 0);
  if (!scanned) return null;
  return {
    href: scanned.href,
    ...(scanned.title !== undefined ? { title: scanned.title } : {}),
  };
}

function addDefinitions(
  definitions: LinkDefinitions,
  source: string,
): void {
  const lines = source.split("\n");
  let index = 0;
  while (index < lines.length) {
    const scanned = scanLinkDefinitionLines(lines, index);
    if (!scanned) {
      index += 1;
      continue;
    }
    const label = normalizeReferenceLabel(scanned.label);
    if (label && !definitions.has(label)) {
      definitions.set(label, {
        href: scanned.href,
        ...(scanned.title !== undefined ? { title: scanned.title } : {}),
      });
    }
    index = scanned.end;
  }
}

export function collectLinkDefinitions(blocks: BlockNode[]): LinkDefinitions {
  const definitions: LinkDefinitions = new Map();
  for (const block of blocks) {
    if (block.type === "linkDef") {
      addDefinitions(definitions, block.source);
      continue;
    }
    if (block.type === "quote") {
      const depth = Number(block.attrs.depth ?? 1) || 1;
      const stripped = block.source
        .split("\n")
        .map((line) => stripQuoteMarkers(line, depth).content)
        .join("\n");
      addDefinitions(definitions, stripped);
    }
  }
  return definitions;
}

const footnoteLine = /^ {0,3}\[\^([^\]\s]+)\]:[ \t]?/;

export function footnotePrefix(line: string): string | null {
  const match = footnoteLine.exec(line);
  return match ? match[0] : null;
}

export function collectFootnoteDefinitions(
  blocks: BlockNode[],
): Map<string, FootnoteDefinition> {
  const map = new Map<string, FootnoteDefinition>();
  for (const block of blocks) {
    if (block.type !== "footnoteDef") continue;
    const label = String(block.attrs.label ?? "");
    if (!label || map.has(label)) continue;
    const prefix = footnotePrefix(block.source) ?? "";
    map.set(label, { label, body: block.source.slice(prefix.length) });
  }
  return map;
}

export const ALERT_ALIASES: Readonly<Record<string, string>> = {
  note: "note",
  abstract: "abstract",
  summary: "abstract",
  tldr: "abstract",
  info: "info",
  todo: "todo",
  tip: "tip",
  hint: "tip",
  important: "important",
  success: "success",
  check: "success",
  done: "success",
  question: "question",
  help: "question",
  faq: "question",
  warning: "warning",
  caution: "caution",
  attention: "warning",
  failure: "failure",
  fail: "failure",
  missing: "failure",
  danger: "danger",
  error: "danger",
  bug: "bug",
  example: "example",
  quote: "quote",
  cite: "quote",
};

export const ALERT_KINDS = [
  "note", "abstract", "info", "todo", "tip", "important", "success",
  "question", "warning", "caution", "failure", "danger", "bug", "example",
  "quote",
] as const;

export function normalizeAlertKind(value: string): string | null {
  const key = value.trim().toLowerCase();
  return ALERT_ALIASES[key] ?? null;
}

export function alertLabel(kind: string): string {
  const canonical = normalizeAlertKind(kind) ?? kind.toLowerCase();
  return canonical.slice(0, 1).toUpperCase() + canonical.slice(1);
}

export function alertCustomTitle(source: string): string {
  const firstLine = source.split("\n", 1)[0] ?? "";
  const match = /^ {0,3}> ?\[!([A-Za-z][A-Za-z0-9_-]*)\]\s*(.*)$/.exec(firstLine);
  return match ? (match[2] ?? "").trim() : "";
}

export function alertKind(source: string): string | null {
  if (!markdownFeatures().githubAlerts) return null;
  const firstLine = source.split("\n", 1)[0] ?? "";
  const match = /^ {0,3}> ?\[!([A-Za-z][A-Za-z0-9_-]*)\]/.exec(firstLine);
  if (!match) return null;
  return normalizeAlertKind(match[1] ?? "");
}
