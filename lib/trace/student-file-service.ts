import { z } from "zod";
import { hash } from "./crypto";
import { requireAdmin } from "./access";
import { classifyStudentSources, type StudentFileSourceResult } from "./student-files";
import {
  Conflict,
  TraceError,
  emptyStudent,
  studentKey,
  type Account,
  type Attachment,
  type Change,
  type Directory,
  type Store,
  type Student,
  type StudentDocument,
  type StudentFileCopy,
  type Versioned,
} from "./model";

const keyId = z.string().regex(/^[A-Za-z0-9_-]{8,80}$/);
export const studentFileImportSchema = z
  .object({
    requestId: z.string().uuid(),
    sourceId: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/),
    fingerprint: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
    studentId: keyId,
    year: z.number().int().min(2000).max(2100),
    mode: z.enum(["exact", "manual"]),
    confirmed: z.boolean().optional(),
  })
  .strict();
export const studentFileDetachSchema = z
  .object({
    requestId: z.string().uuid(),
    studentId: keyId,
    fileId: keyId,
  })
  .strict();
type ImportInput = z.infer<typeof studentFileImportSchema>;
type DetachInput = z.infer<typeof studentFileDetachSchema>;
type Result = { saved: true; fileId?: string; unchanged?: true };
type Receipt = {
  action: "import" | "detach";
  digest: string;
  result: Result;
  studentId: string;
  fileId: string;
  actorId: string;
  at: string;
};
type State = { scanId: string; rootId: string; status: string };
type Source = {
  id: string;
  name: string;
  mimeType: string;
  bytes: number;
  fingerprint: string;
  path: string[];
  year: number;
  scanId: string;
  rootId: string;
  configHash: string;
  revision: number;
  present: boolean;
  version?: string;
  imported?: { studentId: string; fileId: string };
};
type Snapshot = {
  stateRevision: number;
  scanId: string;
  rootId: string;
  configHash: string;
  year: number;
  status: string;
};
type SourcePage = {
  version: number;
  rows: Source[];
  nextCursor: number | null;
  snapshot: Snapshot | null;
};
const unavailable = () => new TraceError("학생부 가져오기 연결을 준비해 주세요.", 503);
const problem = (code: string) =>
  new TraceError("목록을 새로 불러오고 연결 상태를 확인하세요.", 409, code);
const receiptKey = (actor: Account, id: string) =>
  "audit/student-file-requests/" + actor.id + "/" + id;
const guard = (row: Versioned) => ({ key: row.key, revision: row.revision });

