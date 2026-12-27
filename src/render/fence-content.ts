import {
  fenceEnd,
  fenceStart,
  mathFenceLine,
} from "../model/markers.ts";
import { splitBlockLines } from "../model/prefix.ts";
import type { BlockNode } from "../model/types.ts";

export function fenceInnerContent(block: BlockNode): string {
  const layout = splitBlockLines(block.source, block.attrs);
  const lines = layout.lines;
  if (block.type === "math") {
    if (lines.length >= 2 && mathFenceLine(lines[0]!)) {
      const closed = mathFenceLine(lines[lines.length - 1]!);
      return lines.slice(1, closed ? -1 : undefined).join("\n");
    }
    const startAt = (lines[0] ?? "").indexOf("\\[");
    if (startAt >= 0) {
      const restFirst = lines[0]!.slice(startAt + 2);
      if (lines.length === 1) return restFirst.replace(/\\\]\s*$/, "");
      const last = lines[lines.length - 1] ?? "";
      const endAt = last.lastIndexOf("\\]");
      const lastBody = endAt >= 0 ? last.slice(0, endAt) : last;
      return [restFirst, ...lines.slice(1, -1), lastBody].join("\n");
    }
    return lines.join("\n");
  }
  const open = fenceStart(lines[0] ?? "");
  if (!open || lines.length < 2) return lines.slice(1).join("\n");
  const closed = fenceEnd(lines[lines.length - 1]!, open);
  return lines.slice(1, closed ? -1 : undefined).join("\n");
}

export function hiddenRaw(doc: Document, source: string): HTMLSpanElement {
  const raw = doc.createElement("span");
  raw.className = "ne-meta md-meta ne-derived-raw";
  raw.textContent = source;
  return raw;
}
