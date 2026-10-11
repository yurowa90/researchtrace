import { createCipheriv, createDecipheriv, randomBytes, createHash } from "node:crypto";
import { readFile, writeFile, mkdir, rename, open } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const MiB = 1024 * 1024,
  chunkSize = 8 * MiB,
  metadataLimit = 4 * MiB;
const fileLimit = 20 * MiB,
  indexLimit = 64 * MiB,
  maxParts = 100001;
const fileId = /^[A-Za-z0-9_-]{10,150}$/,
  jobIdPattern = /^[A-Za-z0-9_-]{8,80}$/;
const hashPattern = /^[A-Za-z0-9_-]{43}$/,
  storageIdPattern = /^[A-Za-z0-9_-]{20,100}$/;
const descriptorKeys = [
  "id",
  "logicalId",
  "sha256",
  "plainHash",
  "bytes",
  "index",
  "kind",
  "jobId",
];
const v2 = "TRACE-school-backup-v2";
const fail = () => Error("Backup integrity verification failed");
const object = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const integer = (value, minimum = 0, maximum = Number.MAX_SAFE_INTEGER) =>
  Number.isSafeInteger(value) && value >= minimum && value <= maximum;
const matches = (pattern, value) => typeof value === "string" && pattern.test(value);
export const digest = (bytes) => createHash("sha256").update(bytes).digest("base64url");

export function protect(bytes, key, meta = {}) {
  const iv = randomBytes(12),
    header = Buffer.from(
      JSON.stringify({ ...meta, format: "TRACE-local-v1", iv: iv.toString("base64") }),
    );
  if (header.length > 10000) throw fail();
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(header);
  const encrypted = Buffer.concat([cipher.update(bytes), cipher.final()]),
    size = Buffer.alloc(4);
  size.writeUInt32BE(header.length);
  return Buffer.concat([size, header, cipher.getAuthTag(), encrypted]);
}

export function unprotect(bytes, key) {
  if (bytes.length < 21) throw fail();
  const size = bytes.readUInt32BE();
  if (size > 10000 || size < 1 || bytes.length < 20 + size) throw fail();
  try {
    const header = bytes.subarray(4, 4 + size),
      meta = JSON.parse(header.toString("utf8"));
    if (!object(meta) || meta.format !== "TRACE-local-v1" || typeof meta.iv !== "string")
      throw fail();
    const iv = Buffer.from(meta.iv, "base64");
    if (iv.length !== 12 || iv.toString("base64") !== meta.iv) throw fail();
    const cipher = createDecipheriv("aes-256-gcm", key, iv);
    cipher.setAAD(header);
    cipher.setAuthTag(bytes.subarray(4 + size, 20 + size));
    return {
      meta,
      bytes: Buffer.concat([cipher.update(bytes.subarray(20 + size)), cipher.final()]),
    };
  } catch {
    throw fail();
  }
}

async function readBounded(path, limit) {
  const handle = await open(path, "r");
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > limit) throw fail();
    const chunks = [];
    let total = 0;
    while (true) {
      const buffer = Buffer.alloc(Math.min(65536, limit - total + 1)),
        { bytesRead } = await handle.read(buffer);
      if (!bytesRead) break;
      total += bytesRead;
      if (total > limit) throw fail();
      chunks.push(buffer.subarray(0, bytesRead));
    }
    return Buffer.concat(chunks, total);
  } finally {
    await handle.close();
  }
}

function descriptor(ref, jobId) {
  if (
    !object(ref) ||
    Object.keys(ref).length !== descriptorKeys.length ||
    descriptorKeys.some((key) => !Object.hasOwn(ref, key)) ||
    !matches(fileId, ref.id) ||
    !matches(/^[A-Za-z0-9_-]{1,150}$/, ref.logicalId) ||
    !matches(hashPattern, ref.sha256) ||
    !matches(hashPattern, ref.plainHash) ||
    !integer(ref.index, 0, maxParts - 1) ||
    !["records", "blob", "manifest"].includes(ref.kind) ||
    ref.jobId !== jobId ||
    !integer(ref.bytes, 40, (ref.kind === "blob" ? chunkSize : 0) + metadataLimit + 40)
  )
    throw fail();
  return ref;
}
const sameDescriptor = (a, b) =>
  object(a) && object(b) && descriptorKeys.every((key) => a[key] === b[key]);

