import { readFile, stat } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
export function checkSchoolArtifact(config) {
  const errors = [];
  const d1 = config.vars?.TRACE_SCHOOL_STORAGE === "d1";
  if (
    config.name !== (d1 ? "researchtrace-school-d1-preview" : "researchtrace-school") ||
    config.vars?.TRACE_AUTH_MODE !== "google"
  )
    errors.push("Google school build required");
  if (!d1 && config.preview_urls !== false)
    errors.push("Disable version and alias URLs for the live school Worker");
  if (config.r2_buckets?.length) errors.push("Unexpected R2 binding");
  if (d1) {
    const bindings = config.d1_databases || [];
    if (
      bindings.length !== 1 ||
      bindings[0].binding !== "TRACE_SCHOOL_DB" ||
      bindings[0].database_name !== "trace-school-local" ||
      bindings[0].database_id !== "00000000-0000-4000-8000-000000000001"
    )
      errors.push("Expected isolated local D1 binding");
  } else if (config.d1_databases?.length) errors.push("Unexpected database binding");
  if (
    Object.keys(config.vars || {}).some(
      (k) => !["TRACE_AUTH_MODE", ...(d1 ? ["TRACE_SCHOOL_STORAGE"] : [])].includes(k),
    )
  )
    errors.push("Unexpected build-time setting");
  if (config.main !== "index.js" || config.assets?.directory !== "../client")
    errors.push("Missing expected Worker entry or assets");
  return errors;
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const config = JSON.parse(
    await readFile(new URL("../dist/server/wrangler.json", import.meta.url), "utf8"),
  );
  const errors = checkSchoolArtifact(config);
  await stat(new URL("../dist/server/index.js", import.meta.url));
  await stat(new URL("../dist/client", import.meta.url));
  if (errors.length) {
    console.error(errors.join("\n"));
    process.exitCode = 1;
  } else
    console.log(
      config.vars.TRACE_SCHOOL_STORAGE === "d1"
        ? "School D1 preview artifact passed: isolated local D1, Google authentication, no secrets in build settings. Not approved for live cutover."
        : "School Worker artifact passed: Google authentication, no D1/R2 bindings, no extra build-time variables.",
    );
}
