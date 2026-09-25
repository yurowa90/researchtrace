import { z } from "zod";
import { hash } from "./crypto";
import { isSupportedDriveSource } from "./drive";
import { libraryId, publicationSchema, type Material, type MaterialSource } from "./library";
import {
  Conflict,
  TraceError,
  type Account,
  type Change,
  type Directory,
  type Store,
  type Versioned,
} from "./model";

export interface D1LibraryStore extends Store {
  scan(options?: {
    prefix?: string;
    cursor?: string;
    limit?: number;
  }): Promise<{ rows: Versioned[]; nextCursor: string | null }>;
}
type DriveMetadata = Omit<MaterialSource, "parentId"> & { parentId: string | null };
export interface D1LibraryDrive {
  listReferenceFiles(input?: {
    parentId?: string;
    pageToken?: string;
    pageSize?: number;
  }): Promise<{ files: DriveMetadata[]; nextPageToken?: string }>;
  getSourceMetadata(id: string, scope?: "references" | "results"): Promise<DriveMetadata>;
  readFile(
    id: string,
    input?: { scope?: "results"; sha256?: string },
  ): Promise<{ bytes: Uint8Array; sha256: string; metadata: DriveMetadata }>;
  copyVerified(
    sourceId: string,
    logicalId: string,
    targetScope?: "results",
    expectedSource?: MaterialSource,
  ): Promise<{ id: string; sha256: string; bytes: number; sourceVersion?: string }>;
}
export type D1LibraryPage = {
  items: Material[];
  nextCursor: string | null;
  scan: { id: string; status: string; completedAt?: string } | null;
};
export type D1LibraryFile = Material & { bytes: Uint8Array; sha256: string };
type Item = {
  id: string;
  latest: number;
  published: boolean;
  audience: "school" | "teachers";
  source?: MaterialSource;
  present?: boolean;
  fingerprint?: string;
  scanId?: string;
  publicationRevision?: number;
};
type File = {
  id: string;
  blobId: string;
  name: string;
  bytes: number;
  sha256: string;
  contentType: string;
  createdAt: string;
};
type Edition = {
  id: string;
  number: number;
  previous: number;
  publishedAt: string;
  publishedBy: string;
  sourceFingerprint: string;
  file: File;
  title: string;
  university: string;
  category: string;
  admissionYear: number;
  sourceUrl: string;
  checkedAt: string;
  notes: string;
  audience: "school" | "teachers";
};
type Blob = { driveId: string; scope: "results"; sha256: string; size: number };
type ScanJob = {
  id: string;
  status: "running" | "complete" | "cancelled";
  stage: "scan" | "mark";
  queue: { parentId?: string; pageToken?: string }[];
  seenFolders: string[];
  done: number;
  markCursor?: string;
};
type ScanState = { scanId: string; status: ScanJob["status"]; completedAt?: string };
type ScanPublic = Pick<ScanJob, "id" | "status" | "stage" | "done">;
type Auth = { account: Account; role: Account["role"]; directory: Directory; guards: Versioned[] };
type PublicationResult = { saved: true; number?: number };
type Receipt = { digest: string; publicationRevision: number; result: PublicationResult };
type LibraryResult = D1LibraryPage | D1LibraryFile | Material | ScanPublic | PublicationResult;

const identity = z.object({
  actorId: z.string().regex(/^[A-Za-z0-9_-]{8,80}$/),
  version: z.number().int().positive(),
  perspective: z.string().max(170).default(""),
});
const listSchema = identity
  .extend({
    action: z.literal("list"),
    cursor: z
      .union([z.literal(2), z.literal("2"), z.string().regex(/^library\/[A-Za-z0-9_-]{8,150}$/)])
      .optional(),
    query: z.string().max(200).default(""),
    year: z.number().int().min(0).max(2100).default(0),
    category: z.string().max(50).default(""),
    state: z.enum(["", "pending"]).default(""),
  })
  .strict();
const versionSchema = identity
  .extend({
    action: z.enum(["detail", "file"]),
    id: libraryId,
    number: z.number().int().positive(),
  })
  .strict();
const scanSchema = identity
  .extend({
    action: z.enum(["scan-start", "scan-step", "scan-status", "scan-cancel"]),
    id: z.string().uuid(),
  })
  .strict();
