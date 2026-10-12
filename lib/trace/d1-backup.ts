import { checkDirectory } from "./directory-check";
import { recoveryAccountId, validRecoveryIdentity } from "./account-id";
import { Buffer } from "node:buffer";
import { z } from "zod";
import { base64url, equal, hash, mac, unbase64url } from "./crypto";
import type { DirectDriveClient } from "./drive";
import type { D1LibraryDrive, D1LibraryStore } from "./d1-library";
import {
  Conflict,
  TraceError,
  memberOf,
  type Account,
  type Change,
  type Commit,
  type Directory,
  type Student,
  type Versioned,
} from "./model";

type BackupDrive = Pick<DirectDriveClient, "readFile" | "findByLogicalId" | "uploadImmutable">;
type Options = { storageId: string; authSecret: string; backupSecret: string };
const id = z.string().regex(/^[A-Za-z0-9_-]{8,80}$/),
  digest = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const identity = z.object({ actorId: id, version: z.number().int().positive() });
const recoveryAccount = z
  .object({
    id,
    email: z.string().email().max(200).nullable(),
    name: z.string().min(1).max(80),
    role: z.enum(["admin", "teacher", "student"]),
    active: z.boolean(),
    allStudents: z.boolean(),
    studentId: id.nullable(),
    subject: z.string().min(1).max(255).nullable(),
    credentialVersion: z.number().int().min(2).max(Number.MAX_SAFE_INTEGER),
    credentialHash: digest,
    identityHash: z.union([digest, z.literal("")]),
  })
  .strict()
  .superRefine((a, context) => {
    if (!validRecoveryIdentity(a))
      context.addIssue({ code: "custom", message: "복구 계정 구성이 올바르지 않습니다." });
  });
const partSchema = z
  .object({
    id: z.string().regex(/^[A-Za-z0-9_-]{10,150}$/),
    logicalId: z.string(),
    sha256: digest,
    plainHash: digest,
    bytes: z
      .number()
      .int()
      .positive()
      .max(20 * 1024 * 1024),
    index: z.number().int().nonnegative(),
    kind: z.enum(["records", "blob", "manifest"]),
    jobId: id,
  })
  .strict();
export type BackupPart = z.infer<typeof partSchema>;
type BlobMeta = {
  key: string;
  logicalId: string;
  type: string;
  sha256: string;
  bytes: number;
  index: number;
  count: number;
};
type Frame = {
  format: "TRACE-school-part-v2";
  storageId: string;
  jobId: string;
  index: number;
  kind: BackupPart["kind"];
  previous: BackupPart | null;
  records?: Versioned[];
  blob?: BlobMeta;
  directoryDigest?: string;
  totalParts?: number;
  totalRows?: number;
  totalFiles?: number;
};
type Position = {
  status: "metadata" | "originals" | "complete" | "cancelled";
  prefix: number;
  cursor: string;
  chunk: number;
};
type Prepared = {
  iv: string;
  plainHash: string;
  plainBytes: number;
  kind: BackupPart["kind"];
  next: Position;
  rows: number;
  files: number;
  guards: { key: string; revision: number }[];
  existingId?: string;
};
type Rehearsal = {
  status: "restoring" | "complete";
  next: BackupPart | null;
  parts: number;
  rows: number;
  files: number;
};
type Job = Position & {
  format: "TRACE-school-backup-v2";
  id: string;
  createdAt: string;
  storageId: string;
  directoryDigest: string;
  directoryRevision: number;
  head: BackupPart | null;
  partCount: number;
  rows: number;
  files: number;
  done: number;
  pending?: Prepared;
  manifest?: BackupPart;
  rehearsal?: Rehearsal;
  recoveryDigest?: string;
  recoveryPages?: Record<string, boolean>;
  authRehearsed?: boolean;
};
type Auth = {
  account: Versioned<Account> & { value: Account };
  directory: Versioned<Directory> & { value: Directory };
};
type RestoredBlob = {
  format: "TRACE-restored-blob-v2";
  jobId: string;
  logicalId: string;
  key: string;
  sha256: string;
  bytes: number;
  type: string;
  count: number;
  parts: Record<string, BackupPart>;
};
const metadataPrefixes = [
  "directory",
  "archive-index",
  "student/",
  "archive/",
  "entry/",
  "history/",
  "audit/",
  "library/",
  "library-version/",
  "review-data/",
  "review-board/",
  "review-data-history/",
  "review-map/",
  "review-map-history/",
  "student-grade-publication/",
  "review-benchmarks",
  "pilot-feedback",
];
const blobPrefixes = ["blob/", "library-blob/"];
const chunkSize = 8 * 1024 * 1024,
  encoder = new TextEncoder(),
  decoder = new TextDecoder();
const magic = encoder.encode("TRCBK002");
const failed = () => new TraceError("백업 또는 복구 자료 검증에 실패했습니다.", 503);
const invalid = () => new TraceError("백업 작업 정보를 확인하세요.");
const directoryDigest = (d: Directory) =>
  hash(
    JSON.stringify({
      schoolId: d.schoolId,
      members: d.members,
      students: d.students,
      groups: d.groups,
    }),
  );
