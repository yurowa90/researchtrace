// Node-only real SQLite transaction adapter. No network or production bindings.
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { D1Store } from "../lib/trace/d1-store.ts";
import { MemoryStore } from "./trace-fixture.mjs";

export class SQLiteD1 {
  batches = [];
  reads = [];
  beforeBatch = null;
  failAt = -1;
  loseResponse = false;
  queue = Promise.resolve();
  constructor(path = ":memory:", { initialize = true } = {}) {
    this.sql = new DatabaseSync(path);
    if (!initialize) return;
    try {
      this.sql.exec(
        readFileSync(
          new URL("../migrations/trace-school/0001_trace_school.sql", import.meta.url),
          "utf8",
        ),
      );
    } catch (error) {
      this.close();
      throw error;
    }
  }
  prepare(query) {
    const create = (bindings) => {
      const execute = () => {
        const results = this.sql
          .prepare(query)
          .all(...bindings)
          .map((row) => ({ ...row }));
        return { success: true, results, meta: {} };
      };
      return {
        query,
        bindings,
        execute,
        bind: (...next) => create(next),
        all: async () => {
          this.reads.push({ query, bindings });
          return execute();
        },
        first: async () => {
          this.reads.push({ query, bindings });
          return execute().results[0] ?? null;
        },
        run: async () => execute(),
      };
    };
    return create([]);
  }
  async batch(statements) {
    const before = this.beforeBatch;
    this.beforeBatch = null;
    if (before) await before(statements);
    const run = () => {
      this.batches.push(statements.map(({ query, bindings }) => ({ query, bindings })));
      this.sql.exec("BEGIN IMMEDIATE");
      let results;
      try {
        results = statements.map((statement, index) => {
          if (index === this.failAt) throw new Error("injected private provider failure");
          return statement.execute();
        });
        this.sql.exec("COMMIT");
      } catch (error) {
        this.sql.exec("ROLLBACK");
        throw error;
      }
      if (this.loseResponse) {
        this.loseResponse = false;
        throw new Error("injected committed response loss");
      }
      return results;
    };
    const result = this.queue.then(run);
    this.queue = result.catch(() => {});
    return result;
  }
  close() {
    this.sql.close();
  }
}

export function d1Fixture(t) {
  const db = new SQLiteD1(),
    blobs = new MemoryStore(),
    store = new D1Store(db, blobs);
  t.after(() => db.close());
  return { db, store, blobs };
}
