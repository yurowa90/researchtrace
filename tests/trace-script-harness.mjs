import vm from "node:vm";
import { readFileSync } from "node:fs";
import { createHash, createHmac, randomUUID } from "node:crypto";
export function traceHarness({ studentFiles = true } = {}) {
  const config = {
    secret: "test-secret-only-".repeat(4),
    spreadsheetId: "school-spreadsheet-0001",
    folderId: "root",
    recordsFolderId: "records",
    referencesFolderId: "references",
    resultsFolderId: "results",
    backupsFolderId: "backups",
    ownerEmail: "owner@example.test",
    columns: {},
  };
  const books = new Map(),
    files = new Map(),
    folders = new Map(),
    forbidden = new Set();
  let locked = false,
    failBatch = false,
    loseBatch = false;
  const clone = (x) => structuredClone(x),
    iterator = (xs) => {
      let i = 0;
      return { hasNext: () => i < xs.length, next: () => xs[i++] };
    };
  function file(id, name, parent, bytes = Buffer.alloc(0), folder = false) {
    const f = {
      id,
      name,
      parent,
      bytes: Buffer.from(bytes),
      shared: false,
      owners: [{ emailAddress: config.ownerEmail }],
      driveId: undefined,
      canCopy: true,
      folder,
      trashed: false,
      version: "1",
      modifiedTime: "2026-09-19T00:00:00.000Z",
      mimeType: folder ? "application/vnd.google-apps.folder" : "application/pdf",
      isTrashed() {
        return this.trashed;
      },
      getId() {
        return this.id;
      },
      getName() {
        return this.name;
      },
      getFiles() {
        return iterator([...files.values()].filter((x) => !x.folder && x.parent === this.id));
      },
      getUrl() {
        return "https://drive.google.com/drive/folders/" + this.id;
      },
      getParents() {
        return iterator(
          (this.parents ?? (this.parent ? [this.parent] : [])).map((id) => ({ getId: () => id })),
        );
      },
      getBlob() {
        if (forbidden.has(this.id)) throw new Error("operating file read during rehearsal");
        return {
          getBytes: () => [...this.bytes],
          getDataAsString: () => this.bytes.toString("utf8"),
        };
      },
      getSize() {
        return this.bytes.length;
      },
      makeCopy(name, target) {
        if (!this.canCopy) throw Error("copy restricted");
        const copy = file(randomUUID(), name, target.id, this.bytes);
        copy.mimeType = this.mimeType;
        return copy;
      },
      moveTo(target) {
        this.parent = target.id;
        return this;
      },
      getFilesByName(name) {
        return iterator(
          [...files.values()].filter((x) => !x.folder && x.parent === this.id && x.name === name),
        );
      },
      getFoldersByName(name) {
        return iterator(
          [...files.values()].filter((x) => x.folder && x.parent === this.id && x.name === name),
        );
      },
      createFolder(name) {
        return file(randomUUID(), name, this.id, undefined, true);
      },
      createFile(blob) {
        const created = file(randomUUID(), blob.name, this.id, blob.data);
        created.mimeType = blob.type || "application/pdf";
        return created;
      },
    };
    files.set(id, f);
    if (folder) folders.set(id, f);
    return f;
  }
  file("root", "TRACE", null, undefined, true);
  for (const id of ["records", "references", "results", "backups"])
    file(id, id, "root", undefined, true);
  let nextSheet = 1;
  function book(id, parent = "root", name = id) {
    const b = {
      id,
      sheets: new Map(),
      getId() {
        return this.id;
      },
      getSheetByName(n) {
        return this.sheets.get(n) || null;
      },
      insertSheet(n) {
        const s = {
          name: n,
          id: nextSheet++,
          cells: [],
          max: 1000,
          cols: 26,
          getSheetId() {
            return this.id;
          },
          getLastRow() {
            let n = this.cells.length;
            while (n && !this.cells[n - 1]?.some((v) => v !== "" && v !== undefined)) n--;
            return n;
          },
          getMaxRows() {
            return this.max;
          },
          getMaxColumns() {
            return this.cols;
          },
          deleteColumns(_first, count) {
            this.cols -= count;
          },
          insertRowsAfter(_last, count) {
            this.max += count;
          },
          getRange(row, col, rows = 1, cols = 1) {
            const sheet = s;
            return {
              getRow: () => row,
              getValues: () =>
                Array.from({ length: rows }, (_, i) =>
                  Array.from(
                    { length: cols },
                    (_, j) => sheet.cells[row - 1 + i]?.[col - 1 + j] ?? "",
                  ),
                ),
              setValues(values) {
                if (row + rows - 1 > sheet.max) throw Error("range beyond grid");
                values.forEach((values, i) => {
                  sheet.cells[row - 1 + i] ??= [];
                  values.forEach((v, j) => (sheet.cells[row - 1 + i][col - 1 + j] = v));
                });
              },
              createTextFinder(key) {
                const finder = {
                  matchEntireCell() {
                    return this;
                  },
                  matchCase() {
                    return this;
                  },
                  findAll() {
                    const matches = [];
                    for (let i = row - 1; i < row + rows - 1; i++)
                      if (sheet.cells[i]?.[col - 1] === key) matches.push({ getRow: () => i + 1 });
                    return matches;
                  },
                  findNext() {
                    return this.findAll()[0] || null;
                  },
                };
                return finder;
              },
            };
          },
        };
        this.sheets.set(n, s);
        return s;
      },
    };
    books.set(id, b);
    file(id, name, parent);
    return b;
  }
  book(config.spreadsheetId);
  const out = (value) => ({
    getResponseCode: () => 200,
    getContentText: () => JSON.stringify(value),
  });
  const context = vm.createContext({
    Date,
    JSON,
    Math,
    Number,
    Object,
    Array,
    String,
    Error,
    Set,
    console,
    PropertiesService: {
      getScriptProperties: () => ({ getProperty: () => JSON.stringify(config) }),
    },
    Session: { getEffectiveUser: () => ({ getEmail: () => config.ownerEmail }) },
    ScriptApp: { getOAuthToken: () => "test-token" },
    LockService: {
      getScriptLock: () => ({
        waitLock: () => {
          if (locked) throw Error("lock already held");
          locked = true;
        },
        hasLock: () => locked,
        releaseLock: () => {
          locked = false;
        },
      }),
    },
    ContentService: {
      MimeType: { JSON: "json" },
      createTextOutput: (text) => ({ setMimeType: () => ({ text }) }),
    },
    Utilities: {
      Charset: { UTF_8: "utf8" },
      DigestAlgorithm: { SHA_256: "sha256" },
      getUuid: randomUUID,
      base64Encode: (bytes) => Buffer.from(bytes).toString("base64"),
      base64Decode: (text) => [...Buffer.from(text, "base64")],
      computeHmacSha256Signature: (s, key) => [...createHmac("sha256", key).update(s).digest()],
      computeDigest: (_a, s) => [
        ...createHash("sha256")
          .update(typeof s === "string" ? s : Buffer.from(s))
          .digest(),
      ],
      newBlob: (value, type, name) => ({ data: Buffer.from(value), type, name }),
    },
    SpreadsheetApp: {
      openById: (id) => {
        if (!books.has(id)) throw Error("missing spreadsheet");
        return books.get(id);
      },
    },
    DriveApp: {
      getFileById: (id) => {
        if (!files.has(id)) throw Error("missing file");
        return files.get(id);
      },
      getFolderById: (id) => {
        if (!folders.has(id)) throw Error("missing folder");
        return folders.get(id);
      },
    },
    UrlFetchApp: {
      fetch: (url, options) => {
        if (
          url.startsWith("https://www.googleapis.com/drive/v3/files") &&
          options.method === "get"
        ) {
          const u = new URL(url),
            info = (f) => ({
              id: f.id,
              name: f.name,
              mimeType: f.mimeType,
              size: String(f.metadataSize ?? f.bytes.length),
              version: f.version,
              modifiedTime: f.modifiedTime,
              parents: f.omitParents
                ? undefined
                : Object.hasOwn(f, "parents")
                  ? f.parents
                  : f.parent
                    ? [f.parent]
                    : [],
              trashed: f.trashed,
              owners: f.owners,
              driveId: f.driveId,
              capabilities: { canCopy: f.canCopy },
            });
          if (u.pathname === "/drive/v3/files") {
            const parent = u.searchParams.get("q").match(/^'([^']+)'/)[1],
              all = [...files.values()].filter((f) => f.parent === parent && !f.trashed),
              start = Number(u.searchParams.get("pageToken") || 0),
              end = start + Number(u.searchParams.get("pageSize") || 20);
            return out({
              files:
                !all.length && files.get(parent)?.omitEmptyListing
                  ? undefined
                  : all.slice(start, end).map(info),
              nextPageToken: end < all.length ? String(end) : undefined,
            });
          }
          const f = files.get(u.pathname.split("/").at(-1));
          if (!f) return { getResponseCode: () => 404 };
          return out(info(f));
        }
        if (url.startsWith("https://www.googleapis.com/drive/v3/files?")) {
          const v = JSON.parse(options.payload),
            b = book(randomUUID(), v.parents[0], v.name);
          return out({ id: b.id });
        }
        if (url.endsWith(":batchUpdate")) {
          if (failBatch) {
            failBatch = false;
            return { getResponseCode: () => 500 };
          }
          const id = url.split("/spreadsheets/")[1].split(":")[0],
            b = books.get(id),
            requests = JSON.parse(options.payload).requests;
          const snapshots = new Map(
            [...b.sheets.values()].map((s) => [s.id, { cells: clone(s.cells), max: s.max }]),
          );
          for (const r of requests) {
            if (r.appendDimension) {
              snapshots.get(r.appendDimension.sheetId).max += r.appendDimension.length;
              continue;
            }
            if (r.updateCells) {
              const u = r.updateCells,
                ss = snapshots.get(u.start.sheetId);
              u.rows.forEach((r, i) => {
                const at = u.start.rowIndex + i;
                if (at >= ss.max) throw Error("batch out of range");
                ss.cells[at] = r.values.map(
                  (v) => v.userEnteredValue.stringValue ?? v.userEnteredValue.numberValue,
                );
              });
            }
          }
          for (const s of b.sheets.values()) {
            s.cells = snapshots.get(s.id).cells;
            s.max = snapshots.get(s.id).max;
          }
          if (loseBatch) {
            loseBatch = false;
            return { getResponseCode: () => 500 };
          }
          return out({});
        }
        throw Error("unexpected URL " + url);
      },
    },
  });
  for (const name of [
    "Code.gs",
    "SchoolStore.gs",
    "SchoolBackup.gs",
    "SchoolLibrary.gs",
    ...(studentFiles ? ["SchoolStudentFiles.gs"] : []),
  ])
    vm.runInContext(
      readFileSync(new URL("../google/" + name, import.meta.url), "utf8").replace(
        "__TRACE_CONFIG__",
        JSON.stringify(config),
      ),
      context,
    );
  // ACL responses are controlled here, with real caller checks exercised.
  context.assertOwnerOnly = (id, owner) => {
    const file = files.get(id);
    if (
      owner !== config.ownerEmail.toLowerCase() ||
      !file ||
      file.shared ||
      file.driveId ||
      !Array.isArray(file.owners) ||
      file.owners.length !== 1 ||
      file.owners[0].emailAddress?.toLowerCase() !== owner
    )
      context.fail("PRIVATE_STORAGE_REQUIRED");
  };
  context.assertPrivateStorage = (c) => {
    for (const k of [
      "folderId",
      "recordsFolderId",
      "referencesFolderId",
      "resultsFolderId",
      "backupsFolderId",
      "spreadsheetId",
    ])
      context.assertOwnerOnly(c[k], config.ownerEmail.toLowerCase());
  };
  context.setupTraceSchool();
  function send(operation, data = {}, override = {}) {
    const payload = JSON.stringify({
        version: 2,
        storageId: config.spreadsheetId,
        operation,
        data,
        timestamp: Date.now(),
        nonce: randomUUID(),
        ...override,
      }),
      signature = createHmac("sha256", config.secret).update(payload).digest("base64");
    return JSON.parse(
      context.doPost({ postData: { contents: JSON.stringify({ payload, signature }) } }).text,
    );
  }
  function rpc(operation, data) {
    const r = send(operation, data);
    if (!r.ok) throw Object.assign(Error(r.code), { status: r.code === "CONFLICT" ? 409 : 503 });
    return r.data;
  }
  const store = {
    get: async (key) => rpc("trace.get", { key }),
    getMany: async (keys) => rpc("trace.getMany", { keys }),
    commit: async (v) => {
      rpc("trace.commit", v);
    },
    putBlob: async (id, bytes) =>
      rpc("trace.putBlob", {
        id,
        base64: Buffer.from(bytes).toString("base64"),
        sha256: createHash("sha256").update(bytes).digest("base64url"),
      }),
    getBlob: async (id) =>
      new Uint8Array(Buffer.from(rpc("trace.getBlob", { id }).base64, "base64")),
  };
  return {
    context,
    config,
    books,
    files,
    folders,
    forbidden,
    store,
    send,
    rpc,
    failBatch: () => {
      failBatch = true;
    },
    loseBatch: () => {
      loseBatch = true;
    },
  };
}
