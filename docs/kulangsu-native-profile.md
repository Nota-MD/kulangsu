# kulangsu Document Profile

kulangsu keeps Typora 1.x compatibility keys working, and adds a small,
self-contained document profile so a Markdown file can carry its own asset
mapping, editor behavior and export settings.

All keys are optional. A file without kulangsu keys behaves like Typora 1.x.

## Precedence

1. Structured `kulangsu:` block keys.
2. Flat `kulangsu-*` shorthand keys.
3. Typora compatibility keys (`typora-root-url`, `append-head`, ...).
4. Editor / host defaults.

Explicit editor options passed to `createEditor` override values from the
document profile. Pass `applyDocumentSettings: false` to ignore the document
profile entirely. Unknown `kulangsu.*` keys are ignored and preserved.

## Example

```yaml
---
title: Example Document
author: Example Author
kulangsu:
  version: 1
  title: Display Title
  root-url: https://cdn.example.com/site
  image-roots:
    /blog: https://blog-cdn.example.com
    /docs: ./docs
  variables:
    brand: Acme
  editor:
    code-line-wrap: false
    code-indent: 2
    default-code-language: ts
    math-numbering: all
    math-line-breaks: true
    smart-quotes: on
    preserve-line-breaks: true
    preserve-whitespace: true
    focus-mode: false
    knuth-plass: true
    typewriter-mode: false
    spellcheck: true
  export:
    append-head: |
      <meta name="brand" content="${brand}">
    append-body: |
      <script src="plugin.js"></script>
    theme-css: ".callout { border-radius: 8px; }"
    include-outline: true
    preserve-line-breaks: false
---
```

## Image roots

`kulangsu.root-url` (or `kulangsu-root-url`) resolves leading-slash image paths:

- Absolute URL base: `https://cdn.example.com/site` + `/img/a.png` ->
  `https://cdn.example.com/site/img/a.png`.
- Local absolute base `/site` + `/img/a.png` -> `file:///site/img/a.png`.
- Relative base `./assets` + `/img/a.png` -> `./assets/img/a.png`.

`kulangsu.image-roots` is a map of path prefix to base. The longest matching
prefix wins. Flat shorthand:

```yaml
kulangsu-image-roots: /blog=https://blog-cdn.example.com; /docs=./docs
```

Compatibility fallback: `typora-root-url`.
Flat shorthand: `kulangsu-root-url`.

## Editor keys

Each key can be placed under `kulangsu.editor.<key>`, `kulangsu.<key>`, or as
`kulangsu-<key>`:

| Key | Values | Meaning |
| --- | --- | --- |
| `code-line-wrap` | boolean | Wrap long code lines |
| `code-indent` | 1..16 | Rendered tab width for code |
| `default-code-language` | string | Language for new code fences |
| `code-language-picker` | boolean | Show the language picker on focused fences |
| `auto-code-language` | `never`, `on-markdown-insert` | Remember/pick fence language |
| `math-numbering` | `none`, `ams`, `all` | MathJax auto numbering |
| `math-line-breaks` | boolean | Wrap `\\` / `\newline` in `\displaylines` |
| `math-output` | `svg`, `mathml` | Math rendering backend |
| `smart-quotes` | boolean | Convert quotes on input |
| `smart-dashes` | boolean | Convert dashes / ellipses on input |
| `smart-punctuation-mode` | `off`, `render`, `input` | Smart punctuation mode |
| `smart-quotes-double` | `curly`, `straight` | Double quote glyph style |
| `smart-quotes-single` | `curly`, `straight` | Single quote glyph style |
| `dash-style` | `en-em`, `em` | Dash conversion style |
| `auto-correct` | boolean | Replace common typos on space |
| `auto-pair` | boolean | Auto-pair brackets, quotes and markdown marks |
| `html-tag-autocomplete` | boolean | Complete HTML closing and self-closing tags |
| `inline-math` | boolean | Parse inline math |
| `legacy-inline-math` | boolean | Pandoc-compatible inline math rules |
| `subscript` | boolean | Parse `~sub~` |
| `superscript` | boolean | Parse `^sup^` |
| `highlight` | boolean | Parse `==mark==` |
| `github-alerts` | boolean | Parse GitHub/Obsidian alert quotes |
| `diagrams` | boolean | Render diagram fences |
| `autolink` | boolean | Parse bare URL autolinks |
| `latex-delimiters` | boolean | Parse `\\[...\\]` math delimiters |
| `code-block-math` | boolean | Treat fenced `math` as math |
| `first-line-indent` | boolean | Indent first paragraph line |
| `heading-style` | `atx`, `setext` | Heading creation style |
| `bullet-mark` | `-`, `*`, `+` | New list bullet marker |
| `ordered-mark` | `.`, `)` | New ordered list marker |
| `focus-scope` | `paragraph`, `sentence` | Focus mode dim scope |
| `knuth-plass` | boolean | Knuth-Plass paragraph line breaking (default on) |
| `focus-mode` | boolean | Fade non-focused blocks |
| `typewriter-mode` | boolean | Keep caret near viewport center |
| `spellcheck` | boolean | Enable native editing host spellcheck |
| `preserve-line-breaks` | boolean | Keep single line breaks visible |
| `preserve-whitespace` | boolean | Preserve repeated whitespace |
| `strict-mode` | boolean | Require space after heading markers |

