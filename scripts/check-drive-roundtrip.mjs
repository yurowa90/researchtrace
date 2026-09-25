// Approved synthetic-write rehearsal only. Run with Node 24 and:
// node --import ./scripts/register-local.mjs scripts/check-drive-roundtrip.mjs
//   --credentials PRIVATE_JSON --folders PRIVATE_JSON --run-id REUSABLE_TEST_ID
import { createHash } from "node:crypto";
import { open, constants } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { DirectDriveClient, createOwnerTokenProvider } from "../lib/trace/drive.ts";
import { checkDriveOwner } from "./check-drive-owner.mjs";
import { OWNER_SCOPES } from "./connect-drive-owner.mjs";

const uploadEndpoint = "https://www.googleapis.com/upload/drive/v3/files";
const folderMime = "application/vnd.google-apps.folder";
const recordSize = 15_000_000;
const hash = (bytes) => createHash("sha256").update(bytes).digest("base64url");
const failed = () =>
  Error(
    "Synthetic Drive roundtrip failed. Preserve files and reuse the same run ID. Provider details are omitted.",
  );
const idPattern = /^[A-Za-z0-9_-]{3,100}$/;

/** Deterministic, valid one-page PDFs. No file path or caller-supplied content is
 * accepted, so this CLI cannot accidentally upload a student's real document. */
export function syntheticPDF(kind = "record") {
  if (!["record", "admissions"].includes(kind)) throw failed();
  const lines = [
    "TRACE - SYNTHETIC TEST ONLY",
    kind === "record"
      ? "15 MB private storage verification"
      : "Synthetic admissions reference material",
    "No student information. No actual admission requirements.",
    "Generated solely for a storage and immutable copy rehearsal.",
  ];
  const content =
    "BT /F1 18 Tf 48 770 Td " +
    lines.map((line, index) => (index ? "0 -30 Td " : "") + "(" + line + ") Tj").join("\n") +
    "\nET\n";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R /TraceSyntheticPadding 6 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Length " + Buffer.byteLength(content) + " >>\nstream\n" + content + "endstream",
  ];
  const target = kind === "record" ? recordSize : 2048;
  function layout(padding) {
    const chunks = [Buffer.from("%PDF-1.4\n% TRACE SYNTHETIC ONLY\n")],
      offsets = [0];
    let offset = chunks[0].length;
    for (const [index, value] of objects.entries()) {
      offsets.push(offset);
      const bytes = Buffer.from(`${index + 1} 0 obj\n${value}\nendobj\n`);
      chunks.push(bytes);
      offset += bytes.length;
    }
    offsets.push(offset);
    const header = Buffer.from(`6 0 obj\n<< /Length ${padding} >>\nstream\n`),
      tail = Buffer.from("\nendstream\nendobj\n");
    chunks.push(header);
    offset += header.length + padding + tail.length;
    const trailer = Buffer.from(
      "xref\n0 7\n0000000000 65535 f \n" +
        offsets
          .slice(1)
          .map((value) => String(value).padStart(10, "0") + " 00000 n \n")
          .join("") +
        "trailer\n<< /Size 7 /Root 1 0 R >>\nstartxref\n" +
        offset +
        "\n%%EOF\n",
    );
    return { chunks, tail, trailer, total: offset + trailer.length };
  }
  let padding = target - 1100,
    structure;
  for (let attempt = 0; attempt < 8; attempt++) {
    structure = layout(padding);
    if (structure.total === target) break;
    padding += target - structure.total;
  }
  if (padding < 0 || structure.total !== target) throw failed();
  return Buffer.concat(
    [...structure.chunks, Buffer.alloc(padding), structure.tail, structure.trailer],
    target,
  );
}