function normalDirectory(value: Directory): Directory {
  const result = structuredClone(value);
  delete result.backupId;
  result.maintenance = true;
  return result;
}
function isRecordKey(key: string) {
  return (
    key === "directory" ||
    key === "archive-index" ||
    key === "review-benchmarks" ||
    key === "pilot-feedback" ||
    /^(student|archive|entry|history|audit|library|library-version|review-data|review-board|review-data-history|review-map|review-map-history|student-grade-publication)\/[A-Za-z0-9_/-]+$/.test(
      key,
    )
  );
}
function blobKey(meta: Pick<BlobMeta, "key">) {
  return "restored-blob/" + meta.key;
}
function state(job: Job) {
  return {
    format: job.format,
    id: job.id,
    status: job.status,
    done: job.done,
    total: job.done + (job.status === "complete" ? 0 : 1),
    filesCopied: job.files,
    rehearsalStatus: job.rehearsal?.status,
    authRehearsed: !!job.authRehearsed,
    manifest: job.status === "complete" ? job.manifest : undefined,
  };
}
function pack(frame: Frame, data: Uint8Array = new Uint8Array()): Uint8Array {
  const json = encoder.encode(JSON.stringify(frame)),
    result = new Uint8Array(4 + json.length + data.length);
  new DataView(result.buffer).setUint32(0, json.length);
  result.set(json, 4);
  result.set(data, 4 + json.length);
  return result;
}
function unpack(bytes: Uint8Array): { frame: Frame; data: Uint8Array } {
  if (bytes.length < 4) throw failed();
  const count = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0);
  if (!count || count > 4 * 1024 * 1024 || count + 4 > bytes.length) throw failed();
  let frame: Frame;
  try {
    frame = JSON.parse(decoder.decode(bytes.subarray(4, count + 4)));
  } catch {
    throw failed();
  }
  if (!frame || frame.format !== "TRACE-school-part-v2") throw failed();
  return { frame, data: bytes.subarray(count + 4) };
}
function aad(storageId: string, ref: Pick<BackupPart, "jobId" | "index" | "kind">) {
  return encoder.encode(
    "TRACE-school-backup-v2\n" + storageId + "\n" + ref.jobId + "\n" + ref.index + "\n" + ref.kind,
  );
}
async function encryptionKey(secret: string) {
  return crypto.subtle.importKey(
    "raw",
    await crypto.subtle.digest("SHA-256", encoder.encode(secret)),
    "AES-GCM",
    false,
    ["encrypt", "decrypt"],
  );
}
async function seal(
  secret: string,
  storageId: string,
  ref: Pick<BackupPart, "jobId" | "index" | "kind">,
  iv: string,
  plain: Uint8Array,
) {
  const nonce = unbase64url(iv);
  if (nonce.length !== 12) throw failed();
  const cipher = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv: nonce as BufferSource, additionalData: aad(storageId, ref) },
      await encryptionKey(secret),
      plain as BufferSource,
    ),
  );
  const result = new Uint8Array(20 + cipher.length);
  result.set(magic);
  result.set(nonce, 8);
  result.set(cipher, 20);
  return result;
}
async function open(
  secret: string,
  storageId: string,
  ref: Pick<BackupPart, "jobId" | "index" | "kind" | "plainHash">,
  cipher: Uint8Array,
) {
  try {
    if (cipher.length < 36 || magic.some((b, i) => b !== cipher[i])) throw failed();
    const plain = new Uint8Array(
      await crypto.subtle.decrypt(
        {
          name: "AES-GCM",
          iv: cipher.subarray(8, 20) as BufferSource,
          additionalData: aad(storageId, ref),
        },
        await encryptionKey(secret),
        cipher.subarray(20) as BufferSource,
      ),
    );
    if ((await hash(plain)) !== ref.plainHash) throw failed();
    const decoded = unpack(plain),
      frame = decoded.frame;
    if (
      frame.storageId !== storageId ||
      frame.jobId !== ref.jobId ||
      frame.index !== ref.index ||
      frame.kind !== ref.kind
    )
      throw failed();
    if (frame.previous !== null) {
      partSchema.parse(frame.previous);
      if (
        frame.previous.jobId !== ref.jobId ||
        frame.previous.index !== ref.index - 1 ||
        frame.previous.kind === "manifest"
      )
        throw failed();
    } else if (ref.index !== 0) throw failed();
    return { ...decoded, plain };
  } catch {
    throw failed();
  }
}
async function readPart(
  drive: BackupDrive,
  options: Pick<Options, "storageId" | "backupSecret">,
  descriptor: BackupPart,
) {
  const ref = partSchema.parse(descriptor),
    file = await drive.readFile(ref.id, { scope: "backups", sha256: ref.sha256 });
  if (file.bytes.length !== ref.bytes || (await hash(file.bytes)) !== ref.sha256) throw failed();
  return open(options.backupSecret, options.storageId, ref, file.bytes);
}
function checkBlob(meta: BlobMeta, data: Uint8Array) {
  if (
    !meta ||
    !/^(blob|library-blob)\/[A-Za-z0-9_-]{1,150}$/.test(meta.key) ||
    meta.logicalId !== meta.key.split("/")[1] ||
    !digest.safeParse(meta.sha256).success ||
    !Number.isSafeInteger(meta.bytes) ||
    meta.bytes < 1 ||
    meta.bytes > 20 * 1024 * 1024 ||
    meta.count !== Math.ceil(meta.bytes / chunkSize) ||
    !Number.isInteger(meta.index) ||
    meta.index < 0 ||
    meta.index >= meta.count ||
    typeof meta.type !== "string" ||
    meta.type.length > 150 ||
    data.length !== Math.min(chunkSize, meta.bytes - meta.index * chunkSize)
  )
    throw failed();
}
async function restoredBytes(
  value: RestoredBlob,
  drive: BackupDrive,
  options: Pick<Options, "storageId" | "backupSecret">,
  known?: { index: number; data: Uint8Array },
) {
  const bytes = new Uint8Array(value.bytes);
  for (let index = 0; index < value.count; index++) {
    const part = value.parts[index];
    if (!part) throw failed();
    if (known?.index === index) {
      bytes.set(known.data, index * chunkSize);
      continue;
    }
    const { frame, data } = await readPart(drive, options, part),
      meta = frame.blob;
    if (
      !meta ||
      frame.kind !== "blob" ||
      meta.key !== value.key ||
      meta.index !== index ||
      meta.sha256 !== value.sha256 ||
      meta.bytes !== value.bytes
    )
      throw failed();
    checkBlob(meta, data);
    bytes.set(data, index * chunkSize);
  }
  if ((await hash(bytes)) !== value.sha256) throw failed();
  return bytes;
}

