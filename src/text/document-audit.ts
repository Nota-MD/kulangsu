import type { BlockNode, DocumentModel } from "../model/types.ts";
import { parseDocument } from "../parse/block-parser.ts";
import { blockContentRange } from "../model/markers.ts";
import { lexInline, type InlineToken } from "../parse/inline-lexer.ts";

export type DocumentAuditCode =
  | "image-alt-missing"
  | "link-label-empty"
  | "heading-level-skip"
  | "heading-duplicate"
  | "footnote-missing-definition"
  | "footnote-missing-reference"
  | "dangerous-link"
  | "rowheaders-unbalanced";

export interface DocumentAuditIssue {
  code: DocumentAuditCode;
  line: number;
  detail?: string;
}

function visitTokens(
  tokens: InlineToken[],
  callback: (token: InlineToken) => void,
): void {
  for (const token of tokens) {
    callback(token);
    if (token.children) visitTokens(token.children, callback);
  }
}

function blockLineAt(block: BlockNode, offset: number): number {
  return block.source.slice(0, Math.max(0, offset)).split("\n").length - 1;
}

function footnoteLabelOf(block: BlockNode): string {
  if (typeof block.attrs.label === "string" && block.attrs.label) {
    return block.attrs.label;
  }
  const match = /^ {0,3}\[\^([^\]\s]+)\]/.exec(block.source);
  return match?.[1] ?? "";
}

export function auditDocument(doc: DocumentModel): DocumentAuditIssue[] {
  const issues: DocumentAuditIssue[] = [];
  let lineStart = 1;
  let previousHeading = 0;
  const seenHeadings = new Set<string>();
  const references: Array<{ label: string; line: number }> = [];
  const definitions = new Map<string, number>();
  let rowHeadersOpen: number | null = null;

  for (const block of doc.blocks) {
    const add = (code: DocumentAuditCode, lineOffset: number, detail?: string): void => {
      issues.push({
        code,
        line: lineStart + lineOffset,
        ...(detail ? { detail } : {}),
      });
    };
    const lines = block.source.split("\n");
    for (let index = 0; index < lines.length; index += 1) {
      const trimmed = lines[index]!.trim();
      if (trimmed === "{% rowheaders %}") {
        if (rowHeadersOpen === null) rowHeadersOpen = lineStart + index;
      } else if (trimmed === "{% endrowheaders %}") {
        if (rowHeadersOpen === null) add("rowheaders-unbalanced", index, "end without start");
        rowHeadersOpen = null;
      }
    }
    if (block.type === "footnoteDef") {
      const label = footnoteLabelOf(block);
      if (label && !definitions.has(label)) definitions.set(label, lineStart);
      lineStart += lines.length;
      continue;
    }
    if (block.type === "heading") {
      const range = blockContentRange(block);
      const text = block.source.slice(range.contentStart, range.contentEnd).trim();
      const level = Math.max(1, Math.min(6, Number(block.attrs.level ?? 1)));
      if (previousHeading > 0 && level > previousHeading + 1) {
        add("heading-level-skip", 0, `${previousHeading}->${level}`);
      }
      previousHeading = level;
      if (text) {
        const key = `${level}:${text.toLowerCase()}`;
        if (seenHeadings.has(key)) add("heading-duplicate", 0, text);
        seenHeadings.add(key);
      }
      lineStart += lines.length;
      continue;
    }
    if (
      block.type === "code" || block.type === "math" ||
      block.type === "html" || block.type === "frontMatter" ||
      block.type === "table" || block.type === "hr" ||
      block.type === "toc" || block.type === "blank" ||
      block.type === "linkDef"
    ) {
      lineStart += lines.length;
      continue;
    }
    const tokens = lexInline(block.source);
    visitTokens(tokens, (token) => {
      if (token.type === "image" && !(token.attrs.alt ?? "").trim()) {
        add("image-alt-missing", blockLineAt(block, token.start));
      }
      if (token.type === "link") {
        const start = token.attrs.labelStart ?? token.start + 1;
        const end = token.attrs.labelEnd ?? token.end;
        if (!block.source.slice(start, end).trim()) {
          add("link-label-empty", blockLineAt(block, token.start));
        }
      }
      if (token.type === "link" || token.type === "autolink") {
        const href = token.attrs.href ?? "";
        if (/^(?:javascript|vbscript|data):/i.test(href.trim())) {
          add("dangerous-link", blockLineAt(block, token.start), href);
        }
      }
      if (token.type === "footnoteRef") {
        references.push({
          label: token.attrs.label ?? "",
          line: lineStart + blockLineAt(block, token.start),
        });
      }
    });
    lineStart += lines.length;
  }
  if (rowHeadersOpen !== null) {
    issues.push({
      code: "rowheaders-unbalanced",
      line: rowHeadersOpen,
      detail: "missing end",
    });
  }
  const referenced = new Set(references.map((item) => item.label));
  for (const reference of references) {
    if (!definitions.has(reference.label)) {
      issues.push({
        code: "footnote-missing-definition",
        line: reference.line,
        detail: reference.label,
      });
    }
  }
  for (const [label, line] of definitions.entries()) {
    if (!referenced.has(label)) {
      issues.push({
        code: "footnote-missing-reference",
        line,
        detail: label,
      });
    }
  }
  return issues.sort((left, right) =>
    left.line - right.line || left.code.localeCompare(right.code),
  );
}

export function auditMarkdown(markdown: string): DocumentAuditIssue[] {
  return auditDocument(parseDocument(markdown));
}
