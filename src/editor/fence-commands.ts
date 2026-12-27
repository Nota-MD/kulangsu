import { fenceHeaderParts } from "../model/markers.ts";
import { splitLinePrefix } from "../model/prefix.ts";
import type { BlockAttrs, DocumentModel } from "../model/types.ts";
import { replaceBlockSource, type CommandOutcome } from "./block-commands.ts";

export function commitFenceHeader(
  doc: DocumentModel,
  blockId: string,
  language?: string,
): CommandOutcome | null {
  const block = doc.blocks.find((item) => item.id === blockId);
  if (!block || block.type !== "code") return null;
  const parts = fenceHeaderParts(block.source);
  if (!parts) return null;
  const lang = (language ?? parts.info.trim()).trim();
  const open = `${parts.leading}${parts.marker}${lang}`;
  const close = `${parts.leading}${parts.marker}`;
  const nextSource = `${open}\n${close}\n`;
  const caret = open.length + 1;
  return replaceBlockSource(doc, blockId, nextSource, caret);
}

export function setFenceLanguage(
  source: string,
  language: string,
  attrs: BlockAttrs = {},
): string {
  const lines = source.split("\n");
  const first = lines[0] ?? "";
  const parts = splitLinePrefix(first, attrs);
  const match = /^( {0,3})(`{3,}|~{3,})(.*)$/.exec(parts.content);
  if (!match) return source;
  const rest = (match[3] ?? "").trimStart();
  const token = /^\S+/.exec(rest)?.[0] ?? "";
  const tail = token ? rest.slice(token.length) : "";
  lines[0] = `${parts.prefix}${match[1]}${match[2]}${language.trim()}${tail}`;
  return lines.join("\n");
}
