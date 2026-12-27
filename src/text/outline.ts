import { parseDocument } from "../parse/block-parser.ts";
import type { DocumentModel } from "../model/types.ts";
import { outlineEntries, type OutlineEntry } from "../render/block-renderer.ts";

export function documentOutline(
  source: string | DocumentModel,
): OutlineEntry[] {
  const blocks =
    typeof source === "string" ? parseDocument(source).blocks : source.blocks;
  return outlineEntries(blocks);
}

export type { OutlineEntry };
