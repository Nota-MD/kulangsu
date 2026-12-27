import type { EditorSnapshot } from "../model/types.ts";

export class EditHistory {
  private past: EditorSnapshot[] = [];
  private future: EditorSnapshot[] = [];
  private lastAt = 0;
  private lastKind = "";

  clear(): void {
    this.past = [];
    this.future = [];
    this.lastAt = 0;
    this.lastKind = "";
  }

  record(snapshot: EditorSnapshot, kind = "input", now = Date.now()): void {
    const grouped =
      kind === "input" &&
      this.lastKind === "input" &&
      now - this.lastAt < 500 &&
      this.past.length > 0;
    if (!grouped) this.past.push(snapshot);
    this.future = [];
    this.lastAt = now;
    this.lastKind = kind;
  }

  undo(current: EditorSnapshot): EditorSnapshot | null {
    const previous = this.past.pop();
    if (!previous) return null;
    this.future.push(current);
    this.lastAt = 0;
    this.lastKind = "";
    return previous;
  }

  redo(current: EditorSnapshot): EditorSnapshot | null {
    const next = this.future.pop();
    if (!next) return null;
    this.past.push(current);
    this.lastAt = 0;
    this.lastKind = "";
    return next;
  }

  canUndo(): boolean {
    return this.past.length > 0;
  }

  canRedo(): boolean {
    return this.future.length > 0;
  }
}
