import { hash } from "./crypto";
import { TraceError } from "./model";

export type DriveScope = "records" | "references" | "results" | "backups";
export type DriveConfig = Record<DriveScope | "root", string> & { ownerEmail: string };
export type SourceMetadata = {
  id: string;
  name: string;
  mimeType: string;
  bytes: number;
  version: string;
  modifiedAt: string;
  parentId: string;
};
export type DriveObjectResult = {
  id: string;
  sha256: string;
  bytes: number;
  sourceVersion?: string;
};
type Fetcher = typeof fetch;
type Json = Record<string, unknown>;
type Context = { signal: AbortSignal; checked: Map<string, Json>; requests: number };
type FailureCode =
  | "AUTH_REQUIRED"
  | "PRIVATE_SCOPE_REQUIRED"
  | "NOT_FOUND"
  | "INVALID_FILE"
  | "CONFLICT"
  | "RESPONSE_INVALID"
  | "UNKNOWN_WRITE"
  | "UNAVAILABLE";
export class DriveError extends TraceError {
  code: FailureCode;
  constructor(code: FailureCode) {
    const messages: Record<FailureCode, string> = {
      AUTH_REQUIRED: "Drive 소유자 연결을 확인하세요.",
      PRIVATE_SCOPE_REQUIRED: "TRACE 소유자 전용 폴더의 자료만 사용할 수 있습니다.",
      NOT_FOUND: "자료를 찾을 수 없습니다.",
      INVALID_FILE: "지원하는 파일과 크기를 확인하세요.",
      CONFLICT: "같은 발급번호의 자료가 다르거나 중복되었습니다.",
      RESPONSE_INVALID: "Drive 응답을 확인하지 못했습니다.",
      UNKNOWN_WRITE: "Drive 저장 결과를 확인하지 못했습니다. 같은 요청으로 상태를 확인하세요.",
      UNAVAILABLE: "Drive 연결을 완료하지 못했습니다.",
    };
    super(
      messages[code],
      code === "PRIVATE_SCOPE_REQUIRED"
        ? 403
        : code === "NOT_FOUND"
          ? 404
          : code === "CONFLICT"
            ? 409
            : code === "INVALID_FILE"
              ? 400
              : 503,
    );
    this.code = code;
  }
}
const api = "https://www.googleapis.com/drive/v3/";
const uploadApi = "https://www.googleapis.com/upload/drive/v3/files";
const folderMime = "application/vnd.google-apps.folder";
const maxBytes = 20 * 1024 * 1024;
const fileFields =
  "id,name,mimeType,size,version,modifiedTime,createdTime,parents,trashed,shared,owners(emailAddress),driveId,appProperties";
