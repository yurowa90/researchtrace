import assert from "node:assert/strict";
import { DirectDriveClient } from "../lib/trace/drive.ts";

export const syntheticOwner = "owner@example.test";
export const syntheticToken = "synthetic-private-owner-access-token";
export const folderMime = "application/vnd.google-apps.folder";
export const pdfBytes = new TextEncoder().encode("%PDF-1.4\nSYNTHETIC TEST ONLY\n%%EOF");
export function driveFixture() {
  const config = {
    root: "trace-root-0001",
    records: "records-folder-0001",
    references: "references-folder-0001",
    results: "results-folder-0001",
    backups: "backups-folder-0001",
    ownerEmail: syntheticOwner,
  };
  const files = new Map(),
    media = new Map(),
    permissions = new Map(),
    requests = [],
    sessions = new Map();
  const hooks = { request: null, afterMedia: null, afterWrite: null, afterCopy: null };
  let number = 0,
    tokenCalls = 0;
  function add(fileId, parentId, bytes = pdfBytes, extra = {}) {
    const file = {
      id: fileId,
      name: fileId + ".pdf",
      mimeType: "application/pdf",
      size: String(bytes.length),
      version: "1",
      modifiedTime: "2026-01-01T00:00:00.000Z",
      createdTime: "2026-01-01T00:00:00.000Z",
      parents: parentId ? [parentId] : [],
      trashed: false,
      shared: false,
      owners: [{ emailAddress: syntheticOwner }],
      appProperties: {},
      ...extra,
    };
    files.set(fileId, file);
    media.set(fileId, bytes.slice());
    permissions.set(fileId, [
      { id: "owner-permission", type: "user", role: "owner", emailAddress: syntheticOwner },
    ]);
    return file;
  }
  add(config.root, null, new Uint8Array(), { mimeType: folderMime });
  for (const scope of ["records", "references", "results", "backups"])
    add(config[scope], config.root, new Uint8Array(), { mimeType: folderMime });
  add("source-file-0001", config.references);
  async function fetcher(value, init = {}) {
    const url = new URL(value);
    requests.push({ url: value, init });
    assert.equal(url.hostname, "www.googleapis.com");
    // Node-only setup helpers use "error"; the Worker client uses "manual".
    assert.ok(["manual", "error"].includes(init.redirect));
    assert.equal(init.credentials, "omit");
    assert.equal(init.headers.Authorization, "Bearer " + syntheticToken);
    assert.ok(init.signal instanceof AbortSignal);
    if (hooks.request) {
      const result = await hooks.request(url, init);
      if (result) return result;
    }
    if (url.pathname === "/upload/drive/v3/files") {
      if (init.method === "POST") {
        const sessionId = "synthetic-session-" + ++number;
        sessions.set(sessionId, JSON.parse(init.body));
        return new Response(null, {
          headers: {
            Location:
              "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=" +
              sessionId,
          },
        });
      }
      if (init.method === "PUT") {
        const metadata = sessions.get(url.searchParams.get("upload_id"));
        assert.ok(metadata);
        assert.ok(init.body instanceof Uint8Array);
        const fileId = "uploaded-file-" + String(number).padStart(4, "0");
        add(fileId, metadata.parents[0], init.body, metadata);
        return hooks.afterWrite?.(fileId) || Response.json({ id: fileId });
      }
    }
    if (url.pathname === "/drive/v3/files") {
      const query = url.searchParams.get("q") || "";
      let matching = [...files.values()].filter((f) => !f.trashed);
      const logicalId = query.match(/key='traceLogicalId' and value='([^']+)'/);
      if (logicalId) {
        const root = query.match(/key='traceRoot' and value='([^']+)'/)[1];
        const scope = query.match(/key='traceScope' and value='([^']+)'/)[1];
        matching = matching.filter(
          (f) =>
            f.appProperties.traceRoot === root &&
            f.appProperties.traceScope === scope &&
            f.appProperties.traceLogicalId === logicalId[1],
        );
      } else {
        const parent = query.match(/'([^']+)' in parents/)[1];
        matching = matching.filter((f) => f.parents.includes(parent));
      }
      matching.sort((a, b) => a.id.localeCompare(b.id));
      const offset = Number(url.searchParams.get("pageToken") || 0),
        size = Number(url.searchParams.get("pageSize"));
      const page = matching.slice(offset, offset + size).map((f) => ({ id: f.id }));
      return Response.json({
        files: page,
        ...(offset + size < matching.length ? { nextPageToken: String(offset + size) } : {}),
      });
    }
    const match = url.pathname.match(
      /^\/drive\/v3\/files\/([A-Za-z0-9_-]+)(?:\/(permissions|copy))?$/,
    );
    assert.ok(match, "Only documented fixed Drive endpoints are used");
    const [, fileId, operation] = match,
      file = files.get(fileId);
    if (!file) return new Response(null, { status: 404 });
    if (operation === "permissions") return Response.json({ permissions: permissions.get(fileId) });
    if (operation === "copy") {
      assert.equal(init.method, "POST");
      const metadata = JSON.parse(init.body),
        copiedId = "copied-file-" + String(++number).padStart(4, "0");
      add(copiedId, metadata.parents[0], media.get(fileId), { ...file, ...metadata, id: copiedId });
      return hooks.afterCopy?.(copiedId, fileId) || Response.json({ id: copiedId });
    }
    if (url.searchParams.get("alt") === "media") {
      const response = new Response(media.get(fileId).slice());
      hooks.afterMedia?.(fileId);
      return response;
    }
    return Response.json(file);
  }
  const drive = new DirectDriveClient(
    config,
    async () => {
      tokenCalls++;
      return syntheticToken;
    },
    fetcher,
  );
  return {
    config,
    drive,
    fetcher,
    files,
    media,
    permissions,
    requests,
    hooks,
    add,
    tokenCalls: () => tokenCalls,
  };
}