function validateFile(file, jobId, format, requireCursor = false) {
  if (
    !object(file) ||
    !matches(fileId, file.id) ||
    typeof file.name !== "string" ||
    file.name.length > 1000 ||
    !["root", "originals"].includes(file.area) ||
    !integer(file.bytes, 0, fileLimit)
  )
    throw fail();
  if (format === v2) {
    const ref = descriptor(file.descriptor, jobId);
    if (
      file.id !== ref.id ||
      file.bytes !== ref.bytes ||
      file.name !== ref.logicalId + ".bin" ||
      file.area !== (ref.kind === "blob" ? "originals" : "root") ||
      (file.sha256 !== undefined && file.sha256 !== ref.sha256) ||
      (requireCursor &&
        (typeof file.cursor !== "string" || !file.cursor.length || file.cursor.length > 5000))
    )
      throw fail();
  }
}

function validateV2Files(files, jobId) {
  if (!files.length || files.length > maxParts) throw fail();
  const sorted = [...files].sort((a, b) => a.descriptor.index - b.descriptor.index),
    logicalIds = new Set();
  for (const [index, file] of sorted.entries()) {
    validateFile(file, jobId, v2);
    const ref = file.descriptor;
    if (
      ref.index !== index ||
      logicalIds.has(ref.logicalId) ||
      (ref.kind === "manifest") !== (index === sorted.length - 1)
    )
      throw fail();
    logicalIds.add(ref.logicalId);
  }
  return sorted;
}

function decodePart(cipher, ref, storageId, driveKey) {
  try {
    if (cipher.length < 40 || cipher.subarray(0, 8).toString("ascii") !== "TRCBK002") throw fail();
    const key = createHash("sha256").update(driveKey, "utf8").digest(),
      decipher = createDecipheriv("aes-256-gcm", key, cipher.subarray(8, 20));
    decipher.setAAD(Buffer.from(`${v2}\n${storageId}\n${ref.jobId}\n${ref.index}\n${ref.kind}`));
    decipher.setAuthTag(cipher.subarray(-16));
    const plain = Buffer.concat([decipher.update(cipher.subarray(20, -16)), decipher.final()]);
    if (digest(plain) !== ref.plainHash || plain.length < 4) throw fail();
    const size = plain.readUInt32BE();
    if (!integer(size, 1, metadataLimit) || 4 + size > plain.length) throw fail();
    const frame = JSON.parse(plain.subarray(4, 4 + size).toString("utf8")),
      data = plain.subarray(4 + size);
    if (
      !object(frame) ||
      frame.format !== "TRACE-school-part-v2" ||
      frame.storageId !== storageId ||
      frame.jobId !== ref.jobId ||
      frame.index !== ref.index ||
      frame.kind !== ref.kind ||
      data.length > chunkSize
    )
      throw fail();
    const fields = [
      "format",
      "storageId",
      "jobId",
      "index",
      "kind",
      "previous",
      ...(ref.kind === "records"
        ? ["records"]
        : ref.kind === "blob"
          ? ["blob"]
          : ["directoryDigest", "totalParts", "totalRows", "totalFiles"]),
    ];
    if (
      Object.keys(frame).length !== fields.length ||
      fields.some((key) => !Object.hasOwn(frame, key))
    )
      throw fail();
    if (frame.previous !== null) descriptor(frame.previous, ref.jobId);
    return { frame, data };
  } catch {
    throw fail();
  }
}

function blobMetadata(meta, data) {
  if (
    !object(meta) ||
    !/^(blob|library-blob)\/[A-Za-z0-9_-]{1,150}$/.test(meta.key) ||
    meta.logicalId !== meta.key.split("/")[1] ||
    typeof meta.type !== "string" ||
    meta.type.length > 150 ||
    !hashPattern.test(meta.sha256) ||
    !integer(meta.bytes, 1, fileLimit) ||
    meta.count !== Math.ceil(meta.bytes / chunkSize) ||
    !integer(meta.index, 0, meta.count - 1) ||
    data.length !== Math.min(chunkSize, meta.bytes - meta.index * chunkSize)
  )
    throw fail();
}