/** A recovery view has no production fallback. All binary reads use encrypted
 * backup objects; missing originals or source metadata cannot change the result. */
class CandidateStore implements D1LibraryStore {
  private base: D1LibraryStore;
  private prefix: string;
  private drive: () => BackupDrive;
  private options: Pick<Options, "storageId" | "backupSecret">;
  constructor(
    base: D1LibraryStore,
    prefix: string,
    drive: () => BackupDrive,
    options: Pick<Options, "storageId" | "backupSecret">,
  ) {
    this.base = base;
    this.prefix = prefix;
    this.drive = drive;
    this.options = options;
  }
  private key(key: string) {
    if (!/^[A-Za-z0-9_/-]{1,300}$/.test(key)) throw invalid();
    return this.prefix + key;
  }
  private sourceKey(key: string) {
    return this.key(key.startsWith("library-blob/") ? "restored-blob/" + key : key);
  }
  private project(row: Versioned, key: string): Versioned {
    if (!key.startsWith("library-blob/") || !row.value) return { ...row, key };
    const blob = row.value as RestoredBlob;
    if (
      blob.key !== key ||
      blob.format !== "TRACE-restored-blob-v2" ||
      Object.keys(blob.parts).length !== blob.count
    )
      throw failed();
    // The identifier exists only within libraryDrive(): it never names an
    // original Drive object and follows the restored row's CAS revision.
    return {
      key,
      revision: row.revision,
      value: { driveId: blob.logicalId, scope: "results", sha256: blob.sha256, size: blob.bytes },
    };
  }
  async get<T>(key: string): Promise<Versioned<T>> {
    return this.project(await this.base.get(this.sourceKey(key)), key) as Versioned<T>;
  }
  async getMany(keys: string[]) {
    const rows = await this.base.getMany(keys.map((key) => this.sourceKey(key)));
    return rows.map((row, i) => this.project(row, keys[i]));
  }
  async commit(request: Commit) {
    await this.base.commit({
      id: "restore_" + (await hash(this.prefix + "\n" + request.id)),
      changes: request.changes.map((c) => ({ ...c, key: this.key(c.key) })),
    });
  }
  async scan(input: { prefix?: string; cursor?: string; limit?: number } = {}) {
    const result = await this.base.scan({
      prefix: this.prefix + (input.prefix || ""),
      cursor: input.cursor ? this.key(input.cursor) : undefined,
      limit: input.limit,
    });
    return {
      rows: result.rows.map((row) => ({ ...row, key: row.key.slice(this.prefix.length) })),
      nextCursor: result.nextCursor?.slice(this.prefix.length) ?? null,
    };
  }
  async putBlob(): Promise<never> {
    throw new TraceError("복구 검증 저장소에는 새 원본을 업로드하지 않습니다.", 409);
  }
  async getBlob(id: string) {
    const row = await this.get<RestoredBlob>("restored-blob/blob/" + id);
    if (!row.value) throw failed();
    return restoredBytes(row.value, this.drive(), this.options);
  }
  async getLibraryBlob(id: string) {
    const row = await this.get<RestoredBlob>("restored-blob/library-blob/" + id);
    if (!row.value) throw failed();
    return restoredBytes(row.value, this.drive(), this.options);
  }
  libraryDrive(): D1LibraryDrive {
    const readOnly = async (): Promise<never> => {
      throw new TraceError("복구 자료실은 조회 검증만 지원합니다.", 409);
    };
    return {
      listReferenceFiles: readOnly,
      getSourceMetadata: readOnly,
      copyVerified: readOnly,
      readFile: async (id, input = {}) => {
        if (input.scope && input.scope !== "results") throw failed();
        const row = await this.get<RestoredBlob>("restored-blob/library-blob/" + id),
          blob = row.value;
        if (!blob || blob.logicalId !== id || (input.sha256 && input.sha256 !== blob.sha256))
          throw failed();
        const bytes = await restoredBytes(blob, this.drive(), this.options);
        return {
          bytes,
          sha256: blob.sha256,
          metadata: {
            id,
            name: "restored.bin",
            mimeType: blob.type,
            bytes: blob.bytes,
            version: blob.sha256,
            modifiedAt: "1970-01-01T00:00:00Z",
            parentId: null,
          },
        };
      },
    };
  }
}

