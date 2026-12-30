// Public synthetic full-output snapshots captured before the frame-aware refactor.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { analyzeLocalNarrativeLinks } from "../lib/trace/record-extract/local-narrative-links.ts";
const golden = JSON.parse(
  readFileSync(
    new URL("./fixtures/record-extract/local-narrative-link-v1-golden.json", import.meta.url),
    "utf8",
  ),
);
for (const [index, item] of golden.cases.entries()) {
  test(`v1 full-output golden case ${index + 1}`, async () => {
    if (item.expected.kind === "error") {
      await assert.rejects(analyzeLocalNarrativeLinks(...item.args), (error) => {
        assert.equal(error.name, item.expected.name);
        assert.equal(error.message, item.expected.message);
        return true;
      });
    } else {
      {
        const actual = await analyzeLocalNarrativeLinks(...item.args);
        assert.deepEqual(actual, item.expected.value);
        assert.equal(JSON.stringify(actual), JSON.stringify(item.expected.value));
      }
    }
  });
}
