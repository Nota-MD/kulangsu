# @nota-md/kulangsu

Source-first block editor core for kulangsu, using a Typora 1.x style DOM and
source model. The behavior baseline is Typora 1.14.x (not Typora 2.0). Every
block keeps its raw Markdown source in the DOM, while inline tokens are
rendered from that source. The implementation is independent; public format
keys, CSS selectors and CSS variables follow documented Typora 1.x conventions
for native compatibility.

## Install

```sh
npm install @nota-md/kulangsu
```

```ts
import { createEditor } from "@nota-md/kulangsu";
import "@nota-md/kulangsu/editor.css";
```

## Rules

- Production code, comments, identifiers, CSS, markup and docs stay
  ASCII-only.
- Every hand-written production source file stays at or below 600 lines.
- `tests/` and `e2e/` are exempt from the ASCII and line-count limits.
- `npm run ascii` checks both rules across the production tree.

## Implemented

- Block model with exact raw source and lossless serialization, including
  nested blocks: blockquotes and list items can contain paragraphs, headings,
  sub-quotes, lists, code fences, math blocks and tables while preserving raw
  container prefixes.
- Block parser for paragraphs, ATX and setext headings, quotes, ordered and
  unordered lists, task lists with `task-list-item` classes and ordered
  `start` values, fenced and indented code, math blocks (`$$`, `\\[`,
  fenced `math`), GFM tables, multi-line footnotes, GitHub/Obsidian-style
  alerts with aliases and custom titles, horizontal rules, HTML blocks, TOC
  blocks, link reference definitions, front matter and blank lines.
- Inline lexer and renderer for emphasis, strong, strike, highlight, sub and
  superscript, inline code, escapes, inline math, emoji shortcodes, autolinks,
  HTML entities (decoded with hidden source), footnote references with hover
  tooltips, links, reference links, images with source metadata and reference
  images. Feature toggles cover autolink, inline math, legacy Pandoc inline
  math, subscript, superscript, highlight, GitHub alerts, diagrams, LaTeX
  delimiters and code-block math.
- Source-first editing: hidden Markdown delimiters, selection-driven inline
  source reveal after a 10 ms delay, single editing host with multi-block
  selection, prefix-aware nested editing, move line up/down, task toggling and
  block exit (Backspace/Enter) for nested quotes, lists and prefixed blocks.
  Backward drags preserve source order and caret direction, link ending
  boundaries stay in source mode until the caret leaves, and whole-document
  Ctrl/Cmd+A expands every inline token to source.
- Images and HTML blocks: image source editing keeps live previews below the
  source for Markdown and inline HTML images, and raw HTML blocks open a
  syntax-highlighted source editor with live preview and `HTML </>` / check
  tooltip controls.
- Whole-document host API: `replaceDocument(markdown)` records one undo step
  and `showReview(proposedMarkdown, mode?)` overlays a source-preserving
  whole-document diff or result preview (`setReviewMode`, `closeReview`)
  without mutating the document or adding plugin-specific core hooks.
- Keyboard editing: printable input, extended auto-pair and selection wrap,
  Enter, Shift+Enter, Backspace, Delete, Tab, arrow navigation, undo/redo,
  paste and copy/cut of Markdown source with semantic HTML clipboard flavors.
