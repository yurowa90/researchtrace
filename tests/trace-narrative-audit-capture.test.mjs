// Public synthetic temporary files only; script absence is not behavioral RED.
import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  statSync,
  rmSync,
  existsSync,
  readdirSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { localJointContinuationFixture } from "./fixtures/record-extract/local-joint-continuation-corpus.mjs";
import {
  analyzeLocalNarratives,
  fingerprintLocalNarrativeInput,
} from "../lib/trace/record-extract/local-narrative.ts";
import { analyzeLocalJointNarratives } from "../lib/trace/record-extract/local-joint-narratives.ts";
import { analyzeLocalJointNarrativeFrameLinks } from "../lib/trace/record-extract/local-narrative-links.ts";

const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const codePaths = [
  "../lib/trace/record-extract/contracts.ts",
  "../lib/trace/record-extract/local-semantic.ts",
  "../lib/trace/record-extract/local-narrative.ts",
  "../lib/trace/record-extract/local-joint-narratives.ts",
  "../lib/trace/record-extract/local-narrative-links.ts",
];
const wrapped = (context) => `{
  "syntheticMetadata": "WRAPPER_ONLY_CANARY",
  "context": ${JSON.stringify(context, null, 2)}
}\n`;
async function prepare() {
  const f = localJointContinuationFixture();
  const ir = JSON.stringify(f.data);
  const baseContext = { ...f.context, parentDataDigest: await fingerprintLocalNarrativeInput(ir) };
  const base = await analyzeLocalNarratives(ir, JSON.stringify(baseContext));
  const jointContext = {
    parentDataDigest: base.parentDataDigest,
    narrativeContextDigest: base.contextDigest,
    excludedCatalogueTables: f.excludedCatalogueTables,
  };
  const joint = await analyzeLocalJointNarratives(
    ir,
    JSON.stringify(baseContext),
    JSON.stringify(jointContext),
  );
  const linkContext = {
    parentDataDigest: base.parentDataDigest,
    narrativeContextDigest: base.contextDigest,
    jointDigest: joint.jointDigest,
    links: [
      { from: f.source.input, to: f.fragments[0].input },
      { from: f.fragments[0].input, to: f.fragments[1].input },
    ],
    pageFrameHints: [],
  };
  return { ir, baseContext, jointContext, linkContext };
}
async function expected(p) {
  const baseText = JSON.stringify(p.baseContext);
  const jointText = JSON.stringify(p.jointContext);
  return {
    base: await analyzeLocalNarratives(p.ir, baseText),
    joint: await analyzeLocalJointNarratives(p.ir, baseText, jointText),
    links: await analyzeLocalJointNarrativeFrameLinks(
      p.ir,
      baseText,
      jointText,
      JSON.stringify(p.linkContext),
    ),
  };
}
function files(p, alias) {
  return {
    [`${alias}.json`]: p.ir,
    [`${alias}.joint-context-private.json`]: wrapped(p.baseContext),
    [`${alias}.joint-scope-private.json`]: JSON.stringify(p.jointContext, null, 2) + "\n",
    [`${alias}.joint-frame-link-context-private.json`]: wrapped(p.linkContext),
  };
}
function writeInputs(input, p, count = 1) {
  const snapshot = {};
  for (let i = 1; i <= count; i++) {
    const alias = `S${String(i).padStart(3, "0")}`;
    for (const [name, text] of Object.entries(files(p, alias))) {
      writeFileSync(join(input, name), text);
      snapshot[name] = Buffer.from(text);
    }
  }
  return snapshot;
}
function run(input, output, count = "1") {
  return spawnSync(
    process.execPath,
    [
      "--import",
      "./scripts/register-local.mjs",
      "scripts/p8_capture_narrative_audit.mjs",
      "--ir-dir",
      input,
      "--out-dir",
      output,
      "--count",
      count,
    ],
    { encoding: "utf8", timeout: 20000 },
  );
}
async function temporary(fn) {
  const root = mkdtempSync(join(tmpdir(), "trace-narrative-audit-synthetic-"));
  const input = join(root, "input");
  mkdirSync(input);
  try {
    await fn(input, join(root, "output"));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
function unchanged(input, snapshot) {
  assert.deepEqual(readdirSync(input).sort(), Object.keys(snapshot).sort());
  for (const [name, bytes] of Object.entries(snapshot))
    assert.deepEqual(readFileSync(join(input, name)), bytes);
}

test("narrative capture binds original contexts and exact three API results; refuses existing output", async () => {
  const p = await prepare();
  const oracle = await expected(p);
  assert.equal(oracle.joint.joints.length, 1);
  assert.equal(oracle.links.coverage.acceptedLinks, 2);
  await temporary(async (input, output) => {
    const snapshot = writeInputs(input, p);
    const result = run(input, output);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), { captured: 1, inputMutation: false });
    const analysis = readFileSync(join(output, "S001.json"));
    assert.deepEqual(JSON.parse(analysis), oracle);
    const manifest = JSON.parse(readFileSync(join(output, "capture-manifest-private.json")));
    assert.equal(manifest.kind, "trace.private-narrative-audit-capture.v1");
    assert.deepEqual(Object.keys(manifest.codeHashes).sort(), [...codePaths].sort());
    for (const path of codePaths)
      assert.equal(
        manifest.codeHashes[path],
        hash(
          readFileSync(
            new URL(path, new URL("../scripts/p8_capture_narrative_audit.mjs", import.meta.url)),
          ),
        ),
      );
    assert.equal(
      manifest.captureScriptSha256,
      hash(readFileSync(new URL("../scripts/p8_capture_narrative_audit.mjs", import.meta.url))),
    );
    const record = manifest.documents[0];
    assert.equal(record.irSha256, hash(snapshot["S001.json"]));
    assert.equal(
      record.narrativeContextFileSha256,
      hash(snapshot["S001.joint-context-private.json"]),
    );
    assert.equal(record.jointContextFileSha256, hash(snapshot["S001.joint-scope-private.json"]));
    assert.equal(
      record.linkContextFileSha256,
      hash(snapshot["S001.joint-frame-link-context-private.json"]),
    );
    for (const name of ["base", "joint", "link"]) {
      const bytes = readFileSync(join(output, `S001.${name}-context.json`));
      const key = name === "base" ? "narrativeContextSha256" : `${name}ContextSha256`;
      assert.equal(record[key], hash(bytes));
      assert.deepEqual(JSON.parse(bytes), p[name === "base" ? "baseContext" : `${name}Context`]);
    }
    assert.equal(record.analysisSha256, hash(analysis));
    assert.equal(record.base.parentDataDigest, oracle.base.parentDataDigest);
    assert.equal(record.joint.jointDigest, oracle.joint.jointDigest);
    assert.equal(record.links.linkContextDigest, oracle.links.linkContextDigest);
    unchanged(input, snapshot);
    assert.equal(statSync(output).mode & 0o777, 0o700);
    for (const file of readdirSync(output))
      assert.equal(statSync(join(output, file)).mode & 0o777, 0o600);
    const before = Object.fromEntries(
      readdirSync(output).map((file) => [file, hash(readFileSync(join(output, file)))]),
    );
    const repeated = run(input, output);
    assert.notEqual(repeated.status, 0);
    assert.match(repeated.stderr, /EEXIST/u);
    for (const [file, digest] of Object.entries(before))
      assert.equal(hash(readFileSync(join(output, file))), digest);
    unchanged(input, snapshot);
  });
});

