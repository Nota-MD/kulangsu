import assert from "node:assert/strict";
import test from "node:test";
import { lexInline, type InlineToken } from "../src/parse/inline-lexer.ts";

function kinds(source: string): string[] {
  return lexInline(source).map((token) => token.type);
}

function rawCoverage(tokens: InlineToken[], source: string): void {
  assert.equal(tokens.map((token) => token.raw).join(""), source);
}

test("plain text is one token", () => {
  const tokens = lexInline("hello world");
  assert.equal(tokens.length, 1);
  assert.equal(tokens[0]!.type, "text");
  assert.equal(tokens[0]!.raw, "hello world");
});

test("formatted delimiters tokenize recursively", () => {
  const strong = lexInline("**bold**");
  assert.equal(strong.length, 1);
  assert.equal(strong[0]!.type, "strong");
  assert.equal(strong[0]!.attrs.contentStart, 2);
  assert.equal(strong[0]!.attrs.contentEnd, 6);
  assert.equal(strong[0]!.children?.[0]!.raw, "bold");

  const nested = lexInline("**bold *italic* [link](https://e.test)**");
  const outer = nested[0]!;
  assert.equal(outer.type, "strong");
  assert.deepEqual(
    outer.children?.map((token) => token.type),
    ["text", "em", "text", "link"],
  );
  assert.equal(outer.children?.[3]!.attrs.href, "https://e.test");
});

test("underscore and double underscore delimiters", () => {
  assert.deepEqual(kinds("_em_ and __strong__"), [
    "em",
    "text",
    "strong",
  ]);
  assert.deepEqual(kinds("snake_case_name"), ["text"]);
});

test("strike and highlight", () => {
  assert.deepEqual(kinds("~~gone~~ and ==mark=="), [
    "strike",
    "text",
    "highlight",
  ]);
});

test("code span supports multiple backticks and nested markers", () => {
  const tokens = lexInline("use ``a ` b`` now");
  assert.deepEqual(tokens.map((token) => token.type), ["text", "code", "text"]);
  assert.equal(tokens[1]!.attrs.fence, "``");
  assert.equal(tokens[1]!.attrs.contentStart, 6);
  assert.equal(tokens[1]!.attrs.contentEnd, 11);
  const unclosed = lexInline("`open");
  assert.deepEqual(unclosed.map((token) => token.type), ["text"]);
});

test("escapes expose one-character content", () => {
  const tokens = lexInline("a \\* b");
  assert.deepEqual(tokens.map((token) => token.type), ["text", "escape", "text"]);
  assert.equal(tokens[1]!.raw, "\\*");
  assert.equal(tokens[1]!.attrs.contentStart, 3);
  assert.equal(tokens[1]!.attrs.contentEnd, 4);
});

test("inline math requires tight delimiters and skips escapes", () => {
  assert.deepEqual(kinds("$x+1$"), ["inlineMath"]);
  assert.deepEqual(kinds("$ x $"), ["text"]);
  assert.deepEqual(kinds("price $5 and $6"), ["text"]);
  assert.deepEqual(kinds("$x\\$y$"), ["inlineMath"]);
  assert.deepEqual(kinds("$$x$$"), ["text"]);
});

test("links capture label and destination", () => {
  const tokens = lexInline("see [label **bold**](https://e.test/a_(b) \"title\") end");
  const link = tokens.find((token) => token.type === "link")!;
  assert.equal(link.attrs.href, "https://e.test/a_(b)");
  assert.equal(link.attrs.title, "title");
  assert.equal(link.attrs.labelStart, 5);
  assert.equal(link.attrs.labelEnd, 19);
  assert.equal(link.children?.some((token) => token.type === "strong"), true);
  assert.equal(
    link.raw,
    "[label **bold**](https://e.test/a_(b) \"title\")",
  );
  rawCoverage(tokens, "see [label **bold**](https://e.test/a_(b) \"title\") end");
});

test("images capture alt, source, title and empty destination", () => {
  const token = lexInline("![alt](img.png \"t\")")[0]!;
  assert.equal(token.type, "image");
  assert.equal(token.attrs.alt, "alt");
  assert.equal(token.attrs.src, "img.png");
  assert.equal(token.attrs.title, "t");
  assert.equal(token.attrs.labelStart, 2);
  assert.equal(token.attrs.labelEnd, 5);

  const empty = lexInline("![]()")[0]!;
  assert.equal(empty.type, "image");
  assert.equal(empty.attrs.src, "");
  assert.equal(empty.attrs.destStart, 4);
  assert.equal(empty.attrs.destEnd, 4);
});

test("incomplete image or link syntax stays text", () => {
  assert.deepEqual(kinds("![alt]("), ["text"]);
  assert.deepEqual(kinds("[label]("), ["text"]);
  assert.deepEqual(kinds("![alt]() extra"), [
    "image",
    "text",
  ]);
});

test("angle bracket destination and nested brackets in label", () => {
  const token = lexInline("[a [b]](<x y.md>)")[0]!;
  assert.equal(token.type, "link");
  assert.equal(token.attrs.href, "x y.md");
  assert.equal(token.attrs.labelStart, 1);
  assert.equal(token.attrs.labelEnd, 6);
});

test("typora subscript and double tilde strikethrough", () => {
  assert.deepEqual(kinds("~~gone~~ and ~also~"), [
    "strike",
    "text",
    "subscript",
  ]);
  assert.deepEqual(kinds("~ spaced ~"), ["text"]);
  assert.deepEqual(kinds("X^2^"), ["text", "superscript"]);
});

test("gfm autolink literals cover www, schemes and emails", () => {
  const tokens = lexInline(
    "Visit www.commonmark.org/help, https://e.test/a_(b). and foo+bar@a.b!",
  );
  const links = tokens.filter((token) => token.type === "autolink");
  assert.deepEqual(
    links.map((token) => token.attrs.href),
    [
      "http://www.commonmark.org/help",
      "https://e.test/a_(b)",
      "mailto:foo+bar@a.b",
    ],
  );
  const nested = lexInline("[www.example.com](https://e.test)")[0]!;
  assert.equal(nested.type, "link");
  assert.equal(nested.children?.some((token) => token.type === "autolink"), false);
});

test("gfm extended autolink edge examples", () => {
  const parens = lexInline("(www.google.com/search?q=Markup+(business)))").find(
    (token) => token.type === "autolink",
  )!;
  assert.ok(parens);
  assert.equal(parens.raw, "www.google.com/search?q=Markup+(business)");
  const entity = lexInline("www.google.com/?q=a&hl;")[0]!;
  assert.equal(entity.raw, "www.google.com/?q=a");
  const invalid = lexInline("a.b-c_d@a.b-")[0]!;
  assert.equal(invalid.type, "text");
});

test("hard line breaks use two spaces or a trailing backslash", () => {
  const spaces = lexInline("a  \nb");
  assert.deepEqual(spaces.map((token) => token.type), ["text", "hardBreak", "text"]);
  const slash = lexInline("a\\\nb");
  assert.deepEqual(slash.map((token) => token.type), ["text", "hardBreak", "text"]);
  assert.deepEqual(kinds("a \nb"), ["text", "softBreak", "text"]);
});

test("token raws reconstruct the full source", () => {
  const source =
    "**a** _b_ ~~c~~ ==d== `e` [f](u) ![g](i.png) $x$ \\* plain";
  const tokens = lexInline(source);
  rawCoverage(tokens, source);
  assert.equal(tokens.map((token) => token.type).includes("image"), true);
});
