import type { DocumentModel, EditorHost } from "../model/types.ts";
import { outlineEntries } from "../render/block-renderer.ts";

export function activateEditorLink(
  doc: DocumentModel,
  host: EditorHost,
  blockElements: Map<string, HTMLElement>,
  href: string,
  select: (blockId: string, anchor: number, head: number) => boolean,
): boolean {
  const clean = href.trim();
  if (clean.startsWith("#")) {
    let slug = clean.slice(1);
    try {
      slug = decodeURIComponent(slug);
    } catch {
      return false;
    }
    const entry = outlineEntries(doc.blocks).find((item) => item.slug === slug);
    if (!entry) return false;
    select(entry.blockId, 0, 0);
    blockElements.get(entry.blockId)?.scrollIntoView({ block: "start" });
    return true;
  }
  if (/^(javascript|vbscript|data):/i.test(clean)) return false;
  if (host.openLink) {
    void host.openLink(clean);
    return true;
  }
  if (typeof window !== "undefined") {
    window.open(clean, "_blank", "noopener");
  }
  return true;
}
