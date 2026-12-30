// Public synthetic full outputs captured before joint-root mode. No real records.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { analyzeLocalNarrativeFrameLinks } from "../lib/trace/record-extract/local-narrative-links.ts";
const golden = JSON.parse(
  readFileSync(
    new URL("./fixtures/record-extract/local-narrative-frame-v1-golden.json", import.meta.url),
    "utf8",
  ),
);
for (const [i, item] of golden.cases.entries())
  test(`frame v1 full-output golden ${i + 1}`, async () => {
    if (item.expected.kind === "error")
      await assert.rejects(analyzeLocalNarrativeFrameLinks(...item.args), (e) => {
        assert.equal(e.name, item.expected.name);
        assert.equal(e.message, item.expected.message);
        return true;
      });
    else {
      const actual = await analyzeLocalNarrativeFrameLinks(...item.args);
      assert.deepEqual(actual, item.expected.value);
      assert.equal(JSON.stringify(actual), JSON.stringify(item.expected.value));
    }
  });
