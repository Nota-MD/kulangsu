import assert from "node:assert/strict";
import test from "node:test";
import { lexInline } from "../src/parse/inline-lexer.ts";
import { collectLinkDefinitions } from "../src/parse/reference.ts";
import { parseDocument } from "../src/parse/block-parser.ts";
import {
  parseHtmlImageInfo, parseHtmlImgAttributes,
} from "../src/parse/image-syntax.ts";
import {
  resolveImageLocation, resolveImagePathForInsert, stripCacheQuery,
} from "../src/render/image-resolve.ts";
import {
  replaceHtmlImageSource, replaceMarkdownImageSource, setImageSyntaxEdit,
  setImageZoomEdit, updateImageSourcePlan, findReferenceDefinitionLocation,
} from "../src/editor/image-source.ts";
import {
  imageActionContext, runImageHostAction,
} from "../src/editor/image-actions.ts";
import {
  setImageSourceOutcome, setImageZoomOutcome, setImageSyntaxOutcome,
} from "../src/editor/image-commands.ts";
import { buildImageMenu } from "../src/editor/image-menu.ts";
import {
  htmlOnlyImages, imageAltFromSource, insertImageMarkdowns,
  uriImageSources,
} from "../src/editor/image-clipboard.ts";

test("markdown image token exposes ranges suffix and title metadata", () => {
  const source = 'x ![foo *bar*](<a b.png> \'Ti\\*tle\'){width=10} y';
  const token = lexInline(source).find((item) => item.type === "image")!;
  assert.equal(token.attrs.imageSyntax, "markdown");
  assert.equal(token.attrs.href, "a b.png");
  assert.equal(token.attrs.destAngle, true);
  assert.equal(token.attrs.title, "Ti\\*tle");
  assert.equal(token.attrs.altText, "foo bar");
  assert.equal(token.attrs.suffixStart, 35);
  assert.equal(token.attrs.suffixEnd, 45);
  assert.equal(token.raw.endsWith("){width=10}"), true);
  assert.equal(source.slice(token.attrs.hrefStart!, token.attrs.hrefEnd!), "a b.png");
  const edited = replaceMarkdownImageSource(source, token, "c d.png")!;
  assert.equal(edited.source, 'x ![foo *bar*](<c d.png> \'Ti\\*tle\'){width=10} y');
});

test("reference images resolve and missing references produce tokens", () => {
  const defs = collectLinkDefinitions(
    parseDocument('[id]: other.png "Ref title"').blocks,
  );
  const resolved = lexInline("![alt][id]", 0, 10, defs)[0]!;
  assert.equal(resolved.type, "image");
  assert.equal(resolved.attrs.imageSyntax, "reference");
  assert.equal(resolved.attrs.src, "other.png");
  assert.equal(resolved.attrs.title, "Ref title");
  assert.equal(resolved.attrs.ref, "id");
  assert.equal(resolved.attrs.missingRef, false);
  const missing = lexInline("![alt][nope]")[0]!;
  assert.equal(missing.type, "image");
  assert.equal(missing.attrs.missingRef, true);
  assert.equal(missing.attrs.ref, "nope");
  assert.equal(missing.attrs.src, "");
  const collapsed = lexInline("![foo][]", 0, 8, new Map([
    ["foo", { href: "x.png" }],
  ]))[0]!;
  assert.equal(collapsed.attrs.refForm, "collapsed");
  assert.equal(collapsed.attrs.src, "x.png");
});

