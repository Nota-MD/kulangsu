export const EXPORT_BASE_CSS = `
:root { --bg-color: #ffffff; --text-color: #333333; --primary-color: #428bca; --select-text-bg-color: #b5d6fc; --select-text-font-color: auto; --monospace: "Lucida Console", Consolas, "Courier", monospace; --side-bar-bg-color: #fafafa; --control-text-color: #777; }
content { display: block; }
html { font-size: 14px; background: var(--bg-color); color: var(--text-color); font-family: "Helvetica Neue", Helvetica, Arial, "Segoe UI Emoji", sans-serif; -webkit-font-smoothing: antialiased; }
body { margin: 0; padding: 0; font-size: 1rem; line-height: 1.6; background: var(--bg-color); color: var(--text-color); }
body.typora-export { padding-left: 30px; padding-right: 30px; }
#write { max-width: 860px; margin: 0 auto; padding: 30px 0 50px; word-wrap: break-word; overflow-x: visible; }
#write p, #write dl, #write ol, #write ul, #write blockquote, #write pre, #write table { margin-top: 0; margin-bottom: 0.8em; }
#write h1, #write h2, #write h3, #write h4, #write h5, #write h6 { margin: 1.2em 0 0.6em; line-height: 1.3; font-weight: 700; }
#write h1 { font-size: 2em; } #write h2 { font-size: 1.6em; } #write h3 { font-size: 1.35em; } #write h4 { font-size: 1.15em; } #write h5 { font-size: 1em; } #write h6 { font-size: 0.9em; }
#write blockquote { padding: 0 15px; border-left: 4px solid #dfe2e5; color: #777; }
#write a { color: var(--primary-color); text-decoration: none; }
#write img { max-width: 100%; }
#write code { padding: 0.2em 0.4em; border-radius: 3px; background: rgba(27, 31, 35, 0.05); font-family: var(--monospace); font-size: 0.9em; }
#write hr { border: 0; border-top: 1px solid #ddd; margin: 1.4em 0; }
#write table { border-collapse: collapse; display: table; width: auto; max-width: 100%; }
#write th, #write td { border: 1px solid #dfe2e5; padding: 6px 13px; }
#write .ne-image-preview { max-width: 100%; }
#write .ne-block.ne-paragraph:has(> .ne-token.ne-image:only-child) .ne-image-preview { display: block; margin: 1em auto; }
#write .ne-meta, #write .ne-image-actions { display: none !important; }
#write .md-image { position: relative; }
#write p > .md-image:only-child { display: inline-block; width: 100%; }
#write p > .md-image:only-child:not(.md-img-error) img, #write p > img:only-child { display: block; margin: 1em auto; }
#write img[src=''] { display: none !important; }
#write .md-image-multi-line { display: block; }
#write .md-image-multi-line img { display: block; margin: auto; }
#write .ne-emoji-glyph::before { content: attr(data-emoji); }
#write .ne-entity-glyph::before { content: attr(data-entity); }
#write .md-def-name { position: relative; display: inline-block; padding: 0 2.5ch 0 2ch; font-weight: 700; }
#write .md-def-name::before { content: "["; position: absolute; left: 0; color: #999; }
#write .md-def-name::after { content: "] :"; position: absolute; right: 0; color: #999; }
#write .md-def-url { text-decoration: underline; }
#write .md-def-title { position: relative; display: inline-block; margin-left: 1ch; }
#write .md-def-title::before { content: '"'; position: absolute; left: 0; color: #999; }
#write .md-def-title::after { content: '"'; position: absolute; right: 0; color: #999; }
#write .md-footnote-definition::before { content: "[" attr(data-label) "] "; color: #777; }
#write .md-toc-item { line-height: 1.8; }
#write .md-toc-h1 { margin-left: 0; } #write .md-toc-h2 { margin-left: 1.2em; } #write .md-toc-h3 { margin-left: 2.4em; }
#write .md-toc-h4 { margin-left: 3.6em; } #write .md-toc-h5 { margin-left: 4.8em; } #write .md-toc-h6 { margin-left: 6em; }
#write .md-alert { padding: 8px 16px; border-left: 4px solid #0969da; background: #ddf4ff; color: #333; }
#write .md-alert-tip { border-color: #1a7f37; background: #dafbe1; }
#write .md-alert-important { border-color: #8250df; background: #fbefff; }
#write .md-alert-warning { border-color: #9a6700; background: #fff8c5; }
#write .md-alert-caution { border-color: #cf222e; background: #ffebe9; }
#write .md-alert-text { display: block; font-weight: 700; }
#write .md-task-list-item input { margin-right: 0.4em; }
#write pre.md-fences { padding: 8px 4px 6px; border-radius: 3px; background: #f8f8f8; font-family: var(--monospace); font-size: 0.9em; line-height: 1.6; overflow-x: auto; }
#write pre.md-fences code { padding: 0; background: transparent; }
#write .CodeMirror { position: relative; }
#write .CodeMirror-scroll { overflow-x: auto; }
#write .CodeMirror pre.CodeMirror-line { margin: 0; padding: 0 4px; white-space: pre-wrap; word-wrap: break-word; font-family: inherit; font-size: inherit; line-height: inherit; color: inherit; }
#write .CodeMirror-gutters { border-right: 1px solid #ddd; }
#write .CodeMirror-linenumber { color: #999; text-align: right; padding: 0 3px 0 5px; pointer-events: none; }
#write .CodeMirror-linenumber::before { content: attr(data-line-number); }
#write .cm-keyword { color: #708; } #write .cm-atom { color: #219; } #write .cm-number { color: #164; }
#write .cm-string, #write .cm-string-2 { color: #a11; } #write .cm-comment { color: #a50; } #write .cm-def { color: #00f; }
#write .cm-variable { color: #05a; } #write .cm-variable-2 { color: #05a; } #write .cm-property { color: #05a; }
#write .cm-type { color: #085; } #write .cm-builtin { color: #30a; } #write .cm-tag { color: #170; } #write .cm-attribute { color: #00c; }
#write .ne-math-host { display: inline-block; max-width: 100%; vertical-align: baseline; }
#write .ne-math-host[data-display="true"] { display: block; width: 100%; text-align: center; }
#write .ne-math-host mjx-container { display: inline-block; max-width: 100%; margin: 0 !important; }
#write .ne-math-host mjx-container[display="true"] { display: block; }
#write .ne-math-host svg { display: inline-block; max-width: 100%; height: auto; vertical-align: baseline; }
#write .ne-diagram-host { display: block; width: 100%; overflow-x: auto; padding: 6px 0; }
#write .ne-diagram-host svg { display: block; max-width: 100%; height: auto; margin: 0 auto; }
#write .ne-html-host { display: inline; } #write .ne-html-host[data-html-block="true"] { display: block; }
@media print { body.typora-export { padding: 0; } #write { max-width: none; padding: 0; } #write pre.md-fences { overflow: visible; white-space: pre-wrap; } }
`;
