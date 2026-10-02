import { createHash, randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const DECISIONS = ["included", "excluded", "pending"];
const RATE = 0.1;
const OPAQUE_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const SHA256 = /^[a-fA-F0-9]{64}$/;
const SEED = /^[a-fA-F0-9]{32}$/;

function fail(message) {
  // Never put a supplied value, key, filename, or source content in an error.
  throw new Error(message);
}

function exactKeys(value, keys) {
  if (
    value === null ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.keys(value).length !== keys.length ||
    !keys.every((key) => Object.hasOwn(value, key))
  ) {
    fail("Invalid manifest fields; only the documented schema is accepted.");
  }
}

function isId(value) {
  return typeof value === "string" && OPAQUE_ID.test(value);
}

function compare(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

/** Validate and canonicalize metadata only. No source files are opened. */
export function validateManifest(input) {
  exactKeys(input, ["schemaVersion", "runId", "protocolId", "candidates"]);
  if (input.schemaVersion !== 1 || !isId(input.runId) || !isId(input.protocolId)) {
    fail("Invalid manifest version or opaque identifier.");
  }
  if (!Array.isArray(input.candidates) || input.candidates.length === 0) {
    fail("The candidate inventory must be a nonempty array.");
  }
  const ids = new Set();
  const candidates = input.candidates.map((candidate) => {
    exactKeys(candidate, ["id", "decision", "retrieved", "critical", "sha256"]);
    if (
      !isId(candidate.id) ||
      !DECISIONS.includes(candidate.decision) ||
      typeof candidate.retrieved !== "boolean" ||
      typeof candidate.critical !== "boolean" ||
      (candidate.sha256 !== null &&
        (typeof candidate.sha256 !== "string" || !SHA256.test(candidate.sha256))) ||
      (candidate.retrieved && candidate.sha256 === null)
    ) {
      fail("Invalid candidate metadata; retrieved sources require a SHA-256 digest.");
    }
    if (ids.has(candidate.id)) fail("Duplicate candidate identifiers are not allowed.");
    ids.add(candidate.id);
    return {
      id: candidate.id,
      decision: candidate.decision,
      retrieved: candidate.retrieved,
      critical: candidate.critical,
      sha256: candidate.sha256?.toLowerCase() ?? null,
    };
  });
  candidates.sort((a, b) => compare(a.id, b.id));
  return { schemaVersion: 1, runId: input.runId, protocolId: input.protocolId, candidates };
}

function rank(candidates, seed, phase) {
  return candidates
    .map((candidate) => ({
      candidate,
      rank: sha256(JSON.stringify([seed, phase, candidate.id])),
    }))
    .sort((a, b) => compare(a.rank, b.rank) || compare(a.candidate.id, b.candidate.id))
    .map(({ candidate }) => candidate);
}

function sample(candidates, seed, phase) {
  return rank(candidates, seed, phase).slice(0, Math.ceil(candidates.length * RATE));
}

/** A plan is not a completed audit and does not verify supplied source hashes. */
export function createAuditPlan(input, suppliedSeed) {
  const manifest = validateManifest(input);
  const seed = suppliedSeed === undefined ? randomBytes(16).toString("hex") : suppliedSeed;
  if (typeof seed !== "string" || !SEED.test(seed)) {
    fail("The seed must contain exactly 32 hexadecimal characters.");
  }
  const normalizedSeed = seed.toLowerCase();
  const selectionStrata = DECISIONS.map((decision) => {
    const population = manifest.candidates.filter((candidate) => candidate.decision === decision);
    const sampled = sample(population, normalizedSeed, "selection");
    return {
      decision,
      populationCount: population.length,
      sampledIds: sampled.map(({ id }) => id),
    };
  });
  const selectionIds = new Set(selectionStrata.flatMap(({ sampledIds }) => sampledIds));
  const retrieved = manifest.candidates.filter((candidate) => candidate.retrieved);
  const extractionSample = sample(retrieved, normalizedSeed, "extraction");
  const extractionRandomIds = new Set(extractionSample.map(({ id }) => id));
  const criticalRetrieved = retrieved.filter((candidate) => candidate.critical);
  const extractionIds = new Set([...extractionRandomIds, ...criticalRetrieved.map(({ id }) => id)]);
  const selection = rank(
    manifest.candidates.filter(({ id }) => selectionIds.has(id)),
    normalizedSeed,
    "selection-blind-order",
  );
  const extraction = rank(
    retrieved.filter(({ id }) => extractionIds.has(id)),
    normalizedSeed,
    "extraction-blind-order",
  );
  const common = {
    schemaVersion: 1,
    runId: manifest.runId,
    protocolId: manifest.protocolId,
    status: "plan_only",
    auditPerformed: false,
    sourceHashesVerified: false,
  };
  return {
    coordinator: {
      ...common,
      seed: normalizedSeed,
      manifestSha256: sha256(JSON.stringify(manifest)),
      sampling: {
        rate: RATE,
        ranking: "SHA-256 of JSON [lowercase seed, phase, opaque ID], ascending; ID breaks ties",
        rounding: "ceil per nonempty population; sampling without replacement",
        selection: "separate included, excluded, pending strata; blind output mixes all strata",
        extraction:
          "all retrieved candidates, regardless of decision; add every retrieved critical source",
      },
      candidates: manifest.candidates,
      selectionStrata,
      extraction: {
        populationCount: retrieved.length,
        randomSampleIds: extractionSample.map(({ id }) => id),
        additionalCriticalIds: criticalRetrieved
          .filter(({ id }) => !extractionRandomIds.has(id))
          .map(({ id }) => id),
        sampledIds: extraction.map(({ id }) => id),
      },
      missingCriticalSourceIds: manifest.candidates
        .filter(({ critical, retrieved: available }) => critical && !available)
        .map(({ id }) => id),
    },
    selectionBlind: {
      ...common,
      candidates: selection.map(({ id, sha256: digest, retrieved: available }) => ({
        id,
        sha256: digest,
        retrieved: available,
      })),
    },
    extractionBlind: {
      ...common,
      candidates: extraction.map(({ id, sha256: digest }) => ({ id, sha256: digest })),
    },
  };
}

/** Only the input manifest is read. Existing output directories are never reused. */
export async function prepareAuditFiles(manifestPath, outputDirectory, seed) {
  let input;
  try {
    input = JSON.parse(await readFile(manifestPath, "utf8"));
  } catch {
    fail("Unable to read a valid JSON manifest; no plan was written.");
  }
  const plan = createAuditPlan(input, seed);
  try {
    await mkdir(outputDirectory, { mode: 0o700 });
  } catch {
    fail("Output directory must be new and its parent must already exist; no files were replaced.");
  }
  try {
    // The coordinator file is written last. A partial directory must never be
    // mistaken for a complete plan; rerun with a new directory after a failure.
    for (const [filename, contents] of [
      ["selection-blind.json", plan.selectionBlind],
      ["extraction-blind.json", plan.extractionBlind],
      ["coordinator.json", plan.coordinator],
    ]) {
      await writeFile(
        resolve(outputDirectory, filename),
        `${JSON.stringify(contents, null, 2)}\n`,
        {
          mode: 0o600,
          flag: "wx",
        },
      );
    }
  } catch {
    fail("Plan write failed; output may be partial. Use a new directory before proceeding.");
  }
  return plan;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.length < 2 || args.length > 3) {
    process.stderr.write(
      "Usage: node scripts/prepare-research-audit.mjs <manifest.json> <new-output-dir> [32hex-seed]\n",
    );
    process.exitCode = 1;
  } else {
    try {
      await prepareAuditFiles(...args);
      process.stdout.write(
        "Audit plan prepared. Audit not performed; source hashes not verified.\n",
      );
    } catch (error) {
      process.stderr.write(`${error.message}\n`);
      process.exitCode = 1;
    }
  }
}
