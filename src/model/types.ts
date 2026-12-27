export type BlockType =
  | "paragraph"
  | "heading"
  | "quote"
  | "listItem"
  | "code"
  | "math"
  | "table"
  | "hr"
  | "frontMatter"
  | "html"
  | "blank"
  | "footnoteDef"
  | "linkDef"
  | "toc";

export interface BlockAttrs {
  level?: number;
  ordered?: boolean;
  marker?: string;
  indent?: number;
  task?: boolean;
  checked?: boolean;
  lang?: string;
  info?: string;
  depth?: number;
  quoteDepth?: number;
  listIndent?: number;
  listHostId?: string;
  label?: string;
  definition?: boolean;
  setextLevel?: number;
}

export interface BlockNode {
  id: string;
  type: BlockType;
  source: string;
  attrs: BlockAttrs;
}

export interface DocumentModel {
  blocks: BlockNode[];
}

export interface SourceSelection {
  blockId: string;
  anchor: number;
  head: number;
}

export interface EditorSnapshot {
  markdown: string;
  selection: SourceSelection | null;
}

export type ImageSyntax = "markdown" | "reference" | "html";

export interface ImageRoot {
  prefix: string;
  base: string;
}

export interface PickedImage {
  src: string;
  alt?: string;
  title?: string;
  absolutePath?: string;
}

export interface ImageActionContext {
  src: string;
  alt: string;
  title?: string;
  syntax?: ImageSyntax;
  ref?: string;
  blockId: string;
  tokenStart: number;
  tokenEnd: number;
  copyTo?: string;
  rootUrl?: string;
  resolvedSrc?: string;
  absolutePath?: string;
  documentDir?: string;
  width?: string;
  height?: string;
  zoom?: number;
  align?: string;
  style?: string;
}

export interface ImageSaveContext {
  copyTo?: string;
  rootUrl?: string;
  documentDir?: string;
  imageRoots?: ImageRoot[];
}

export interface ImageUrlRequest {
  src: string;
  syntax: ImageSyntax;
  alt: string;
  title?: string;
  ref?: string;
  blockId: string;
  tokenStart: number;
  tokenEnd: number;
  documentDir?: string;
  rootUrl?: string;
  imageRoots?: ImageRoot[];
  kind: "empty" | "data" | "remote" | "local" | "root-relative" | "relative";
  absolutePath?: string;
}

export type ImageSourceInput =
  | { kind: "file"; file: File }
  | { kind: "path"; path: string }
  | { kind: "url"; url: string }
  | { kind: "base64"; data: string; ext?: string };

export interface EditorHost {
  pickImage?: () => Promise<PickedImage | null>;
  pickImages?: () => Promise<PickedImage[]>;
  openLink?: (href: string) => void | Promise<void>;
  saveImageFile?: (
    file: File,
    origin: "paste" | "drop",
    context?: ImageSaveContext,
  ) => Promise<PickedImage | null>;
  uploadImage?: (image: ImageActionContext) => Promise<PickedImage | null>;
  moveImage?: (image: ImageActionContext) => Promise<PickedImage | null>;
  copyImage?: (image: ImageActionContext) => Promise<PickedImage | null>;
  renameImage?: (image: ImageActionContext) => Promise<PickedImage | null>;
  deleteImage?: (image: ImageActionContext) => Promise<boolean>;
  deleteImageFile?: (image: ImageActionContext) => Promise<boolean>;
  resolveImageUrl?: (
    request: ImageUrlRequest,
  ) => string | Promise<string>;
  placeImage?: (
    source: ImageSourceInput,
    origin: "paste" | "drop",
    context?: ImageSaveContext,
  ) => Promise<PickedImage | null>;
  copyImageContent?: (image: ImageActionContext) => Promise<boolean>;
  revealImage?: (image: ImageActionContext) => Promise<boolean>;
  openImage?: (image: ImageActionContext) => Promise<boolean>;
  getImagePixelRatio?: (
    image: ImageActionContext,
  ) => Promise<number | null> | number | null;
  documentDir?: string;
  rootUrl?: string;
  imageRoots?: ImageRoot[];
}
