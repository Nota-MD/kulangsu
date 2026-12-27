import type {
  EditorHost, ImageRoot, ImageSaveContext, PickedImage,
} from "../model/types.ts";
import { resolveImagePathForInsert } from "../render/image-resolve.ts";
import { markdownImageMarkup } from "./image-source.ts";
import { parseHtmlImgAttributes } from "../parse/image-syntax.ts";

const IMAGE_EXTENSIONS = new Set([
  "png", "jpg", "jpeg", "jfif", "bmp", "svg", "tiff", "tif",
  "webp", "gif", "avif", "ico",
]);

export interface ImageClipboardDeps {
  documentDir?: string;
  rootUrl?: string;
  copyTo?: string;
  imageRoots?: ImageRoot[];
  saveImageFile?: (
    file: File,
    origin: "paste" | "drop",
    context?: ImageSaveContext,
  ) => Promise<PickedImage | null>;
  placeImage?: EditorHost["placeImage"];
  insertImages: (images: PickedImage[]) => void;
}

export function isImageFile(file: File): boolean {
  if (file.type.startsWith("image/")) return true;
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  return IMAGE_EXTENSIONS.has(ext);
}

export function imageFilesFromTransfer(
  transfer: DataTransfer | null | undefined,
): File[] {
  if (!transfer?.files) return [];
  return Array.from(transfer.files).filter(isImageFile);
}

