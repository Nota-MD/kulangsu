import {
  preparePandocMarkdown, type PandocPreprocessOptions,
} from "./pandoc-markdown.ts";

export type PandocTarget =
  | "latex" | "typst" | "pdf-latex" | "pdf-typst" | "pdf"
  | "docx" | "rtf" | "epub" | "odt" | "opml" | "mediawiki" | "rst"
  | "textile" | "revealjs" | "markdown" | "gfm" | "commonmark" | "org"
  | "plain" | "man"
  | (string & {});

export interface PandocOptions {
  executable?: string;
  from?: string;
  template?: string;
  csl?: string;
  bibliography?: string;
  resourcePath?: string[];
  metadata?: Record<string, string>;
  variables?: Record<string, string>;
  pdfEngine?: string;
  extraArgs?: string[];
  output?: string;
  inputPath?: string;
  filters?: string[];
  toc?: boolean;
  numberSections?: boolean;
  standalone?: boolean;
  highlightStyle?: string;
  wrap?: "auto" | "none" | "preserve";
  resourcePathSeparator?: string;
  preprocess?: boolean;
  alerts?: boolean;
  tocMarker?: boolean;
  rowHeaders?: boolean;
  emoji?: boolean;
  htmlImages?: boolean;
  kbd?: boolean;
  codeBlockMath?: boolean;
  diagrams?: "keep" | "text" | "omit";
  diagramResolver?: (kind: string, source: string) => string | null;
  toFormat?: string;
  outputExtension?: string;
  rawType?: string;
}

export interface PandocPlan {
  command: string;
  args: string[];
  stdin?: string;
  output?: string;
  outputExtension: string;
  target: PandocTarget;
  toFormat: string;
  pdfEngine?: string;
  usesStdin: boolean;
}

export interface PandocRunResult {
  code: number;
  stdout?: Uint8Array | string;
  stderr?: string;
  outputPath?: string;
}

export interface PandocRunner {
  run(plan: PandocPlan): Promise<PandocRunResult>;
}

interface TargetSpec {
  to: string;
  extension: string;
  engine?: string;
}

const TARGET_FORMAT: Record<string, TargetSpec> = {
  latex: { to: "latex", extension: "tex" },
  typst: { to: "typst", extension: "typ" },
  pdf: { to: "pdf", extension: "pdf" },
  "pdf-latex": { to: "pdf", extension: "pdf", engine: "xelatex" },
  "pdf-typst": { to: "pdf", extension: "pdf", engine: "typst" },
  docx: { to: "docx", extension: "docx" },
  rtf: { to: "rtf", extension: "rtf" },
  epub: { to: "epub", extension: "epub" },
  odt: { to: "odt", extension: "odt" },
  opml: { to: "opml", extension: "opml" },
  mediawiki: { to: "mediawiki", extension: "wiki" },
  rst: { to: "rst", extension: "rst" },
  textile: { to: "textile", extension: "textile" },
  revealjs: { to: "revealjs", extension: "html" },
  markdown: { to: "markdown", extension: "md" },
  gfm: { to: "gfm", extension: "md" },
  commonmark: { to: "commonmark", extension: "md" },
  org: { to: "org", extension: "org" },
  plain: { to: "plain", extension: "txt" },
  man: { to: "man", extension: "1" },
};

function cleanExtension(value: string | undefined): string {
  if (!value) return "";
  const first = value.trim().split(/\s+/)[0] ?? "";
  return first.replace(/^\.+/, "");
}

function targetSpec(target: PandocTarget, options: PandocOptions): TargetSpec {
  const known = TARGET_FORMAT[target];
  const extension = cleanExtension(options.outputExtension) ||
    known?.extension || target.replace(/[^A-Za-z0-9]+/g, "-");
  return {
    to: options.toFormat || known?.to || target,
    extension,
    engine: known?.engine,
  };
}

