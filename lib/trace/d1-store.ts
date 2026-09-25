import { hash } from "./crypto";
import {
  Conflict,
  TraceError,
  type Change,
  type Commit,
  type Store,
  type Versioned,
} from "./model";

const encoder = new TextEncoder();
const maxValueBytes = 1_900_000;
const maxChunkBytes = 1_990_000;
const maxCommitBytes = 16 * 1024 * 1024;
const keyPattern = /^[A-Za-z0-9_/-]{1,512}$/;
const requestPattern = /^[A-Za-z0-9_-]{8,180}$/;
type Row = { key: string; revision: number; value: string | null };
export type D1ScanOptions = { prefix?: string; cursor?: string; limit?: number };
export type D1ScanResult = { rows: Versioned[]; nextCursor: string | null };
export type BlobStore = Pick<Store, "putBlob" | "getBlob">;

function invalid() {
  return new TraceError("저장소 요청 형식을 확인하세요.");
}
function unavailable() {
  return new TraceError("학교 저장소 요청을 완료하지 못했습니다.", 503);
}
function checkKey(key: string) {
  if (typeof key !== "string" || !keyPattern.test(key)) throw invalid();
}
function checkResult(result: { success: boolean }) {
  if (!result.success) throw unavailable();
}
function decoded<T>(row: Row): Versioned<T> {
  if (
    !Number.isSafeInteger(row.revision) ||
    row.revision < 0 ||
    (row.revision > 0 && typeof row.value !== "string")
  )
    throw unavailable();
  return {
    key: row.key,
    revision: row.revision,
    value: row.value === null ? null : (JSON.parse(row.value) as T),
  };
}
function sqlFailure(error: unknown): TraceError {
  // Match only our fixed SQL markers. Never surface a provider error, query,
  // bound value, or nested cause: those can contain private school data.
  let cause = error;
  for (let i = 0; i < 5 && cause && typeof cause === "object"; i++) {
    const part = cause as { message?: unknown; cause?: unknown };
    if (
      typeof part.message === "string" &&
      /\bTRACE_D1_(REQUEST_MISMATCH|REVISION_CONFLICT)\b/.test(part.message)
    )
      return new Conflict();
    cause = part.cause;
  }
  return unavailable();
}

/** A D1 binding is the only metadata authority; this adapter has no fallback. */
export class D1Store implements Store {
  private db: D1Database;
  private blobs: BlobStore;
  constructor(db: D1Database, blobs: BlobStore) {
    this.db = db;
    this.blobs = blobs;
  }

  async get<T>(key: string): Promise<Versioned<T>> {
    checkKey(key);
    try {
      const row = await this.db
        .prepare("SELECT key, revision, value FROM trace_school_documents WHERE key = ?1")
        .bind(key)
        .first<Row>();
      return row ? decoded<T>(row) : { key, revision: 0, value: null };
    } catch (error) {
      throw sqlFailure(error);
    }
  }

  async getMany(keys: string[]): Promise<Versioned[]> {
    if (!Array.isArray(keys) || keys.length > 100) throw invalid();
    keys.forEach(checkKey);
    if (!keys.length) return [];
    try {
      // A single set-based read preserves caller order, missing keys and repeats.
      const result = await this.db
        .prepare(
          `
        SELECT wanted.value AS key, COALESCE(stored.revision, 0) AS revision, stored.value
        FROM json_each(?1) AS wanted LEFT JOIN trace_school_documents AS stored ON stored.key = wanted.value
        ORDER BY CAST(wanted.key AS INTEGER)
      `,
        )
        .bind(JSON.stringify(keys))
        .all<Row>();
      checkResult(result);
      if (result.results.length !== keys.length) throw unavailable();
      return result.results.map((row) => decoded(row));
    } catch (error) {
      throw sqlFailure(error);
    }
  }

