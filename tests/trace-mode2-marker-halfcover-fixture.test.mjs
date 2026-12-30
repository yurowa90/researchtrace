// Public fixture structure only. No PDF generation or browser/native claim.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import {
  MARKER_PDF_CASES,
  markerObservationFixture,
  markerObservationFilename,
} from "./fixtures/record-extract/mode2-marker-minimal-corpus.mjs";

const hash = (value) => createHash("sha256").update(value).digest("hex");
const original = Object.freeze({
  control: [
    "0674f268758935e68a7584cfd03eef05ce2380bf83c0541621c41ffe7c84a4be",
    "7c99ee7d3b7c2e718cec507a27dbd90cf3a501cb0cdbd1a92de47e5787bae295",
  ],
  normal: [
    "73d42b54a4fc4319dc8200b7be0b59087ad397a402481996b428ae0459f53ba8",
    "79b18c839e08b808b07c416cfadb8b071efb1e18c12a56a35a441491e96ac870",
  ],
  covered: [
    "4f42dd71fd13c69fcb393a22fd46da24d0323506ecd94208000eb90c77d368b6",
    "f2a40d1c24d2155fc6d1543702483fac150721a16df2c304ee37edf9e531e8c2",
  ],
  "blank-target": [
    "940fcbb067a9b13e835ede2b72f6196ca782b707526699b78ad75eadbca2bd07",
    "e17ed6a537faf25554439ed6e3974ff03d07e10fbfdd8ef591ec1fb52351d3a3",
  ],
});

test("first: all four original fixture values and existing PDF bytes stay frozen", async () => {
  for (const [kind, [fixtureHash, pdfHash]] of Object.entries(original)) {
    assert.equal(hash(JSON.stringify(markerObservationFixture(kind))), fixtureHash, kind);
    assert.equal(
      hash(
        await readFile(
          new URL(
            "./fixtures/record-extract/pdf/" + markerObservationFilename(kind),
            import.meta.url,
          ),
        ),
      ),
      pdfHash,
      kind,
    );
  }
});

test("only one new half-covered filename is added", () => {
  assert.deepEqual(MARKER_PDF_CASES, [...Object.keys(original), "half-covered"]);
  assert.equal(
    markerObservationFilename("half-covered"),
    "synthetic-mode2-marker-minimal-half-covered.pdf",
  );
  for (const name of ["", "half", "../normal", undefined])
    assert.throws(() => markerObservationFixture(name));
});

test("the added half-cover PDF bytes are frozen independently of the original four", async () => {
  assert.equal(
    hash(
      await readFile(
        new URL(
          "./fixtures/record-extract/pdf/synthetic-mode2-marker-minimal-half-covered.pdf",
          import.meta.url,
        ),
      ),
    ),
    "18f698fd6b6fe64be08b3a1b6a1b1735b560385fa70fadfe2cd865ff8776a95f",
  );
});

test("half cover changes only a source drawing flag, preserving both identical glyphs and marker", () => {
  const normal = markerObservationFixture("normal"),
    half = markerObservationFixture("half-covered");
  assert.equal(half.pages[0].publicMarker.mode2HalfCovered, true);
  delete half.pages[0].publicMarker.mode2HalfCovered;
  assert.deepEqual(half, normal);
  assert.deepEqual(
    half.pages[0].items.map((item) => item.text),
    ["1", "1", "A"],
  );
  assert.deepEqual(
    half.pages[0].items
      .filter((item) => item.publicMode2)
      .map(({ x, y, width, publicCover }) => ({ x, y, width, publicCover })),
    [
      { x: 0.04, y: 0.075, width: 0.02, publicCover: true },
      { x: 0.046, y: 0.3705, width: 0.02, publicCover: undefined },
    ],
  );
});

test("cover geometry is the fixed upper half of the original source rectangle, never alpha-selected", () => {
  const item = markerObservationFixture("half-covered").pages[0].items[0];
  const full = [item.x * 750 - 4, (1 - item.y) * 1050 - 14.5, item.width * 750 + 8, 18.5];
  const half = [item.x * 750 - 4, (1 - item.y) * 1050 - 5.25, item.width * 750 + 8, 9.25];
  assert.deepEqual(full, [26, 956.75, 23, 18.5]);
  assert.deepEqual(half, [26, 966, 23, 9.25]);
  assert.equal(half[1], full[1] + full[3] / 2);
  assert.equal(half[3], full[3] / 2);
});

test("fixture instances do not mutate original cases or another half-cover instance", () => {
  const first = markerObservationFixture("half-covered"),
    second = markerObservationFixture("half-covered");
  first.pages[0].items[0].text = "PUBLIC MUTATION";
  first.pages[0].publicMarker.borders.length = 0;
  assert.deepEqual(markerObservationFixture("half-covered"), second);
  for (const [kind, [expected]] of Object.entries(original))
    assert.equal(hash(JSON.stringify(markerObservationFixture(kind))), expected);
});

test("old browser assertions remain byte-identical and original generator cover branch is retained", async () => {
  const browser = await readFile(
    new URL("./browser/mode2-marker-minimal-pretests.test.mjs", import.meta.url),
    "utf8",
  );
  const start = browser.indexOf(
    'for (const mode of ["control", "normal", "covered", "blank-target"])',
  );
  const end = browser.indexOf("// Public partial-cover characterization.", start);
  assert.ok(start >= 0);
  assert.equal(
    hash(browser.slice(start, end < 0 ? undefined : end).trimEnd()),
    "4a8143de906d147fa4e6d67d0ae1619b3e048ad495f05ed99607fdebb4aab911",
  );
  const generator = await readFile(
    new URL("../scripts/generate-mode2-marker-minimal-fixtures.mjs", import.meta.url),
    "utf8",
  );
  assert.ok(
    generator.includes(
      "if spec and spec.get('mode2Covered'):\n   c.saveState(); c.setFillColorRGB(1,1,1)\n   item=next(i for i in page['items'] if i.get('publicCover'))\n   c.rect(item['x']*750-4,(1-item['y'])*1050-14.5,item['width']*750+8,18.5,stroke=0,fill=1)\n   c.restoreState()",
    ),
  );
  assert.ok(generator.includes("if spec and spec.get('mode2HalfCovered'):"));
  assert.ok(
    generator.includes(
      "c.rect(item['x']*750-4,(1-item['y'])*1050-5.25,item['width']*750+8,9.25,stroke=0,fill=1)",
    ),
  );
  assert.ok(generator.includes("with open(destination,'xb')"));
});