function bounded(promise, signal) {
  if (signal.aborted) return Promise.reject(failed());
  return new Promise((resolve, reject) => {
    const abort = () => reject(failed());
    signal.addEventListener("abort", abort, { once: true });
    Promise.resolve(promise)
      .then(resolve, () => reject(failed()))
      .finally(() => signal.removeEventListener("abort", abort));
  });
}
async function json(response, signal) {
  if (!response.body || Number(response.headers.get("content-length")) > 65536) {
    void response.body?.cancel().catch(() => {});
    throw failed();
  }
  const reader = response.body.getReader(),
    parts = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await bounded(reader.read(), signal);
      if (done) break;
      total += value.byteLength;
      if (total > 65536) throw failed();
      parts.push(Buffer.from(value));
    }
    const result = JSON.parse(Buffer.concat(parts, total).toString("utf8"));
    if (!result || typeof result !== "object" || Array.isArray(result)) throw failed();
    return result;
  } catch {
    void reader.cancel().catch(() => {});
    throw failed();
  } finally {
    reader.releaseLock();
  }
}
function uploadUrl(value, session = false) {
  if (typeof value !== "string" || /[\s#\\]/.test(value)) throw failed();
  const url = new URL(value);
  if (
    url.origin !== "https://www.googleapis.com" ||
    url.username ||
    url.password ||
    url.port ||
    url.pathname !== "/upload/drive/v3/files" ||
    url.searchParams.getAll("uploadType").length !== 1 ||
    url.searchParams.get("uploadType") !== "resumable" ||
    (session &&
      (url.searchParams.getAll("upload_id").length !== 1 || !url.searchParams.get("upload_id")))
  )
    throw failed();
  return value;
}

async function uploadReference({ drive, tokenProvider, fetcher, folders, logicalId, bytes }) {
  const sha256 = hash(bytes),
    name = logicalId + ".pdf";
  const verify = async () => {
    const stored = await drive.readByLogicalId(logicalId, "references");
    if (
      stored.metadata.name !== name ||
      stored.metadata.mimeType !== "application/pdf" ||
      stored.metadata.parentId !== folders.references ||
      stored.bytes.length !== bytes.length ||
      stored.sha256 !== sha256
    )
      throw failed();
    return stored;
  };
  if (await drive.findByLogicalId(logicalId, "references")) return verify();
  const parent = await drive.getSourceMetadata(folders.references, "references");
  if (parent.mimeType !== folderMime || parent.parentId !== folders.root) throw failed();
  const signal = AbortSignal.timeout(55000);
  async function request(url, init) {
    uploadUrl(url, init.method === "PUT");
    const accessToken = await bounded(tokenProvider(), signal);
    if (
      typeof accessToken !== "string" ||
      !accessToken ||
      accessToken.length > 16384 ||
      /[\r\n]/.test(accessToken)
    )
      throw failed();
    const response = await bounded(
      fetcher(url, {
        ...init,
        headers: { ...init.headers, Authorization: "Bearer " + accessToken },
        redirect: "error",
        credentials: "omit",
        referrerPolicy: "no-referrer",
        signal,
      }),
      signal,
    );
    if (!response.ok || response.redirected) {
      void response.body?.cancel().catch(() => {});
      throw failed();
    }
    return response;
  }
  const metadata = {
    name,
    mimeType: "application/pdf",
    parents: [folders.references],
    appProperties: {
      traceRoot: folders.root,
      traceScope: "references",
      traceLogicalId: logicalId,
      traceSha256: sha256,
      traceSyntheticOnly: "true",
    },
  };
  const initiated = await request(uploadEndpoint + "?uploadType=resumable&fields=id", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Upload-Content-Type": "application/pdf",
      "X-Upload-Content-Length": String(bytes.length),
    },
    body: JSON.stringify(metadata),
  });
  const location = uploadUrl(initiated.headers.get("Location"), true);
  void initiated.body?.cancel().catch(() => {});
  // Exactly one POST and one raw-binary PUT; an uncertain response is left for
  // an explicit retry with the same run ID, never an automatic writer retry.
  const uploaded = await json(
    await request(location, {
      method: "PUT",
      headers: { "Content-Type": "application/pdf", "Content-Length": String(bytes.length) },
      body: bytes,
    }),
    signal,
  );
  if (typeof uploaded.id !== "string" || !idPattern.test(uploaded.id)) throw failed();
  const physical = await drive.readFile(uploaded.id, { scope: "references", sha256 });
  if (
    physical.metadata.parentId !== folders.references ||
    physical.metadata.name !== name ||
    physical.metadata.mimeType !== "application/pdf" ||
    physical.bytes.length !== bytes.length
  )
    throw failed();
  return verify();
}

