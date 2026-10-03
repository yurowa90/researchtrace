import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const placeholder = (v) => !v || /replace|example|your-school/i.test(v);
const strong = (v) =>
  typeof v === "string" &&
  v.length >= 40 &&
  /^[A-Za-z0-9_+/=-]+$/.test(v) &&
  new Set(v).size >= 12 &&
  !placeholder(v);
export function parseSettings(text) {
  if (text.trim().startsWith("{")) return JSON.parse(text);
  const out = {};
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith("#")) continue;
    const match = line.match(/^([A-Z][A-Z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!match || Object.hasOwn(out, match[1])) throw Error("Invalid or duplicate settings line.");
    let value = match[2];
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    )
      value = value.slice(1, -1);
    out[match[1]] = value;
  }
  return out;
}
export function checkGoogleConfig(config) {
  const errors = [];
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(config.folderId || "") || placeholder(config.folderId))
    errors.push("folderId");
  if (
    typeof config.ownerEmail !== "string" ||
    !/^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(config.ownerEmail)
  )
    errors.push("ownerEmail");
  if (!strong(config.secret)) errors.push("secret");
  const ids = [
    "spreadsheetId",
    "recordsFolderId",
    "referencesFolderId",
    "resultsFolderId",
    "backupsFolderId",
  ];
  for (const key of ids) if (!/^[A-Za-z0-9_-]{20,100}$/.test(config[key] || "")) errors.push(key);
  if (new Set([config.folderId, ...ids.map((k) => config[k])]).size !== 6)
    errors.push("resource IDs must be distinct");
  if (
    Object.hasOwn(config, "studentSourceFolderId") &&
    (typeof config.studentSourceFolderId !== "string" ||
      !/^[A-Za-z0-9_-]{20,100}$/.test(config.studentSourceFolderId) ||
      placeholder(config.studentSourceFolderId) ||
      [config.folderId, ...ids.map((k) => config[k])].includes(config.studentSourceFolderId))
  )
    errors.push("studentSourceFolderId");
  return errors;
}
export function checkSettings(v, { phase = "before-bootstrap", config } = {}) {
  const errors = [];
  if (!["before-bootstrap", "after-bootstrap"].includes(phase)) return ["phase"];
  const storage = v.TRACE_SCHOOL_STORAGE || "google";
  if (!["google", "d1"].includes(storage)) errors.push("TRACE_SCHOOL_STORAGE");
  if (v.TRACE_AUTH_MODE !== "google") errors.push("TRACE_AUTH_MODE");
  try {
    const u = new URL(v.TRACE_PUBLIC_ORIGIN);
    if (
      u.protocol !== "https:" ||
      u.origin !== v.TRACE_PUBLIC_ORIGIN ||
      u.hostname.endsWith(".chatgpt.site") ||
      placeholder(u.hostname) ||
      u.hostname === "localhost" ||
      /^127\./.test(u.hostname)
    )
      throw Error();
  } catch {
    errors.push("TRACE_PUBLIC_ORIGIN");
  }
  if (
    !/^[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/.test(v.TRACE_GOOGLE_CLIENT_ID || "") ||
    placeholder(v.TRACE_GOOGLE_CLIENT_ID)
  )
    errors.push("TRACE_GOOGLE_CLIENT_ID");
  if (
    typeof v.TRACE_GOOGLE_CLIENT_SECRET !== "string" ||
    v.TRACE_GOOGLE_CLIENT_SECRET.length < 16 ||
    placeholder(v.TRACE_GOOGLE_CLIENT_SECRET)
  )
    errors.push("TRACE_GOOGLE_CLIENT_SECRET");
  if (
    storage === "google" &&
    (!/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]{20,}\/exec$/.test(
      v.TRACE_SCHOOL_GOOGLE_ENDPOINT || "",
    ) ||
      placeholder(v.TRACE_SCHOOL_GOOGLE_ENDPOINT))
  )
    errors.push("TRACE_SCHOOL_GOOGLE_ENDPOINT");
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(v.TRACE_SCHOOL_STORAGE_ID || ""))
    errors.push("TRACE_SCHOOL_STORAGE_ID");
  const keys = [
    "TRACE_AUTH_SECRET",
    storage === "d1" ? "TRACE_BACKUP_SECRET" : "TRACE_SCHOOL_GOOGLE_SECRET",
    "TRACE_ADMIN_RECOVERY_KEY",
    ...(phase === "before-bootstrap" ? ["TRACE_BOOTSTRAP_KEY"] : []),
  ];
  for (const key of keys)
    if (!strong(v[key]) || (key !== "TRACE_SCHOOL_GOOGLE_SECRET" && v[key].length < 43))
      errors.push(key);
  if (new Set(keys.map((k) => v[k])).size !== keys.length) errors.push("independent secrets");
  if (phase === "after-bootstrap" && v.TRACE_BOOTSTRAP_KEY)
    errors.push("remove TRACE_BOOTSTRAP_KEY");
  if (v.TRACE_ENABLE_LOCAL_DEMO && v.TRACE_ENABLE_LOCAL_DEMO !== "false")
    errors.push("TRACE_ENABLE_LOCAL_DEMO");
  if (storage === "d1") {
    if (config) errors.push("Google bridge config cannot validate D1");
    if (v.TRACE_SCHOOL_GOOGLE_ENDPOINT || v.TRACE_SCHOOL_GOOGLE_SECRET)
      errors.push("remove legacy Google bridge settings for D1");
    const folderKeys = [
      "TRACE_DRIVE_ROOT",
      "TRACE_DRIVE_RECORDS",
      "TRACE_DRIVE_REFERENCES",
      "TRACE_DRIVE_RESULTS",
      "TRACE_DRIVE_BACKUPS",
    ];
    for (const k of folderKeys)
      if (!/^[A-Za-z0-9_-]{20,100}$/.test(v[k] || "") || placeholder(v[k])) errors.push(k);
    if (new Set(folderKeys.map((k) => v[k])).size !== folderKeys.length)
      errors.push("distinct Drive folders");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.TRACE_DRIVE_OWNER_EMAIL || ""))
      errors.push("TRACE_DRIVE_OWNER_EMAIL");
    if (
      !/^[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/.test(v.TRACE_DRIVE_CLIENT_ID || "") ||
      placeholder(v.TRACE_DRIVE_CLIENT_ID)
    )
      errors.push("TRACE_DRIVE_CLIENT_ID");
    for (const k of ["TRACE_DRIVE_CLIENT_SECRET", "TRACE_DRIVE_REFRESH_TOKEN"])
      if (typeof v[k] !== "string" || v[k].length < 16 || placeholder(v[k])) errors.push(k);
  } else if (config) {
    errors.push(...checkGoogleConfig(config).map((k) => "Google config: " + k));
    if (v.TRACE_SCHOOL_STORAGE_ID !== config.spreadsheetId) errors.push("storage ID mismatch");
    if (v.TRACE_SCHOOL_GOOGLE_SECRET !== config.secret) errors.push("bridge secret mismatch");
  }
  return errors;
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const args = process.argv.slice(2),
      value = (k) => (args.includes(k) ? args[args.indexOf(k) + 1] : undefined),
      file = value("--env");
    if (!file) throw Error();
    const settings = parseSettings(await readFile(resolve(file), "utf8")),
      config = value("--config")
        ? JSON.parse(await readFile(resolve(value("--config")), "utf8"))
        : undefined;
    const errors = checkSettings(settings, {
      phase: value("--phase") || "before-bootstrap",
      config,
    });
    console.log(
      errors.length
        ? "Settings need attention: " + errors.join(", ")
        : "Offline settings check passed. Live OAuth, permissions and quotas remain unverified.",
    );
    process.exitCode = errors.length ? 1 : 0;
  } catch {
    console.error(
      "Cannot validate settings. Use --env private-file [--config private-google-config.json] [--phase before-bootstrap|after-bootstrap]. Values are never printed.",
    );
    process.exitCode = 1;
  }
}
