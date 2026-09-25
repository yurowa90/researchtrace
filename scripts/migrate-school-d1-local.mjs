import { readFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { checkSchoolArtifact } from "./check-school-artifact.mjs";

// Intentionally no remote option or arbitrary database/config argument.
const root = fileURLToPath(new URL("../", import.meta.url));
const configPath = fileURLToPath(new URL("../dist/server/wrangler.json", import.meta.url));
const config = JSON.parse(await readFile(configPath, "utf8"));
if (
  process.argv.length !== 2 ||
  config.vars?.TRACE_SCHOOL_STORAGE !== "d1" ||
  checkSchoolArtifact(config).length
)
  throw Error(
    "Build the isolated D1 preview first. This helper only accepts its local placeholder database.",
  );
const result = spawnSync(
  process.execPath,
  [
    fileURLToPath(new URL("../node_modules/wrangler/bin/wrangler.js", import.meta.url)),
    "d1",
    "migrations",
    "apply",
    "TRACE_SCHOOL_DB",
    "--config",
    configPath,
    "--local",
    "--persist-to",
    fileURLToPath(new URL("../work/d1-preview-state", import.meta.url)),
  ],
  {
    cwd: root,
    stdio: "inherit",
    env: {
      ...process.env,
      CI: "true",
      WRANGLER_SEND_METRICS: "false",
      WRANGLER_WRITE_LOGS: "false",
      CLOUDFLARE_CF_FETCH_ENABLED: "false",
    },
  },
);
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
