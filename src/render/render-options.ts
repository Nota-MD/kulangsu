import type { RenderContext } from "./block-renderer.ts";
import type { InlineRenderOptions } from "./inline-render.ts";

export function inlineOptionsFor(
  expanded: Set<number>,
  context?: RenderContext,
): InlineRenderOptions {
  const options: InlineRenderOptions = { expanded };
  if (context?.footnotes) options.footnotes = context.footnotes;
  if (context?.smartRender) options.smartRender = context.smartRender;
  if (context?.rootUrl) options.rootUrl = context.rootUrl;
  if (context?.imageRoots?.length) options.imageRoots = context.imageRoots;
  if (context?.imageDocumentDir) options.imageDocumentDir = context.imageDocumentDir;
  if (context?.imageRootUrl) options.imageRootUrl = context.imageRootUrl;
  if (context?.imageCacheBust !== undefined) {
    options.imageCacheBust = context.imageCacheBust;
  }
  if (context?.imageLoadStore) options.imageLoadStore = context.imageLoadStore;
  if (context?.imageResolver) options.imageResolver = context.imageResolver;
  if (context?.blockId) options.imageBlockId = context.blockId;
  return options;
}
