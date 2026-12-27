import { markdownFeatures } from "../parse/features.ts";

const rawInlineStore = new WeakMap<HTMLElement, string[]>();
const rawBlockStore = new WeakMap<HTMLElement, string[]>();
const GFM_DISALLOWED_TAG =
  /<(\/?)(title|textarea|style|xmp|iframe|noembed|noframes|script|plaintext)(?=[\s>]|\/>)/gi;

export function filterRawHtmlTags(raw: string): string {
  return raw.replace(
    GFM_DISALLOWED_TAG,
    (_match, slash: string, tag: string) => `&lt;${slash}${tag}`,
  );
}

export function rawInlinePlaceholder(
  root: HTMLElement,
  raw: string,
): string {
  const items = rawInlineStore.get(root) ?? [];
  const index = items.length;
  items.push(raw);
  rawInlineStore.set(root, items);
  return `\uE010${index}\uE011`;
}

export function rawBlockPlaceholder(
  root: HTMLElement,
  raw: string,
): string {
  const items = rawBlockStore.get(root) ?? [];
  const index = items.length;
  items.push(raw);
  rawBlockStore.set(root, items);
  return `\uE012${index}\uE013`;
}

export function sanitizeRawHtmlSource(raw: string): string {
  return raw
    .replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(
      /(\b(?:href|src)\s*=\s*)(["'])\s*javascript:[^"']*\2/gi,
      "$1$2",
    );
}

export function restoreExportRaw(root: HTMLElement, html: string): string {
  const inline = rawInlineStore.get(root);
  const blocks = rawBlockStore.get(root);
  const filter = markdownFeatures().tagfilter ? filterRawHtmlTags : null;
  let output = html;
  if (inline) {
    output = output.replace(
      /\uE010(\d+)\uE011/g,
      (_match, index: string) => {
        const raw = inline[Number(index)] ?? "";
        return filter ? filter(raw) : raw;
      },
    );
  }
  if (blocks) {
    output = output.replace(
      /\uE012(\d+)\uE013/g,
      (_match, index: string) => {
        const raw = sanitizeRawHtmlSource(blocks[Number(index)] ?? "");
        return `${filter ? filter(raw) : raw}\n`;
      },
    );
  }
  return output;
}
