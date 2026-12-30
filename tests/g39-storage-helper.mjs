// Node only. Disposable SQLite database and a local stand-in for Drive.
// Always use try/finally or t.after(f.cleanup) after awaiting diskSchool().
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SchoolAuth } from "../lib/trace/auth.ts";
import { SchoolService } from "../lib/trace/service.ts";
import { hash } from "../lib/trace/crypto.ts";
import { D1Blobs } from "../lib/trace/d1-blobs.ts";
import { D1Store } from "../lib/trace/d1-store.ts";
import { SQLiteD1 } from "./trace-d1-fixture.mjs";
import { fixture } from "./trace-fixture.mjs";

function localDrive(sql) {
  return {
    async uploadPDF(id, bytes) {
      return this.uploadImmutable(id, bytes, "application/pdf", "records");
    },
    async uploadImmutable(id, bytes, mimeType, scope) {
      const sha256 = await hash(bytes);
      sql
        .prepare("INSERT OR IGNORE INTO test_files VALUES (?, ?, ?, ?)")
        .run(scope, id, mimeType, bytes);
      await this.readFile(id, { scope, sha256 });
      return { id, sha256, bytes: bytes.length };
    },
    async findByLogicalId(id, scope) {
      return (
        sql.prepare("SELECT id FROM test_files WHERE scope = ? AND id = ?").get(scope, id) ?? null
      );
    },
    async readFile(id, { scope, sha256 }) {
      const row = sql
        .prepare("SELECT mimeType, bytes FROM test_files WHERE scope = ? AND id = ?")
        .get(scope, id);
      if (!row) throw Error("Missing test file");
      const digest = await hash(row.bytes);
      if (sha256 && sha256 !== digest) throw Error("Unexpected test file hash");
      return { metadata: { id, mimeType: row.mimeType }, bytes: row.bytes, sha256: digest };
    },
  };
}

export async function diskSchool() {
  const dir = mkdtempSync(join(tmpdir(), "trace-g39-"));
  const path = join(dir, "school.sqlite");
  let db, store;
  function cleanup() {
    try {
      if (db?.sql.isOpen) db.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  function connect(initialize) {
    db = new SQLiteD1(path, { initialize });
    if (initialize)
      db.sql.exec(
        "CREATE TABLE test_files (scope TEXT, id TEXT, mimeType TEXT, bytes BLOB, PRIMARY KEY(scope, id))",
      );
    const drive = localDrive(db.sql);
    const blobs = new D1Blobs(new D1Store(db), () => drive);
    store = new D1Store(db, blobs);
    return { db, store, drive };
  }
  try {
    const initial = connect(true);
    // Keep the registration and group helpers bound to the current connection.
    const f = await fixture({
      get: (...args) => store.get(...args),
      getMany: (...args) => store.getMany(...args),
      commit: (...args) => store.commit(...args),
    });
    function bind(connection) {
      Object.assign(f, connection, {
        auth: new SchoolAuth(store, f.secret),
        service: new SchoolService(store, f.secret),
      });
    }
    bind(initial);
    f.cleanup = cleanup;
    f.reopen = async () => {
      db.close();
      bind(connect(false));
      f.admin = await f.auth.session(f.adminToken);
    };
    return f;
  } catch (error) {
    cleanup();
    throw error;
  }
}