async function restorationChanges(
  target: D1LibraryStore,
  drive: BackupDrive,
  options: Pick<Options, "storageId" | "backupSecret">,
  ref: BackupPart,
) {
  const { frame, data } = await readPart(drive, options, ref),
    changes: Change[] = [];
  let rows = 0,
    files = 0;
  if (frame.kind === "records") {
    if (data.length || !Array.isArray(frame.records) || frame.records.length > 5) throw failed();
    const references: { key: string; sha256: string; bytes: number }[] = [];
    for (const record of frame.records) {
      if (
        !record ||
        !isRecordKey(record.key) ||
        record.key.length > 200 ||
        !Number.isSafeInteger(record.revision) ||
        record.revision < 1 ||
        record.revision >= Number.MAX_SAFE_INTEGER
      )
        throw failed();
      const current = await target.get(record.key),
        value =
          record.key === "directory" && record.value
            ? normalDirectory(record.value as Directory)
            : record.value;
      if (
        current.revision &&
        (current.revision !== record.revision ||
          JSON.stringify(current.value) !== JSON.stringify(value))
      )
        throw new Conflict();
      if (!current.revision)
        changes.push({ key: record.key, revision: 0, restoreRevision: record.revision, value });
      rows++;
      if (value && /^(student|archive)\//.test(record.key)) {
        const document = value as { files?: { blobId: string; sha256: string; bytes: number }[] };
        if (!Array.isArray(document.files)) throw failed();
        references.push(
          ...document.files.map((f) => ({
            key: "restored-blob/blob/" + f.blobId,
            sha256: f.sha256,
            bytes: f.bytes,
          })),
        );
      }
      if (value && record.key.startsWith("library-version/")) {
        const edition = value as { file?: { blobId: string; sha256: string; bytes: number } };
        if (!edition.file) throw failed();
        references.push({
          key: "restored-blob/library-blob/" + edition.file.blobId,
          sha256: edition.file.sha256,
          bytes: edition.file.bytes,
        });
      }
    }
    // At most 30 set-based reads plus the fixed per-step work, within D1 Free's
    // invocation limit. An unusually large attachment index fails explicitly.
    if (references.length > 3000)
      throw new TraceError("첨부 목록이 너무 커 복구 검증을 나누어야 합니다.", 413);
    for (let offset = 0; offset < references.length; offset += 100) {
      const expected = references.slice(offset, offset + 100),
        actual = await target.getMany(expected.map((r) => r.key));
      if (
        actual.some((row, i) => {
          const b = row.value as RestoredBlob | null;
          return (
            !b ||
            b.sha256 !== expected[i].sha256 ||
            b.bytes !== expected[i].bytes ||
            Object.keys(b.parts).length !== b.count
          );
        })
      )
        throw failed();
    }
  } else if (frame.kind === "blob" && frame.blob) {
    const meta = frame.blob;
    checkBlob(meta, data);
    const key = blobKey(meta),
      current = await target.get<RestoredBlob>(key),
      prior = current.value;
    if (
      prior &&
      (prior.sha256 !== meta.sha256 ||
        prior.bytes !== meta.bytes ||
        prior.count !== meta.count ||
        prior.key !== meta.key ||
        prior.jobId !== ref.jobId)
    )
      throw failed();
    if (
      (!prior && meta.index !== meta.count - 1) ||
      (prior &&
        !prior.parts[meta.index] &&
        Object.keys(prior.parts).length !== meta.count - meta.index - 1)
    )
      throw failed();
    if (prior?.parts[meta.index] && JSON.stringify(prior.parts[meta.index]) !== JSON.stringify(ref))
      throw failed();
    const value: RestoredBlob = {
      format: "TRACE-restored-blob-v2",
      jobId: ref.jobId,
      key: meta.key,
      logicalId: meta.logicalId,
      sha256: meta.sha256,
      bytes: meta.bytes,
      type: meta.type,
      count: meta.count,
      parts: { ...prior?.parts, [meta.index]: ref },
    };
    if (meta.index === 0) {
      await restoredBytes(value, drive, options, { index: meta.index, data });
      files++;
    }
    if (!prior?.parts[meta.index]) changes.push({ key, revision: current.revision, value });
  } else throw failed();
  return { changes, next: frame.previous, rows, files };
}

/** No public route calls this disaster-recovery helper. It requires an empty,
 * independently selected destination and never reads the source D1 database. */
export async function restoreFromManifest(
  target: D1LibraryStore,
  drive: BackupDrive,
  options: Pick<Options, "storageId" | "backupSecret">,
  manifest: BackupPart,
) {
  const { frame, data } = await readPart(drive, options, manifest);
  if (
    frame.kind !== "manifest" ||
    data.length ||
    frame.totalParts !== manifest.index ||
    !digest.safeParse(frame.directoryDigest).success
  )
    throw failed();
  const proof = await target.get<{ manifest: BackupPart }>("restore-manifest");
  if (proof.value) {
    if (JSON.stringify(proof.value.manifest) !== JSON.stringify(manifest)) throw new Conflict();
  } else {
    if ((await target.scan({ limit: 1 })).rows.length) throw new Conflict();
    await target.commit({
      id: "restore-begin_" + (await hash(manifest.jobId)),
      changes: [{ key: proof.key, revision: proof.revision, value: { manifest } }],
    });
  }
  let next = frame.previous,
    parts = 0,
    rows = 0,
    files = 0;
  while (next) {
    if (parts >= 100000) throw failed();
    const restored = await restorationChanges(target, drive, options, next);
    if (restored.changes.length)
      await target.commit({
        id: "restore-part_" + (await hash(manifest.jobId + "_" + next.index)),
        changes: restored.changes,
      });
    parts++;
    rows += restored.rows;
    files += restored.files;
    next = restored.next;
  }
  const directory = await target.get<Directory>("directory");
  if (
    !directory.value ||
    (await directoryDigest(directory.value)) !== frame.directoryDigest ||
    parts !== frame.totalParts ||
    rows !== frame.totalRows ||
    files !== frame.totalFiles
  )
    throw failed();
  return {
    warnings: checkDirectory(
      directory.value,
      (await target.get<Student[]>("archive-index")).value ?? [],
    ),
    store: new CandidateStore(target, "", () => drive, options),
    parts,
    rows,
    files,
    productionChanged: false as const,
  };
}

