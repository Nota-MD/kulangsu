export type HeadingStyle = "atx" | "setext";
export type BulletMark = "-" | "*" | "+";
export type OrderedMark = "." | ")";

export interface MarkdownStyle {
  heading: HeadingStyle;
  bullet: BulletMark;
  ordered: OrderedMark;
}

let current: MarkdownStyle = { heading: "atx", bullet: "-", ordered: "." };

export function setMarkdownStyle(patch: Partial<MarkdownStyle>): void {
  current = { ...current, ...patch };
}

export function markdownStyle(): MarkdownStyle {
  return current;
}

export function resetMarkdownStyle(): void {
  current = { heading: "atx", bullet: "-", ordered: "." };
}
