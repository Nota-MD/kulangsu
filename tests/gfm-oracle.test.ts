import assert from "node:assert/strict";
import test from "node:test";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfm } from "micromark-extension-gfm";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { parseDocument } from "../src/parse/block-parser.ts";
import { lexInline } from "../src/parse/inline-lexer.ts";
import { documentProfileFromMarkdown } from "../src/model/document-profile.ts";
import { filterRawHtmlTags } from "../src/render/export-raw.ts";

function tree(source: string): any {
  return fromMarkdown(source, {
    extensions: [gfm()],
    mdastExtensions: [gfmFromMarkdown()],
  });
}

function mdastLinks(node: any): string[] {
  const links: string[] = [];
  const visit = (current: any) => {
    if (!current || typeof current !== "object") return;
    if (current.type === "link") links.push(String(current.url));
    for (const child of current.children ?? []) visit(child);
  };
  visit(node);
  return links;
}

function mdastCount(node: any, type: string): number {
  let count = 0;
  const visit = (current: any) => {
    if (!current || typeof current !== "object") return;
    if (current.type === type) count += 1;
    for (const child of current.children ?? []) visit(child);
  };
  visit(node);
  return count;
}

test("gfm table recognition matches mdast for spec examples", () => {
  const cases = [
    "| foo | bar |\n| --- | --- |\n| baz | bim |",
    "| abc | defghi |\n:-: | -----------:\nbar | baz",
    "| f\\|oo  |\n| ------ |\n| b `\\|` az |",
    "a | b\n--- | ---\n1 | 2",
    "| a | b |\n| - | - |\n| 1 |",
    "| a | b |\n| - | - |\n| 1 | 2 | 3 |",
  ];
  for (const source of cases) {
    const expected = tree(source).children[0]?.type === "table";
    const actual = parseDocument(source).blocks[0]?.type === "table";
    assert.equal(actual, expected, source);
  }
  const mismatch = "| a | b |\n| --- |\n| 1 | 2 |";
  assert.equal(parseDocument(mismatch).blocks[0]?.type === "table", false);
});

test("gfm autolink literals match mdast hrefs", () => {
  const cases = [
    "www.commonmark.org",
    "Visit www.commonmark.org/help for more information.",
    "Visit www.commonmark.org/a.b.",
    "www.google.com/search?q=Markup+(business)))",
    "www.google.com/search?q=commonmark&hl;",
    "http://commonmark.org",
    "foo@bar.baz",
    "hello+xyz@mail.example",
    "a.b-c_d@a.b.",
  ];
  for (const source of cases) {
    const expected = mdastLinks(tree(source));
    const actual = lexInline(source)
      .filter((token) => token.type === "autolink")
      .map((token) => token.attrs.href);
    assert.deepEqual(actual, expected, source);
  }
  for (const source of ["hello@mail+xyz.example", "a.b-c_d@a.b-", "a.b-c_d@a.b_"]) {
    assert.deepEqual(mdastLinks(tree(source)), [], source);
    assert.equal(
      lexInline(source).some((token) => token.type === "autolink"),
      false,
      source,
    );
  }
  const ftp = lexInline("Anonymous FTP is available at ftp://foo.bar.baz.");
  const ftpToken = ftp.find((token) => token.type === "autolink");
  assert.equal(ftpToken?.attrs.href, "ftp://foo.bar.baz");
});

test("gfm strikethrough matches mdast delete nodes", () => {
  for (const source of ["~~Hi~~", "This ~~has a new~~ idea."]) {
    const expected = mdastCount(tree(source), "delete");
    const actual = lexInline(source).filter((token) => token.type === "strike").length;
    assert.equal(actual, expected, source);
  }
  assert.equal(lexInline("~ spaced ~").some((token) => token.type === "strike"), false);
  assert.deepEqual(
    lexInline("H~2~O").map((token) => token.type),
    ["text", "subscript", "text"],
  );
});

test("gfm hard breaks match mdast break nodes", () => {
  for (const source of ["foo  \nbar", "foo\\\nbar"]) {
    const expected = mdastCount(tree(source), "break");
    const actual = lexInline(source).filter((token) => token.type === "hardBreak").length;
    assert.equal(actual, expected, source);
  }
  assert.equal(lexInline("foo \nbar").some((token) => token.type === "hardBreak"), false);
});

test("gfm task list checked states match mdast", () => {
  const source = "- [ ] todo\n- [x] done\n- [X] upper";
  const expected: boolean[] = [];
  const list = tree(source).children[0];
  for (const item of list.children) expected.push(Boolean(item.checked));
  const actual = parseDocument(source).blocks
    .filter((block) => block.type === "listItem")
    .map((block) => Boolean(block.attrs.checked));
  assert.deepEqual(actual, expected);
});

test("gfm tagfilter escapes disallowed raw HTML tags", () => {
  assert.equal(
    filterRawHtmlTags("<strong> <title> <style> <em>"),
    "<strong> &lt;title> &lt;style> <em>",
  );
  assert.equal(
    filterRawHtmlTags("<blockquote>\n  <xmp> x <XMP> y\n</blockquote>"),
    "<blockquote>\n  &lt;xmp> x &lt;XMP> y\n</blockquote>",
  );
  assert.equal(
    filterRawHtmlTags("<script>x</script><textarea>y</textarea><iframe>"),
    "&lt;script>x&lt;/script>&lt;textarea>y&lt;/textarea>&lt;iframe>",
  );
  assert.equal(
    filterRawHtmlTags("<span title=\"x\">ok</span><strong>keep</strong>"),
    "<span title=\"x\">ok</span><strong>keep</strong>",
  );
  const profile = documentProfileFromMarkdown([
    "---",
    "kulangsu-tagfilter: true",
    "---",
    "",
    "body",
  ].join("\n"));
  assert.equal(profile.editor.tagfilter, true);
});