/** Encrypted Drive snapshots, D1 CAS checkpoints, and isolated restore drills. */
export class D1Backup {
  private store: D1LibraryStore;
  private drive: () => BackupDrive;
  private options: Options;
  constructor(store: D1LibraryStore, drive: () => BackupDrive, options: Options) {
    if (
      !/^[A-Za-z0-9_-]{20,100}$/.test(options.storageId) ||
      options.authSecret.length < 43 ||
      options.backupSecret.length < 43 ||
      options.backupSecret === options.authSecret
    )
      throw new TraceError("별도 백업 암호화키 설정이 필요합니다.", 503);
    this.store = store;
    this.drive = drive;
    this.options = options;
  }
  candidate(jobId: string) {
    id.parse(jobId);
    return new CandidateStore(this.store, "restore/" + jobId + "/", this.drive, this.options);
  }
  restoreFromManifest(manifest: BackupPart, target: D1LibraryStore) {
    return restoreFromManifest(target, this.drive(), this.options, manifest);
  }
  private async authorize(input: z.infer<typeof identity>): Promise<Auth> {
    const [account, directory] = (await this.store.getMany([
      "account/" + input.actorId,
      "directory",
    ])) as [Versioned<Account>, Versioned<Directory>];
    if (
      !account.value?.active ||
      account.value.role !== "admin" ||
      account.value.id !== input.actorId ||
      account.value.credentialVersion !== input.version ||
      !directory.value
    )
      throw new TraceError("관리자 권한을 확인하세요.", 403);
    return { account: account as Auth["account"], directory: directory as Auth["directory"] };
  }
  private async fresh(auth: Auth, extra: Versioned[] = []) {
    const rows = [auth.account, auth.directory, ...extra],
      current = await this.store.getMany(rows.map((r) => r.key));
    if (current.some((r, i) => r.revision !== rows[i].revision)) throw new Conflict();
  }
  private async commit(
    auth: Auth,
    requestId: string,
    changes: Change[],
    guards: { key: string; revision: number }[] = [],
  ) {
    const all = new Map<string, Change>();
    for (const row of [auth.account, auth.directory, ...guards]) {
      if (all.has(row.key) && all.get(row.key)!.revision !== row.revision) throw new Conflict();
      all.set(row.key, { key: row.key, revision: row.revision });
    }
    for (const change of changes) {
      if (all.has(change.key) && all.get(change.key)!.revision !== change.revision)
        throw new Conflict();
      all.set(change.key, change);
    }
    await this.store.commit({ id: requestId, changes: [...all.values()] });
  }
  async rpc(operation: string, raw: unknown): Promise<unknown> {
    const who = identity.parse(raw),
      auth = await this.authorize(who);
    if (operation === "trace.recovery")
      return this.recovery(
        z
          .object({
            ...identity.shape,
            cursor: z.number().int().min(2),
            directoryRevision: z.number().int().positive().optional(),
          })
          .strict()
          .parse(raw),
        auth,
      );
    if (operation === "trace.restoreAuth") return this.restoreAuth(raw, auth);
    if (operation === "trace.export") return this.export(raw, auth);
    if (operation !== "trace.backup") throw invalid();
    const input = identity
        .extend({ id, action: z.enum(["start", "status", "step", "rehearse", "cancel"]) })
        .strict()
        .parse(raw),
      row = await this.store.get<Job>("backup/" + input.id);
    if (input.action === "start") {
      if (row.value) {
        await this.fresh(auth, [row]);
        return state(row.value);
      }
      const d = auth.directory;
      if (!d.value.maintenance || d.value.backupId) throw new Conflict();
      const scan = await this.store.get<{ status: string }>("library-state");
      if (scan.value?.status === "running") throw new Conflict();
      const job: Job = {
        format: "TRACE-school-backup-v2",
        id: input.id,
        storageId: this.options.storageId,
        createdAt: new Date().toISOString(),
        directoryDigest: await directoryDigest(d.value),
        directoryRevision: d.revision + 1,
        status: "metadata",
        prefix: 0,
        cursor: "",
        chunk: 0,
        head: null,
        partCount: 0,
        rows: 0,
        files: 0,
        done: 0,
      };
      await this.commit(
        auth,
        "backup-start_" + input.id,
        [
          { key: row.key, revision: row.revision, value: job },
          { key: d.key, revision: d.revision, value: { ...d.value, backupId: input.id } },
        ],
        [scan],
      );
      return state(job);
    }
    const job = row.value;
    if (!job || job.storageId !== this.options.storageId || job.format !== "TRACE-school-backup-v2")
      throw invalid();
    if (input.action === "status") {
      await this.fresh(auth, [row]);
      return state(job);
    }
    if (input.action === "rehearse")
      return this.rehearse(row as Versioned<Job> & { value: Job }, auth);
    if (input.action === "cancel") {
      if (job.status === "complete") throw new Conflict();
      if (job.status === "cancelled") return state(job);
      const d = { ...auth.directory.value };
      if (d.backupId !== job.id) throw new Conflict();
      delete d.backupId;
      job.status = "cancelled";
      delete job.pending;
      await this.commit(auth, "backup-cancel_" + job.id, [
        { key: row.key, revision: row.revision, value: job },
        { key: auth.directory.key, revision: auth.directory.revision, value: d },
      ]);
      return state(job);
    }
    if (job.status === "complete") {
      await this.fresh(auth, [row]);
      return state(job);
    }
    if (
      job.status === "cancelled" ||
      !auth.directory.value.maintenance ||
      auth.directory.value.backupId !== job.id ||
      auth.directory.revision !== job.directoryRevision
    )
      throw new Conflict();
    return this.step(row as Versioned<Job> & { value: Job }, auth);
  }
  private async prepare(job: Job): Promise<{
    bytes: Uint8Array | null;
    next: Position;
    kind: BackupPart["kind"];
    rows: number;
    files: number;
    guards: Versioned[];
  }> {
    const next: Position = {
        status: job.status,
        prefix: job.prefix,
        cursor: job.cursor,
        chunk: job.chunk,
      },
      frame: Frame = {
        format: "TRACE-school-part-v2",
        storageId: this.options.storageId,
        jobId: job.id,
        index: job.partCount,
        kind: "records",
        previous: job.head,
      };
    if (job.status === "metadata") {
      const prefix = metadataPrefixes[job.prefix];
      if (!prefix) {
        next.status = "originals";
        next.prefix = 0;
        next.cursor = "";
        return { bytes: null, next, kind: "records", rows: 0, files: 0, guards: [] };
      }
      const page = prefix.endsWith("/")
        ? await this.store.scan({ prefix, cursor: job.cursor || undefined, limit: 5 })
        : { rows: [await this.store.get(prefix)].filter((r) => r.revision > 0), nextCursor: null };
      const records: Versioned[] = [];
      let length = 0;
      for (const row of page.rows) {
        const bytes = encoder.encode(JSON.stringify(row)).length;
        if (records.length && length + bytes > 3_900_000) break;
        records.push({
          ...row,
          value:
            row.key === "directory" && row.value
              ? normalDirectory(row.value as Directory)
              : row.value,
        });
        length += bytes;
      }
      const more = records.length < page.rows.length || page.nextCursor !== null;
      if (more) next.cursor = records[records.length - 1].key;
      else {
        next.prefix++;
        next.cursor = "";
      }
      frame.records = records;
      return {
        bytes: records.length ? pack(frame) : null,
        next,
        kind: "records",
        rows: records.length,
        files: 0,
        guards: page.rows.slice(0, records.length),
      };
    }
    const prefix = blobPrefixes[job.prefix];
    if (!prefix) {
      frame.kind = "manifest";
      frame.directoryDigest = job.directoryDigest;
      frame.totalParts = job.partCount;
      frame.totalRows = job.rows;
      frame.totalFiles = job.files;
      next.status = "complete";
      return { bytes: pack(frame), next, kind: "manifest", rows: 0, files: 0, guards: [] };
    }
    const page = await this.store.scan({ prefix, cursor: job.cursor || undefined, limit: 1 }),
      row = page.rows[0];
    if (!row) {
      next.prefix++;
      next.cursor = "";
      next.chunk = 0;
      return { bytes: null, next, kind: "blob", rows: 0, files: 0, guards: [] };
    }
    if (!row.value) {
      next.cursor = row.key;
      next.chunk = 0;
      return { bytes: null, next, kind: "blob", rows: 0, files: 0, guards: [row] };
    }
    const v = row.value as {
      id?: string;
      driveId?: string;
      bytes?: number;
      size?: number;
      sha256: string;
      type?: string;
      scope?: string;
    };
    const library = prefix === "library-blob/",
      bytes = library ? v.size : v.bytes,
      fileId = library ? v.driveId : v.id;
    if (
      !fileId ||
      !Number.isSafeInteger(bytes) ||
      bytes! < 1 ||
      bytes! > 20 * 1024 * 1024 ||
      !digest.safeParse(v.sha256).success ||
      (library && v.scope !== "results")
    )
      throw failed();
    const file = await this.drive().readFile(fileId, {
      scope: library ? "results" : "records",
      sha256: v.sha256,
    });
    if (file.bytes.length !== bytes || (await hash(file.bytes)) !== v.sha256) throw failed();
    const count = Math.ceil(bytes! / chunkSize);
    if (job.chunk >= count) throw failed();
    frame.kind = "blob";
    frame.blob = {
      key: row.key,
      logicalId: row.key.slice(prefix.length),
      type: library ? file.metadata.mimeType : v.type || "application/pdf",
      bytes: bytes!,
      sha256: v.sha256,
      index: job.chunk,
      count,
    };
    const last = job.chunk === count - 1;
    if (last) {
      next.cursor = row.key;
      next.chunk = 0;
    } else next.chunk++;
    return {
      bytes: pack(
        frame,
        file.bytes.subarray(job.chunk * chunkSize, Math.min(bytes!, (job.chunk + 1) * chunkSize)),
      ),
      next,
      kind: "blob",
      rows: 0,
      files: last ? 1 : 0,
      guards: [row],
    };
  }
  private async step(row: Versioned<Job> & { value: Job }, auth: Auth) {
    const job = row.value;
    if (!job.pending) {
      const prepared = await this.prepare(job);
      if (prepared.bytes)
        job.pending = {
          iv: base64url(crypto.getRandomValues(new Uint8Array(12))),
          plainHash: await hash(prepared.bytes),
          plainBytes: prepared.bytes.length,
          kind: prepared.kind,
          next: prepared.next,
          rows: prepared.rows,
          files: prepared.files,
          guards: prepared.guards.map(({ key, revision }) => ({ key, revision })),
        };
      else Object.assign(job, prepared.next);
      await this.commit(
        auth,
        "backup-prepare_" + job.id + "_" + row.revision,
        [{ key: row.key, revision: row.revision, value: job }],
        prepared.guards,
      );
      return state(job);
    }
    const pending = job.pending,
      logicalId =
        "trace_backup_" +
        (await hash(this.options.storageId + "\n" + job.id + "\n" + job.partCount)),
      base = {
        jobId: job.id,
        index: job.partCount,
        kind: pending.kind,
        plainHash: pending.plainHash,
      };
    const drive = this.drive();
    let stored: { id: string; sha256: string; bytes: number };
    if (!pending.existingId) {
      const existing = await drive.findByLogicalId(logicalId, "backups");
      if (existing) {
        // Duplicate-object validation can consume many Drive calls. Pin the
        // discovered object in its own bounded step; verify its ciphertext on
        // the next request before treating this part as saved.
        pending.existingId = existing.id;
        await this.commit(
          auth,
          "backup-pin_" + job.id + "_" + row.revision,
          [{ key: row.key, revision: row.revision, value: job }],
          pending.guards,
        );
        return state(job);
      }
    }
    if (pending.existingId) {
      const file = await drive.readFile(pending.existingId, { scope: "backups" });
      const decoded = await open(
        this.options.backupSecret,
        this.options.storageId,
        base,
        file.bytes,
      );
      if (
        decoded.plain.length !== pending.plainBytes ||
        base64url(file.bytes.subarray(8, 20)) !== pending.iv
      )
        throw failed();
      stored = { id: pending.existingId, sha256: await hash(file.bytes), bytes: file.bytes.length };
    } else {
      const prepared = await this.prepare(job);
      if (
        !prepared.bytes ||
        (await hash(prepared.bytes)) !== pending.plainHash ||
        JSON.stringify(prepared.next) !== JSON.stringify(pending.next)
      )
        throw new Conflict();
      const cipher = await seal(
        this.options.backupSecret,
        this.options.storageId,
        base,
        pending.iv,
        prepared.bytes,
      );
      stored = await drive.uploadImmutable(
        logicalId,
        cipher,
        "application/octet-stream",
        "backups",
      );
      if (stored.sha256 !== (await hash(cipher)) || stored.bytes !== cipher.length) throw failed();
    }
    const part: BackupPart = { ...stored, ...base, logicalId };
    if (pending.kind === "manifest") job.manifest = part;
    else {
      job.head = part;
      job.partCount++;
    }
    job.rows += pending.rows;
    job.files += pending.files;
    job.done++;
    Object.assign(job, pending.next);
    delete job.pending;
    const changes: Change[] = [{ key: row.key, revision: row.revision, value: job }];
    if (job.status === "complete") {
      const d = { ...auth.directory.value };
      delete d.backupId;
      changes.push({ key: auth.directory.key, revision: auth.directory.revision, value: d });
    }
    await this.commit(auth, "backup-save_" + job.id + "_" + row.revision, changes, pending.guards);
    return state(job);
  }
  private async rehearse(row: Versioned<Job> & { value: Job }, auth: Auth) {
    const job = row.value;
    if (
      job.status !== "complete" ||
      !job.manifest ||
      !auth.directory.value.maintenance ||
      auth.directory.value.backupId ||
      (await directoryDigest(auth.directory.value)) !== job.directoryDigest
    )
      throw new Conflict();
    if (job.rehearsal?.status === "complete") {
      await this.fresh(auth, [row]);
      return state(job);
    }
    if (!job.rehearsal) {
      const { frame } = await readPart(this.drive(), this.options, job.manifest);
      if (
        frame.kind !== "manifest" ||
        frame.totalParts !== job.partCount ||
        frame.totalRows !== job.rows ||
        frame.totalFiles !== job.files ||
        frame.directoryDigest !== job.directoryDigest
      )
        throw failed();
      if ((await this.candidate(job.id).scan({ limit: 1 })).rows.length) throw new Conflict();
      job.rehearsal = { status: "restoring", next: frame.previous, parts: 0, rows: 0, files: 0 };
      await this.commit(auth, "rehearse-start_" + job.id, [
        { key: row.key, revision: row.revision, value: job },
      ]);
      return state(job);
    }
    const drill = job.rehearsal,
      candidate = this.candidate(job.id);
    const changes: Change[] = [];
    if (drill.next) {
      const restored = await restorationChanges(candidate, this.drive(), this.options, drill.next);
      changes.push(
        ...restored.changes.map((c) => ({ ...c, key: "restore/" + job.id + "/" + c.key })),
      );
      drill.next = restored.next;
      drill.parts++;
      drill.rows += restored.rows;
      drill.files += restored.files;
    }
    if (!drill.next) {
      const staged = changes.find((c) => c.key === "restore/" + job.id + "/directory"),
        d =
          (staged?.value as Directory | undefined) ||
          (await candidate.get<Directory>("directory")).value;
      if (
        !d ||
        (await directoryDigest(d)) !== job.directoryDigest ||
        drill.parts !== job.partCount ||
        drill.rows !== job.rows ||
        drill.files !== job.files
      )
        throw failed();
      const stagedArchive = changes.find((c) => c.key === "restore/" + job.id + "/archive-index");
      const archive = stagedArchive
        ? (stagedArchive.value as Student[] | null)
        : (await candidate.get<Student[]>("archive-index")).value;
      if (checkDirectory(d, archive ?? []).length) throw failed();
      drill.status = "complete";
    }
    await this.commit(auth, "rehearse-step_" + job.id + "_" + row.revision, [
      ...changes,
      { key: row.key, revision: row.revision, value: job },
    ]);
    return state(job);
  }
  private async recovery(input: { cursor: number; directoryRevision?: number }, auth: Auth) {
    if (
      !auth.directory.value.maintenance ||
      (input.directoryRevision !== undefined && input.directoryRevision !== auth.directory.revision)
    )
      throw new Conflict();
    const keys = ["security", ...auth.directory.value.members.map((m) => "account/" + m.id).sort()],
      offset = input.cursor - 2;
    if (offset >= keys.length) throw invalid();
    const rows = await this.store.getMany(keys.slice(offset, offset + 100));
    if (rows.some((r) => !r.value)) throw failed();
    await this.fresh(auth);
    return {
      rows,
      nextCursor: offset + rows.length < keys.length ? input.cursor + rows.length : null,
      directoryRevision: auth.directory.revision,
      directoryDigest: await directoryDigest(auth.directory.value),
    };
  }
  private async restoreAuth(raw: unknown, auth: Auth) {
    const input = identity
      .extend({
        id,
        page: z.number().int().nonnegative().max(100),
        digest,
        directoryDigest: digest,
        final: z.boolean(),
        rows: z
          .array(
            z
              .object({
                key: z.string(),
                revision: z.number().int().positive(),
                value: z.unknown(),
              })
              .strict(),
          )
          .min(1)
          .max(40),
      })
      .strict()
      .parse(raw);
    const row = await this.store.get<Job>("backup/" + input.id),
      job = row.value;
    if (
      !job ||
      job.status !== "complete" ||
      job.rehearsal?.status !== "complete" ||
      !auth.directory.value.maintenance ||
      auth.directory.value.backupId ||
      input.directoryDigest !== job.directoryDigest ||
      (await directoryDigest(auth.directory.value)) !== job.directoryDigest ||
      (job.recoveryDigest && job.recoveryDigest !== input.digest)
    )
      throw new Conflict();
    const candidate = this.candidate(job.id),
      d = await candidate.get<Directory>("directory");
    if (!d.value?.maintenance || (await directoryDigest(d.value)) !== input.directoryDigest)
      throw failed();
    const changes: Change[] = [],
      prefix = "restore/" + job.id + "/",
      seen = new Set<string>();
    const subjects = new Map<string, string>();
    for (const entry of input.rows) {
      if (entry.key === "security") continue;
      const a = recoveryAccount.parse(entry.value);
      if (a.subject) subjects.set(entry.key, "subject/" + (await hash(a.subject)));
    }
    const priorRows = await candidate.getMany([
        ...input.rows.map((r) => r.key),
        ...subjects.values(),
      ]),
      prior = new Map(priorRows.map((r) => [r.key, r]));
    for (const entry of input.rows) {
      if (seen.has(entry.key)) throw failed();
      seen.add(entry.key);
      if (entry.key === "security") {
        z.object({ schoolKeyHash: digest }).strict().parse(entry.value);
      } else {
        const a = recoveryAccount.parse(entry.value),
          member = d.value.members.find((m) => m.id === a.id);
        if (
          !a ||
          entry.key !== "account/" + a.id ||
          a.id !== (await recoveryAccountId(this.options.authSecret, a)) ||
          !member ||
          JSON.stringify(memberOf(a)) !== JSON.stringify(member) ||
          !Number.isSafeInteger(a.credentialVersion) ||
          a.credentialVersion < 2 ||
          !digest.safeParse(a.credentialHash).success ||
          (a.role === "teacher" && !a.email?.endsWith("@goedu.kr"))
        )
          throw failed();
        if (a.subject) {
          const key = subjects.get(entry.key)!,
            old = prior.get(key)!;
          if (
            (old.value && (old.value as { accountId: string }).accountId !== a.id) ||
            seen.has(key)
          )
            throw failed();
          seen.add(key);
          if (!old.value)
            changes.push({ key: prefix + key, revision: old.revision, value: { accountId: a.id } });
        }
      }
      const old = prior.get(entry.key)!;
      if (old.revision && JSON.stringify(old.value) !== JSON.stringify(entry.value))
        throw new Conflict();
      if (!old.revision) changes.push({ key: prefix + entry.key, revision: 0, value: entry.value });
    }
    job.recoveryDigest = input.digest;
    job.recoveryPages = { ...job.recoveryPages, [input.page]: true };
    if (input.final) {
      for (let page = 0; page <= input.page; page++) if (!job.recoveryPages[page]) throw failed();
      if (d.value.members.length > 3000)
        throw new TraceError("계정 복구 검증을 더 작은 단위로 나누어야 합니다.", 413);
      for (let offset = 0; offset < d.value.members.length; offset += 100) {
        const members = d.value.members.slice(offset, offset + 100),
          accounts = await candidate.getMany(members.map((m) => "account/" + m.id));
        for (const [i, member] of members.entries()) {
          const staged = changes.find((c) => c.key === prefix + "account/" + member.id),
            account =
              (staged?.value as Account | undefined) || (accounts[i].value as Account | null);
          if (!account || JSON.stringify(memberOf(account)) !== JSON.stringify(member))
            throw failed();
        }
      }
      const security =
        changes.some((c) => c.key === prefix + "security") ||
        (await candidate.get("security")).value;
      if (!security || d.value.members.filter((m) => m.active && m.role === "admin").length !== 1)
        throw failed();
      const stagedArchive = changes.find((c) => c.key === prefix + "archive-index");
      const archive = stagedArchive
        ? (stagedArchive.value as Student[] | null)
        : (await candidate.get<Student[]>("archive-index")).value;
      if (checkDirectory(d.value, archive ?? []).length) throw failed();
      job.authRehearsed = true;
    }
    await this.commit(
      auth,
      "auth-restore_" + job.id + "_" + row.revision,
      [...changes, { key: row.key, revision: row.revision, value: job }],
      [{ key: prefix + d.key, revision: d.revision }],
    );
    return { restored: true, complete: !!job.authRehearsed, productionChanged: false };
  }
  private async export(raw: unknown, auth: Auth) {
    const input = identity
      .extend({
        id,
        action: z.enum(["list", "file"]),
        area: z.enum(["root", "originals"]).optional(),
        cursor: z.string().max(5000).optional(),
        fileId: z
          .string()
          .regex(/^[A-Za-z0-9_-]{10,150}$/)
          .optional(),
      })
      .strict()
      .parse(raw);
    const row = await this.store.get<Job>("backup/" + input.id),
      job = row.value;
    if (!job || job.status !== "complete" || !job.manifest) throw invalid();
    // Export v2 exposes encrypted objects only. Cursor is an authenticated part
    // descriptor recovered from the prior encrypted frame, never a Drive query.
    let ref = job.manifest;
    if (input.cursor) {
      try {
        const [body, signature, extra] = input.cursor.split(".");
        if (
          extra !== undefined ||
          !signature ||
          !equal(signature, await mac(this.options.authSecret, "backup-export/" + job.id, body))
        )
          throw invalid();
        const candidate = partSchema.parse(JSON.parse(decoder.decode(unbase64url(body))));
        if (candidate.jobId !== job.id || candidate.index > job.manifest.index) throw failed();
        ref = candidate;
      } catch {
        throw invalid();
      }
    }
    const decoded = await readPart(this.drive(), this.options, ref);
    if (input.action === "file") {
      if (input.fileId !== ref.id) throw invalid();
      const file = await this.drive().readFile(ref.id, { scope: "backups", sha256: ref.sha256 });
      await this.fresh(auth, [row]);
      return {
        format: job.format,
        id: ref.id,
        base64: Buffer.from(file.bytes).toString("base64"),
        sha256: ref.sha256,
        bytes: ref.bytes,
      };
    }
    await this.fresh(auth, [row]);
    const cursorFor = async (part: BackupPart) => {
      const body = base64url(encoder.encode(JSON.stringify(part)));
      return body + "." + (await mac(this.options.authSecret, "backup-export/" + job.id, body));
    };
    const area = ref.kind === "blob" ? "originals" : "root";
    return {
      format: job.format,
      storageId: this.options.storageId,
      files:
        !input.area || input.area === area
          ? [
              {
                id: ref.id,
                name: ref.logicalId + ".bin",
                bytes: ref.bytes,
                area,
                descriptor: ref,
                cursor: await cursorFor(ref),
              },
            ]
          : [],
      nextCursor: decoded.frame.previous ? await cursorFor(decoded.frame.previous) : null,
    };
  }
}
