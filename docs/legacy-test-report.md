# Legacy test port report (2026-12-26)

First batch of legacy editor tests and E2E cases adapted to the new core.

## Sources

- Legacy app `e2e/conformance-data.ts`: 134 Markdown round-trip cases.
- Legacy app `e2e/conformance.ts`: Markdown semantics DOM cases.
- Legacy app `e2e/main.ts`: selected editor E2E cases.

## Results

- Round-trip corpus, lossless source check: 134 / 134 pass.
- Round-trip corpus, old normalized expectations: 92 / 134 match.
  The other 42 are source-normalization differences (for example thematic
  markers, ATX closing hashes, table padding, tilde fences, inline code
  padding) or whitespace-only documents.
- Legacy DOM / E2E first batch (`npm run test:legacy`, report only): 22 / 22
  pass.

## Covered semantics

- Headings all six levels.
- Table alignment and escaped table pipes.
- Task list checked state.
- Fenced code language and info metadata.
- Inline and block math nodes through MathJax shadow hosts.
- All five GitHub alert kinds.
- Footnotes references and definitions.
- Front matter structure and exact round-trip.
- Reference links and images.
- Soft and hard break markers.
- Inline and block HTML rendering in shadow hosts.
- Nested list and quote container structure.
- Formatted link labels stay one link.
- Double-backtick code spans.
- Shift+Enter soft break and Input.insertText.
- Whole-document selection plus Enter.
- Bare URL and email autolinks, including CJK punctuation boundary.
- Ctrl+B formatting toggle.
- HTML clipboard paste converted to Markdown.