test("narrative capture preserves stale base, joint and link rejection without rebinding", async () => {
  for (const stage of ["base", "joint", "link"]) {
    const p = await prepare();
    p[`${stage}Context`][stage === "base" ? "parentDataDigest" : "narrativeContextDigest"] =
      "0".repeat(64);
    const oracle = await expected(p);
    const target = oracle[stage === "link" ? "links" : stage];
    const code = {
      base: "HINTS_STALE",
      joint: "JOINT_BINDING_MISMATCH",
      link: "LINK_BINDING_MISMATCH",
    }[stage];
    assert.ok(target.issues.some((issue) => issue.code === code));
    await temporary(async (input, output) => {
      const snapshot = writeInputs(input, p);
      const result = run(input, output);
      assert.equal(result.status, 0, result.stderr);
      assert.deepEqual(JSON.parse(readFileSync(join(output, "S001.json"))), oracle);
      unchanged(input, snapshot);
    });
  }
});

test("narrative capture preserves parser throws and nested duplicate-key rejection", async () => {
  const p = await prepare();
  await temporary(async (input, output) => {
    const snapshot = writeInputs(input, p);
    const name = "S001.joint-frame-link-context-private.json";
    const raw = JSON.stringify(p.linkContext).replace('"links":', '"links":[],"links":');
    snapshot[name] = Buffer.from(`{"context":${raw}}`);
    writeFileSync(join(input, name), snapshot[name]);
    await assert.rejects(
      analyzeLocalJointNarrativeFrameLinks(
        p.ir,
        JSON.stringify(p.baseContext),
        JSON.stringify(p.jointContext),
        raw,
      ),
      { message: "CONTEXT_DUPLICATE_KEY" },
    );
    const result = run(input, output);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /CONTEXT_DUPLICATE_KEY/u);
    assert.equal(existsSync(join(output, "capture-manifest-private.json")), false);
    unchanged(input, snapshot);
  });
  await temporary(async (input, output) => {
    const snapshot = writeInputs(input, p);
    snapshot["S001.json"] = Buffer.from("\ufeff" + p.ir);
    writeFileSync(join(input, "S001.json"), snapshot["S001.json"]);
    await assert.rejects(analyzeLocalNarratives("\ufeff" + p.ir, JSON.stringify(p.baseContext)), {
      message: "JSON_INVALID",
    });
    const result = run(input, output);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /JSON_INVALID/u);
    assert.equal(existsSync(join(output, "capture-manifest-private.json")), false);
    unchanged(input, snapshot);
  });
});

test("narrative capture supports twenty-five synthetic aliases and rejects output inside input", async () => {
  const p = await prepare();
  await temporary(async (input, output) => {
    const snapshot = writeInputs(input, p, 25);
    const result = run(input, output, "25");
    assert.equal(result.status, 0, result.stderr);
    const manifest = JSON.parse(readFileSync(join(output, "capture-manifest-private.json")));
    assert.equal(manifest.documents.length, 25);
    assert.deepEqual(
      manifest.documents.map((d) => d.alias),
      Array.from({ length: 25 }, (_, i) => `S${String(i + 1).padStart(3, "0")}`),
    );
    unchanged(input, snapshot);
    const forbidden = join(input, "new-output");
    const denied = run(input, forbidden);
    assert.notEqual(denied.status, 0);
    assert.match(denied.stderr, /OUTPUT_IN_INPUT/u);
    assert.equal(existsSync(forbidden), false);
    unchanged(input, snapshot);
  });
});
