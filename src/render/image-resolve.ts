import type { ImageRoot } from "../model/types.ts";

export type ImageKind =
  | "empty"
  | "data"
  | "remote"
  | "local"
  | "root-relative"
  | "relative";

export interface ImageResolveContext {
  documentDir?: string;
  rootUrl?: string;
  imageRoots?: ImageRoot[];
  useRelativePath?: boolean;
  addDotSlash?: boolean;
  escapeUrl?: boolean;
  cacheBust?: number;
}

export interface ResolvedImage {
  kind: ImageKind;
  raw: string;
  loadUrl: string;
  absolutePath?: string;
}

const SAFE_SCHEME = /^(?:https?|ftp|file):/i;
const ANY_SCHEME = /^[a-z][a-z0-9+.-]*:/i;

function encodeUrl(value: string): string {
  return value
    .replace(/\\/g, "/")
    .replace(/ /g, "%20")
    .replace(/"/g, "%22")
    .replace(/</g, "%3C")
    .replace(/>/g, "%3E")
    .replace(/`/g, "%60");
}

function hasScheme(value: string): boolean {
  return ANY_SCHEME.test(value);
}

function normalizePath(path: string): string {
  const unc = path.startsWith("//");
  const windowsDrive = /^[A-Za-z]:\//.test(path);
  const absolute = path.startsWith("/") || windowsDrive;
  const parts = path.replace(/\\/g, "/").split("/");
  const output: string[] = [];
  for (let index = 0; index < parts.length; index += 1) {
    const part = parts[index]!;
    if (part === "" && index === 0) {
      if (!unc) output.push("");
      continue;
    }
    if (part === "" || part === ".") continue;
    if (part === "..") {
      if (output.length > (absolute ? 1 : 0) && output[output.length - 1] !== "..") {
        output.pop();
      } else if (!absolute) {
        output.push("..");
      }
      continue;
    }
    output.push(part);
  }
  const joined = output.join("/");
  if (unc) return `//${output.join("/")}`;
  if (absolute && !joined.startsWith("/") && !windowsDrive) {
    return `/${joined}`;
  }
  return joined;
}

function joinLocal(base: string, relative: string): string {
  const cleanBase = base.replace(/\\/g, "/").replace(/\/+$/, "");
  const cleanTail = relative.replace(/\\/g, "/").replace(/^\/+/, "");
  if (cleanBase.startsWith("file://")) {
    return normalizePath(`${cleanBase.slice("file://".length)}/${cleanTail}`);
  }
  return normalizePath(`${cleanBase}/${cleanTail}`);
}

function joinRoot(base: string, tail: string): string {
  const cleanBase = base.trim().replace(/\/+$/, "");
  const normalizedTail = tail
    ? tail.startsWith("/") ? tail : `/${tail}`
    : "";
  if (/^[a-z][a-z0-9+.-]*:/i.test(cleanBase) || cleanBase.startsWith("//")) {
    return `${cleanBase}${normalizedTail}`;
  }
  const joined = `${cleanBase}${normalizedTail}`;
  if (joined.startsWith("/")) return `file://${joined}`;
  return joined || base.trim();
}

function resolveWithRoots(
  raw: string,
  context: ImageResolveContext,
): string | null {
  const clean = raw.trim();
  const roots = [...(context.imageRoots ?? [])]
    .filter((root) => root.prefix && root.base)
    .sort((left, right) => right.prefix.length - left.prefix.length);
  for (const root of roots) {
    const prefix = root.prefix.startsWith("/")
      ? root.prefix
      : `/${root.prefix}`;
    if (prefix === "/") {
      if (clean.startsWith("/")) {
        if (context.documentDir && !hasScheme(root.base) && !root.base.startsWith("//")) {
          if (root.base.startsWith("/")) {
            return `file://${joinLocal(root.base, clean)}`;
          }
          const basePath = joinLocal(context.documentDir, root.base);
          return `file://${joinLocal(basePath, clean)}`;
        }
        return joinRoot(root.base, clean);
      }
      continue;
    }
    const trimmedPrefix = prefix.replace(/\/+$/, "");
    if (clean === trimmedPrefix) {
      return joinRoot(root.base, "");
    }
    if (clean.startsWith(`${trimmedPrefix}/`)) {
      const tail = clean.slice(trimmedPrefix.length);
      if (context.documentDir && !hasScheme(root.base) && !root.base.startsWith("//")) {
        if (root.base.startsWith("/")) {
          return `file://${joinLocal(root.base, tail)}`;
        }
        const basePath = joinLocal(context.documentDir, root.base);
        return `file://${joinLocal(basePath, tail)}`;
      }
      return joinRoot(root.base, tail);
    }
  }
  const rootUrl = context.rootUrl?.trim() ?? "";
  if (!rootUrl || !clean.startsWith("/")) return null;
  if (
    context.documentDir && !hasScheme(rootUrl) && !rootUrl.startsWith("//") &&
    !rootUrl.startsWith("/")
  ) {
    const basePath = joinLocal(context.documentDir, rootUrl);
    return `file://${joinLocal(basePath, clean)}`;
  }
  return joinRoot(rootUrl, clean);
}

export function stripCacheQuery(url: string): string {
  return url.replace(/[?&]lastModify=[^&#]*/g, "")
    .replace(/\?$/, "")
    .replace(/&$/, "");
}

export function withCacheQuery(url: string, cacheBust?: number): string {
  if (!cacheBust || !url) return url;
  const clean = stripCacheQuery(url);
  const hashIndex = clean.indexOf("#");
  const base = hashIndex >= 0 ? clean.slice(0, hashIndex) : clean;
  const hash = hashIndex >= 0 ? clean.slice(hashIndex) : "";
  const separator = base.includes("?") ? "&" : "?";
  return `${base}${separator}lastModify=${Math.floor(cacheBust)}${hash}`;
}

export function resolveImageLocation(
  rawSrc: string,
  context: ImageResolveContext = {},
): ResolvedImage {
  const raw = rawSrc.trim();
  if (!raw) {
    return { kind: "empty", raw: rawSrc, loadUrl: "" };
  }
  if (/^data:/i.test(raw)) {
    return { kind: "data", raw: rawSrc, loadUrl: raw };
  }
  if (/^(?:javascript|vbscript):/i.test(raw)) {
    return { kind: "remote", raw: rawSrc, loadUrl: "" };
  }
  if (raw.startsWith("//")) {
    return { kind: "remote", raw: rawSrc, loadUrl: raw };
  }
  if (SAFE_SCHEME.test(raw)) {
    return {
      kind: /^file:/i.test(raw) ? "local" : "remote",
      raw: rawSrc,
      loadUrl: withCacheQuery(raw, context.cacheBust),
    };
  }
  if (hasScheme(raw)) {
    return { kind: "remote", raw: rawSrc, loadUrl: raw };
  }
  const rooted = resolveWithRoots(raw, context);
  if (rooted !== null) {
    const encoded = context.escapeUrl ? encodeUrl(rooted) : rooted;
    const url = withCacheQuery(encoded, context.cacheBust);
    const absolutePath = rooted.startsWith("file:///")
      ? decodeURIComponentSafe(rooted.slice("file://".length))
      : undefined;
    return {
      kind: "root-relative",
      raw: rawSrc,
      loadUrl: url,
      ...(absolutePath ? { absolutePath } : {}),
    };
  }
  if (raw.startsWith("/")) {
    if (context.documentDir) {
      const url = `file://${normalizePath(raw)}`;
      return {
        kind: "local",
        raw: rawSrc,
        loadUrl: withCacheQuery(
          context.escapeUrl ? encodeUrl(url) : url,
          context.cacheBust,
        ),
        absolutePath: normalizePath(raw),
      };
    }
    return { kind: "root-relative", raw: rawSrc, loadUrl: raw };
  }
  if (context.documentDir) {
    const absolute = context.documentDir.startsWith("file://")
      ? joinLocal(context.documentDir, raw)
      : joinLocal(context.documentDir, raw);
    const url = `file://${absolute}`;
    return {
      kind: "relative",
      raw: rawSrc,
      loadUrl: withCacheQuery(
        context.escapeUrl ? encodeUrl(url) : url,
        context.cacheBust,
      ),
      absolutePath: absolute,
    };
  }
  return { kind: "relative", raw: rawSrc, loadUrl: raw };
}

function decodeURIComponentSafe(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function resolveImagePathForInsert(
  rawSrc: string,
  context: ImageResolveContext = {},
): string {
  const raw = rawSrc.trim();
  if (!raw) return rawSrc;
  if (/^(?:data|https?|ftp|file):/i.test(raw) || raw.startsWith("//")) {
    return raw;
  }
  let value = raw.replace(/\\/g, "/");
  if (context.useRelativePath && context.documentDir) {
    const base = context.documentDir.replace(/\\/g, "/").replace(/\/+$/, "");
    if (value.startsWith(`${base}/`)) {
      value = value.slice(base.length + 1);
    } else if (value.startsWith("/")) {
      const relative = normalizePath(value);
      value = relative;
    }
    if (context.addDotSlash && !value.startsWith("./") && !value.startsWith("../") && !value.startsWith("/")) {
      value = `./${value}`;
    }
  }
  if (context.rootUrl && value.startsWith("/")) {
    return value;
  }
  return context.escapeUrl ? encodeUrl(value) : value;
}