const idPattern = /^[A-Za-z0-9_-]{3,100}$/;
const logicalPattern = /^[A-Za-z0-9_-]{1,100}$/;
const binaryMimes: Record<string, readonly string[]> = {
  pdf: ["application/pdf"],
  hwp: ["application/x-hwp", "application/haansofthwp", "application/octet-stream"],
  hwpx: [
    "application/vnd.hancom.hwpx",
    "application/haansofthwpx",
    "application/hwp+zip",
    "application/octet-stream",
  ],
  docx: [
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/octet-stream",
  ],
  pptx: [
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    "application/octet-stream",
  ],
  xlsx: [
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "application/octet-stream",
  ],
};
export function isSupportedDriveSource(value: SourceMetadata): boolean {
  const extension = value.name.split(".").pop()?.toLowerCase() ?? "";
  return (
    !!binaryMimes[extension]?.includes(value.mimeType) && value.bytes > 0 && value.bytes <= maxBytes
  );
}
function binaryHeader(value: SourceMetadata, bytes: Uint8Array): boolean {
  const extension = value.name.split(".").pop()?.toLowerCase();
  if (extension === "pdf") return new TextDecoder().decode(bytes.subarray(0, 5)) === "%PDF-";
  const magic =
    extension === "hwp"
      ? [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]
      : [0x50, 0x4b, 0x03, 0x04];
  return magic.every((v, i) => bytes[i] === v);
}
const fail = (code: FailureCode): never => {
  throw new DriveError(code);
};
function object(value: unknown): Json {
  if (!value || typeof value !== "object" || Array.isArray(value)) return fail("RESPONSE_INVALID");
  return value as Json;
}
function text(value: unknown): string {
  if (typeof value !== "string") return fail("RESPONSE_INVALID");
  return value;
}
function id(value: string): string {
  if (!idPattern.test(value)) return fail("PRIVATE_SCOPE_REQUIRED");
  return value;
}
function stopBody(response: Response) {
  void response.body?.cancel().catch(() => {});
}
async function bounded<T>(value: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return fail("UNAVAILABLE");
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(new DriveError("UNAVAILABLE"));
    signal.addEventListener("abort", onAbort, { once: true });
    value.then(resolve, reject).finally(() => signal.removeEventListener("abort", onAbort));
  });
}
async function bytesOf(
  response: Response,
  maximum: number,
  signal: AbortSignal,
): Promise<Uint8Array> {
  if (Number(response.headers.get("Content-Length")) > maximum) {
    stopBody(response);
    return fail("INVALID_FILE");
  }
  if (!response.body) return new Uint8Array();
  const reader = response.body.getReader(),
    chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const chunk = await bounded(reader.read(), signal);
      if (chunk.done) break;
      length += chunk.value.byteLength;
      if (length > maximum) return fail("INVALID_FILE");
      chunks.push(chunk.value);
    }
  } catch (error) {
    void reader.cancel().catch(() => {});
    if (error instanceof DriveError) throw error;
    return fail("UNAVAILABLE");
  }
  const result = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return result;
}
async function jsonOf(response: Response, signal: AbortSignal): Promise<Json> {
  try {
    return object(
      JSON.parse(new TextDecoder().decode(await bytesOf(response, 1024 * 1024, signal))),
    );
  } catch (error) {
    if (error instanceof DriveError) throw error;
    return fail("RESPONSE_INVALID");
  }
}
function source(value: Json): SourceMetadata {
  const parents = value.parents;
  // Native Google documents have no media byte size. List them as unsupported
  // source types; read() rejects exports/shortcuts rather than following them.
  const bytes =
    typeof value.mimeType === "string" && value.mimeType.startsWith("application/vnd.google-apps.")
      ? 0
      : Number(value.size);
  if (!Number.isSafeInteger(bytes) || bytes < 0 || !Array.isArray(parents) || parents.length > 1)
    return fail("RESPONSE_INVALID");
  return {
    id: id(text(value.id)),
    name: text(value.name),
    mimeType: text(value.mimeType),
    bytes,
    version: text(value.version),
    modifiedAt: text(value.modifiedTime),
    parentId: parents.length ? id(text(parents[0])) : "",
  };
}
function same(a: SourceMetadata, b: SourceMetadata) {
  return (
    a.id === b.id &&
    a.name === b.name &&
    a.version === b.version &&
    a.bytes === b.bytes &&
    a.parentId === b.parentId &&
    a.mimeType === b.mimeType &&
    a.modifiedAt === b.modifiedAt
  );
}

/** Credentials remain on the server. Each refresh is bounded; failures never
 * retain provider messages, response bodies, refresh tokens, or access tokens. */