- Typora 1.x shortcuts: Ctrl/Cmd+1..6 headings, Ctrl/Cmd+0 paragraph,
  Ctrl/Cmd+= and Ctrl/Cmd+- heading levels, Ctrl/Cmd+Shift+K code block,
  Ctrl/Cmd+Shift+M math block, Ctrl/Cmd+Shift+Q quote, Ctrl/Cmd+Shift+[ and
  ] lists, Ctrl/Cmd+T table, Ctrl/Cmd+B/I/U, Ctrl/Cmd+Shift+` code,
  Ctrl/Cmd+K link, Ctrl/Cmd+Shift+I image, Ctrl/Cmd+\\, Alt+Shift+5 strike,
  Ctrl/Cmd+Shift+H highlight, Ctrl/Cmd+. sub, Ctrl/Cmd+Shift+. sup,
  Ctrl/Cmd+Shift+X task list, Alt+Up/Down move line, Ctrl/Cmd+D word,
  Ctrl/Cmd+Shift+D delete word, Ctrl/Cmd+L line/table row, Ctrl/Cmd+E
  sentence/table cell, Ctrl/Cmd+A code content selection.
- Inline format commands for underline, `<kbd>` and HTML comments, link
  editing/removal, footnote insertion with numbering, alert kind switching and
  removal, and sentence selection.
- Smart punctuation: convert-on-input writes Unicode, convert-on-render keeps
  raw source and displays configured curly/straight quotes and en-em/em dashes
  through pseudo-element glyphs that expand to source at the caret, plus
  HTML export rendering. Auto-correct dictionary runs on space and skips raw,
  code, math, HTML and autolink tokens.
- Focus and writing aids: focus mode with configurable paragraph or sentence
  scope, typewriter mode, spellcheck, first-line indent class, preserved line
  breaks and whitespace, strict heading mode, heading style (ATX/setext),
  bullet and ordered list marks, and document audit API (`auditDocument`,
  `auditMarkdown`) for headings, links, images, footnotes, alerts and table
  row headers.
- Code fences all mount real CodeMirror 6 editors: inactive blocks use
  read-only views and the active block uses an editable view, all highlighted by
  refractor using Typora `cm-*` token classes, VS Code language icons with an
  SVG square-initial fallback, code block line numbers with gutter, optional
  fence attributes such as `{.numberLines startFrom="10"}`, and the Typora
  language pill/picker with a broad language list and remembered language
  (`autoCodeLanguage`). Language-typed fences trigger the picker.
- Code editing: real Tab insertion, Tab/Shift+Tab and Shift+[ line
  indentation, auto-indent command, Typora-like bracket/quote pairing, smart
  Enter indentation with closing-bracket splitting, empty-last-line exit, HTML
  tag completion, code line wrap option with horizontal scroll, configurable
  code indent width, default code language, prefix-aware nested fences and copy
  code content, with CodeMirror 6 source sync, selection mapping and undo/redo
  integration. Theme image margins and line heights cannot distort CodeMirror
  line boxes or gutter alignment; right-aligned line numbers share the exact
  code line box, and code editors draw a unified font-proportional caret.
- Knuth-Plass paragraph layout: TeX82-style box/glue/penalty/discretionary
  items, glue stretch orders, exact badness rounding, fitness classes,
  demerits, tolerance/pretolerance/emergency passes, looseness, forced breaks,
  Liang hyphenation and per-line measures (`KpSolveOptions`), with CJK kinsoku
  rules, punctuation compression and hanging punctuation. Layout is applied as
  non-source DOM decorations while preserving exact Markdown source offsets,
  selection and undo; toggle with `knuthPlass` / profile `knuth-plass`. See
  `docs/tex82-knuth-plass.md`.
- Tables: inline cell editing, Tab/Shift+Tab cell navigation with automatic
  row insertion at the end, Ctrl/Cmd+Enter row insert, Ctrl/Cmd+Shift+Backspace
  row delete, row/column add/delete above/below/left/right placement,
  row/column move commands, alignment commands, table formatting, table source
  and rich clipboard copy, optional row header cells, and prefix-aware nested
  table editing.
- Links: reference definition blocks rendered with Typora `.md-def-link`
  semantics, existing-link editing, removal, Ctrl/Cmd+click internal heading
  navigation and external link opening through `EditorHost.openLink`.
- Inline and block LaTeX rendered by MathJax 4 with SVG (shadow hosts) or
  MathML output, 100 ms debounce, none/ams/all auto-numbering, labels and
  references, optional line break wrapping, editable math source and a
  force-refresh API.
- Mermaid 13 diagrams with CSS variable options (`--mermaid-theme`,
  `--mermaid-font-family`, `--mermaid-sequence-numbers`,
  `--mermaid-flowchart-curve`, `--mermaid--gantt-left-padding`) and 200 ms
  debounce. Legacy `sequence` (with autonumber, activation bars and quoted
  participant labels), `flow` and `flowchart` fences render through built-in
  SVG renderers; `--sequence-theme` switches simple/hand styling.
- Native Typora theme CSS support: Typora variables and semantic elements /
  classes inside `#write`; theme CSS is injected verbatim through
  `applyThemeCss` or linked through `applyThemeUrl` with no compatibility
  transformation. User overlays load after the theme through `applyUserCss`
  (`base.user.css` / `<theme>.user.css` semantics), and `activeThemeCss`
  returns the active theme text.
