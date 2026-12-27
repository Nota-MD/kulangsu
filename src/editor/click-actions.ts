import type { DocumentModel, EditorHost } from "../model/types.ts";
import {
  handleMediaClick,
  planPickedImage,
  type TokenTarget,
} from "./media-actions.ts";

export interface ClickActionDeps {
  doc: DocumentModel;
  host: EditorHost;
  select(selection: { blockId: string; anchor: number; head: number }): boolean;
  toggleTask(blockId: string): void;
  activateLink(href: string): boolean;
  tableAction(action: string): void;
  record(): void;
  applySource(plan: {
    blockId: string;
    newSource: string;
    anchor: number;
    head: number;
  }): void;
  hasBlock(blockId: string): boolean;
  finishRawBlock(blockId: string): void;
}

async function pickImage(
  target: TokenTarget,
  deps: ClickActionDeps,
): Promise<void> {
  if (!deps.host.pickImage) return;
  const picked = await deps.host.pickImage();
  if (!picked) return;
  const plan = planPickedImage(target, picked);
  if (!plan || !deps.hasBlock(plan.blockId)) return;
  deps.record();
  deps.applySource(plan);
}

export function handleBlockClick(
  event: MouseEvent,
  deps: ClickActionDeps,
): boolean {
  return handleMediaClick(event, {
    doc: deps.doc,
    select: deps.select,
    pick: (target) => void pickImage(target, deps),
    toggleTask: deps.toggleTask,
    activateLink: deps.activateLink,
    tableAction: deps.tableAction,
    finishRawBlock: deps.finishRawBlock,
  });
}
