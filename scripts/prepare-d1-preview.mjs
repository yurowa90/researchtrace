import { readFile, writeFile, mkdir, lstat, realpath, readdir, rm } from "node:fs/promises";
import { resolve, relative, isAbsolute, dirname, basename } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { checkSchoolArtifact } from "./check-school-artifact.mjs";

const repository = fileURLToPath(new URL("../", import.meta.url));
const previewName = "researchtrace-school-d1-preview";
const placeholderDatabase = "00000000-0000-4000-8000-000000000001";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const distinctHex = (value) => new Set(value.replaceAll("-", "")).size >= 6;
const emptyArrays = [
  "kv_namespaces",
  "vectorize",
  "ai_search_namespaces",
  "ai_search",
  "hyperdrive",
  "workflows",
  "secrets_store_secrets",
  "artifacts",
  "services",
  "analytics_engine_datasets",
  "unsafe_hello_world",
  "flagship",
  "ratelimits",
  "worker_loaders",
  "migrations",
  "dispatch_namespaces",
  "send_email",
  "mtls_certificates",
  "pipelines",
  "vpc_services",
  "vpc_networks",
  "r2_buckets",
];
const moduleRules = [{ type: "ESModule", globs: ["**/*.js", "**/*.mjs"] }];
const plain = (value) =>
  !!value &&
  typeof value === "object" &&
  !Array.isArray(value) &&
  Object.getPrototypeOf(value) === Object.prototype;
const fail = () => Error("Preview package validation failed. No remote operation was performed.");

function inputs(value) {
  if (
    !plain(value) ||
    typeof value.accountId !== "string" ||
    !/^[0-9a-f]{32}$/.test(value.accountId) ||
    !distinctHex(value.accountId) ||
    typeof value.databaseId !== "string" ||
    !uuid.test(value.databaseId) ||
    !distinctHex(value.databaseId) ||
    value.databaseId === placeholderDatabase ||
    typeof value.storageId !== "string" ||
    !value.storageId.startsWith("trace-d1-preview-") ||
    !uuid.test(value.storageId.slice(17)) ||
    !distinctHex(value.storageId.slice(17)) ||
    typeof value.origin !== "string" ||
    !/^https:\/\/researchtrace-school-d1-preview\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.workers\.dev$/.test(
      value.origin,
    ) ||
    /\.(?:example|placeholder|replace|your-account)\.workers\.dev$/.test(value.origin)
  )
    throw fail();
  return {
    accountId: value.accountId,
    databaseId: value.databaseId,
    storageId: value.storageId,
    origin: value.origin,
  };
}
function localRequired(root) {
  return {
    name: previewName,
    compatibility_date: "2026-05-15",
    compatibility_flags: ["nodejs_compat"],
    vars: { TRACE_AUTH_MODE: "google", TRACE_SCHOOL_STORAGE: "d1" },
    main: "index.js",
    assets: { directory: "../client" },
    no_bundle: true,
    rules: moduleRules,
    d1_databases: [
      {
        binding: "TRACE_SCHOOL_DB",
        database_name: "trace-school-local",
        database_id: placeholderDatabase,
        migrations_dir: resolve(root, "migrations/trace-school"),
      },
    ],
  };
}

/** This is intentionally stricter than the unchanged local build gate. New
 * Wrangler-generated fields require review instead of being copied remotely. */
export function checkD1LocalArtifact(config, { repoRoot = repository } = {}) {
  if (!plain(config)) return ["Expected a local D1 artifact object"];
  const required = localRequired(resolve(repoRoot)),
    optional = {
      ...Object.fromEntries(emptyArrays.map((key) => [key, []])),
      topLevelName: previewName,
      dev: {
        ip: "localhost",
        local_protocol: "http",
        upstream_protocol: "http",
        enable_containers: true,
        generate_types: false,
      },
      durable_objects: { bindings: [] },
      queues: { producers: [], consumers: [] },
      legacy_env: true,
      jsx_factory: "React.createElement",
      jsx_fragment: "React.Fragment",
      triggers: {},
      build: { watch_dir: "./src" },
      logfwdr: { bindings: [] },
      observability: { enabled: true },
      python_modules: { exclude: ["**/*.pyc"] },
      define: {},
      cloudchamber: {},
    };
  let errors;
  try {
    errors = checkSchoolArtifact(config);
  } catch {
    return ["Malformed local artifact structure"];
  }
  for (const [key, expected] of Object.entries(required))
    if (!isDeepStrictEqual(config[key], expected))
      errors.push("Unexpected local artifact field: " + key);
  for (const [key, actual] of Object.entries(config))
    if (
      !Object.hasOwn(required, key) &&
      (!Object.hasOwn(optional, key) || !isDeepStrictEqual(actual, optional[key]))
    )
      errors.push("Unexpected local artifact field: " + key);
  return errors;
}
function remoteConfig(value, root) {
  const expected = inputs(value);
  return {
    name: previewName,
    account_id: expected.accountId,
    main: resolve(root, "dist/server/index.js"),
    compatibility_date: "2026-05-15",
    compatibility_flags: ["nodejs_compat"],
    vars: {
      TRACE_AUTH_MODE: "google",
      TRACE_SCHOOL_STORAGE: "d1",
      TRACE_SCHOOL_STORAGE_ID: expected.storageId,
      TRACE_PUBLIC_ORIGIN: expected.origin,
    },
    d1_databases: [
      {
        binding: "TRACE_SCHOOL_DB",
        database_name: previewName,
        database_id: expected.databaseId,
        migrations_dir: resolve(root, "migrations/trace-school"),
      },
    ],
    assets: { directory: resolve(root, "dist/client") },
    no_bundle: true,
    rules: moduleRules,
    workers_dev: true,
    preview_urls: false,
    observability: { enabled: false },
  };
}