export function imageAltFromSource(src: string, fallback = "image"): string {
  const clean = src.split(/[?#]/, 1)[0] ?? src;
  const base = clean.split(/[\\/]/).pop() ?? "";
  const withoutExt = base.replace(/^\.+/, "").replace(/\.[^.]+$/, "");
  return withoutExt.trim() || fallback;
}

export function insertImageMarkdowns(
  images: PickedImage[],
  documentDir?: string,
  rootUrl?: string,
  escapeUrl = false,
): string {
  return images
    .filter((image) => image.src.trim().length > 0)
    .map((image) => {
      const src = resolveImagePathForInsert(image.src, {
        documentDir,
        rootUrl,
        escapeUrl,
      });
      const alt = image.alt?.trim() || imageAltFromSource(image.src);
      return markdownImageMarkup(src, alt, image.title?.trim() || "");
    })
    .join("\n\n");
}

async function saveImageFileFor(
  file: File,
  origin: "paste" | "drop",
  deps: ImageClipboardDeps,
): Promise<PickedImage | null> {
  const context: ImageSaveContext = {
    copyTo: deps.copyTo,
    rootUrl: deps.rootUrl,
    documentDir: deps.documentDir,
    imageRoots: deps.imageRoots,
  };
  if (deps.placeImage) {
    const placed = await deps.placeImage(
      { kind: "file", file }, origin, context,
    );
    if (placed && placed.src.trim()) return placed;
  }
  if (!deps.saveImageFile) return null;
  return deps.saveImageFile(file, origin, context);
}

export async function insertImageFiles(
  files: File[],
  origin: "paste" | "drop",
  deps: ImageClipboardDeps,
): Promise<boolean> {
  const picked: PickedImage[] = [];
  for (const file of files) {
    const result = await saveImageFileFor(file, origin, deps);
    if (result && result.src.trim()) {
      if (!result.alt?.trim()) {
        result.alt = file.name.replace(/^\.+/, "").replace(/\.[^.]+$/, "") ||
          origin;
      }
      picked.push(result);
    }
  }
  if (picked.length === 0) return false;
  deps.insertImages(picked);
  return true;
}

function dataUrlToFile(dataUrl: string, name: string): File | null {
  const match = /^data:([^;,]+)?(?:;base64)?,(.*)$/s.exec(dataUrl);
  if (!match) return null;
  const mime = match[1] || "application/octet-stream";
  const body = match[2] ?? "";
  try {
    let bytes: Uint8Array;
    if (/;base64/i.test(dataUrl.slice(0, dataUrl.indexOf(",")))) {
      const binary = atob(body);
      bytes = new Uint8Array(binary.length);
      for (let index = 0; index < binary.length; index += 1) {
        bytes[index] = binary.charCodeAt(index);
      }
    } else {
      const text = decodeURIComponent(body);
      bytes = new TextEncoder().encode(text);
    }
    return new File([bytes as unknown as BlobPart], name, { type: mime });
  } catch {
    return null;
  }
}

export interface HtmlImageCandidate {
  src: string;
  alt: string;
  title: string;
}

export function htmlOnlyImages(html: string): HtmlImageCandidate[] | null {
  if (!html || !/<img\b/i.test(html)) return null;
  if (typeof document === "undefined") {
    let rest = html.replace(/<img\b[^>]*>/gi, "");
    rest = rest.replace(/<\/?(?:p|div|span|a|br|picture|source|figure)\b[^>]*>/gi, "");
    rest = rest.replace(/<source\b[^>]*>/gi, "");
    if (rest.trim().length > 0 || /<[a-z]/i.test(rest)) return null;
    const images: HtmlImageCandidate[] = [];
    for (const match of html.matchAll(/<img\b[^>]*>/gi)) {
      const start = match.index ?? 0;
      const end = start + match[0].length;
      const attrs = parseHtmlImgAttributes(html, start, end);
      const value = (name: string): string =>
        attrs.find((attr) => attr.name === name)?.value ?? "";
      images.push({ src: value("src"), alt: value("alt"), title: value("title") });
    }
    return images.length > 0 ? images : null;
  }
  const template = document.createElement("template");
  template.innerHTML = html;
  const text = (template.content.textContent ?? "").trim();
  if (text.length > 0) return null;
  const allowed = new Set([
    "img", "p", "div", "span", "a", "br", "picture", "source", "figure",
  ]);
  for (const element of Array.from(template.content.querySelectorAll("*"))) {
    if (!allowed.has(element.tagName.toLowerCase())) return null;
  }
  const images = Array.from(template.content.querySelectorAll("img"));
  if (images.length === 0) return null;
  return images.map((image) => ({
    src: image.getAttribute("src") ?? "",
    alt: image.getAttribute("alt") ?? "",
    title: image.getAttribute("title") ?? "",
  }));
}

export async function insertHtmlOnlyImages(
  html: string,
  origin: "paste" | "drop",
  deps: ImageClipboardDeps,
): Promise<boolean> {
  const candidates = htmlOnlyImages(html);
  if (!candidates) return false;
  const picked: PickedImage[] = [];
  for (const candidate of candidates) {
    const src = candidate.src.trim();
    if (!src) continue;
    const alt = candidate.alt.trim() || imageAltFromSource(src);
    if (/^blob:/i.test(src) && deps.placeImage) {
      try {
        const response = await fetch(src);
        const blob = await response.blob();
        const file = new File(
          [blob],
          `${alt || "image"}.${(blob.type.split("/")[1] ?? "png").replace("+xml", "")}`,
          { type: blob.type },
        );
        const placed = await saveImageFileFor(file, origin, deps);
        if (placed?.src.trim()) {
          placed.alt = placed.alt?.trim() || alt;
          picked.push(placed);
          continue;
        }
      } catch {
        // Fall back to inserting the source URL directly.
      }
    }
    if (/^data:/i.test(src) && deps.placeImage) {
      const ext = (src.slice(5).split(/[;,]/)[0] ?? "png").split("/")[1] ?? "png";
      const file = dataUrlToFile(src, `${alt || "image"}.${ext}`);
      if (file) {
        const placed = await saveImageFileFor(file, origin, deps);
        if (placed?.src.trim()) {
          placed.alt = placed.alt?.trim() || alt;
          picked.push(placed);
          continue;
        }
      }
    }
    const resolved = resolveImagePathForInsert(src, {
      documentDir: deps.documentDir,
      rootUrl: deps.rootUrl,
    });
    picked.push({ src: resolved, alt, title: candidate.title });
  }
  if (picked.length === 0) return false;
  deps.insertImages(picked);
  return true;
}

export function uriImageSources(uriList: string): string[] {
  const urls: string[] = [];
  for (const line of uriList.split(/\r?\n/)) {
    const value = line.trim();
    if (!value || value.startsWith("#")) continue;
    const lower = value.toLowerCase();
    const isImageUrl = /^(?:https?|ftp|file):/i.test(value) &&
      (/\.(?:png|jpe?g|jfif|gif|webp|svg|bmp|tiff?|avif)(?:[?#]|$)/i.test(lower) ||
        /^data:image\//i.test(value));
    if (/^data:image\//i.test(value) || isImageUrl) urls.push(value);
  }
  return urls;
}

export function insertUriImages(
  uriList: string,
  deps: ImageClipboardDeps,
): boolean {
  const urls = uriImageSources(uriList).map((src) => ({
    src,
    alt: imageAltFromSource(src),
  }));
  if (urls.length === 0) return false;
  deps.insertImages(urls);
  return true;
}
