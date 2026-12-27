import assert from "node:assert/strict";
import test from "node:test";
import { documentProfileFromMarkdown } from "../src/model/document-profile.ts";
import { parseDocument } from "../src/parse/block-parser.ts";
import { parseFrontMatter } from "../src/parse/front-matter.ts";
import { resolveImageSrc } from "../src/render/root-url.ts";
import { resolveEditorSettings } from "../src/editor/editor-settings.ts";
import { activateEditorLink } from "../src/editor/link-actions.ts";
import { setStrictMode } from "../src/parse/strict.ts";

const sample = [
  "---",
  "title: Demo",
  "typora-root-url: /legacy",
  "kulangsu-root-url: https://flat.example.test",
  "kulangsu:",
  "  version: 3",
  "  title: Native Title",
  "  root-url: https://nested.example.test/base",
  "  image-roots:",
  "    /assets: https://assets.example.test",
  "    /blog/media: https://media.example.test",
  "  variables:",
  "    brand: Acme",
  "  editor:",
  "    code-line-wrap: false",
  "    code-indent: 2",
  "    math-numbering: all",
  "    smart-quotes: true",
  "  export:",
  "    append-head: |",
  "      <meta name=\"brand\" content=\"${brand}\">",
  "    append-body: '<script id=\"plug\"></script>'",
  "    theme-css: \".probe { color: red; }\"",
  "    include-outline: true",
  "    preserve-line-breaks: true",
  "    append-head-extra: '<meta name=\"extra\" content=\"1\">'",
  "---",
  "",
  "![a](/blog/media/a.png)",
  "",
  "![b](/assets/b.png)",
  "",
  "![c](/other/c.png)",
].join("\n");

test("nested front matter flattening preserves keys and block scalars", () => {
  const blocks = parseDocument(sample).blocks;
  const vars = parseFrontMatter(blocks);
  assert.equal(vars.title, "Demo");
  assert.equal(vars["kulangsu.root-url"], "https://nested.example.test/base");
  assert.equal(vars["kulangsu.image-roots./blog/media"], "https://media.example.test");
  assert.equal(
    vars["kulangsu.export.append-head"],
    "<meta name=\"brand\" content=\"${brand}\">",
  );
  assert.equal(vars["kulangsu.version"], "3");
});

test("Kulangsu document profile resolves precedence, roots, variables and export", () => {
  const profile = documentProfileFromMarkdown(sample);
  assert.equal(profile.usesKulangsu, true);
  assert.equal(profile.version, "3");
  assert.equal(profile.title, "Native Title");
  assert.equal(profile.rootUrl, "https://nested.example.test/base");
  assert.deepEqual(profile.imageRoots, [
    { prefix: "/blog/media", base: "https://media.example.test" },
    { prefix: "/assets", base: "https://assets.example.test" },
  ]);
  assert.deepEqual(profile.variables, { brand: "Acme" });
  assert.equal(profile.editor.codeLineWrap, false);
  assert.equal(profile.editor.codeIndentSize, 2);
  assert.equal(profile.editor.mathNumbering, "all");
  assert.equal(profile.editor.smartQuotes, true);
  assert.equal(profile.exportSettings.appendBody, '<script id="plug"></script>');
  assert.equal(profile.exportSettings.themeCss, ".probe { color: red; }");
  assert.equal(profile.exportSettings.includeOutline, true);
  assert.equal(profile.exportSettings.preserveLineBreaks, true);
  assert.equal(
    profile.exportSettings.appendHeadExtra,
    '<meta name="extra" content="1">',
  );
});

test("resolveImageSrc uses longest prefix mapping then root-url fallback", () => {
  const profile = documentProfileFromMarkdown(sample);
  assert.equal(
    resolveImageSrc("/blog/media/a.png", profile.rootUrl, profile.imageRoots),
    "https://media.example.test/a.png",
  );
  assert.equal(
    resolveImageSrc("/assets/b.png", profile.rootUrl, profile.imageRoots),
    "https://assets.example.test/b.png",
  );
  assert.equal(
    resolveImageSrc("/other/c.png", profile.rootUrl, profile.imageRoots),
    "https://nested.example.test/base/other/c.png",
  );
  assert.equal(
    resolveImageSrc("https://cdn.test/z.png", profile.rootUrl, profile.imageRoots),
    "https://cdn.test/z.png",
  );
  assert.equal(
    resolveImageSrc("/x/y.png", "/site", []),
    "file:///site/x/y.png",
  );
});