async function verifyV2(index, read, options) {
  const sorted = validateV2Files(index.files, index.jobId);
  if (!matches(storageIdPattern, index.storageId)) throw fail();
  if (options.storageId !== undefined && options.storageId !== index.storageId) throw fail();
  const result = {
    format: v2,
    files: sorted.length,
    parts: sorted.length - 1,
    originals: null,
    hashesVerified: true,
    ciphertextVerified: true,
    plaintextVerified: false,
    chainVerified: false,
    restoreVerified: false,
  };
  if (options.driveKey === undefined) return result;
  if (
    typeof options.driveKey !== "string" ||
    options.driveKey.length < 43 ||
    options.driveKey.length > 4096
  )
    throw fail();
  const recordKeys = new Set(),
    originals = new Map(),
    references = new Map();
  let rows = 0,
    directory,
    manifest,
    activeBlob;
  const reference = (prefix, file) => {
    if (
      !object(file) ||
      typeof file.blobId !== "string" ||
      !/^[A-Za-z0-9_-]{1,150}$/.test(file.blobId) ||
      !hashPattern.test(file.sha256) ||
      !integer(file.bytes, 1, fileLimit)
    )
      throw fail();
    const key = prefix + file.blobId,
      prior = references.get(key);
    if (prior && (prior.sha256 !== file.sha256 || prior.bytes !== file.bytes)) throw fail();
    references.set(key, { sha256: file.sha256, bytes: file.bytes });
  };
  for (const [position, file] of sorted.entries()) {
    const { frame, data } = decodePart(
      await read(file.id),
      file.descriptor,
      index.storageId,
      options.driveKey,
    );
    if (
      position === 0
        ? frame.previous !== null
        : !sameDescriptor(frame.previous, sorted[position - 1].descriptor)
    )
      throw fail();
    if (frame.kind === "records") {
      if (
        data.length ||
        activeBlob ||
        !Array.isArray(frame.records) ||
        !integer(frame.records.length, 1, 5)
      )
        throw fail();
      for (const record of frame.records) {
        if (
          !object(record) ||
          typeof record.key !== "string" ||
          record.key.length > 200 ||
          !(
            record.key === "directory" ||
            record.key === "archive-index" ||
            record.key === "review-benchmarks" ||
            record.key === "pilot-feedback" ||
            /^(student|archive|entry|history|audit|library|library-version|review-data|review-board|review-data-history|review-map|review-map-history|student-grade-publication)\/[A-Za-z0-9_/-]+$/.test(
              record.key,
            )
          ) ||
          recordKeys.has(record.key) ||
          !integer(record.revision, 1) ||
          !Object.hasOwn(record, "value")
        )
          throw fail();
        recordKeys.add(record.key);
        rows++;
        if (record.key === "directory") directory = record.value;
        if (record.value && /^(student|archive)\//.test(record.key)) {
          if (!Array.isArray(record.value.files)) throw fail();
          for (const attached of record.value.files) reference("blob/", attached);
        }
        if (record.value && record.key.startsWith("library-version/"))
          reference("library-blob/", record.value.file);
      }
    } else if (frame.kind === "blob") {
      const meta = frame.blob;
      blobMetadata(meta, data);
      if (meta.index === 0) {
        if (activeBlob || originals.has(meta.key)) throw fail();
        activeBlob = { ...meta, next: 0, hash: createHash("sha256") };
      }
      if (
        !activeBlob ||
        activeBlob.next !== meta.index ||
        ["key", "logicalId", "type", "sha256", "bytes", "count"].some(
          (key) => activeBlob[key] !== meta[key],
        )
      )
        throw fail();
      activeBlob.hash.update(data);
      activeBlob.next++;
      if (activeBlob.next === meta.count) {
        if (activeBlob.hash.digest("base64url") !== meta.sha256) throw fail();
        originals.set(meta.key, { bytes: meta.bytes, sha256: meta.sha256 });
        activeBlob = undefined;
      }
    } else {
      if (
        data.length ||
        activeBlob ||
        !hashPattern.test(frame.directoryDigest) ||
        !integer(frame.totalParts) ||
        !integer(frame.totalRows) ||
        !integer(frame.totalFiles)
      )
        throw fail();
      manifest = frame;
    }
  }
  if (
    !object(directory) ||
    typeof directory.schoolId !== "string" ||
    !Array.isArray(directory.members) ||
    !Array.isArray(directory.students) ||
    !Array.isArray(directory.groups) ||
    !manifest ||
    manifest.totalParts !== result.parts ||
    manifest.totalRows !== rows ||
    manifest.totalFiles !== originals.size ||
    manifest.directoryDigest !==
      digest(
        Buffer.from(
          JSON.stringify({
            schoolId: directory.schoolId,
            members: directory.members,
            students: directory.students,
            groups: directory.groups,
          }),
        ),
      )
  )
    throw fail();
  for (const [key, expected] of references) {
    const actual = originals.get(key);
    if (!actual || actual.bytes !== expected.bytes || actual.sha256 !== expected.sha256)
      throw fail();
  }
  return {
    ...result,
    originals: originals.size,
    rows,
    plaintextVerified: true,
    chainVerified: true,
  };
}

