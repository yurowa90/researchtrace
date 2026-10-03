import { readFile, writeFile, mkdir, rm, lstat, realpath, chmod } from "node:fs/promises";
import { resolve, dirname, relative, isAbsolute } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createHash } from "node:crypto";
import { checkGoogleConfig } from "./check-school-settings.mjs";
import "./register-local.mjs";
const repo = fileURLToPath(new URL("../", import.meta.url));
export async function preparePackage(config, output) {
  const errors = checkGoogleConfig(config);
  if (errors.length) throw Error("Invalid private Google configuration: " + errors.join(", "));
  const root = resolve(repo, "work"),
    target = resolve(output),
    part = relative(root, target);
  if (!part || part.startsWith("..") || isAbsolute(part))
    throw Error("Output must be a new directory inside ignored work/.");
  await mkdir(root, { recursive: true, mode: 0o700 });
  for (let current = dirname(target); ; current = dirname(current)) {
    const info = await lstat(current);
    if (info.isSymbolicLink()) throw Error("Symlink output paths are not allowed.");
    if (current === root) break;
  }
  if ((await realpath(root)) !== root) throw Error("Symlink work paths are not allowed.");
  const { tableColumns } = await import("../lib/school-tables.ts"),
    files = [];
  for (const name of [
    "Code.gs",
    "SchoolStore.gs",
    "SchoolBackup.gs",
    "SchoolLibrary.gs",
    "SchoolStudentFiles.gs",
    "appsscript.json",
  ]) {
    let source = await readFile(new URL("../google/" + name, import.meta.url), "utf8");
    if (name === "Code.gs") {
      if (source.split("__TRACE_CONFIG__").length !== 2)
        throw Error("Invalid configuration placeholder.");
      source = source.replace("__TRACE_CONFIG__", () =>
        JSON.stringify({ ...config, columns: tableColumns }, null, 2),
      );
    }
    files.push({ name, source });
  }
  const manifest = {
    createdAt: new Date().toISOString(),
    files: files.map((f) => ({
      name: f.name,
      sha256: createHash("sha256").update(f.source).digest("hex"),
    })),
  };
  await mkdir(target, { mode: 0o700 });
  try {
    await chmod(target, 0o700);
    for (const f of [
      ...files,
      { name: "manifest.json", source: JSON.stringify(manifest, null, 2) + "\n" },
    ])
      await writeFile(resolve(target, f.name), f.source, { flag: "wx", mode: 0o600 });
  } catch (error) {
    await rm(target, { recursive: true, force: true });
    throw error;
  }
  return manifest;
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const args = process.argv.slice(2),
      get = (k) => (args.includes(k) ? args[args.indexOf(k) + 1] : undefined);
    if (!get("--config") || !get("--output")) throw Error();
    const config = JSON.parse(await readFile(resolve(get("--config")), "utf8"));
    await preparePackage(config, get("--output"));
    console.log(
      "Prepared private Apps Script package and hash manifest. Nothing uploaded or deployed.",
    );
  } catch {
    console.error(
      "Package not created. Check private config, a fresh work/ output directory, and filesystem permissions. Existing packages are never overwritten.",
    );
    process.exitCode = 1;
  }
}