export async function checkDriveRoundtrip({ credentials, folders, runId, fetcher = fetch }) {
  try {
    if (
      typeof runId !== "string" ||
      !/^[A-Za-z0-9_-]{8,64}$/.test(runId) ||
      !Array.isArray(credentials?.scopes) ||
      credentials.scopes.length !== OWNER_SCOPES.length ||
      new Set(credentials.scopes).size !== OWNER_SCOPES.length ||
      OWNER_SCOPES.some((scope) => !credentials.scopes.includes(scope))
    )
      throw failed();
    // The existing preflight requires the expected verified owner, explicit
    // synthetic-test-only purpose, and all six private folders and ancestry.
    credentials = structuredClone(credentials);
    folders = structuredClone(folders);
    await checkDriveOwner({ credentials, folders, fetcher });
    const tokenProvider = createOwnerTokenProvider(credentials, fetcher),
      drive = new DirectDriveClient(folders, tokenProvider, fetcher);
    const suffix = hash(
      Buffer.from("TRACE-synthetic-roundtrip-v1\n" + folders.root + "\n" + runId),
    );
    const recordId = "TRACE_TEST_ONLY_RECORD_15MB_" + suffix,
      sourceId = "TRACE_TEST_ONLY_ADMISSIONS_" + suffix,
      copyId = "TRACE_TEST_ONLY_PUBLISHED_" + suffix;
    const record = syntheticPDF("record"),
      recordHash = hash(record);
    const uploaded = await drive.uploadPDF(recordId, record);
    const downloaded = await drive.readFile(uploaded.id, { scope: "records", sha256: recordHash });
    if (
      uploaded.bytes !== recordSize ||
      uploaded.sha256 !== recordHash ||
      downloaded.bytes.length !== recordSize ||
      downloaded.sha256 !== recordHash ||
      downloaded.metadata.parentId !== folders.records ||
      downloaded.metadata.name !== recordId + ".pdf" ||
      downloaded.metadata.mimeType !== "application/pdf"
    )
      throw failed();
    const admissions = syntheticPDF("admissions"),
      source = await uploadReference({
        drive,
        tokenProvider,
        fetcher,
        folders,
        logicalId: sourceId,
        bytes: admissions,
      });
    const copied = await drive.copyVerified(source.metadata.id, copyId, "results", source.metadata);
    const result = await drive.readFile(copied.id, { scope: "results", sha256: source.sha256 });
    if (
      copied.bytes !== admissions.length ||
      copied.sha256 !== source.sha256 ||
      result.bytes.length !== admissions.length ||
      result.sha256 !== source.sha256 ||
      result.metadata.parentId !== folders.results ||
      result.metadata.name !== copyId + ".pdf" ||
      result.metadata.mimeType !== "application/pdf"
    )
      throw failed();
    await checkDriveOwner({ credentials, folders, fetcher });
    return {
      ownerVerified: true,
      privateFoldersVerified: true,
      recordRoundtripVerified: true,
      recordBytes: recordSize,
      recordSha256: recordHash,
      referenceRoundtripVerified: true,
      referenceBytes: admissions.length,
      referenceSha256: source.sha256,
      copyVerified: true,
      copiedBytes: result.bytes.length,
      copiedSha256: result.sha256,
      sourceCreatedBySameApp: true,
      externalSourceCopyVerified: false,
      productionDataChanged: false,
      filesDeleted: false,
      scopeExpanded: false,
    };
  } catch {
    throw failed();
  }
}

async function privateJson(path) {
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const stat = await handle.stat();
    if (
      !stat.isFile() ||
      stat.mode & 0o077 ||
      (process.getuid && stat.uid !== process.getuid()) ||
      stat.size > 65536
    )
      throw failed();
    const buffer = Buffer.alloc(65537),
      { bytesRead } = await handle.read(buffer);
    if (bytesRead > 65536) throw failed();
    return JSON.parse(buffer.subarray(0, bytesRead).toString("utf8"));
  } finally {
    await handle.close();
  }
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try {
    const args = process.argv.slice(2);
    if (
      args.length !== 6 ||
      args[0] !== "--credentials" ||
      args[2] !== "--folders" ||
      args[4] !== "--run-id"
    )
      throw failed();
    const credentials = await privateJson(args[1]),
      folders = await privateJson(args[3]);
    console.log(
      JSON.stringify(await checkDriveRoundtrip({ credentials, folders, runId: args[5] })),
    );
  } catch {
    console.error(failed().message);
    process.exitCode = 1;
  }
}