test("html image parsing preserves attribute ranges quotes and style", () => {
  const source = '<img src=\'a.png\' alt="a &amp; b" width=20 style="border:0; zoom:80%;" />';
  const attrs = parseHtmlImgAttributes(source, 0, source.length);
  assert.deepEqual(attrs.map((attr) => attr.name), ["src", "alt", "width", "style"]);
  assert.equal(attrs[0]!.quote, "'");
  assert.equal(attrs[1]!.value, "a & b");
  const info = parseHtmlImageInfo(source, 0, source.length);
  assert.equal(info.src, "a.png");
  assert.equal(info.width, "20");
  assert.equal(info.zoom, 80);
  assert.equal(info.style, "border:0; zoom:80%;");
  const token = lexInline(source)[0]!;
  assert.equal(token.attrs.imageSyntax, "html");
  const replaced = replaceHtmlImageSource(source, token, "b.png")!;
  assert.equal(replaced.source, '<img src=\'b.png\' alt="a &amp; b" width=20 style="border:0; zoom:80%;" />');
  const zoomed = setImageZoomEdit(source, token, 150)!;
  assert.equal(
    zoomed.source,
    '<img src=\'a.png\' alt="a &amp; b" width=20 style="border:0;zoom:150%;" />',
  );
  assert.equal(setImageSyntaxEdit(source, token, "markdown"), null);
});

test("image resolver handles documentDir root-url imageRoots and caching", () => {
  assert.deepEqual(
    resolveImageLocation("img/a.png", { documentDir: "/docs" }),
    {
      kind: "relative",
      raw: "img/a.png",
      loadUrl: "file:///docs/img/a.png",
      absolutePath: "/docs/img/a.png",
    },
  );
  assert.equal(
    resolveImageLocation("/a.png", { documentDir: "/docs", rootUrl: "./assets" }).loadUrl,
    "file:///docs/assets/a.png",
  );
  assert.equal(
    resolveImageLocation("/img/a.png", {
      imageRoots: [{ prefix: "/img", base: "./pics" }],
      documentDir: "/docs",
    }).loadUrl,
    "file:///docs/pics/a.png",
  );
  const remote = resolveImageLocation("https://e.test/a.png", { cacheBust: 42 });
  assert.equal(remote.loadUrl, "https://e.test/a.png?lastModify=42");
  assert.equal(stripCacheQuery(remote.loadUrl), "https://e.test/a.png");
  assert.equal(resolveImageLocation("javascript:alert(1)").loadUrl, "");
  assert.equal(resolveImagePathForInsert("a b.png", { escapeUrl: true }), "a%20b.png");
  assert.equal(resolveImagePathForInsert("./a.png", {
    documentDir: "/docs", useRelativePath: true, addDotSlash: true,
  }), "./a.png");
});

test("reference image source updates definition and preserves other syntax", () => {
  const md = '[id]: <old.png> "title"\n\n![alt][id]';
  const doc = parseDocument(md);
  const location = findReferenceDefinitionLocation(doc, "ID")!;
  const definitionBlock = doc.blocks.find((block) => block.id === location.blockId)!;
  assert.equal(definitionBlock.source.slice(location.hrefStart, location.hrefEnd), "old.png");
  const paragraph = doc.blocks.find((block) => block.type === "paragraph")!;
  const defEdit = updateImageSourcePlan(doc, paragraph.id, {
    type: "image",
    start: 0,
    end: 10,
    raw: "![alt][id]",
    attrs: { imageSyntax: "reference", ref: "id", src: "old.png", alt: "alt" },
  }, "new.png")!;
  assert.equal(defEdit.edits.length, 1);
  assert.equal(defEdit.edits[0]!.blockId, location.blockId);
  const next = definitionBlock.source.slice(0, location.hrefStart) +
    defEdit.edits[0]!.text +
    definitionBlock.source.slice(location.hrefEnd);
  assert.equal(next, '[id]: <new.png> "title"');
});

