import type { BlockNode, BlockType, DocumentModel } from "./types.ts";

let nextBlockNumber = 1;

export function createBlockId(): string {
  const id = `b${nextBlockNumber}`;
  nextBlockNumber += 1;
  return id;
}

export function resetBlockIds(value = 1): void {
  nextBlockNumber = value;
}

export function makeBlock(
  type: BlockType,
  source: string,
  attrs: BlockNode["attrs"] = {},
): BlockNode {
  return { id: createBlockId(), type, source, attrs };
}

export function serializeDocument(doc: DocumentModel): string {
  return doc.blocks.map((block) => block.source).join("\n");
}

export function cloneDocument(doc: DocumentModel): DocumentModel {
  return {
    blocks: doc.blocks.map((block) => ({
      id: block.id,
      type: block.type,
      source: block.source,
      attrs: { ...block.attrs },
    })),
  };
}

export function blockIndexById(doc: DocumentModel, id: string): number {
  return doc.blocks.findIndex((block) => block.id === id);
}

export function findBlock(doc: DocumentModel, id: string): BlockNode | null {
  return doc.blocks.find((block) => block.id === id) ?? null;
}

export function ensureDocument(doc: DocumentModel): DocumentModel {
  if (doc.blocks.length > 0) return doc;
  return {
    blocks: [
      {
        id: createBlockId(),
        type: "paragraph",
        source: "",
        attrs: {},
      },
    ],
  };
}