## Variables and export keys

Variables under `kulangsu.variables.<name>` (or `kulangsu.vars.<name>`) are available
as `${name}` in `<title>` and `<meta>` tags of export head content. Compatibility
front matter values are also available.

Export keys can be placed under `kulangsu.export.<key>` or as
`kulangsu-export-<key>`:

| Key | Meaning |
| --- | --- |
| `append-head` | Content inserted before `</head>` |
| `append-body` | Content inserted before `</body>` |
| `append-head-extra` | Extra head content after base head content |
| `append-body-extra` | Extra body content after base body content |
| `theme-css` | Inline theme CSS for exported HTML |
| `include-outline` | Prepend a document outline |
| `preserve-line-breaks` | Keep soft breaks as `<br>` on export |
| `profile` | `html`, `html-no-styles`, `print`, `pdf`, `latex`, `typst`, `pdf-latex`, `pdf-typst` |
| `print-css` | Extra CSS for print/PDF output |
| `page-size` / `page-margin` | `@page` size and margin for print/PDF |
| `smart-quotes-render` / `smart-dashes-render` | Render-time smart punctuation in export |
| `pandoc.template` | Pandoc template path |
| `pandoc.csl` | Citation style path |
| `pandoc.bibliography` | Bibliography path |
| `pandoc.pdf-engine` | PDF engine executable |
| `pandoc.resource-path` | Semicolon/newline list of resource paths |
| `pandoc.filters` | Semicolon/newline list of filters |
| `pandoc.toc` / `pandoc.number-sections` | Pandoc TOC and numbering flags |
| `pandoc.highlight-style` / `pandoc.wrap` | Highlight style and line wrap mode |
| `pandoc.extra-args` | Extra command-line arguments |
| `pandoc.diagrams` | `keep`, `text` or `omit` diagram fences |
| `pandoc.emoji` / `pandoc.html-images` / `pandoc.kbd` | Pandoc preprocessing toggles |
| `pandoc.code-block-math` / `pandoc.alerts` / `pandoc.row-headers` | Markdown preprocessing toggles |

Export profile values apply when `readYamlSettings: true` is passed to
`exportHtml`, matching the safe opt-in model. Compatibility keys
`append-head` / `append-body` remain supported as fallbacks.

## Assets

`kulangsu.assets.copy-to` (compatible with `typora-copy-images-to`) and
`kulangsu.assets.upload` are passed to image host callbacks as hints. Image host
actions (`upload`, `move`, `copy`, `rename`, `delete`) are implemented through
`EditorHost` callbacks.

## API

- `documentProfileFromMarkdown(markdown)` / `documentProfileFromBlocks(blocks)`
- `resolveEditorSettings(blocks, options)`
- `resolveImageSrc(src, rootUrl, imageRoots)`
- `exportHtml({ markdown, readYamlSettings: true, ... })`

Pandoc keys accept `kulangsu.export.pandoc.<key>`, `kulangsu.pandoc.<key>`,
`kulangsu-export-pandoc-<key>` and `kulangsu-pandoc-<key>` flat shorthand.

Future kulangsu-specific features reserve `kulangsu.ext.*` and `kulangsu.version` for
schema evolution without changing core Markdown syntax.