export function createOwnerTokenProvider(
  credentials: { clientId: string; clientSecret: string; refreshToken: string },
  fetcher: Fetcher = fetch,
): () => Promise<string> {
  if (
    !credentials.clientId.endsWith(".apps.googleusercontent.com") ||
    !credentials.clientSecret ||
    !credentials.refreshToken
  )
    fail("AUTH_REQUIRED");
  let cached = "",
    expires = 0,
    pending: Promise<string> | undefined;
  return async () => {
    if (typeof window !== "undefined") return fail("AUTH_REQUIRED");
    if (cached && Date.now() < expires) return cached;
    if (!pending)
      pending = (async () => {
        const signal = AbortSignal.timeout(15000);
        try {
          // Workers does not support redirect: "error". Manual responses are
          // rejected below, so credentials are never forwarded to a redirect.
          const response = await bounded(
            fetcher("https://oauth2.googleapis.com/token", {
              method: "POST",
              redirect: "manual",
              credentials: "omit",
              signal,
              headers: { "Content-Type": "application/x-www-form-urlencoded" },
              body: new URLSearchParams({
                client_id: credentials.clientId,
                client_secret: credentials.clientSecret,
                refresh_token: credentials.refreshToken,
                grant_type: "refresh_token",
              }).toString(),
            }),
            signal,
          );
          if (!response.ok) {
            stopBody(response);
            return fail("AUTH_REQUIRED");
          }
          const result = await jsonOf(response, signal);
          if (
            typeof result.access_token !== "string" ||
            !result.access_token ||
            result.access_token.length > 16384 ||
            /[\r\n]/.test(result.access_token) ||
            result.token_type !== "Bearer" ||
            typeof result.expires_in !== "number" ||
            !Number.isFinite(result.expires_in) ||
            result.expires_in < 60
          )
            return fail("AUTH_REQUIRED");
          cached = result.access_token;
          expires = Date.now() + Math.min(result.expires_in - 30, 3300) * 1000;
          return cached;
        } catch {
          return fail("AUTH_REQUIRED");
        }
      })().finally(() => {
        pending = undefined;
      });
    return pending;
  };
}

