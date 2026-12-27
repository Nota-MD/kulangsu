import assert from "node:assert/strict";
import test from "node:test";
import { lexInline } from "../src/parse/inline-lexer.ts";
import {
  expandedTokenStarts,
  findTokenByStart,
  sameStarts,
} from "../src/render/expand.ts";

test("caret inside a token expands that token only", () => {
  const source = "a **bold** b *em* c";
  const tokens = lexInline(source);
  const boldStart = source.indexOf("**");
  const emStart = source.indexOf("*em*");
  const expanded = expandedTokenStarts(tokens, boldStart + 3, boldStart + 3);
  assert.deepEqual(Array.from(expanded), [boldStart]);
  assert.equal(expanded.has(emStart), false);
});

test("collapsed caret before and after token keeps it collapsed", () => {
  const source = "a **bold** b";
  const tokens = lexInline(source);
  const start = source.indexOf("**");
  const end = start + "**bold**".length;
  assert.equal(expandedTokenStarts(tokens, 0, 0).size, 0);
  assert.equal(expandedTokenStarts(tokens, end + 1, end + 1).size, 0);
});

test("mark boundaries expand inclusively and after token stays collapsed", () => {
  const source = "**bold**";
  const tokens = lexInline(source);
  assert.deepEqual(Array.from(expandedTokenStarts(tokens, 7, 7)), [0]);
  assert.deepEqual(Array.from(expandedTokenStarts(tokens, 0, 0)), [0]);
  assert.deepEqual(Array.from(expandedTokenStarts(tokens, 8, 8)), [0]);
  assert.equal(expandedTokenStarts(tokens, 9, 9).size, 0);
});

test("link boundaries stay expanded while caret touches either end", () => {
  const source = "[github](https://e.test)";
  const tokens = lexInline(source);
  const end = source.length;
  assert.deepEqual(Array.from(expandedTokenStarts(tokens, end, end)), [0]);
  assert.deepEqual(Array.from(expandedTokenStarts(tokens, 0, 0)), [0]);
  assert.equal(expandedTokenStarts(tokens, end + 1, end + 1).size, 0);
});

test("selection overlapping multiple tokens expands each", () => {
  const source = "**a** and *b*";
  const tokens = lexInline(source);
  const starts = expandedTokenStarts(tokens, 2, 11);
  assert.equal(starts.has(0), true);
  assert.equal(starts.has(10), true);
});

test("nested tokens expand independently", () => {
  const source = "**bold *em* text**";
  const tokens = lexInline(source);
  const emStart = source.indexOf("*em*");
  const expanded = expandedTokenStarts(tokens, emStart + 1, emStart + 1);
  assert.equal(expanded.has(0), false);
  assert.equal(expanded.has(emStart), true);

  const outer = expandedTokenStarts(tokens, 3, 3);
  assert.equal(outer.has(0), true);
  assert.equal(outer.has(emStart), false);
});

test("sameStarts compares contents", () => {
  assert.equal(sameStarts(new Set([1, 2]), new Set([2, 1])), true);
  assert.equal(sameStarts(new Set([1]), new Set([2])), false);
});

test("findTokenByStart finds nested tokens", () => {
  const source = "**[x](u)**";
  const tokens = lexInline(source);
  const link = findTokenByStart(tokens, 2);
  assert.equal(link?.type, "link");
  const outer = findTokenByStart(tokens, 0);
  assert.equal(outer?.type, "strong");
  assert.equal(findTokenByStart(tokens, 1), null);
});
