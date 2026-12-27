const rawInlineStore = new WeakMap<HTMLElement, string[]>();
const rawBlockStore = new WeakMap<HTMLElement, string[]>();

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
  let output = html;
  if (inline) {
    output = output.replace(
      /\uE010(\d+)\uE011/g,
      (_match, index: string) => inline[Number(index)] ?? "",
    );
  }
  if (blocks) {
    output = output.replace(
      /\uE012(\d+)\uE013/g,
      (_match, index: string) =>
        `${sanitizeRawHtmlSource(blocks[Number(index)] ?? "")}\n`,
    );
  }
  return output;
}