export class DirectDriveClient {
  private config: DriveConfig;
  private tokenProvider: () => Promise<string>;
  private fetcher: Fetcher;
  private requestBudget?: { remaining: number; signal: AbortSignal };
  constructor(config: DriveConfig, tokenProvider: () => Promise<string>, fetcher: Fetcher = fetch) {
    if (typeof window !== "undefined" || !/^[^\s@]+@[^\s@]+$/.test(config.ownerEmail))
      fail("AUTH_REQUIRED");
    const folders = [
      config.root,
      config.records,
      config.references,
      config.results,
      config.backups,
    ].map(id);
    if (new Set(folders).size !== folders.length) fail("PRIVATE_SCOPE_REQUIRED");
    this.config = { ...config, ownerEmail: config.ownerEmail.toLowerCase() };
    this.tokenProvider = tokenProvider;
    this.fetcher = fetcher;
  }
  /** A request-local client shares the overall quota and deadline across every
   * method, while the server's cached token provider remains reusable. */
  forRequest(maximum = 40): DirectDriveClient {
    if (!Number.isInteger(maximum) || maximum < 1 || maximum > 40) return fail("INVALID_FILE");
    const client = new DirectDriveClient(this.config, this.tokenProvider, this.fetcher);
    client.requestBudget = { remaining: maximum, signal: AbortSignal.timeout(55000) };
    return client;
  }
  private context(): Context {
    return {
      signal: this.requestBudget?.signal ?? AbortSignal.timeout(55000),
      checked: new Map(),
      requests: 0,
    };
  }
  private async request(
    url: string,
    init: RequestInit,
    context: Context,
    write = false,
  ): Promise<Response> {
    // Only internally built fixed Drive endpoints or a validated upload session
    // can receive the owner token; redirects never forward it elsewhere.
    if (!url.startsWith(api) && !url.startsWith(uploadApi + "?"))
      return fail("PRIVATE_SCOPE_REQUIRED");
    // Leave headroom for one OAuth refresh and D1 authorization/commit work on
    // the Workers free plan. Deep paths or abnormal ACL pagination fail bounded.
    if (context.requests >= 40 || (this.requestBudget && this.requestBudget.remaining <= 0))
      return fail("UNAVAILABLE");
    if (this.requestBudget) this.requestBudget.remaining--;
    context.requests++;
    let sent = false;
    try {
      const token = await bounded(this.tokenProvider(), context.signal);
      if (typeof token !== "string" || !token || token.length > 16384 || /[\r\n]/.test(token))
        return fail("AUTH_REQUIRED");
      sent = true;
      // Native Workers fetch rejects an instance method's `this` receiver.
      const fetcher = this.fetcher;
      const response = await bounded(
        fetcher(url, {
          ...init,
          redirect: "manual",
          credentials: "omit",
          referrerPolicy: "no-referrer",
          signal: context.signal,
          headers: { ...init.headers, Authorization: "Bearer " + token },
        }),
        context.signal,
      );
      if (!response.ok) {
        stopBody(response);
        if (response.status === 401) return fail("AUTH_REQUIRED");
        if (response.status === 403) return fail("PRIVATE_SCOPE_REQUIRED");
        if (response.status === 404) return fail("NOT_FOUND");
        return fail(write ? "UNKNOWN_WRITE" : "UNAVAILABLE");
      }
      return response;
    } catch (error) {
      if (error instanceof DriveError && !(write && sent && error.code === "UNAVAILABLE"))
        throw error;
      return fail(write && sent ? "UNKNOWN_WRITE" : "UNAVAILABLE");
    }
  }
  private async json(
    url: string,
    init: RequestInit,
    context: Context,
    write = false,
  ): Promise<Json> {
    const response = await this.request(url, init, context, write);
    try {
      return await jsonOf(response, context.signal);
    } catch {
      return fail(write ? "UNKNOWN_WRITE" : "RESPONSE_INVALID");
    }
  }
  private async privateFile(fileId: string, context: Context): Promise<Json> {
    id(fileId);
    const cached = context.checked.get(fileId);
    if (cached) return cached;
    const file = await this.json(
      api +
        "files/" +
        fileId +
        "?" +
        new URLSearchParams({ fields: fileFields, supportsAllDrives: "true" }),
      {},
      context,
    );
    const owners = file.owners;
    if (
      file.id !== fileId ||
      file.trashed === true ||
      file.shared !== false ||
      file.driveId ||
      !Array.isArray(owners) ||
      owners.length !== 1 ||
      String(object(owners[0]).emailAddress).toLowerCase() !== this.config.ownerEmail
    )
      return fail("PRIVATE_SCOPE_REQUIRED");
    let pageToken = "",
      ownerCount = 0;
    const seen = new Set<string>();
    do {
      const query = new URLSearchParams({
        pageSize: "100",
        supportsAllDrives: "true",
        includePermissionsForView: "published",
        fields:
          "nextPageToken,permissions(id,type,role,emailAddress,deleted,pendingOwner,view,permissionDetails(inherited,inheritedFrom))",
      });
      if (pageToken) query.set("pageToken", pageToken);
      const result = await this.json(
        api + "files/" + fileId + "/permissions?" + query,
        {},
        context,
      );
      if (!Array.isArray(result.permissions)) return fail("PRIVATE_SCOPE_REQUIRED");
      for (const raw of result.permissions) {
        const permission = object(raw);
        if (
          permission.type !== "user" ||
          permission.role !== "owner" ||
          String(permission.emailAddress).toLowerCase() !== this.config.ownerEmail ||
          permission.deleted ||
          permission.pendingOwner ||
          permission.view
        )
          return fail("PRIVATE_SCOPE_REQUIRED");
        // My Drive can inherit the same owner's grant. The grantee above must
        // still be the sole owner; inheritedFrom denotes an unsupported shared drive.
        if (
          permission.permissionDetails !== undefined &&
          (!Array.isArray(permission.permissionDetails) ||
            permission.permissionDetails.some((raw) => {
              const detail = object(raw);
              return typeof detail.inherited !== "boolean" || detail.inheritedFrom !== undefined;
            }))
        )
          return fail("PRIVATE_SCOPE_REQUIRED");
        ownerCount++;
        if (ownerCount > 1) return fail("PRIVATE_SCOPE_REQUIRED");
      }
      pageToken = result.nextPageToken === undefined ? "" : text(result.nextPageToken);
      if (pageToken && (seen.has(pageToken) || seen.size >= 20))
        return fail("PRIVATE_SCOPE_REQUIRED");
      seen.add(pageToken);
    } while (pageToken);
    if (ownerCount !== 1) return fail("PRIVATE_SCOPE_REQUIRED");
    context.checked.set(fileId, file);
    return file;
  }
  private async within(fileId: string, folderId: string, context: Context): Promise<Json> {
    let current = fileId;
    const seen = new Set<string>();
    let original: Json | undefined;
    for (let depth = 0; depth < 20; depth++) {
      if (seen.has(current)) return fail("PRIVATE_SCOPE_REQUIRED");
      seen.add(current);
      const file = await this.privateFile(current, context);
      original ??= file;
      if (current === folderId) {
        if (file.mimeType !== folderMime) return fail("PRIVATE_SCOPE_REQUIRED");
        return original;
      }
      if (current !== fileId && file.mimeType !== folderMime) return fail("PRIVATE_SCOPE_REQUIRED");
      if (!Array.isArray(file.parents) || file.parents.length !== 1)
        return fail("PRIVATE_SCOPE_REQUIRED");
      current = id(text(file.parents[0]));
    }
    return fail("PRIVATE_SCOPE_REQUIRED");
  }
  private async scoped(fileId: string, scope: DriveScope, context: Context): Promise<Json> {
    const scopeId = this.config[scope];
    if (!scopeId) return fail("PRIVATE_SCOPE_REQUIRED");
    await this.within(scopeId, this.config.root, context);
    return this.within(fileId, scopeId, context);
  }
  async assertOwnerOnly(fileId: string): Promise<SourceMetadata> {
    return source(await this.within(fileId, this.config.root, this.context()));
  }
  async getSourceMetadata(
    fileId: string,
    scope: DriveScope = "references",
  ): Promise<SourceMetadata> {
    return source(await this.scoped(fileId, scope, this.context()));
  }
  async listReferenceFiles(
    options: { parentId?: string; pageToken?: string; pageSize?: number } = {},
  ): Promise<{ files: SourceMetadata[]; nextPageToken?: string }> {
    const context = this.context(),
      parentId = options.parentId ?? this.config.references;
    if (
      options.pageToken !== undefined &&
      (typeof options.pageToken !== "string" || options.pageToken.length > 4000)
    )
      return fail("INVALID_FILE");
    const parent = await this.scoped(parentId, "references", context);
    if (parent.mimeType !== folderMime) return fail("PRIVATE_SCOPE_REQUIRED");
    const pageSize = options.pageSize ?? 10;
    if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 10) return fail("INVALID_FILE");
    const query = new URLSearchParams({
      q: "'" + id(parentId) + "' in parents and trashed = false",
      spaces: "drive",
      pageSize: String(pageSize),
      fields: "nextPageToken,files(id)",
      orderBy: "name_natural",
    });
    if (options.pageToken) query.set("pageToken", options.pageToken);
    const page = await this.json(api + "files?" + query, {}, context);
    if (!Array.isArray(page.files) || page.files.length > pageSize) return fail("RESPONSE_INVALID");
    const files: SourceMetadata[] = [];
    for (const raw of page.files) {
      const file = source(await this.scoped(id(text(object(raw).id)), "references", context));
      if (file.parentId !== parentId) return fail("PRIVATE_SCOPE_REQUIRED");
      files.push(file);
    }
    const nextPageToken = page.nextPageToken === undefined ? undefined : text(page.nextPageToken);
    if (nextPageToken && (nextPageToken === options.pageToken || nextPageToken.length > 4000))
      return fail("RESPONSE_INVALID");
    return { files, ...(nextPageToken ? { nextPageToken } : {}) };
  }
  private async read(
    fileId: string,
    scope: DriveScope,
    expectedHash: string | undefined,
    context: Context,
    verifyAfter = true,
  ): Promise<{ bytes: Uint8Array; sha256: string; metadata: SourceMetadata }> {
    const metadata = source(await this.scoped(fileId, scope, context));
    if (
      metadata.mimeType === folderMime ||
      metadata.mimeType.startsWith("application/vnd.google-apps.") ||
      metadata.bytes > maxBytes
    )
      return fail("INVALID_FILE");
    const bytes = await bytesOf(
      await this.request(api + "files/" + id(fileId) + "?alt=media", {}, context),
      maxBytes,
      context.signal,
    );
    const sha256 = await hash(bytes);
    if (
      bytes.byteLength !== metadata.bytes ||
      (expectedHash !== undefined && sha256 !== expectedHash)
    )
      return fail("CONFLICT");
    if (verifyAfter) {
      context.checked.clear();
      if (!same(metadata, source(await this.scoped(fileId, scope, context))))
        return fail("CONFLICT");
    }
    return { bytes, sha256, metadata };
  }
  async readFile(fileId: string, options: { scope?: DriveScope; sha256?: string } = {}) {
    return this.read(fileId, options.scope ?? "references", options.sha256, this.context());
  }
  private async find(logicalId: string, scope: DriveScope, context: Context): Promise<Json | null> {
    if (!logicalPattern.test(logicalId)) return fail("INVALID_FILE");
    await this.scoped(this.config[scope], scope, context);
    const q =
      "trashed = false and appProperties has { key='traceRoot' and value='" +
      this.config.root +
      "' } and appProperties has { key='traceScope' and value='" +
      scope +
      "' } and appProperties has { key='traceLogicalId' and value='" +
      logicalId +
      "' }";
    const result = await this.json(
      api +
        "files?" +
        new URLSearchParams({
          q,
          spaces: "drive",
          pageSize: "10",
          fields: "nextPageToken,files(id)",
        }),
      {},
      context,
    );
    if (!Array.isArray(result.files)) return fail("RESPONSE_INVALID");
    if (result.files.length > 10 || result.nextPageToken) return fail("CONFLICT");
    if (!result.files.length) return null;
    const files: Json[] = [];
    for (const raw of result.files) {
      const file = await this.scoped(id(text(object(raw).id)), scope, context),
        properties = object(file.appProperties);
      if (
        properties.traceRoot !== this.config.root ||
        properties.traceScope !== scope ||
        properties.traceLogicalId !== logicalId ||
        typeof properties.traceSha256 !== "string" ||
        !/^[A-Za-z0-9_-]{43}$/.test(properties.traceSha256)
      )
        return fail("CONFLICT");
      files.push(file);
    }
    // Drive has no unique constraint on appProperties. Concurrent creations of
    // identical immutable bytes may converge, but every duplicate is verified.
    // D1 callers should pin the returned physical ID; differing copies fail shut.
    if (files.length > 1) {
      const first = source(files[0]),
        properties = object(files[0].appProperties);
      for (const file of files) {
        const metadata = source(file),
          tags = object(file.appProperties);
        if (
          metadata.bytes !== first.bytes ||
          metadata.mimeType !== first.mimeType ||
          tags.traceSha256 !== properties.traceSha256 ||
          tags.traceSourceId !== properties.traceSourceId ||
          tags.traceSourceVersion !== properties.traceSourceVersion
        )
          return fail("CONFLICT");
        await this.read(metadata.id, scope, text(tags.traceSha256), context);
      }
    }
    files.sort(
      (a, b) =>
        String(a.createdTime ?? "").localeCompare(String(b.createdTime ?? "")) ||
        text(a.id).localeCompare(text(b.id)),
    );
    return files[0];
  }
  async findByLogicalId(
    logicalId: string,
    scope: DriveScope = "records",
  ): Promise<SourceMetadata | null> {
    const file = await this.find(logicalId, scope, this.context());
    return file ? source(file) : null;
  }
  async readByLogicalId(logicalId: string, scope: DriveScope = "records") {
    const context = this.context(),
      file = await this.find(logicalId, scope, context);
    if (!file) return fail("NOT_FOUND");
    return this.read(text(file.id), scope, text(object(file.appProperties).traceSha256), context);
  }
  private tags(
    logicalId: string,
    scope: DriveScope,
    sha256: string,
    extra: Record<string, string> = {},
  ) {
    return {
      traceRoot: this.config.root,
      traceScope: scope,
      traceLogicalId: logicalId,
      traceSha256: sha256,
      ...extra,
    };
  }
  private async existing(
    file: Json,
    logicalId: string,
    scope: DriveScope,
    sha256: string,
    length: number,
    context: Context,
    sourceVersion?: string,
  ): Promise<DriveObjectResult> {
    const properties = object(file.appProperties),
      metadata = source(file);
    if (
      properties.traceRoot !== this.config.root ||
      properties.traceScope !== scope ||
      properties.traceSha256 !== sha256 ||
      properties.traceLogicalId !== logicalId ||
      metadata.bytes !== length ||
      (sourceVersion !== undefined && properties.traceSourceVersion !== sourceVersion)
    )
      return fail("CONFLICT");
    const read = await this.read(metadata.id, scope, sha256, context);
    return {
      id: metadata.id,
      sha256: read.sha256,
      bytes: read.bytes.length,
      ...(sourceVersion ? { sourceVersion } : {}),
    };
  }
  async uploadImmutable(
    logicalId: string,
    bytes: Uint8Array,
    mimeType: string,
    scope: DriveScope = "records",
  ): Promise<DriveObjectResult> {
    if (
      !logicalPattern.test(logicalId) ||
      !(bytes instanceof Uint8Array) ||
      !bytes.length ||
      bytes.length > maxBytes ||
      !["application/pdf", "application/json", "application/octet-stream"].includes(mimeType) ||
      !["records", "results", "backups"].includes(scope)
    )
      return fail("INVALID_FILE");
    if (
      mimeType === "application/pdf" &&
      new TextDecoder().decode(bytes.subarray(0, 5)) !== "%PDF-"
    )
      return fail("INVALID_FILE");
    const context = this.context(),
      sha256 = await hash(bytes),
      found = await this.find(logicalId, scope, context);
    if (found) {
      if (found.mimeType !== mimeType) return fail("CONFLICT");
      return this.existing(found, logicalId, scope, sha256, bytes.length, context);
    }
    const metadata = {
      name: logicalId + (mimeType === "application/pdf" ? ".pdf" : ".bin"),
      mimeType,
      parents: [this.config[scope]],
      appProperties: this.tags(logicalId, scope, sha256),
    };
    const initiation = await this.request(
      uploadApi + "?uploadType=resumable&fields=id",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Upload-Content-Type": mimeType,
          "X-Upload-Content-Length": String(bytes.length),
        },
        body: JSON.stringify(metadata),
      },
      context,
      true,
    );
    const location = initiation.headers.get("Location");
    stopBody(initiation);
    if (
      !location ||
      !/^https:\/\/www\.googleapis\.com\/upload\/drive\/v3\/files\?[^\s#\\]+$/.test(location)
    )
      return fail("UNKNOWN_WRITE");
    const session = new URL(location);
    if (
      session.searchParams.get("uploadType") !== "resumable" ||
      !session.searchParams.get("upload_id")
    )
      return fail("UNKNOWN_WRITE");
    const uploaded = await this.json(
      location,
      {
        method: "PUT",
        headers: { "Content-Type": mimeType, "Content-Length": String(bytes.length) },
        body: bytes as BodyInit,
      },
      context,
      true,
    );
    let uploadedId: string;
    try {
      uploadedId = id(text(uploaded.id));
    } catch {
      return fail("UNKNOWN_WRITE");
    }
    context.checked.clear();
    const verified = await this.find(logicalId, scope, context);
    if (!verified) return fail("UNKNOWN_WRITE");
    if (verified.mimeType !== mimeType) return fail("CONFLICT");
    // A concurrent identical upload may be the canonical object. The newly
    // returned object still has to pass scope, tags and byte verification.
    if (verified.id !== uploadedId)
      await this.existing(
        await this.scoped(uploadedId, scope, context),
        logicalId,
        scope,
        sha256,
        bytes.length,
        context,
      );
    return this.existing(verified, logicalId, scope, sha256, bytes.length, context);
  }
  uploadPDF(logicalId: string, bytes: Uint8Array) {
    return this.uploadImmutable(logicalId, bytes, "application/pdf", "records");
  }
  async copyVerified(
    sourceId: string,
    logicalId: string,
    targetScope: "results" | "backups" = "results",
    expectedSource?: SourceMetadata,
  ): Promise<DriveObjectResult & { sourceVersion: string }> {
    if (!logicalPattern.test(logicalId) || !["results", "backups"].includes(targetScope))
      return fail("INVALID_FILE");
    // A snapshot's source is rechecked after the copied bytes are verified,
    // covering the whole operation without redundant intermediate ACL reads.
    const context = this.context(),
      original = await this.read(sourceId, "references", undefined, context, false);
    if (expectedSource && !same(original.metadata, expectedSource)) return fail("CONFLICT");
    if (
      !isSupportedDriveSource(original.metadata) ||
      !binaryHeader(original.metadata, original.bytes)
    )
      return fail("INVALID_FILE");
    const found = await this.find(logicalId, targetScope, context),
      version = original.metadata.version;
    if (found) {
      if (
        found.mimeType !== original.metadata.mimeType ||
        object(found.appProperties).traceSourceId !== sourceId
      )
        return fail("CONFLICT");
      const result = await this.existing(
        found,
        logicalId,
        targetScope,
        original.sha256,
        original.bytes.length,
        context,
        version,
      );
      if (!same(original.metadata, source(await this.scoped(sourceId, "references", context))))
        return fail("CONFLICT");
      return { ...result, sourceVersion: version };
    }
    const copied = await this.json(
      api + "files/" + id(sourceId) + "/copy?fields=id",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: logicalId + "." + original.metadata.name.split(".").pop()?.toLowerCase(),
          parents: [this.config[targetScope]],
          appProperties: this.tags(logicalId, targetScope, original.sha256, {
            traceSourceId: sourceId,
            traceSourceVersion: version,
          }),
        }),
      },
      context,
      true,
    );
    let copiedId: string;
    try {
      copiedId = id(text(copied.id));
    } catch {
      return fail("UNKNOWN_WRITE");
    }
    context.checked.clear();
    const verified = await this.find(logicalId, targetScope, context);
    if (!verified) return fail("UNKNOWN_WRITE");
    if (
      verified.mimeType !== original.metadata.mimeType ||
      object(verified.appProperties).traceSourceId !== sourceId
    )
      return fail("CONFLICT");
    if (verified.id !== copiedId)
      await this.existing(
        await this.scoped(copiedId, targetScope, context),
        logicalId,
        targetScope,
        original.sha256,
        original.bytes.length,
        context,
        version,
      );
    const result = await this.existing(
      verified,
      logicalId,
      targetScope,
      original.sha256,
      original.bytes.length,
      context,
      version,
    );
    if (!same(original.metadata, source(await this.scoped(sourceId, "references", context))))
      return fail("CONFLICT");
    return { ...result, sourceVersion: version };
  }
}

/** Blob-only adapter. Structured rows and authorization remain with the caller's
 * D1 Store; this class never reads student identities or changes permissions. */
export class SchoolBlobStore {
  private drive: DirectDriveClient;
  constructor(drive: DirectDriveClient) {
    this.drive = drive;
  }
  async putBlob(logicalId: string, bytes: Uint8Array, mimeType: string) {
    const result = await this.drive.uploadImmutable(logicalId, bytes, mimeType, "records");
    return { id: logicalId, sha256: result.sha256 };
  }
  async getBlob(logicalId: string): Promise<Uint8Array> {
    return (await this.drive.readByLogicalId(logicalId, "records")).bytes;
  }
}