const publishSchema = publicationSchema.extend(identity.shape).strict();
const withdrawSchema = identity
  .extend({
    action: z.literal("withdraw"),
    id: libraryId,
    requestId: z.string().uuid(),
    revision: z.number().int().positive(),
  })
  .strict();
const inputSchema = z.union([listSchema, versionSchema, scanSchema, publishSchema, withdrawSchema]);
const missing = () => new TraceError("자료를 찾을 수 없습니다.", 404);
const forbidden = () => new TraceError("접근할 권한이 없습니다.", 403);
const supported = isSupportedDriveSource;
const allowed = (role: Account["role"], item: Item | null, edition: Edition | null) =>
  !!item &&
  !!edition &&
  (role === "admin" ||
    (item.published &&
      (role !== "student" || (item.audience === "school" && edition.audience === "school"))));
const publicScan = (job: ScanJob): ScanPublic => ({
  id: job.id,
  status: job.status,
  stage: job.stage,
  done: job.done,
});
function sourceOf(metadata: DriveMetadata): MaterialSource {
  if (
    !metadata.parentId ||
    !libraryId.safeParse(metadata.id).success ||
    !Number.isSafeInteger(metadata.bytes) ||
    metadata.bytes < 0
  )
    throw new TraceError("Drive 자료 정보를 확인하지 못했습니다.", 503);
  return {
    id: metadata.id,
    name: metadata.name,
    mimeType: metadata.mimeType,
    bytes: metadata.bytes,
    version: metadata.version,
    modifiedAt: metadata.modifiedAt,
    parentId: metadata.parentId,
  };
}
function summary(row: Versioned<Item>, edition: Edition | null, admin: boolean): Material {
  const item = row.value!;
  const result: Material = {
    id: item.id,
    revision: row.revision,
    number: edition?.number || 0,
    published: item.published,
    audience: item.audience,
    title: edition?.title || item.source?.name || "",
    university: edition?.university || "",
    category: edition?.category || "",
    admissionYear: edition?.admissionYear || null,
    sourceUrl: edition?.sourceUrl || "",
    checkedAt: edition?.checkedAt || "",
    notes: edition?.notes || "",
    publishedAt: edition?.publishedAt || "",
  };
  if (edition?.file) result.file = { name: edition.file.name, bytes: edition.file.bytes };
  if (admin)
    Object.assign(result, {
      source: item.source,
      present: item.present,
      supported: item.source ? supported(item.source) : true,
      fingerprint: item.fingerprint,
      changed: !!edition && item.fingerprint !== edition.sourceFingerprint,
    });
  return result;
}

