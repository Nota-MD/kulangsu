import type { BlockNode } from "./types.ts";
import { markdownFeatures } from "../parse/features.ts";

const RAW_BLOCK_TYPES = new Set(["code", "math", "frontMatter", "html"]);

export function isRawBlockType(type: string): boolean {
  return RAW_BLOCK_TYPES.has(type);
}

export type DiagramKind = "mermaid" | "sequence" | "flow";

export function diagramKind(block: BlockNode): DiagramKind | null {
  if (block.type !== "code") return null;
  if (!markdownFeatures().diagrams) return null;
  const lang = String(block.attrs.lang ?? "").trim().toLowerCase();
  if (lang === "mermaid") return "mermaid";
  if (lang === "sequence") return "sequence";
  if (lang === "flow" || lang === "flowchart") return "flow";
  return null;
}

export function isMermaidBlock(block: BlockNode): boolean {
  return diagramKind(block) === "mermaid";
}

export function isDiagramBlock(block: BlockNode): boolean {
  return diagramKind(block) !== null;
}

export function isMathFenceLang(lang: string): boolean {
  const value = lang.trim().toLowerCase();
  return value === "math" || value === "latex" || value === "tex";
}

export function isMathFenceBlock(block: BlockNode): boolean {
  return (
    block.type === "code" &&
    markdownFeatures().codeBlockMath &&
    isMathFenceLang(String(block.attrs.lang ?? ""))
  );
}

export function isAlertMarkerBlock(block: BlockNode): boolean {
  return (
    block.type === "quote" &&
    /^ {0,3}> ?\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]/i.test(block.source)
  );
}

export function usesDerivedView(block: BlockNode): boolean {
  return (
    block.type === "math" ||
    block.type === "html" ||
    block.type === "toc" ||
    isDiagramBlock(block) ||
    isMathFenceBlock(block) ||
    isAlertMarkerBlock(block)
  );
}