async function verifyV1(index, byId, read) {
  const manifests = index.files.filter(
    (file) => file.area === "root" && file.name === "manifest.json",
  );
  if (manifests.length !== 1) throw fail();
  const manifest = JSON.parse((await read(manifests[0].id)).toString("utf8"));
  if (
    manifest.format !== "TRACE-school-backup-v1" ||
    manifest.id !== index.jobId ||
    !Array.isArray(manifest.pages)
  )
    throw fail();
  let parts = 0,
    originals = 0;
  for (const page of manifest.pages) {
    const raw = await read(page.id);
    if (digest(raw) !== page.sha256) throw fail();
    for (const part of JSON.parse(raw.toString("utf8"))) {
      const bytes = await read(part.id);
      if (digest(bytes) !== part.sha256) throw fail();
      const data = JSON.parse(bytes.toString("utf8"));
      parts++;
      for (const blob of data.blobs) {
        const refs = index.files.filter(
          (file) => file.area === "root" && file.name === "original-" + blob.id + ".json",
        );
        if (refs.length !== 1) throw fail();
        const mapping = JSON.parse((await read(refs[0].id)).toString("utf8")),
          file = byId.get(mapping.copyId);
        if (
          mapping.id !== blob.id ||
          mapping.bytes !== blob.bytes ||
          mapping.sha256 !== blob.sha256 ||
          file?.area !== "originals" ||
          file.sha256 !== blob.sha256 ||
          file.bytes !== blob.bytes
        )
          throw fail();
        originals++;
      }
    }
  }
  if (parts !== manifest.partCount || originals !== manifest.originals) throw fail();
  return {
    format: manifest.format,
    files: index.files.length,
    parts,
    originals,
    hashesVerified: true,
    plaintextVerified: true,
    restoreVerified: false,
  };
}

export async function verifyLocal(directory, key, options = {}) {
  const index = JSON.parse(
    unprotect(
      await readBounded(resolve(directory, "index.trace.enc"), indexLimit + 10020),
      key,
    ).bytes.toString("utf8"),
  );
  if (
    !object(index) ||
    !["TRACE-local-index-v1", "TRACE-local-index-v2"].includes(index.format) ||
    !matches(jobIdPattern, index.jobId) ||
    !Array.isArray(index.files) ||
    !integer(index.files.length, 1, maxParts)
  )
    throw fail();
  const format = index.format === "TRACE-local-index-v2" ? v2 : "TRACE-school-backup-v1",
    byId = new Map();
  if (format === v2 && index.sourceFormat !== v2) throw fail();
  for (const file of index.files) {
    validateFile(file, index.jobId, format);
    if (!hashPattern.test(file.sha256) || byId.has(file.id)) throw fail();
    byId.set(file.id, file);
  }
  async function read(id) {
    const metadata = byId.get(id);
    if (!metadata) throw fail();
    const value = unprotect(
      await readBounded(resolve(directory, id + ".trace.enc"), metadata.bytes + 10020),
      key,
    );
    if (
      value.meta.id !== id ||
      value.meta.jobId !== index.jobId ||
      value.bytes.length !== metadata.bytes ||
      digest(value.bytes) !== metadata.sha256
    )
      throw fail();
    return value.bytes;
  }
  for (const file of index.files) await read(file.id);
  return format === v2 ? verifyV2(index, read, options) : verifyV1(index, byId, read);
}