- Images: inline source editing controls, picker hook, paste and drag/drop
  image hooks through `EditorHost.saveImageFile`, `typora-root-url` support,
  multiple image root prefixes, source edit/remove/syntax conversion, zoom to
  HTML `<img style="zoom:...">`, image map references, single-image paragraph
  centering, and raw HTML resize/zoom support.
- kulangsu document profile: structured `kulangsu:` front matter and `kulangsu-*` flat
  shorthand with precedence over Typora compatibility keys; supports
  `kulangsu-root-url`, nested root URL, multiple image root prefixes,
  document-level editor options, safe meta variable substitution and export
  profile (including Pandoc options). See `docs/kulangsu-native-profile.md`.
- Media: sanitized shadow-host HTML supports `video`, `audio`, `source` and
  `track` with playback attributes, embedded frames and PDF embeds.
- HTML export pipeline: Typora-compatible export DOM
  (`content.typora-export-content > div#write`) with base CSS plus theme CSS,
  YAML/kulangsu export templates, append-head/append-body hooks for VLOOK-style
  meta and plugin snippets, meta variable substitution, outline, task checkbox
  inputs, direct `figure.md-table-fig.table-figure.md-table` tables, alert
  `.md-alert-text` headers, footnote anchors and `.footnotes-area` with
  backrefs, flattened math/diagram/HTML shadow hosts, smart punctuation
  glyphs, print CSS and `@page` sizing. Semantic clipboards produce
  Typora-compatible HTML and plain Markdown source.
- Settings: focus mode and scope, typewriter mode, spellcheck toggle, preserved
  or collapsed line breaks and whitespace, strict mode, code line wrap, code
  indent size, default code language, code language picker/memory, math
  numbering/line breaks/output, smart punctuation mode and quote/dash styles,
  auto-correct, syntax feature toggles (including GFM autolink and tagfilter),
  Knuth-Plass line breaking, heading/list styles, first-line indent, parse
  features and profile overrides.
- Utilities: `countMarkdown` word/character/line/reading-time stats,
  `documentOutline`, `findMatches` / `replaceAllMatches` with literal, case,
  whole-word and regex modes, and `documentAudit` checks.
- GFM conformance: the cmark-gfm 0.29 GFM spec suite (the single retained GFM
  suite, `tests/fixtures/cmark-gfm-spec-0.29.0.gfm.14.txt`) runs through the
  real browser export pipeline; 670/670 enabled examples pass (2 disabled
  tasklist examples). GFM table escaped-pipe code spans, GFM 0.29 emphasis
  flattening and the tagfilter extension are covered. Oracle tests also
  compare table, autolink, strikethrough, hard break and task list results with
  micromark/mdast.
- Demo, Node unit tests, Chromium CDP E2E, cmark-gfm GFM spec suite, legacy
  report and WebKitGTK WebDriver E2E.

## Export and toolchains

- HTML export: presets `html`, `html-no-styles`, `print`, `pdf`,
  CSS `@import` bundling and URL resolution, image resolver/embedding hooks,
  smart punctuation rendering, Typora-compatible DOM postprocessing, print CSS
  and `@page` sizing.