async function many(store: Store, keys: string[]) {
  const rows: Versioned[] = [];
  for (let offset = 0; offset < keys.length; offset += 100) {
    const batch = keys.slice(offset, offset + 100),
      values = await store.getMany(batch);
    if (
      values.length !== batch.length ||
      values.some(
        (r, i) => r.key !== batch[i] || !Number.isSafeInteger(r.revision) || r.revision < 0,
      )
    )
      throw unavailable();
    rows.push(...values);
  }
  return rows;
}
async function metadata(store: Store, actor: Account, requestId?: string) {
  requireAdmin(actor);
  const rows = await many(store, [
    "account/" + actor.id,
    "directory",
    "archive-index",
    "student-files-state",
    ...(requestId ? [receiptKey(actor, requestId)] : []),
  ]);
  const a = rows[0] as Versioned<Account>,
    d = rows[1] as Versioned<Directory>,
    archive = rows[2] as Versioned<Student[]>,
    state = rows[3] as Versioned<State>,
    receipt = rows[4] as Versioned<Receipt> | undefined;
  if (!a.value?.active || a.value.credentialVersion !== actor.credentialVersion)
    throw new TraceError("로그인을 다시 확인하세요.", 401);
  requireAdmin(a.value);
  if (!d.value) throw unavailable();
  return { rows, a, d: d as Versioned<Directory> & { value: Directory }, archive, state, receipt };
}
async function sourceSet(
  store: Store,
  actor: Account,
  meta: Awaited<ReturnType<typeof metadata>>,
  year: number,
) {
  if (!store.studentFiles) throw unavailable();
  if (meta.state.value?.status !== "complete") throw problem("SCAN_INCOMPLETE");
  let cursor: number | undefined, snapshot: Snapshot | undefined;
  const seen = new Set<string>(),
    sources: Source[] = [];
  for (let page = 0; page < 100; page++) {
    const result = await store.studentFiles<SourcePage>(actor, {
      action: "list",
      limit: 100,
      ...(cursor === undefined ? {} : { cursor }),
    });
    if (!result || result.version !== 2)
      throw new TraceError("Apps Script를 갱신해 주세요.", 503, "SCRIPT_OUTDATED");
    if (
      !result.snapshot ||
      result.snapshot.status !== "complete" ||
      result.snapshot.scanId !== meta.state.value.scanId ||
      result.snapshot.rootId !== meta.state.value.rootId ||
      result.snapshot.year !== year
    )
      throw problem("SCAN_INCOMPLETE");
    if (result.snapshot.stateRevision !== meta.state.revision) throw new Conflict();
    if (snapshot && JSON.stringify(snapshot) !== JSON.stringify(result.snapshot))
      throw new Conflict();
    snapshot = result.snapshot;
    if (!Array.isArray(result.rows) || result.rows.length > 100) throw unavailable();
    for (const row of result.rows) {
      if (
        !row ||
        typeof row.id !== "string" ||
        !/^[A-Za-z0-9_-]{1,100}$/.test(row.id) ||
        typeof row.name !== "string" ||
        typeof row.mimeType !== "string" ||
        !Number.isSafeInteger(row.bytes) ||
        row.bytes < 0 ||
        !Number.isSafeInteger(row.revision) ||
        row.revision < 1 ||
        !Array.isArray(row.path) ||
        row.path.some((p) => typeof p !== "string") ||
        typeof row.fingerprint !== "string" ||
        !/^[A-Za-z0-9_-]{43}$/.test(row.fingerprint)
      )
        throw unavailable();
      if (seen.has(row.id)) throw new Conflict();
      seen.add(row.id);
      if (row.year === year) sources.push(row);
    }
    if (result.nextCursor === null) break;
    if (
      !Number.isSafeInteger(result.nextCursor) ||
      result.nextCursor < 2 ||
      (cursor !== undefined && result.nextCursor <= cursor) ||
      page === 99
    )
      throw unavailable();
    cursor = result.nextCursor;
  }
  const students = [...meta.d.value.students, ...(meta.archive.value || [])];
  const documents = await many(store, students.map(studentKey));
  const links = documents.flatMap((doc, i) =>
    ((doc.value as StudentDocument | null)?.files || []).flatMap((f) =>
      f.source?.kind === "drive"
        ? [
            {
              studentId: students[i].id,
              fileId: f.source.fileId,
              fingerprint: f.source.fingerprint,
            },
          ]
        : [],
    ),
  );
  const classification = classifyStudentSources({
    year,
    sources: sources.map((s) => ({ ...s, size: s.bytes })),
    students: meta.d.value.students,
    links,
  });
  // The shared classifier deliberately hides archived identities. This
  // administrator-only view must still prevent selecting their linked files.
  const currentIds = new Set(
    meta.d.value.students.filter((s) => s.status === "active" && s.year === year).map((s) => s.id),
  );
  const unavailableLinks = new Map(
    links.filter((link) => !currentIds.has(link.studentId)).map((link) => [link.fileId, link]),
  );
  for (const item of classification.items) {
    const link = unavailableLinks.get(item.sourceId);
    if (!link || !["exact", "name_mismatch", "folder_mismatch", "no_student"].includes(item.status))
      continue;
    classification.counts[item.status] -= 1;
    if (item.status === "exact" && item.folder === "unknown")
      classification.counts.folderUnknown -= 1;
    item.status = "imported";
    item.reason = "이미 다른 학생 기록에 연결된 원본입니다.";
    delete item.studentId;
    classification.counts.imported += 1;
  }
  return { sources, snapshot: snapshot!, documents, students, classification };
}

