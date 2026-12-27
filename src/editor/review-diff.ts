import type { BlockNode } from "../model/types.ts";

const CELL_LIMIT = 4_000_000;
const TOKEN = /\s+|[A-Za-z0-9_]+|./gu;

export type InlineDiffPart =
  | { readonly kind: "same"; readonly from: number; readonly to: number }
  | { readonly kind: "delete"; readonly from: number; readonly to: number }
  | { readonly kind: "insert"; readonly at: number; readonly text: string };

interface Token {
  readonly text: string;
  readonly from: number;
  readonly to: number;
}

function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  for (const match of text.matchAll(TOKEN)) {
    const value = match[0];
    const from = match.index ?? 0;
    tokens.push({ text: value, from, to: from + value.length });
  }
  return tokens;
}

export function inlineDiff(
  oldText: string,
  newText: string,
): InlineDiffPart[] | null {
  if (oldText === newText) return [];
  const oldTokens = tokenize(oldText);
  const newTokens = tokenize(newText);
  let head = 0;
  while (head < oldTokens.length && head < newTokens.length &&
    oldTokens[head]?.text === newTokens[head]?.text) head += 1;
  let tail = 0;
  while (tail < oldTokens.length - head && tail < newTokens.length - head &&
    oldTokens[oldTokens.length - 1 - tail]?.text ===
      newTokens[newTokens.length - 1 - tail]?.text) tail += 1;
  const oldMiddle = oldTokens.slice(head, oldTokens.length - tail);
  const newMiddle = newTokens.slice(head, newTokens.length - tail);
  if (oldMiddle.length * newMiddle.length > CELL_LIMIT) return null;
  const width = newMiddle.length + 1;
  const table = new Int32Array((oldMiddle.length + 1) * width);
  for (let row = oldMiddle.length - 1; row >= 0; row -= 1) {
    for (let column = newMiddle.length - 1; column >= 0; column -= 1) {
      const below = table[(row + 1) * width + column]!;
      const right = table[row * width + (column + 1)]!;
      table[row * width + column] =
        oldMiddle[row]?.text === newMiddle[column]?.text
          ? below + 1
          : Math.max(below, right);
    }
  }
  const parts: InlineDiffPart[] = [];
  const push = (kind: "same" | "delete", token: Token | undefined): void => {
    if (!token) return;
    const last = parts[parts.length - 1];
    if (last && last.kind === kind && last.to === token.from) {
      parts[parts.length - 1] = { kind, from: last.from, to: token.to };
    } else {
      parts.push({ kind, from: token.from, to: token.to });
    }
  };
  for (let index = 0; index < head; index += 1) push("same", oldTokens[index]);
  let oldIndex = 0;
  let newIndex = 0;
  let insertAt = -1;
  let inserted = "";
  let oldOffset = oldMiddle[0]?.from ?? oldTokens[head]?.from ?? oldText.length;
  const flushInsert = (): void => {
    if (inserted) parts.push({ kind: "insert", at: insertAt, text: inserted });
    inserted = "";
    insertAt = -1;
  };
  while (oldIndex < oldMiddle.length && newIndex < newMiddle.length) {
    if (oldMiddle[oldIndex]?.text === newMiddle[newIndex]?.text) {
      flushInsert();
      push("same", oldMiddle[oldIndex]);
      oldOffset = oldMiddle[oldIndex]?.to ?? oldOffset;
      oldIndex += 1;
      newIndex += 1;
    } else if (table[(oldIndex + 1) * width + newIndex]! >=
      table[oldIndex * width + (newIndex + 1)]!) {
      flushInsert();
      push("delete", oldMiddle[oldIndex]);
      oldOffset = oldMiddle[oldIndex]?.to ?? oldOffset;
      oldIndex += 1;
    } else {
      const token = newMiddle[newIndex];
      if (insertAt < 0) insertAt = oldOffset;
      inserted += token?.text ?? "";
      newIndex += 1;
    }
  }
  while (oldIndex < oldMiddle.length) {
    flushInsert();
    push("delete", oldMiddle[oldIndex]);
    oldOffset = oldMiddle[oldIndex]?.to ?? oldOffset;
    oldIndex += 1;
  }
  while (newIndex < newMiddle.length) {
    if (insertAt < 0) insertAt = oldOffset;
    inserted += newMiddle[newIndex]?.text ?? "";
    newIndex += 1;
  }
  flushInsert();
  for (let index = oldTokens.length - tail; index < oldTokens.length; index += 1) {
    push("same", oldTokens[index]);
  }
  return parts;
}

export type BlockStep =
  | { readonly kind: "same"; readonly block: BlockNode }
  | { readonly kind: "change"; readonly oldBlock: BlockNode; readonly newBlock: BlockNode }
  | { readonly kind: "delete"; readonly block: BlockNode }
  | { readonly kind: "add"; readonly block: BlockNode };

function blockKey(block: BlockNode): string {
  return `${block.type}\u0000${block.source}\u0000${JSON.stringify(block.attrs)}`;
}

export function diffBlockSteps(
  oldBlocks: readonly BlockNode[],
  newBlocks: readonly BlockNode[],
): BlockStep[] {
  const n = oldBlocks.length;
  const m = newBlocks.length;
  if (n * m > CELL_LIMIT) {
    return [
      ...oldBlocks.map((block): BlockStep => ({ kind: "delete", block })),
      ...newBlocks.map((block): BlockStep => ({ kind: "add", block })),
    ];
  }
  const width = m + 1;
  const table = new Int32Array((n + 1) * width);
  const keys = newBlocks.map(blockKey);
  for (let row = n - 1; row >= 0; row -= 1) {
    const key = blockKey(oldBlocks[row]!);
    for (let column = m - 1; column >= 0; column -= 1) {
      const below = table[(row + 1) * width + column]!;
      const right = table[row * width + (column + 1)]!;
      table[row * width + column] = key === keys[column]
        ? below + 1
        : Math.max(below, right);
    }
  }
  const steps: BlockStep[] = [];
  const pendingOld: BlockNode[] = [];
  const pendingNew: BlockNode[] = [];
  const flush = (): void => {
    let index = 0;
    while (index < pendingOld.length || index < pendingNew.length) {
      const oldBlock = pendingOld[index];
      const newBlock = pendingNew[index];
      if (oldBlock && newBlock) {
        if (oldBlock.type === newBlock.type) {
          steps.push({ kind: "change", oldBlock, newBlock });
        } else {
          steps.push({ kind: "delete", block: oldBlock });
          steps.push({ kind: "add", block: newBlock });
        }
      } else if (oldBlock) steps.push({ kind: "delete", block: oldBlock });
      else if (newBlock) steps.push({ kind: "add", block: newBlock });
      index += 1;
    }
    pendingOld.length = 0;
    pendingNew.length = 0;
  };
  let row = 0;
  let column = 0;
  while (row < n && column < m) {
    if (blockKey(oldBlocks[row]!) === keys[column]) {
      flush();
      steps.push({ kind: "same", block: oldBlocks[row]! });
      row += 1;
      column += 1;
    } else if (table[(row + 1) * width + column]! >=
      table[row * width + (column + 1)]!) {
      pendingOld.push(oldBlocks[row]!);
      row += 1;
    } else {
      pendingNew.push(newBlocks[column]!);
      column += 1;
    }
  }
  while (row < n) pendingOld.push(oldBlocks[row++]!);
  while (column < m) pendingNew.push(newBlocks[column++]!);
  flush();
  return steps;
}