test("flat Kulangsu shorthand works without nested block", () => {
  const markdown = [
    "---",
    "typora-root-url: /legacy",
    "kulangsu-root-url: https://flat.example.test/root",
    "kulangsu-image-roots: /img=https://img.example.test; /docs=./docs",
    "kulangsu-code-line-wrap: false",
    "kulangsu-math-numbering: ams",
    "---",
    "",
    "x",
  ].join("\n");
  const profile = documentProfileFromMarkdown(markdown);
  assert.equal(profile.rootUrl, "https://flat.example.test/root");
  assert.equal(profile.editor.codeLineWrap, false);
  assert.equal(profile.editor.mathNumbering, "ams");
  assert.equal(profile.imageRoots.length, 2);
  assert.equal(
    resolveImageSrc("/docs/a.png", profile.rootUrl, profile.imageRoots),
    "./docs/a.png",
  );
});

test("legacy front matter still resolves when no Kulangsu profile exists", () => {
  const markdown = "---\ntypora-root-url: /legacy\n---\n\n![x](/a.png)";
  const profile = documentProfileFromMarkdown(markdown);
  assert.equal(profile.usesKulangsu, false);
  assert.equal(profile.rootUrl, "/legacy");
  assert.equal(resolveImageSrc("/a.png", profile.rootUrl), "file:///legacy/a.png");
});

test("editor settings merge lets explicit options override document profile", () => {
  const blocks = parseDocument(sample).blocks;
  const fromProfile = resolveEditorSettings(blocks, {});
  assert.equal(fromProfile.codeLineWrap, false);
  assert.equal(fromProfile.codeIndentSize, 2);
  assert.equal(fromProfile.mathNumbering, "all");
  const explicit = resolveEditorSettings(blocks, {
    codeLineWrap: true,
    codeIndentSize: 8,
  });
  assert.equal(explicit.codeLineWrap, true);
  assert.equal(explicit.codeIndentSize, 8);
  assert.equal(explicit.mathNumbering, "all");
  const disabled = resolveEditorSettings(blocks, {
    applyDocumentSettings: false,
  });
  assert.equal(disabled.codeLineWrap, undefined);
  assert.equal(disabled.mathNumbering, undefined);
});

test("activateEditorLink handles internal anchors and external host opener", () => {
  const doc = parseDocument("# Target\n\nbody");
  const opened: string[] = [];
  let selected: { blockId: string; anchor: number; head: number } | null = null;
  const ok = activateEditorLink(
    doc,
    { openLink: (href) => { opened.push(href); } },
    new Map(),
    "#target",
    (blockId, anchor, head) => {
      selected = { blockId, anchor, head };
      return true;
    },
  );
  assert.equal(ok, true);
  assert.deepEqual(selected, { blockId: doc.blocks[0]!.id, anchor: 0, head: 0 });
  const external = activateEditorLink(
    doc,
    { openLink: (href) => { opened.push(href); } },
    new Map(),
    "https://example.test/a",
    () => false,
  );
  assert.equal(external, true);
  assert.deepEqual(opened, ["https://example.test/a"]);
  assert.equal(
    activateEditorLink(doc, {}, new Map(), "javascript:alert(1)", () => false),
    false,
  );
});

test("strict mode rejects under-indented nested list markers", () => {
  try {
    setStrictMode(true);
    const ordered = parseDocument("1. aaa\n  1. ccc");
    assert.equal(ordered.blocks[0]!.type, "listItem");
    assert.equal(ordered.blocks[1]!.type, "paragraph");
    const wide = parseDocument("10. aaa\n   1. ccc");
    assert.equal(wide.blocks[1]!.type, "paragraph");
    const aligned = parseDocument("10. aaa\n    1. ccc");
    assert.equal(aligned.blocks[1]!.type, "listItem");
    setStrictMode(false);
    const relaxed = parseDocument("1. aaa\n  1. ccc");
    assert.equal(relaxed.blocks[1]!.type, "listItem");
  } finally {
    setStrictMode(true);
  }
});
