export interface MarkdownFeatures {
  autolink: boolean;
  tagfilter: boolean;
  inlineMath: boolean;
  subscript: boolean;
  superscript: boolean;
  highlight: boolean;
  githubAlerts: boolean;
  diagrams: boolean;
  latexDelimiters: boolean;
  codeBlockMath: boolean;
  legacyInlineMath: boolean;
}

const DEFAULT_FEATURES: MarkdownFeatures = {
  autolink: true,
  tagfilter: false,
  inlineMath: true,
  subscript: true,
  superscript: true,
  highlight: true,
  githubAlerts: true,
  diagrams: true,
  latexDelimiters: true,
  codeBlockMath: true,
  legacyInlineMath: false,
};

let current: MarkdownFeatures = { ...DEFAULT_FEATURES };

export function setMarkdownFeatures(patch: Partial<MarkdownFeatures>): void {
  current = { ...current, ...patch };
}

export function markdownFeatures(): MarkdownFeatures {
  return current;
}

export function resetMarkdownFeatures(): void {
  current = { ...DEFAULT_FEATURES };
}
