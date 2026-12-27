import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

const markdownRoundTripCases = JSON.parse(
  readFileSync(new URL("./fixtures/legacy-conformance.json", import.meta.url), "utf8"),
) as Array<{ name: string; markdown: string; expected: string }>;
import { parseDocument } from "../src/parse/block-parser.ts";
import { serializeDocument } from "../src/model/document.ts";

test("legacy round-trip corpus stays lossless", () => {
  assert.equal(markdownRoundTripCases.length > 100, true);
  for (const item of markdownRoundTripCases) {
    const output = serializeDocument(parseDocument(item.markdown));
    assert.equal(output, item.markdown, item.name);
  }
});