export function buildPandocPlan(
  markdown: string,
  target: PandocTarget,
  options: PandocOptions = {},
): PandocPlan {
  const spec = targetSpec(target, options);
  const executable = options.executable ?? "pandoc";
  const preprocessOptions: PandocPreprocessOptions = {
    alerts: options.alerts,
    toc: options.tocMarker,
    rowHeaders: options.rowHeaders,
    emoji: options.emoji,
    htmlImages: options.htmlImages,
    kbd: options.kbd,
    codeBlockMath: options.codeBlockMath,
    diagrams: options.diagrams,
    diagramResolver: options.diagramResolver,
  };
  const prepared = options.inputPath === undefined && options.preprocess !== false
    ? preparePandocMarkdown(markdown, preprocessOptions)
    : { markdown, tocRequested: false };
  const tocRequested = options.toc === false ? false : (options.toc || prepared.tocRequested);
  const output = options.output ??
    (spec.extension === "pdf" ? `document.${spec.extension}` : "-");
  const args: string[] = [];
  if (options.inputPath) args.push(options.inputPath);
  else args.push("-");
  args.push(`--from=${options.from ?? "markdown"}`);
  args.push(`--to=${spec.to}`);
  if (options.standalone !== false) args.push("--standalone");
  if (tocRequested) args.push("--toc");
  if (options.numberSections) args.push("--number-sections");
  if (options.template) args.push(`--template=${options.template}`);
  if (options.csl) args.push(`--csl=${options.csl}`);
  if (options.bibliography) {
    args.push(`--bibliography=${options.bibliography}`);
  }
  const resourcePaths = options.resourcePath?.filter(Boolean) ?? [];
  if (resourcePaths.length > 0) {
    const separator = options.resourcePathSeparator ?? ":";
    args.push(`--resource-path=${resourcePaths.join(separator)}`);
  }
  for (const [key, value] of Object.entries(options.metadata ?? {})) {
    args.push(`--metadata=${key}:${value}`);
  }
  for (const [key, value] of Object.entries(options.variables ?? {})) {
    args.push(`--variable=${key}:${value}`);
  }
  for (const filter of options.filters ?? []) {
    args.push(`--filter=${filter}`);
  }
  if (options.highlightStyle) args.push(`--highlight-style=${options.highlightStyle}`);
  if (options.wrap) args.push(`--wrap=${options.wrap}`);
  const pdfEngine = options.pdfEngine ?? spec.engine;
  const isPdf = spec.extension === "pdf" || spec.to === "pdf";
  if (pdfEngine && isPdf) {
    args.push(`--pdf-engine=${pdfEngine}`);
  }
  if (options.extraArgs) args.push(...options.extraArgs);
  args.push(`--output=${output}`);
  return {
    command: executable,
    args,
    stdin: options.inputPath ? undefined : prepared.markdown,
    output,
    outputExtension: spec.extension,
    target,
    toFormat: spec.to,
    pdfEngine: isPdf ? pdfEngine : undefined,
    usesStdin: !options.inputPath,
  };
}

export function pandocCommandLine(plan: PandocPlan): string {
  const quote = (value: string) =>
    /^[A-Za-z0-9_./:@%+=,-]+$/.test(value)
      ? value
      : `"${value.replace(/"/g, '\\"')}"`;
  return [plan.command, ...plan.args].map(quote).join(" ");
}

export async function exportWithPandoc(
  markdown: string,
  target: PandocTarget,
  options: PandocOptions & { runner: PandocRunner },
): Promise<Uint8Array | string> {
  const plan = buildPandocPlan(markdown, target, options);
  const result = await options.runner.run(plan);
  if (result.code !== 0) {
    throw new Error(
      `Pandoc failed (${result.code}): ${result.stderr ?? "no stderr"}`,
    );
  }
  if (result.stdout !== undefined) return result.stdout;
  if (result.outputPath) return result.outputPath;
  return plan.output && plan.output !== "-" ? plan.output : "";
}

export function createPandocExecutor(
  spawnProcess: (
    command: string,
    args: string[],
    stdin: string | undefined,
  ) => Promise<PandocRunResult>,
): PandocRunner {
  return {
    run: (plan) => spawnProcess(plan.command, plan.args, plan.stdin),
  };
}