/** D1 metadata and private Drive binaries only. This class has no Apps Script fallback. */
export class D1Library {
  private store: D1LibraryStore;
  private drive: D1LibraryDrive;
  constructor(store: D1LibraryStore, drive: D1LibraryDrive) {
    this.store = store;
    this.drive = drive;
  }
  async rpc(input: unknown): Promise<LibraryResult> {
    const value = inputSchema.parse(input),
      read = ["list", "detail", "file"].includes(value.action),
      auth = await this.authorize(value, !read);
    if (!read && value.action !== "scan-status" && auth.directory.maintenance) throw new Conflict();
    if (value.action === "list") return this.list(value, auth);
    if (value.action === "detail" || value.action === "file") return this.version(value, auth);
    if (value.action === "publish" || value.action === "withdraw") return this.publish(value, auth);
    return this.scan(value as z.infer<typeof scanSchema>, auth);
  }
  private async authorize(
    input: { actorId: string; version: number; perspective: string },
    admin: boolean,
  ): Promise<Auth> {
    const [account, directory] = (await this.store.getMany([
      "account/" + input.actorId,
      "directory",
    ])) as [Versioned<Account>, Versioned<Directory>];
    const a = account.value,
      d = directory.value;
    if (
      !a?.active ||
      a.id !== input.actorId ||
      a.credentialVersion !== input.version ||
      !d ||
      (admin && a.role !== "admin")
    )
      throw forbidden();
    if (
      a.role === "student" &&
      !d.students.some((s) => s.id === a.studentId && s.accountId === a.id && s.status === "active")
    )
      throw forbidden();
    let role = a.role;
    const guards: Versioned[] = [account, directory];
    if (input.perspective) {
      if (a.role !== "admin" || admin) throw forbidden();
      if (input.perspective === "student") role = "student";
      else {
        if (!input.perspective.startsWith("teacher:")) throw forbidden();
        const teacher = await this.store.get<Account>("account/" + input.perspective.slice(8));
        if (!teacher.value?.active || teacher.value.role !== "teacher") throw forbidden();
        guards.push(teacher);
        role = "teacher";
      }
    }
    return { account: a, role, directory: d, guards };
  }
  private async fresh(auth: Auth, extra: Versioned[] = []) {
    const expected = [...auth.guards, ...extra],
      current = await this.store.getMany(expected.map((r) => r.key));
    if (
      current.some((row, i) => row.key !== expected[i].key || row.revision !== expected[i].revision)
    )
      throw new Conflict();
  }
  private async commit(auth: Auth, id: string, changes: Change[]) {
    await this.store.commit({
      id,
      changes: [
        ...auth.guards.map((row) => ({ key: row.key, revision: row.revision })),
        ...changes,
      ],
    });
  }
  private async list(input: z.infer<typeof listSchema>, auth: Auth): Promise<D1LibraryPage> {
    const admin = auth.role === "admin",
      items: Material[] = [],
      query = input.query.toLowerCase();
    let cursor =
        typeof input.cursor === "string" && input.cursor !== "2" ? input.cursor : undefined,
      nextCursor: string | null = null,
      examined = 0;
    const used: Versioned[] = [];
    outer: while (examined < 500 && items.length < 25) {
      const page = await this.store.scan({
        prefix: "library/",
        cursor,
        limit: Math.min(50, 500 - examined),
      });
      if (!page.rows.length) {
        nextCursor = null;
        break;
      }
      const editionKeys = page.rows.flatMap((raw) => {
        const item = raw.value as Item | null;
        return item?.latest &&
          (admin || (item.published && (auth.role !== "student" || item.audience === "school")))
          ? ["library-version/" + item.id + "/" + item.latest]
          : [];
      });
      const editions = new Map(
        (await this.store.getMany(editionKeys)).map((row) => [row.key, row as Versioned<Edition>]),
      );
      for (let i = 0; i < page.rows.length; i++) {
        const row = page.rows[i] as Versioned<Item>;
        examined++;
        cursor = row.key;
        const item = row.value;
        if (
          item &&
          (admin || (item.published && (auth.role !== "student" || item.audience === "school")))
        ) {
          const edition = item.latest
            ? editions.get("library-version/" + item.id + "/" + item.latest)
            : null;
          if (admin || allowed(auth.role, item, edition?.value || null)) {
            const value = summary(row, edition?.value || null, admin);
            if (
              (!input.year || value.admissionYear === input.year) &&
              (!input.category || value.category === input.category) &&
              (input.state !== "pending" ||
                (admin && (!item.published || value.changed || !item.present))) &&
              (!query ||
                [value.title, value.university, value.category]
                  .join(" ")
                  .toLowerCase()
                  .includes(query))
            ) {
              items.push(value);
              used.push(row);
              if (edition) used.push(edition);
            }
          }
        }
        nextCursor = i < page.rows.length - 1 || page.nextCursor ? cursor : null;
        if (items.length === 25 || examined === 500) break outer;
      }
      if (!page.nextCursor) {
        nextCursor = null;
        break;
      }
      cursor = page.nextCursor;
    }
    const state = admin ? (await this.store.get<ScanState>("library-state")).value : null;
    await this.fresh(auth, used);
    return {
      items,
      nextCursor,
      scan: state
        ? { id: state.scanId, status: state.status, completedAt: state.completedAt }
        : null,
    };
  }
  private async version(
    input: z.infer<typeof versionSchema>,
    auth: Auth,
  ): Promise<Material | D1LibraryFile> {
    const [item, edition] = (await this.store.getMany([
      "library/" + input.id,
      "library-version/" + input.id + "/" + input.number,
    ])) as [Versioned<Item>, Versioned<Edition>];
    if (!allowed(auth.role, item.value, edition.value)) throw missing();
    const value = edition.value!,
      result = summary(item, value, false);
    if (input.action === "detail") {
      await this.fresh(auth, [item, edition]);
      return result;
    }
    const blob = await this.store.get<Blob>("library-blob/" + value.file.blobId);
    if (
      !blob.value ||
      blob.value.scope !== "results" ||
      blob.value.sha256 !== value.file.sha256 ||
      blob.value.size !== value.file.bytes
    )
      throw missing();
    const file = await this.drive.readFile(blob.value.driveId, {
      scope: "results",
      sha256: value.file.sha256,
    });
    if (
      file.bytes.length !== value.file.bytes ||
      file.sha256 !== value.file.sha256 ||
      (await hash(file.bytes)) !== value.file.sha256
    )
      throw new TraceError("파일 검증에 실패했습니다.", 503);
    // Recheck the authorization and publication after the potentially slow download.
    await this.fresh(auth, [item, edition, blob]);
    return { ...result, bytes: file.bytes, sha256: value.file.sha256 };
  }
  private async scan(input: z.infer<typeof scanSchema>, auth: Auth): Promise<ScanPublic> {
    const [state, row] = (await this.store.getMany([
      "library-state",
      "library-scan/" + input.id,
    ])) as [Versioned<ScanState>, Versioned<ScanJob>];
    if (input.action === "scan-start") {
      if (row.value) {
        await this.fresh(auth, [row]);
        return publicScan(row.value);
      }
      if (state.value?.status === "running") throw new Conflict();
      const job: ScanJob = {
        id: input.id,
        status: "running",
        stage: "scan",
        queue: [{}],
        seenFolders: [],
        done: 0,
      };
      await this.commit(auth, "library-start-" + input.id, [
        {
          key: state.key,
          revision: state.revision,
          value: { scanId: input.id, status: "running" },
        },
        { key: row.key, revision: row.revision, value: job },
      ]);
      return publicScan(job);
    }
    const job = row.value;
    if (!job) throw missing();
    if (input.action === "scan-status" || job.status !== "running") {
      await this.fresh(auth, [row]);
      return publicScan(job);
    }
    if (state.value?.scanId !== job.id || state.value.status !== "running") throw new Conflict();
    if (input.action === "scan-cancel") {
      job.status = "cancelled";
      await this.commit(auth, "library-cancel-" + job.id, [
        { key: row.key, revision: row.revision, value: job },
        {
          key: state.key,
          revision: state.revision,
          value: { ...state.value, status: "cancelled" },
        },
      ]);
      return publicScan(job);
    }
    const changes: Change[] = [];
    if (job.stage === "scan") {
      const folder = job.queue[0];
      if (!folder) job.stage = "mark";
      else {
        const listing = await this.drive.listReferenceFiles({ ...folder, pageSize: 10 }),
          seen = new Set<string>(),
          sources: MaterialSource[] = [];
        for (const metadata of listing.files) {
          if (seen.has(metadata.id)) continue;
          seen.add(metadata.id);
          if (metadata.mimeType === "application/vnd.google-apps.folder") {
            if (!job.seenFolders.includes(metadata.id)) {
              if (job.seenFolders.length >= 500)
                throw new TraceError("자료 폴더를 더 작은 범위로 나누어 주세요.", 413);
              job.seenFolders.push(metadata.id);
              job.queue.push({ parentId: metadata.id });
            }
            continue;
          }
          if (metadata.mimeType === "application/vnd.google-apps.shortcut") continue;
          sources.push(sourceOf(metadata));
        }
        const items = (await this.store.getMany(
          sources.map((source) => "library/" + source.id),
        )) as Versioned<Item>[];
        for (let i = 0; i < sources.length; i++) {
          const source = sources[i],
            item = items[i];
          changes.push({
            key: item.key,
            revision: item.revision,
            value: {
              ...(item.value || { id: source.id, latest: 0, published: false, audience: "school" }),
              source,
              present: true,
              fingerprint: await hash(JSON.stringify(source)),
              scanId: job.id,
            },
          });
          job.done++;
        }
        if (listing.nextPageToken) folder.pageToken = listing.nextPageToken;
        else job.queue.shift();
        if (!job.queue.length) job.stage = "mark";
      }
    } else {
      const page = await this.store.scan({ prefix: "library/", cursor: job.markCursor, limit: 40 });
      for (const raw of page.rows) {
        const item = raw.value as Item | null;
        if (item?.source && item.scanId !== job.id && item.present)
          changes.push({
            key: raw.key,
            revision: raw.revision,
            value: { ...item, present: false },
          });
      }
      if (page.nextCursor) job.markCursor = page.nextCursor;
      else job.status = "complete";
    }
    changes.push(
      { key: row.key, revision: row.revision, value: job },
      {
        key: state.key,
        revision: state.revision,
        ...(job.status === "complete"
          ? { value: { scanId: job.id, status: "complete", completedAt: new Date().toISOString() } }
          : {}),
      },
    );
    await this.commit(auth, "library-step-" + job.id + "-" + row.revision, changes);
    return publicScan(job);
  }
  private async publish(
    input: z.infer<typeof publishSchema> | z.infer<typeof withdrawSchema>,
    auth: Auth,
  ): Promise<PublicationResult> {
    const [row, receipt] = (await this.store.getMany([
      "library/" + input.id,
      "library-op/" + auth.account.id + "_" + input.requestId,
    ])) as [Versioned<Item>, Versioned<Receipt>];
    const digest = await hash(JSON.stringify(input));
    if (receipt.value) {
      if (
        receipt.value.digest !== digest ||
        row.value?.publicationRevision !== receipt.value.publicationRevision
      )
        throw new Conflict();
      await this.fresh(auth, [row, receipt]);
      return receipt.value.result;
    }
    if (row.revision !== input.revision) throw new Conflict();
    const item = row.value;
    if (!item) throw missing();
    const publicationRevision = (item.publicationRevision || 0) + 1;
    const id = "library-publish-" + auth.account.id + "_" + input.requestId;
    if (input.action === "withdraw") {
      const result: PublicationResult = { saved: true };
      await this.commit(auth, id, [
        {
          key: row.key,
          revision: row.revision,
          value: { ...item, published: false, publicationRevision },
        },
        {
          key: receipt.key,
          revision: receipt.revision,
          value: { digest, publicationRevision, result },
        },
      ]);
      return result;
    }
    const source = item.source;
    if (!source || !item.present || !supported(source) || item.fingerprint !== input.fingerprint)
      throw new Conflict();
    // The Drive client compares this reviewed metadata before and after copying,
    // including private ancestors. One bounded operation avoids duplicate API calls.
    const blobId = await hash("library/" + input.id + "/" + input.requestId),
      copy = await this.drive.copyVerified(source.id, blobId, "results", source);
    if (
      copy.bytes !== source.bytes ||
      !/^[A-Za-z0-9_-]{43}$/.test(copy.sha256) ||
      (copy.sourceVersion !== undefined && copy.sourceVersion !== source.version)
    )
      throw new Conflict();
    const number = item.latest + 1,
      versionKey = "library-version/" + item.id + "/" + number;
    const [prior, blob] = await this.store.getMany([versionKey, "library-blob/" + blobId]);
    if (prior.revision !== 0 || blob.revision !== 0) throw new Conflict();
    const now = new Date().toISOString();
    const edition: Edition = {
      id: item.id,
      number,
      previous: number - 1,
      publishedAt: now,
      publishedBy: auth.account.id,
      sourceFingerprint: input.fingerprint,
      file: {
        id: blobId,
        blobId,
        name: source.name,
        bytes: source.bytes,
        sha256: copy.sha256,
        contentType: source.mimeType,
        createdAt: now,
      },
      title: input.title,
      university: input.university,
      category: input.category,
      admissionYear: input.admissionYear,
      sourceUrl: input.sourceUrl,
      checkedAt: input.checkedAt,
      notes: input.notes,
      audience: input.audience,
    };
    const result: PublicationResult = { saved: true, number };
    await this.commit(auth, id, [
      {
        key: row.key,
        revision: row.revision,
        value: {
          ...item,
          publicationRevision,
          latest: number,
          published: true,
          audience: input.audience,
        },
      },
      { key: prior.key, revision: 0, value: edition },
      {
        key: blob.key,
        revision: 0,
        value: { driveId: copy.id, scope: "results", sha256: copy.sha256, size: copy.bytes },
      },
      {
        key: receipt.key,
        revision: receipt.revision,
        value: { digest, publicationRevision, result },
      },
    ]);
    return result;
  }
}
