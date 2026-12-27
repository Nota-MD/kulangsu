import assert from "node:assert/strict";
import test from "node:test";
import {
  autoPairBackspaceOutcome,
  autoPairTypingPlan,
  autoPairWrapClose,
  type AutoPairOptions,
} from "../src/editor/auto-pair.ts";
import { parseDocument } from "../src/parse/block-parser.ts";

const prose: AutoPairOptions = { autoPair: true, mode: "prose" };
const code: AutoPairOptions = { autoPair: true, mode: "code" };

test("brackets pair only at Typora boundaries and skip closers", () => {
  assert.deepEqual(autoPairTypingPlan("", 0, "[", prose), {
    kind: "pair", close: "]",
  });
  assert.deepEqual(autoPairTypingPlan("world", 0, "[", prose), {
    kind: "none",
  });
  assert.deepEqual(autoPairTypingPlan("hello", 5, "(", prose), {
    kind: "pair", close: ")",
  });
  assert.deepEqual(autoPairTypingPlan("[]", 1, "]", prose), {
    kind: "skip", advance: 1,
  });
  assert.deepEqual(autoPairTypingPlan("\\", 1, "(", prose), {
    kind: "none",
  });
  assert.deepEqual(autoPairTypingPlan("()", 1, "(", code), {
    kind: "pair", close: ")",
  });
});

test("quotes avoid word characters, escapes and balanced spans", () => {
  assert.deepEqual(autoPairTypingPlan("", 0, "'", prose), {
    kind: "pair", close: "'",
  });
  assert.deepEqual(autoPairTypingPlan("don", 3, "'", prose), {
    kind: "none",
  });
  assert.deepEqual(autoPairTypingPlan("''", 1, "'", prose), {
    kind: "skip", advance: 1,
  });
  assert.deepEqual(autoPairTypingPlan("\\", 1, '"', prose), {
    kind: "none",
  });
  assert.deepEqual(autoPairTypingPlan('"x"', 2, '"', prose), {
    kind: "skip", advance: 1,
  });
  assert.deepEqual(autoPairTypingPlan('"x" ', 4, '"', prose), {
    kind: "pair", close: '"',
  });
});

test("markdown symbols follow Typora symbol pairing rules", () => {
  assert.deepEqual(autoPairTypingPlan("", 0, "*", prose), {
    kind: "pair", close: "*",
  });
  assert.deepEqual(autoPairTypingPlan("word", 4, "*", prose), {
    kind: "none",
  });
  assert.deepEqual(autoPairTypingPlan("word ", 5, "*", prose), {
    kind: "pair", close: "*",
  });
  assert.deepEqual(autoPairTypingPlan("$$", 1, "$", prose), {
    kind: "skip", advance: 1,
  });
  assert.deepEqual(autoPairTypingPlan("", 0, "=", prose), {
    kind: "none",
  });
});

test("selection wrapping map and backspace pair removal", () => {
  assert.equal(autoPairWrapClose("[", "prose"), "]");
  assert.equal(autoPairWrapClose("=", "prose"), "=");
  assert.equal(autoPairWrapClose("(", "raw"), undefined);
  const doc = parseDocument("()");
  const blockId = doc.blocks[0]!.id;
  const removed = autoPairBackspaceOutcome(doc, blockId, 1, prose);
  assert.equal(removed?.doc.blocks[0]!.source, "");
  assert.equal(removed?.selection.anchor, 0);
  assert.equal(autoPairBackspaceOutcome(doc, blockId, 1, {
    autoPair: false, mode: "prose",
  }), null);
  const quoted = parseDocument("''");
  assert.equal(
    autoPairBackspaceOutcome(quoted, quoted.blocks[0]!.id, 1, prose)?.doc.blocks[0]!.source,
    "",
  );
});

test("lone list markers stay paragraphs until followed by whitespace", () => {
  for (const marker of ["*", "-", "+", "1."]) {
    assert.equal(parseDocument(marker).blocks[0]!.type, "paragraph");
  }
  for (const marker of ["* ", "- ", "+ ", "1. "]) {
    assert.equal(parseDocument(marker).blocks[0]!.type, "listItem");
  }
});