export async function studentFileSources(
  store: Store,
  actor: Account,
  year: number,
): Promise<StudentFileSourceResult> {
  z.number().int().min(2000).max(2100).parse(year);
  const meta = await metadata(store, actor),
    data = await sourceSet(store, actor, meta, year);
  const fresh = await many(
    store,
    meta.rows.map((r) => r.key),
  );
  if (fresh.some((r, i) => r.revision !== meta.rows[i].revision)) throw new Conflict();
  const byId = new Map(data.sources.map((source) => [source.id, source]));
  return {
    ...data.classification,
    directoryRevision: meta.d.revision,
    items: data.classification.items.map((item) => {
      const source = byId.get(item.sourceId)!;
      return {
        ...item,
        source: {
          fingerprint: source.fingerprint,
          name: source.name,
          path: [...source.path],
          bytes: source.bytes,
        },
      };
    }),
  };
}

async function replay(store: Store, meta: Awaited<ReturnType<typeof metadata>>, digest: string) {
  const receipt = meta.receipt?.value;
  if (!receipt) return null;
  if (receipt.digest !== digest) throw problem("REQUEST_REUSED");
  if (receipt.action === "import") {
    const student = meta.d.value.students.find(
      (s) => s.id === receipt.studentId && s.status === "active",
    );
    const doc = student ? await store.get<StudentDocument>(studentKey(student)) : null;
    if (!doc?.value?.files.some((f) => f.id === receipt.fileId)) throw problem("STALE_REQUEST");
  }
  return receipt.result;
}
async function finalize(
  store: Store,
  actor: Account,
  meta: Awaited<ReturnType<typeof metadata>>,
  input: ImportInput | DetachInput,
  kind: "import" | "detach",
  fileId: string,
  digest: string,
  changes: Change[],
  guards: Versioned[],
  binding?: { sourceId: string; fingerprint: string; configHash: string; scanId: string },
  result: Result = { saved: true },
) {
  if (!store.finalizeStudentFile || !meta.receipt) throw unavailable();
  const receipt: Receipt = {
    action: kind,
    digest,
    result,
    actorId: actor.id,
    studentId: input.studentId,
    fileId,
    at: new Date().toISOString(),
  };
  changes.push(
    { key: meta.state.key, revision: meta.state.revision, value: meta.state.value },
    { key: meta.receipt.key, revision: meta.receipt.revision, value: receipt },
  );
  return store.finalizeStudentFile<Result>(actor, {
    kind,
    requestId: input.requestId,
    studentId: input.studentId,
    fileId,
    ...binding,
    stateRevision: meta.state.revision,
    guards: [...meta.rows, ...guards].map(guard),
    changes,
  });
}
export async function importDriveFile(store: Store, actor: Account, raw: unknown) {
  requireAdmin(actor);
  const input = studentFileImportSchema.parse(raw);
  if (input.mode === "manual" && input.confirmed !== true)
    throw new TraceError("학생 연결을 확인해 주세요.", 400, "CONFIRM_REQUIRED");
  if (!store.copySource || !store.studentFiles || !store.finalizeStudentFile) throw unavailable();
  const meta = await metadata(store, actor, input.requestId);
  if (meta.d.value.maintenance) throw new Conflict();
  const digest = await hash(JSON.stringify({ action: "import", input })),
    prior = await replay(store, meta, digest);
  if (prior) return prior;
  const student = meta.d.value.students.find(
    (s) => s.id === input.studentId && s.status === "active" && s.year === input.year,
  );
  if (!student) throw new Conflict();
  const data = await sourceSet(store, actor, meta, input.year),
    source = data.sources.find((s) => s.id === input.sourceId);
  if (
    !source ||
    !source.present ||
    source.scanId !== data.snapshot.scanId ||
    source.rootId !== data.snapshot.rootId ||
    source.configHash !== data.snapshot.configHash ||
    source.fingerprint !== input.fingerprint ||
    source.year !== input.year
  )
    throw new Conflict();
  const blobId = await hash("student-copy/" + source.id + "/" + source.fingerprint);
  const matches = data.documents.flatMap((doc, i) =>
    ((doc.value as StudentDocument | null)?.files || [])
      .filter((f) => f.blobId === blobId || f.source?.fileId === source.id)
      .map((file) => ({ file, student: data.students[i] })),
  );
  const unchanged =
    matches.length === 1 &&
    matches[0].student.id === student.id &&
    matches[0].student.status === "active" &&
    matches[0].file.year === input.year &&
    matches[0].file.blobId === blobId &&
    matches[0].file.source?.fingerprint === source.fingerprint &&
    matches[0].file.source?.fileId === source.id;
  if (matches.length && !unchanged) throw problem("SOURCE_ATTACHED");
  const item = data.classification.items.find((i) => i.sourceId === source.id);
  if (
    !unchanged &&
    (input.mode === "exact"
      ? item?.status !== "exact" || item.studentId !== student.id
      : !item ||
        !["exact", "name_mismatch", "folder_mismatch", "no_student"].includes(item.status) ||
        (item.status === "exact" && item.studentId !== student.id))
  )
    throw problem("NOT_EXACT");
  const doc = data.documents.find(
    (d) => d.key === studentKey(student),
  ) as Versioned<StudentDocument>;
  const value = doc.value || emptyStudent(),
    fileId = unchanged
      ? matches[0].file.id
      : await hash("student-link/" + actor.id + "/" + input.requestId);
  if (!unchanged && value.files.some((f) => f.id === fileId)) throw new Conflict();
  const changes: Change[] = [];
  if (!unchanged) {
    const copy: StudentFileCopy = await store.copySource(actor, {
      sourceId: source.id,
      fingerprint: source.fingerprint,
    });
    if (
      copy.id !== blobId ||
      !/^[A-Za-z0-9_-]{43}$/.test(copy.sha256) ||
      !Number.isSafeInteger(copy.bytes) ||
      copy.bytes < 5 ||
      copy.bytes > 20 * 1024 * 1024
    )
      throw unavailable();
    const file: Attachment = {
      id: fileId,
      year: input.year,
      name: input.year + "학년도 학생부.pdf",
      bytes: copy.bytes,
      sha256: copy.sha256,
      contentType: "application/pdf",
      blobId: copy.id,
      createdAt: new Date().toISOString(),
      source: {
        kind: "drive",
        fileId: source.id,
        fingerprint: source.fingerprint,
        version: source.version,
        scanId: source.scanId,
      },
    };
    value.files.push(file);
    changes.push({ key: doc.key, revision: doc.revision, value });
  }
  const { revision, ...sourceValue } = source;
  const sourceRow = { key: "student-source/" + source.id, revision, value: sourceValue };
  changes.push({
    ...sourceRow,
    value: { ...sourceValue, imported: { studentId: student.id, fileId } },
  });
  return finalize(
    store,
    actor,
    meta,
    input,
    "import",
    fileId,
    digest,
    changes,
    [doc, sourceRow],
    {
      sourceId: source.id,
      fingerprint: source.fingerprint,
      configHash: source.configHash,
      scanId: source.scanId,
    },
    { saved: true, fileId, ...(unchanged ? { unchanged: true } : {}) },
  );
}

