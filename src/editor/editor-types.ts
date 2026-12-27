import type {
  DocumentModel, EditorHost, ImageRoot, SourceSelection,
} from "../model/types.ts";
import type { EditorSettingsOptions } from "./editor-settings.ts";
import type { HtmlExportOptions } from "../export/html-export.ts";
import type { WordCountStats } from "../text/word-count.ts";
import type { ImageMenuRequest } from "./image-menu.ts";
import type { ReviewMode } from "./review.ts";

export interface EditorOptions extends EditorSettingsOptions {
  root: HTMLElement;
  initialMarkdown?: string;
  applyDocumentSettings?: boolean;
  host?: EditorHost;
  themeCss?: string;
  themeUrl?: string;
  showLineNumbers?: boolean;
  documentDir?: string;
  imageRootUrl?: string;
  imageRoots?: ImageRoot[];
  onImageContextMenu?: (request: ImageMenuRequest) => void;
  onChange?: (markdown: string) => void;
}

export interface EditorHandle {
  getMarkdown(): string;
  setMarkdown(markdown: string): void;
  replaceDocument(markdown: string): boolean;
  showReview(proposedMarkdown: string, mode?: ReviewMode): void;
  setReviewMode(mode: ReviewMode): void;
  closeReview(): void;
  setShowLineNumbers(enabled: boolean): void;
  setCodeLineWrap(enabled: boolean): void;
  setCodeIndentSize(size: number): void;
  updateSettings(options: Partial<EditorSettingsOptions>): void;
  copyCode(): Promise<boolean>;
  focus(): void;
  getSelection(): SourceSelection | null;
  setSelection(blockId: string, anchor: number, head?: number): boolean;
  runCommand(name: string, payload?: unknown): boolean;
  undo(): boolean;
  redo(): boolean;
  getDocument(): DocumentModel;
  exportHtml(options?: Omit<HtmlExportOptions, "markdown" | "doc">): Promise<string>;
  getOutline(): Array<{ blockId: string; level: number; text: string; slug: string }>;
  getWordCount(selectionOnly?: boolean): WordCountStats;
  insertLocalImages(): Promise<boolean>;
  runImageAction(action: string): Promise<boolean>;
  refreshImages(): void;
  destroy(): void;
}
