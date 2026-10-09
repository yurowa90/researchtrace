import { traceConfig } from "./config";
import {
  Conflict,
  TraceError,
  type Account,
  type Commit,
  type Store,
  type Versioned,
  type StudentFileCopy,
  type StudentFileFinalize,
} from "./model";
import { hash } from "./crypto";
import { Buffer } from "node:buffer";
import {
  fetchGoogleResponse,
  GoogleResponseError,
  type GoogleResponsePhase,
  type GoogleResponseReason,
} from "./google-response";
class TemporaryStorageError extends TraceError {}
class OversizeStorageError extends TraceError {}
type FailureCategory = "transport" | "http" | "bridge" | "format" | "oversize";
const loggedOperations = new Set([
  "trace.get",
  "trace.getMany",
  "trace.commit",
  "trace.putBlob",
  "trace.getBlob",
  "trace.library",
  "trace.studentFiles",
  "trace.backup",
  "trace.restoreAuth",
  "trace.export",
  "trace.recovery",
]);
// Only fixed bridge codes and URL categories may reach logs. Provider bodies,
// deployment IDs, query parameters, and unknown codes can contain private data.
const loggedBridgeCodes = new Set([
  "SIGNED_POST_REQUIRED",
  "NOT_CONFIGURED",
  "INVALID_REQUEST",
  "INVALID_SIGNATURE",
  "EXPIRED_REQUEST",
  "REPLAY",
  "CONFLICT",
  "INVALID_STATE",
  "MISSING_FILE",
  "HASH_MISMATCH",
  "UNKNOWN_OPERATION",
  "SHEET_EDITED",
  "STORAGE_LIMIT",
  "WRONG_SCHOOL",
  "PRIVATE_STORAGE_REQUIRED",
  "DRIVE_ACCESS_CHECK_FAILED",
  "FORBIDDEN",
  "GOOGLE_ERROR",
]);
const loggedTransportReasons = new Set<GoogleResponseReason>([
  "endpoint",
  "status",
  "location",
  "loop",
  "hop_limit",
  "network",
  "aborted",
]);
function reportFailure(
  operation: string,
  category: FailureCategory,
  status: number,
  attempts: number,
  started: number,
  response: Response | undefined,
  code: unknown,
  phase: GoogleResponsePhase,
  redirectHops: number,
  transportReason: GoogleResponseReason | null,
  transportElapsedMs: number | null,
) {
  let finalHost: "script" | "content" | "other" | "unknown" = "unknown",
    finalPath: "exec" | "echo" | "other" | "unknown" = "unknown";
  if (response?.url)
    try {
      const url = new URL(response.url);
      finalHost =
        url.hostname === "script.google.com"
          ? "script"
          : url.hostname === "script.googleusercontent.com"
            ? "content"
            : "other";
      finalPath = /^\/macros\/s\/[^/]+\/exec$/.test(url.pathname)
        ? "exec"
        : url.pathname === "/macros/echo"
          ? "echo"
          : "other";
    } catch {
      /* Malformed or absent response URLs have no diagnostic detail. */
    }
  const bridgeCode =
    typeof code === "string" ? (loggedBridgeCodes.has(code) ? code : "other") : null;
  console.warn(
    JSON.stringify({
      event: "trace_storage_failure",
      operation: loggedOperations.has(operation) ? operation : "unknown",
      category,
      status,
      attempts,
      elapsedMs: Math.max(0, Date.now() - started),
      bridgeCode,
      finalHost,
      finalPath,
      redirected: redirectHops > 0 || response?.redirected === true,
      phase,
      redirectHops,
      transportReason,
      transportElapsedMs,
    }),
  );
}
const requestFailed = () => new TraceError("Google 저장소 요청을 완료하지 못했습니다.", 503);
const transientStatus = (status: number) => [429, 502, 503, 504].includes(status);
function commitSnapshot(data: unknown): string | null {
  try {
    const serialized = JSON.stringify(data),
      request = JSON.parse(serialized);
    if (
      !request ||
      typeof request.id !== "string" ||
      !/^[a-zA-Z0-9_-]{8,180}$/.test(request.id) ||
      !Array.isArray(request.changes) ||
      !request.changes.length ||
      request.changes.length > 100
    )
      return null;
    const seen = new Set<string>();
    for (const change of request.changes) {
      if (
        !change ||
        typeof change !== "object" ||
        Array.isArray(change) ||
        typeof change.key !== "string" ||
        !change.key.length ||
        change.key.length > 200 ||
        !/^[a-zA-Z0-9_/-]+$/.test(change.key) ||
        seen.has(change.key) ||
        !Number.isSafeInteger(change.revision) ||
        change.revision < 0
      )
        return null;
      seen.add(change.key);
      if (Object.hasOwn(change, "value") && change.revision === Number.MAX_SAFE_INTEGER)
        return null;
      if (
        Object.hasOwn(change, "restoreRevision") &&
        (change.revision !== 0 ||
          !Object.hasOwn(change, "value") ||
          !Number.isSafeInteger(change.restoreRevision) ||
          change.restoreRevision < 1 ||
          change.restoreRevision >= Number.MAX_SAFE_INTEGER)
      )
        return null;
    }
    return serialized;
  } catch {
    return null;
  }
}
export class GoogleStore implements Store {
  async rpc<T>(operation: string, data: unknown): Promise<T> {
    const c = traceConfig();
    const started = Date.now(),
      deadline = started + 55000,
      signal = AbortSignal.timeout(55000);
    const retryableRead = operation === "trace.get" || operation === "trace.getMany";
    // traceCommit stores the exact changes digest and result atomically under
    // its request ID. Freeze that payload before awaiting anything: a lost
    // ContentService result can then be recovered without creating a new write.
    const snapshot = operation === "trace.commit" ? commitSnapshot(data) : null;
    const requestData = snapshot === null ? data : JSON.parse(snapshot);
    const retryableResult = (phase: GoogleResponsePhase) =>
      retryableRead || (snapshot !== null && phase === "content");
    // Google can return an unstructured HTTP 404 for a still-valid web app.
    // A commit may recover only after reaching the known result endpoint;
    // initial write failures and explicit bridge rejections remain failures.
    const retryableHttpStatus = (status: number, phase: GoogleResponsePhase) =>
      transientStatus(status) || (retryableResult(phase) && status === 404);
    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(c.bridgeSecret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    let attempts = 0;
    for (let attempt = 0; ; attempt++) {
      let category: FailureCategory = "format",
        status = 0;
      let response: Response | undefined,
        bridgeCode: unknown = null;
      let phase: GoogleResponsePhase = "initial",
        redirectHops = 0;
      let transportReason: GoogleResponseReason | null = null,
        transportElapsedMs: number | null = null;
      try {
        // Fresh signing does not alter a commit's immutable ID or changes.
        // Both attempts share one total timeout, including response bodies.
        const payload = JSON.stringify({
          version: 2,
          storageId: c.storageId,
          operation,
          data: requestData,
          timestamp: Date.now(),
          nonce: crypto.randomUUID(),
        });
        if (payload.length > 30 * 1024 * 1024)
          throw new OversizeStorageError("요청을 더 작은 단위로 나누어 주세요.");
        const sig = new Uint8Array(
          await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload)),
        );
        const signature = btoa(String.fromCharCode(...sig));
        const envelope = JSON.stringify({ payload, signature });
        if (envelope.length > 32 * 1024 * 1024)
          throw new OversizeStorageError("요청을 더 작은 단위로 나누어 주세요.", 413);
        let text: string;
        const transportStarted = Date.now();
        try {
          category = "transport";
          attempts++;
          const result = await fetchGoogleResponse(c.endpoint, envelope, signal);
          response = result.response;
          phase = result.phase;
          redirectHops = result.redirectHops;
          status = response.status;
          text = await limitedText(response, 32 * 1024 * 1024);
        } catch (error) {
          if (error instanceof TraceError) throw error;
          if (error instanceof GoogleResponseError) {
            transportReason = loggedTransportReasons.has(error.reason) ? error.reason : null;
            transportElapsedMs =
              Number.isInteger(error.elapsedMs) && error.elapsedMs >= 0 ? error.elapsedMs : null;
            phase = error.phase;
            redirectHops = error.redirectHops;
            status = error.status;
            if (error.kind === "redirect") {
              category = "format";
              throw requestFailed();
            }
          } else {
            transportReason = signal.aborted ? "aborted" : "network";
            transportElapsedMs = Math.max(0, Math.round(Date.now() - transportStarted));
          }
          if (response && !response.ok && !retryableHttpStatus(response.status, phase)) {
            category = "http";
            throw requestFailed();
          }
          throw new TemporaryStorageError(
            "저장 결과를 확인하지 못했습니다. 같은 요청으로 다시 확인하세요.",
            503,
          );
        }
        let result: { ok?: boolean; code?: string; data: T } | null = null;
        try {
          result = JSON.parse(text);
        } catch {
          /* Provider response bodies are never surfaced. */
        }
        if (!response.ok || !result?.ok) {
          bridgeCode = result?.code;
          category =
            typeof result?.code === "string"
              ? "bridge"
              : !response.ok
                ? "http"
                : result?.ok === false
                  ? "bridge"
                  : "format";
          if (result?.code === "CONFLICT") throw new Conflict();
          if (result?.code === "MISSING_FILE")
            throw new TraceError("자료를 찾을 수 없습니다.", 404);
          if (result?.code === "FORBIDDEN") throw new TraceError("접근할 권한이 없습니다.", 403);
          // Explicit bridge errors include signature, school and state checks.
          // A transient HTTP status must never turn those into automatic retries.
          if (typeof result?.code === "string" || (snapshot !== null && result?.ok === false))
            throw requestFailed();
          const html =
            /text\/html/i.test(response.headers.get("content-type") || "") ||
            /^\s*(?:<!doctype\s+html\b|<html\b)/i.test(text);
          if (retryableHttpStatus(response.status, phase) || (response.ok && html))
            throw new TemporaryStorageError("Google 저장소 연결을 확인하세요.", 503);
          if (!result) throw new TraceError("Google 저장소 연결을 확인하세요.", 503);
          throw requestFailed();
        }
        if (
          operation === "trace.commit" &&
          (result.data as { committed?: unknown } | null)?.committed !== true
        ) {
          category = "format";
          throw requestFailed();
        }
        return result.data;
      } catch (error) {
        if (
          retryableResult(phase) &&
          attempt === 0 &&
          error instanceof TemporaryStorageError &&
          !signal.aborted &&
          Date.now() + 200 < deadline
        ) {
          await new Promise((resolve) => setTimeout(resolve, 200));
          if (!signal.aborted && Date.now() < deadline) continue;
        }
        reportFailure(
          operation,
          error instanceof OversizeStorageError ? "oversize" : category,
          status,
          attempts,
          started,
          response,
          bridgeCode,
          phase,
          redirectHops,
          transportReason,
          transportElapsedMs,
        );
        throw error;
      }
    }
  }
  get<T>(key: string) {
    return this.rpc<Versioned<T>>("trace.get", { key });
  }
  getMany(keys: string[]) {
    return this.rpc<Versioned[]>("trace.getMany", { keys });
  }
  async commit(request: Commit) {
    await this.rpc("trace.commit", request);
  }
  async putBlob(id: string, bytes: Uint8Array, type: string) {
    if (bytes.length > 20 * 1024 * 1024) throw new TraceError("파일은 20MB 이하로 나누어 주세요.");
    const sha256 = await hash(bytes);
    const result = await this.rpc<{ id: string; sha256: string }>("trace.putBlob", {
      id,
      base64: Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("base64"),
      type,
      sha256,
    });
    if (result.sha256 !== sha256 || result.id !== id)
      throw new TraceError("파일 검증에 실패했습니다.", 503);
    return result;
  }
  async getBlob(id: string) {
    const result = await this.rpc<{ base64: string; sha256: string }>("trace.getBlob", { id });
    const bytes = Buffer.from(result.base64, "base64");
    if ((await hash(bytes)) !== result.sha256)
      throw new TraceError("파일 검증에 실패했습니다.", 503);
    return bytes;
  }
  studentFiles<T>(actor: Account, input: Record<string, unknown>): Promise<T> {
    return this.rpc<T>("trace.studentFiles", {
      ...input,
      actorId: actor.id,
      version: actor.credentialVersion,
    });
  }
  async copySource(actor: Account, input: { sourceId: string; fingerprint: string }) {
    const result = await this.studentFiles<StudentFileCopy>(actor, { ...input, action: "copy" });
    if (
      !result ||
      result.id !== (await hash("student-copy/" + input.sourceId + "/" + input.fingerprint)) ||
      typeof result.sha256 !== "string" ||
      !/^[A-Za-z0-9_-]{43}$/.test(result.sha256) ||
      !Number.isSafeInteger(result.bytes) ||
      result.bytes < 5 ||
      result.bytes > 20 * 1024 * 1024
    )
      throw new TraceError("파일 검증에 실패했습니다.", 503);
    return result;
  }
  finalizeStudentFile<T>(actor: Account, input: StudentFileFinalize): Promise<T> {
    return this.studentFiles<T>(actor, { ...input, action: "finalize" });
  }
}
export async function limitedText(response: Response, max: number) {
  if (!response.body) return "";
  const reader = response.body.getReader(),
    decoder = new TextDecoder();
  let size = 0,
    result = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      throw new OversizeStorageError("응답이 너무 큽니다.", 503);
    }
    result += decoder.decode(value, { stream: true });
  }
  return result + decoder.decode();
}
