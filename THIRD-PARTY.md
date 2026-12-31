# Third-party components and references

kulangsu core is distributed under BSD-2-Clause (see `LICENSE`). This file lists
direct dependencies and records the boundary for behavior references.

## Implementation references

| Reference | Role | Code copied | Boundary |
|---|---|---|---|
| Typora 1.x | Interaction, DOM, source-editing, image and export behavior reference | No Typora application code, theme CSS, fonts, icons or other assets | Public Markdown keys (`typora-root-url`, `typora-copy-images-to`), documented CSS selectors/variables and observable behavior are used for interoperability only. The implementation is original and tested independently |
| Unicode emoji-test data | Public emoji metadata source for shortcode data | Data values only | `src/parse/emoji-data.ts` is generated metadata; no third-party code is included |
| Public TeX command names | Autocomplete metadata facts | Names and descriptions only | `src/editor/math-commands-data.ts` is original suggestion metadata |
| TeX82 `tex.web` (Version 3.141592653) | Knuth-Plass line breaking, badness, demerits, fitness and hyphenation reference | No source text copied | Copyright (C) 1982 D. E. Knuth; the unmodified source permits copying and redistribution, and this project only uses it as an algorithm specification. See `docs/tex82-knuth-plass.md` |

## Runtime dependencies

| Package | Version | License | Project |
|---|---:|---|---|
| @codemirror/autocomplete | 6.20.4 | MIT | https://github.com/codemirror/autocomplete |
| @codemirror/commands | 6.11.2 | MIT | https://github.com/codemirror/commands |
| @codemirror/language | 6.13.1 | MIT | https://github.com/codemirror/language |
| @codemirror/state | 6.7.6 | MIT | https://github.com/codemirror/state |
| @codemirror/view | 6.44.3 | MIT | https://github.com/codemirror/view |
| @iconify-json/vscode-icons | 1.2.110 | MIT | https://icon-sets.iconify.design/vscode-icons/ |
| @mathjax/src | 4.1.3 | Apache-2.0 | https://github.com/mathjax/Mathjax-src |
| @react-pdf/hyphenate | 0.1.1 | MIT | https://github.com/diegomura/react-pdf |
| dompurify | 3.5.1 | MPL-2.0 OR Apache-2.0 | https://github.com/cure53/DOMPurify |
| entities | 7.0.1 | BSD-2-Clause | https://github.com/fb55/entities |
| mdast-util-from-markdown | 2.1.0 | MIT | https://github.com/syntax-tree/mdast-util-from-markdown |
| mdast-util-gfm | 3.1.0 | MIT | https://github.com/syntax-tree/mdast-util-gfm |
| mermaid | 13.0.0 | MIT | https://github.com/mermaid-js/mermaid |
| micromark-extension-gfm | 3.0.0 | MIT | https://github.com/micromark/micromark-extension-gfm |
| refractor | 5.0.0 | MIT | https://github.com/wooorm/refractor |
| vscode-icons-js | 11.6.1 | MIT | https://github.com/dderevjanik/vscode-icons-js |

## Development dependencies

| Package | Version | License | Project |
|---|---:|---|---|
| @types/node | 26.6.12 | MIT | https://github.com/DefinitelyTyped/DefinitelyTyped |
| esbuild | 0.28.2 | MIT | https://github.com/evanw/esbuild |
| typescript | 7.1.2 | Apache-2.0 | https://github.com/microsoft/TypeScript |