async function responseJson(response, limit) {
  const length = response.headers.get("content-length");
  if (length !== null && (!/^\d+$/.test(length) || Number(length) > limit)) {
    await response.body?.cancel();
    throw fail();
  }
  if (!response.body) throw fail();
  const reader = response.body.getReader(),
    chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > limit) {
        await reader.cancel();
        throw fail();
      }
      chunks.push(Buffer.from(value));
    }
    return JSON.parse(Buffer.concat(chunks, total).toString("utf8"));
  } catch {
    throw fail();
  } finally {
    reader.releaseLock();
  }
}

export async function downloadBackup({
  origin,
  jobId,
  token,
  key,
  directory,
  fetcher = fetch,
  driveKey,
  storageId,
}) {
  const url = new URL(origin);
  if (
    url.protocol !== "https:" ||
    url.origin !== origin ||
    !matches(jobIdPattern, jobId) ||
    typeof token !== "string" ||
    !token.length
  )
    throw fail();
  await mkdir(directory, { recursive: true, mode: 0o700 });
  // A directory is dedicated to one job. Never replace another completed index.
  try {
    const prior = JSON.parse(
      unprotect(
        await readBounded(resolve(directory, "index.trace.enc"), indexLimit + 10020),
        key,
      ).bytes.toString("utf8"),
    );
    if (
      !object(prior) ||
      prior.jobId !== jobId ||
      !["TRACE-local-index-v1", "TRACE-local-index-v2"].includes(prior.format)
    )
      throw fail();
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  async function rpc(data, limit = metadataLimit) {
    let response;
    try {
      response = await fetcher(origin + "/api/trace/backup/export", {
        method: "POST",
        headers: {
          Origin: origin,
          Authorization: "Bearer " + token,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ id: jobId, ...data }),
        redirect: "error",
        signal: AbortSignal.timeout(65000),
      });
    } catch {
      throw Error("Backup request failed; retry the same job and directory");
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw Error("Backup request failed; retry the same job and directory");
    }
    return responseJson(response, limit);
  }
  const files = [],
    seenIds = new Set(),
    seenCursors = new Set();
  let format,
    sourceStorageId,
    pages = 0;
  function pageFiles(page, area) {
    if (
      ++pages > maxParts * 2 ||
      !object(page) ||
      !Array.isArray(page.files) ||
      page.files.length > 100 ||
      (page.nextCursor !== null &&
        (typeof page.nextCursor !== "string" ||
          !page.nextCursor.length ||
          page.nextCursor.length > 5000))
    )
      throw fail();
    const pageFormat =
      page.format === v2
        ? v2
        : !page.format || page.format === "TRACE-school-backup-v1"
          ? "TRACE-school-backup-v1"
          : null;
    if (!pageFormat || (format && pageFormat !== format)) throw fail();
    format = pageFormat;
    if (format === v2) {
      if (
        !matches(storageIdPattern, page.storageId) ||
        (sourceStorageId && sourceStorageId !== page.storageId) ||
        (storageId !== undefined && storageId !== page.storageId)
      )
        throw fail();
      sourceStorageId = page.storageId;
      // A v2 list call exports exactly one link; an empty response cannot prove completeness.
      if (page.files.length !== 1) throw fail();
    }
    for (const file of page.files) {
      validateFile(file, jobId, format, true);
      if (seenIds.has(file.id) || files.length >= maxParts || (format !== v2 && file.area !== area))
        throw fail();
      seenIds.add(file.id);
      files.push(file);
    }
    if (page.nextCursor) {
      if (seenCursors.has(page.nextCursor)) throw fail();
      seenCursors.add(page.nextCursor);
    }
    return page.nextCursor;
  }
  let cursor = pageFiles(await rpc({ action: "list", area: "root" }), "root");
  while (cursor)
    cursor = pageFiles(
      await rpc({ action: "list", ...(format === v2 ? {} : { area: "root" }), cursor }),
      "root",
    );
  if (format === v2) validateV2Files(files, jobId);
  else {
    seenCursors.clear();
    cursor = undefined;
    do {
      cursor = pageFiles(
        await rpc({ action: "list", area: "originals", ...(cursor ? { cursor } : {}) }),
        "originals",
      );
    } while (cursor);
  }
  const saved = [];
  for (const file of files) {
    const path = resolve(directory, file.id + ".trace.enc");
    let cached;
    try {
      cached = unprotect(await readBounded(path, file.bytes + 10020), key);
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    let sha256;
    if (cached) {
      sha256 = digest(cached.bytes);
      if (
        cached.meta.jobId !== jobId ||
        cached.meta.id !== file.id ||
        cached.bytes.length !== file.bytes ||
        (format === v2 && sha256 !== file.descriptor.sha256)
      )
        throw fail();
    } else {
      const value = await rpc(
        { action: "file", fileId: file.id, ...(format === v2 ? { cursor: file.cursor } : {}) },
        4 * Math.ceil(file.bytes / 3) + metadataLimit,
      );
      if (
        !object(value) ||
        typeof value.base64 !== "string" ||
        value.base64.length !== 4 * Math.ceil(file.bytes / 3)
      )
        throw fail();
      const bytes = Buffer.from(value.base64, "base64");
      sha256 = digest(bytes);
      if (
        bytes.toString("base64") !== value.base64 ||
        value.id !== file.id ||
        bytes.length !== file.bytes ||
        value.bytes !== file.bytes ||
        sha256 !== value.sha256 ||
        (format === v2 && (value.format !== v2 || sha256 !== file.descriptor.sha256))
      )
        throw fail();
      await writeFile(path + ".partial", protect(bytes, key, { id: file.id, jobId }), {
        mode: 0o600,
      });
      await rename(path + ".partial", path);
    }
    // Export bearer tokens and per-file authenticated cursors are never persisted.
    saved.push({
      id: file.id,
      name: file.name,
      bytes: file.bytes,
      area: file.area,
      sha256,
      ...(format === v2 ? { descriptor: file.descriptor } : {}),
    });
  }
  const index = Buffer.from(
    JSON.stringify({
      format: format === v2 ? "TRACE-local-index-v2" : "TRACE-local-index-v1",
      jobId,
      files: saved,
      ...(format === v2 ? { sourceFormat: v2, storageId: sourceStorageId } : {}),
    }),
  );
  if (index.length > indexLimit) throw fail();
  await writeFile(resolve(directory, "index.trace.enc.tmp"), protect(index, key), { mode: 0o600 });
  await rename(resolve(directory, "index.trace.enc.tmp"), resolve(directory, "index.trace.enc"));
  return verifyLocal(directory, key, { driveKey, storageId });
}

async function main() {
  const args = process.argv.slice(2),
    get = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
  const directory = get("--output"),
    keyFile = get("--key-file");
  if (!directory || !keyFile)
    throw Error(
      "Use --output PRIVATE_DIRECTORY --key-file PRIVATE_KEY_FILE and --verify, or --origin HTTPS_ORIGIN --job JOB_ID --token-file PRIVATE_TOKEN_FILE",
    );
  let key;
  try {
    key = Buffer.from((await readFile(keyFile, "utf8")).trim(), "base64url");
  } catch (error) {
    if (error.code !== "ENOENT" || args.includes("--verify")) throw error;
    key = randomBytes(32);
    await writeFile(keyFile, key.toString("base64url") + "\n", { mode: 0o600, flag: "wx" });
  }
  if (key.length !== 32) throw fail();
  const options = {
    driveKey: get("--drive-key-file")
      ? (await readBounded(get("--drive-key-file"), 4096)).toString("utf8").trim()
      : undefined,
    storageId: get("--storage-id"),
  };
  const result = args.includes("--verify")
    ? await verifyLocal(resolve(directory), key, options)
    : await downloadBackup({
        origin: get("--origin"),
        jobId: get("--job"),
        token: (await readFile(get("--token-file"), "utf8")).trim(),
        key,
        directory: resolve(directory),
        ...options,
      });
  console.log(JSON.stringify(result));
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  main().catch(() => {
    console.error(
      "Backup failed. Preserve existing encrypted files and retry the same job. No keys or school data were logged.",
    );
    process.exitCode = 1;
  });
