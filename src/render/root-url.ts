import type { BlockNode, ImageRoot } from "../model/types.ts";
import { parseFrontMatter } from "../parse/front-matter.ts";
import { resolveImageLocation } from "./image-resolve.ts";

export { parseFrontMatter } from "../parse/front-matter.ts";
export type { FrontMatterMap } from "../parse/front-matter.ts";
export type { ImageRoot } from "../model/types.ts";

export function rootUrlFromBlocks(blocks: BlockNode[]): string {
  const map = parseFrontMatter(blocks);
  return (
    map["kulangsu.root-url"] ||
    map["kulangsu-root-url"] ||
    map["kulangsu-rooturl"] ||
    map["typora-root-url"] ||
    ""
  );
}

export function resolveImageSrc(
  src: string,
  rootUrl: string,
  imageRoots: ImageRoot[] = [],
): string {
  return resolveImageLocation(src, { rootUrl, imageRoots }).loadUrl;
}