test("image action context supports reference and html images", async () => {
  const doc = parseDocument('[id]: ref.png\n\n![alt][id] and <img src="x.png" width="20">');
  const blockId = doc.blocks[2]!.id;
  const refCtx = imageActionContext(doc, { blockId, anchor: 3, head: 3 }, {})!;
  assert.equal(refCtx.src, "ref.png");
  assert.equal(refCtx.syntax, "reference");
  assert.equal(refCtx.ref, "id");
  const htmlCtx = imageActionContext(doc, { blockId, anchor: 25, head: 25 }, {})!;
  assert.equal(htmlCtx.syntax, "html");
  assert.equal(htmlCtx.width, "20");
  const upload = await runImageHostAction("upload", doc, { blockId, anchor: 3, head: 3 }, {
    uploadImage: async () => ({ src: "new-ref.png" }),
  });
  assert.ok(upload?.edits);
  assert.equal(upload!.edits![0]!.text, "new-ref.png");
});

test("image command outcomes preserve suffix titles and html attributes", () => {
  const md = '![alt](old.png "t"){x=1}';
  const doc = parseDocument(md);
  const selection = { blockId: doc.blocks[0]!.id, anchor: 3, head: 3 };
  const moved = setImageSourceOutcome(doc, selection, {
    oldSrc: "old.png", src: "new.png",
  })!;
  assert.equal(moved.doc.blocks[0]!.source, '![alt](new.png "t"){x=1}');
  const htmlDoc = parseDocument('<img width="20" src="old.png" alt="a">');
  const htmlSel = { blockId: htmlDoc.blocks[0]!.id, anchor: 8, head: 8 };
  const movedHtml = setImageSourceOutcome(htmlDoc, htmlSel, {
    oldSrc: "old.png", src: "new.png",
  })!;
  assert.equal(movedHtml.doc.blocks[0]!.source, '<img width="20" src="new.png" alt="a">');
  const zoomed = setImageZoomOutcome(htmlDoc, htmlSel, {
    oldSrc: "old.png", zoom: 50,
  })!;
  assert.equal(zoomed.doc.blocks[0]!.source, '<img width="20" src="old.png" alt="a" style="zoom:50%;">');
  const syntax = setImageSyntaxOutcome(parseDocument('<img src="old.png" alt="a" width="20" />'), {
    blockId: "", anchor: 0, head: 0,
  }, { oldSrc: "old.png", syntax: "markdown" });
  assert.equal(syntax, null);
});

test("image menu builder matches Typora entries and error mode", () => {
  const context = {
    src: "https://e.test/a.png",
    alt: "a",
    syntax: "html" as const,
    blockId: "b1",
    tokenStart: 0,
    tokenEnd: 10,
    copyTo: "assets",
    zoom: 80,
  };
  const items = buildImageMenu(context, {
    canUpload: true, canCopy: true, canMove: true, canCopyContent: true,
    canOpen: true, canDeleteFile: true, pixelRatio: 1.5,
  });
  const ids = items.map((item) => item.id);
  assert.ok(ids.includes("zoom"));
  assert.ok(ids.includes("syntax"));
  assert.ok(ids.includes("delete-file"));
  const zoom = items.find((item) => item.id === "zoom")!;
  assert.ok(zoom.children!.some((child) => child.action === "zoom:80" && child.checked));
  assert.ok(zoom.children!.some((child) => child.label.includes("150%")));
  const errorItems = buildImageMenu(context, { error: true });
  assert.deepEqual(errorItems.map((item) => item.id), ["delete"]);
});

test("image clipboard helpers detect html-only images uri lists and alt", () => {
  assert.equal(imageAltFromSource("https://e.test/dir/My%20Pic.png?x=1"), "My%20Pic");
  assert.deepEqual(htmlOnlyImages('<p><img src="https://e.test/a.png" alt="A"></p>'), [
    { src: "https://e.test/a.png", alt: "A", title: "" },
  ]);
  assert.equal(htmlOnlyImages('<p>text <img src="a.png"></p>'), null);
  assert.deepEqual(uriImageSources("https://e.test/a.png\nhttps://e.test/b.html\n# c"), [
    "https://e.test/a.png",
  ]);
  assert.equal(
    insertImageMarkdowns([
      { src: "a.png", alt: "A" },
      { src: "b.png" },
    ], "/docs"),
    "![A](a.png)\n\n![b](b.png)",
  );
});