/** Compare against independently supplied, reviewed target identifiers. Syntax
 * checks cannot establish database ownership, account plan or remote existence. */
export function checkD1PreviewConfig(config, expected, { repoRoot = repository } = {}) {
  let allowed;
  try {
    allowed = remoteConfig(expected, resolve(repoRoot));
  } catch {
    return ["Invalid expected preview identifiers"];
  }
  if (!plain(config)) return ["Expected a preview config object"];
  const errors = [];
  for (const [key, value] of Object.entries(allowed))
    if (!isDeepStrictEqual(config[key], value)) errors.push("Unexpected preview field: " + key);
  for (const key of Object.keys(config))
    if (!Object.hasOwn(allowed, key)) errors.push("Unexpected preview field: " + key);
  return errors;
}

async function regular(path, directory = false) {
  const info = await lstat(path);
  if (
    info.isSymbolicLink() ||
    (directory ? !info.isDirectory() : !info.isFile()) ||
    (await realpath(path)) !== path
  )
    throw fail();
}
async function tree(path) {
  await regular(path, true);
  for (const entry of await readdir(path, { withFileTypes: true })) {
    const child = resolve(path, entry.name);
    if (entry.isDirectory()) await tree(child);
    else await regular(child);
  }
}
async function artifact(root) {
  await regular(root, true);
  const configPath = resolve(root, "dist/server/wrangler.json");
  await regular(configPath);
  const config = JSON.parse(await readFile(configPath, "utf8"));
  if (checkD1LocalArtifact(config, { repoRoot: root }).length) throw fail();
  await regular(resolve(root, "dist/server/index.js"));
  await tree(resolve(root, "dist/server"));
  await tree(resolve(root, "dist/client"));
  await tree(resolve(root, "migrations/trace-school"));
  await regular(resolve(root, "migrations/trace-school/0001_trace_school.sql"));
}
function confined(root, output) {
  const parent = resolve(root, "work/private-d1-preview"),
    target = resolve(root, output),
    path = relative(parent, target);
  if (
    !path ||
    path === ".." ||
    path.startsWith("../") ||
    isAbsolute(path) ||
    path.split("/").some((part) => !/^[A-Za-z0-9_-]+$/.test(part))
  )
    throw fail();
  return target;
}
async function privateParents(root, target) {
  const path = relative(root, dirname(target));
  let current = root;
  for (const part of path.split("/")) {
    current = resolve(current, part);
    try {
      await mkdir(current, { mode: 0o700 });
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
    }
    await regular(current, true);
    if (
      current.startsWith(resolve(root, "work/private-d1-preview")) &&
      (await lstat(current)).mode & 0o077
    )
      throw fail();
  }
}

/** Write a fresh, ignored, owner-only config. Never invokes Wrangler, reads
 * credentials, changes the source artifact or contacts Cloudflare/Google. */
export async function prepareD1Preview(value, { repoRoot = repository } = {}) {
  const root = resolve(repoRoot),
    expected = inputs(value);
  const target = confined(root, value.output || "work/private-d1-preview/package-" + randomUUID());
  await artifact(root);
  const config = remoteConfig(expected, root);
  if (checkD1PreviewConfig(config, expected, { repoRoot: root }).length) throw fail();
  await privateParents(root, target);
  await mkdir(target, { mode: 0o700 });
  const path = resolve(target, "wrangler.json");
  try {
    await writeFile(path, JSON.stringify(config, null, 2) + "\n", { mode: 0o600, flag: "wx" });
  } catch (error) {
    await rm(target, { recursive: true, force: true });
    throw error;
  }
  return { configPath: path, prepared: true, remoteCalled: false };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const options = {},
      keys = new Map([
        ["--account-id", "accountId"],
        ["--database-id", "databaseId"],
        ["--storage-id", "storageId"],
        ["--origin", "origin"],
        ["--output", "output"],
        ["--check", "check"],
      ]);
    for (let i = 2; i < process.argv.length; i += 2) {
      const key = keys.get(process.argv[i]),
        value = process.argv[i + 1];
      if (!key || !value || value.startsWith("--") || Object.hasOwn(options, key)) throw fail();
      options[key] = value;
    }
    if (options.check) {
      if (options.output) throw fail();
      const path = resolve(repository, options.check);
      if (basename(path) !== "wrangler.json") throw fail();
      confined(repository, dirname(path));
      await artifact(resolve(repository));
      await regular(path);
      if (
        (await lstat(path)).mode & 0o077 ||
        checkD1PreviewConfig(JSON.parse(await readFile(path, "utf8")), options).length
      )
        throw fail();
      console.log(
        "Preview config verified locally against the supplied target. Remote ownership, plan, migrations and deployment remain unverified.",
      );
    } else {
      const result = await prepareD1Preview(options);
      console.log(
        "Prepared private preview config: " +
          relative(repository, result.configPath) +
          ". Nothing created or deployed remotely.",
      );
    }
  } catch {
    console.error(
      "Preview config not prepared or verified. Check the isolated D1 build, approved target identifiers, a fresh private output path and file permissions. No remote operation was performed.",
    );
    process.exitCode = 1;
  }
}