- Pandoc one-stop export: `buildPandocPlan` / `exportWithPandoc` /
  `createPandocExecutor` generate plans for `latex`, `typst`, `pdf-latex` and
  `pdf-typst` (including `--pdf-engine=xelatex` / `typst`, templates, resource
  paths, metadata and variables). `preparePandocMarkdown` preprocesses alerts,
  custom titles, row-header directives, `[toc]`, fenced math, diagrams, emoji
  shortcodes, `<kbd>`, underline and HTML images. A host supplies the process
  runner.
- Native fallback generators: `exportLatex`, `exportTypst`,
  `exportLatexPdf`, `exportTypstPdf` with a compiler adapter, prefix-aware
  nested blocks and tables, alert custom titles and Typst math conversion.
- Unified dispatcher: `exportMarkdownDocument(markdown, format, options)` and
  `exportByDocumentProfile(markdown, options)`, merging kulangsu profile Pandoc
  settings with explicit options.
- Utilities: `countMarkdown`, `findMatches`, `replaceAllMatches`,
  `documentOutline`, `auditDocument`, `auditMarkdown`,
  `transformSmartText` / `applySmartRender`, `clipboardHtmlFromElement`.

## Current limits

- The table grid-resize picker and border drag-reorder handles are host UI;
  the core exposes row/column insert, delete, move and alignment commands plus
  the table toolbar action mapping.
- Image upload/move/rename/copy/delete file operations are host
  responsibilities; the core provides `pickImages`, `saveImageFile` and image
  action host hooks.
- PDF/Pandoc execution, file management, autosave, sidebar, find/replace UI and
  status bar UI belong to the host application; the core exposes the rendering,
  export, statistics, search and audit primitives.
- VLOOK integration uses the documented theme + append-head/append-body export
  path and a Typora-compatible exported DOM; the VLOOK package itself is not
  bundled and plugin JavaScript is supplied by the host or document profile.

## Commands

Run from this directory:

```sh
npm run ascii
npm run typecheck
npm test
npm run build:demo
npm run demo
npm run test:e2e
npm run test:gfm
npm run test:legacy
npm run check
```

`npm run test:gfm` runs the cmark-gfm GFM 0.29 spec fixture
(`tests/fixtures/cmark-gfm-spec-0.29.0.gfm.14.txt`, CC-BY-SA 4.0) through the
demo's `exportHtml` path with per-example extension flags. `npm run check`
includes it after Chromium E2E.

The demo is `demo/index.html`; append `?debug=1` to show the Markdown source
panel and `?theme=theme.css` to load a Typora theme stylesheet directly.
Chromium E2E uses the local Chrome/Chromium binary and supports
`E2E_SCREENSHOT=/tmp/kulangsu-editor.png` for a screenshot.

WebKitGTK E2E runs inside the local `tauri-dev` container (WebKitWebDriver and
`xvfb-run` are started by the script when `DISPLAY` is empty):

```sh
podman exec -u 1000 -w "$PWD" tauri-dev npm run test:webkit
```

## Layout

- `src/model/`: block model, markers, document helpers and kulangsu profile.
- `src/parse/`: block parser, front matter parser and inline lexer.
- `src/render/`: inline/block DOM rendering, code highlighting, root URL
  resolution and derived MathJax/Mermaid/sequence/flow/HTML/TOC shadow hosts.
- `src/export/`: standalone HTML export pipeline and base export CSS.
- `src/text/`: word count and search/replace helpers.
- `src/theme/`: direct Typora theme CSS loader and user overlays.
- `src/editor/`: controller, selection mapping, pure edit commands, events,
  clipboard, undo, code, media and `knuth-plass/` paragraph layout actions.
- `src/styles/editor.css`: default document styles using Typora CSS variables.
- `demo/`: standalone browser demo.
- `tests/`: Node unit tests.
- `e2e/`: Chromium and WebKit browser coverage plus legacy port report.
- `docs/`: kulangsu native profile docs, TeX82 Knuth-Plass source analysis and
  legacy test report.