  async commit(request: Commit): Promise<void> {
    if (
      !request ||
      typeof request.id !== "string" ||
      !requestPattern.test(request.id) ||
      !Array.isArray(request.changes) ||
      !request.changes.length ||
      request.changes.length > 100
    )
      throw invalid();
    const requestId = request.id;
    const seen = new Set<string>();
    for (const change of request.changes) {
      if (!change || typeof change !== "object") throw invalid();
      checkKey(change.key);
      if (seen.has(change.key) || !Number.isSafeInteger(change.revision) || change.revision < 0)
        throw invalid();
      if (
        Object.hasOwn(change, "value") &&
        (change.value === undefined || change.revision === Number.MAX_SAFE_INTEGER)
      )
        throw invalid();
      if (
        Object.hasOwn(change, "restoreRevision") &&
        (change.revision !== 0 ||
          !Object.hasOwn(change, "value") ||
          !Number.isSafeInteger(change.restoreRevision) ||
          change.restoreRevision! < 1 ||
          change.restoreRevision! >= Number.MAX_SAFE_INTEGER)
      )
        throw invalid();
      seen.add(change.key);
    }
    let serialized: string;
    try {
      serialized = JSON.stringify(request.changes);
    } catch {
      throw invalid();
    }
    if (encoder.encode(serialized).byteLength > maxCommitBytes)
      throw new TraceError("변경 내용을 더 작은 단위로 나누어 주세요.", 413);
    // Snapshot before any await so caller mutation cannot change a signed digest
    // or guards while another request is committing.
    const changes: Change[] = JSON.parse(serialized);
    const writes: string[] = [];
    for (const change of changes) {
      if (!Object.hasOwn(change, "value")) continue;
      const value = JSON.stringify(change.value);
      if (encoder.encode(value).byteLength > maxValueBytes)
        throw new TraceError("기록이 너무 큽니다. 더 작은 단위로 나누어 주세요.", 413);
      writes.push(
        JSON.stringify({
          key: change.key,
          revision: change.restoreRevision ?? change.revision + 1,
          value: change.value,
        }),
      );
    }
    const chunks: string[] = [];
    let chunk: string[] = [],
      size = 2;
    for (const write of writes) {
      const bytes = encoder.encode(write).byteLength;
      if (chunk.length && size + bytes + 1 > maxChunkBytes) {
        chunks.push("[" + chunk.join(",") + "]");
        chunk = [];
        size = 2;
      }
      chunk.push(write);
      size += bytes + (chunk.length > 1 ? 1 : 0);
    }
    if (chunk.length) chunks.push("[" + chunk.join(",") + "]");
    // With the aggregate byte bound, even poorly packed chunks stay well below
    // the Free plan's 50-query limit. Guards take one statement for all 100 keys.
    if (chunks.length > 32) throw new TraceError("변경 내용을 더 작은 단위로 나누어 주세요.", 413);
    const digest = await hash(serialized),
      attempt = crypto.randomUUID();
    const guards = JSON.stringify(changes.map(({ key, revision }) => ({ key, revision })));
    try {
      const statements = [
        this.db
          .prepare(
            `
        INSERT INTO trace_school_requests (id, digest, attempt, created_at, guards) VALUES (?1, ?2, ?3, ?4, ?5)
      `,
          )
          .bind(requestId, digest, attempt, Date.now(), guards),
      ];
      for (const values of chunks)
        statements.push(
          this.db
            .prepare(
              `
        INSERT INTO trace_school_documents (key, revision, value)
        SELECT json_extract(change.value, '$.key'), json_extract(change.value, '$.revision'), change.value -> '$.value'
        FROM json_each(?1) AS change
        WHERE EXISTS (SELECT 1 FROM trace_school_requests WHERE id = ?2 AND attempt = ?3)
        ON CONFLICT(key) DO UPDATE SET revision = excluded.revision, value = excluded.value
      `,
            )
            .bind(values, requestId, attempt),
        );
      // The migration's BEFORE INSERT trigger rejects all stale guards before
      // writes. SQL failures roll back both documents and the durable receipt.
      // Same-id/same-digest replay is ignored before checking old revisions.
      const results = await this.db.batch(statements);
      if (results.length !== statements.length) throw unavailable();
      results.forEach(checkResult);
    } catch (error) {
      throw sqlFailure(error);
    }
  }

  /** Key-ordered pages, including revisioned tombstones. Not a multi-page snapshot. */
  async scan(options: D1ScanOptions = {}): Promise<D1ScanResult> {
    const { prefix = "", cursor = "", limit = 100 } = options;
    if (
      typeof prefix !== "string" ||
      !/^[A-Za-z0-9_/-]{0,512}$/.test(prefix) ||
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > 100
    )
      throw invalid();
    if (cursor !== "") checkKey(cursor);
    try {
      // ASCII-only keys allow an indexed binary range without LIKE's wildcard
      // or case-folding semantics. Callers freeze writes for backup snapshots.
      const result = await this.db
        .prepare(
          `
        SELECT key, revision, value FROM trace_school_documents
        WHERE key >= ?1 AND key < ?2 AND key > ?3 ORDER BY key LIMIT ?4
      `,
        )
        .bind(prefix, prefix + "{", cursor, limit + 1)
        .all<Row>();
      checkResult(result);
      const hasMore = result.results.length > limit,
        rows = result.results.slice(0, limit).map((row) => decoded(row));
      return { rows, nextCursor: hasMore ? rows[rows.length - 1].key : null };
    } catch (error) {
      throw sqlFailure(error);
    }
  }

  putBlob(id: string, bytes: Uint8Array, type: string) {
    return this.blobs.putBlob(id, bytes, type);
  }
  getBlob(id: string) {
    return this.blobs.getBlob(id);
  }
}