export async function detachFile(store: Store, actor: Account, raw: unknown) {
  requireAdmin(actor);
  const input = studentFileDetachSchema.parse(raw),
    meta = await metadata(store, actor, input.requestId);
  if (meta.d.value.maintenance) throw new Conflict();
  const digest = await hash(JSON.stringify({ action: "detach", input })),
    prior = await replay(store, meta, digest);
  if (prior) return prior;
  const student = [...meta.d.value.students, ...(meta.archive.value || [])].find(
    (s) => s.id === input.studentId,
  );
  if (!student) throw new TraceError("자료를 찾을 수 없습니다.", 404);
  const doc = await store.get<StudentDocument>(studentKey(student)),
    file = doc.value?.files.find((f) => f.id === input.fileId);
  if (!file || !doc.value) throw new TraceError("자료를 찾을 수 없습니다.", 404);
  const changes: Change[] = [
      {
        key: doc.key,
        revision: doc.revision,
        value: { ...doc.value, files: doc.value.files.filter((f) => f.id !== file.id) },
      },
    ],
    guards: Versioned[] = [doc];
  if (file.source?.kind === "drive") {
    const source = await store.get<Source>("student-source/" + file.source.fileId);
    guards.push(source);
    if (
      source.value?.imported?.studentId === student.id &&
      source.value.imported.fileId === file.id
    ) {
      const value = { ...source.value };
      delete value.imported;
      changes.push({ key: source.key, revision: source.revision, value });
    }
  }
  return finalize(store, actor, meta, input, "detach", file.id, digest, changes, guards);
}
