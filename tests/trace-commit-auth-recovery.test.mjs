import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { traceHarness } from "./trace-script-harness.mjs";
import { fixture } from "./trace-fixture.mjs";
import { SchoolAuth } from "../lib/trace/auth.ts";
import { GoogleStore } from "../lib/trace/store.ts";
import { hash } from "../lib/trace/crypto.ts";

const endpoint = "https://script.google.com/macros/s/synthetic-commit-auth-recovery-0001/exec";
const sessionKeys = (h) =>
  [...h.books.get(h.config.spreadsheetId).sheets.values()].flatMap((sheet) =>
    sheet.cells
      .map((row) => row[0])
      .filter((key) => typeof key === "string" && key.startsWith("session/")),
  );
const read = (h, key) => structuredClone(h.context.traceRead(h.config, key));
function configure(t, h, secret) {
  const saved = { ...globalThis.__portalTestEnv };
  Object.assign(globalThis.__portalTestEnv, {
    TRACE_AUTH_MODE: "google",
    TRACE_PUBLIC_ORIGIN: "https://commit-auth.example.test",
    TRACE_AUTH_SECRET: secret,
    TRACE_GOOGLE_CLIENT_ID: "synthetic-commit-auth.apps.googleusercontent.com",
    TRACE_GOOGLE_CLIENT_SECRET: "synthetic-client-secret",
    TRACE_SCHOOL_STORAGE: "google",
    TRACE_SCHOOL_GOOGLE_ENDPOINT: endpoint,
    TRACE_SCHOOL_GOOGLE_SECRET: h.config.secret,
    TRACE_SCHOOL_STORAGE_ID: h.config.spreadsheetId,
  });
  t.after(() => {
    for (const name of Object.keys(globalThis.__portalTestEnv))
      delete globalThis.__portalTestEnv[name];
    Object.assign(globalThis.__portalTestEnv, saved);
  });
}

// All fetches end in the local GAS harness. The original signed envelope is
// passed to doPost, so request signatures, writer locks and durable receipts
// are exercised even when the later ContentService response is lost.
function transport(t, h, { lose = new Set(), beforeCommit, bridgeStatus = 200 } = {}) {
  const results = new Map(),
    attempts = new Map(),
    requests = [],
    logs = [];
  let serial = 0;
  t.mock.method(console, "warn", (...args) => logs.push(args));
  t.mock.method(globalThis, "fetch", async (url, init) => {
    if (init.method === "POST") {
      assert.equal(String(url), endpoint);
      assert.equal(init.redirect, "manual");
      assert.equal(init.credentials, "omit");
      const envelope = JSON.parse(init.body),
        payload = JSON.parse(envelope.payload);
      const phase =
        payload.operation === "trace.commit"
          ? payload.data.changes.some((c) => c.key.startsWith("session/") && c.value)
            ? "final"
            : "reservation"
          : null;
      const attempt = phase ? (attempts.get(payload.data.id) || 0) + 1 : 0;
      if (phase) {
        attempts.set(payload.data.id, attempt);
        await beforeCommit?.({ phase, attempt, payload });
      }
      const result = JSON.parse(h.context.doPost({ postData: { contents: init.body } }).text);
      const record = { payload, envelope, signal: init.signal, phase, attempt, result };
      if (phase) {
        const rate = payload.data.changes.find((c) => c.key.startsWith("rate/"));
        record.rate = rate ? read(h, rate.key) : null;
        record.ledger = structuredClone(
          h.context.traceRead(h.config, payload.data.id, h.context.traceLedger(payload.data.id)),
        );
      }
      requests.push(record);
      const location =
        "https://script.googleusercontent.com/macros/echo?user_content_key=synthetic-result-" +
        ++serial;
      results.set(location, { record, lost: phase && attempt === 1 && lose.has(phase) });
      return new Response(null, { status: 302, headers: { Location: location } });
    }
    assert.equal(init.method, "GET");
    assert.equal(init.body, undefined);
    assert.equal(init.headers, undefined);
    const pending = results.get(String(url));
    assert.ok(pending, "Only a result produced by this harness may be fetched");
    assert.equal(init.signal, pending.record.signal);
    results.delete(String(url));
    if (pending.lost) {
      assert.equal(
        pending.record.result.ok,
        true,
        "Response loss occurs after the real commit succeeds",
      );
      return new Response("<html>synthetic missing ContentService result</html>", {
        status: 404,
        headers: { "Content-Type": "text/html" },
      });
    }
    return Response.json(pending.record.result, {
      status: pending.record.result.ok ? 200 : bridgeStatus,
    });
  });
  return { requests, logs };
}

for (const losses of [["reservation"], ["final"], ["reservation", "final"]])
  test(
    "Google login recovers a lost " +
      losses.join(" and ") +
      " commit response without duplicate auth writes",
    async (t) => {
      const h = traceHarness(),
        f = await fixture(h.store),
        pending = await f.auth.createPending(f.adminIdentity);
      configure(t, h, f.secret);
      const pendingKey = "pending/" + (await hash(pending)),
        rateKey = "rate/" + f.admin.id,
        accountKey = "account/" + f.admin.id;
      const before = {
        pending: read(h, pendingKey),
        rate: read(h, rateKey),
        account: read(h, accountKey),
        sessions: sessionKeys(h),
      };
      const { requests, logs } = transport(t, h, { lose: new Set(losses) }),
        auth = new SchoolAuth(new GoogleStore(), f.secret);
      const token = await auth.finish(pending, { key: f.issued.issuedKey });
      const commits = requests.filter((r) => r.phase),
        reservations = commits.filter((r) => r.phase === "reservation"),
        finals = commits.filter((r) => r.phase === "final");
      assert.equal(commits.length, 2 + losses.length);
      assert.equal(reservations.length, losses.includes("reservation") ? 2 : 1);
      assert.equal(finals.length, losses.includes("final") ? 2 : 1);
      for (const phase of [reservations, finals]) {
        for (const request of phase) {
          assert.equal(request.result.ok, true);
          assert.equal(request.result.data.committed, true);
          assert.equal(request.ledger.revision, 1);
        }
        if (phase.length === 2) {
          assert.deepEqual(
            phase[1].payload.data,
            phase[0].payload.data,
            "The durable request ID and every change are identical",
          );
          assert.notEqual(phase[1].payload.nonce, phase[0].payload.nonce);
          assert.notEqual(phase[1].envelope.signature, phase[0].envelope.signature);
          assert.equal(phase[1].signal, phase[0].signal, "Both attempts share one total deadline");
          assert.deepEqual(
            phase[1].ledger,
            phase[0].ledger,
            "The replay returns the receipt without rewriting it",
          );
          assert.deepEqual(phase[1].rate, phase[0].rate, "The rate counter is not written twice");
        }
      }
      assert.notEqual(reservations[0].payload.data.id, finals[0].payload.data.id);
      for (const reservation of reservations) {
        assert.equal(reservation.rate.revision, before.rate.revision + 1);
        assert.equal(reservation.rate.value.failures, 1);
      }
      assert.equal(read(h, rateKey).revision, before.rate.revision + 2);
      assert.equal(read(h, rateKey).value, null);
      assert.equal(read(h, pendingKey).revision, before.pending.revision + 1);
      assert.equal(read(h, pendingKey).value, null);
      assert.equal(read(h, accountKey).revision, before.account.revision + 1);
      const added = sessionKeys(h).filter((key) => !before.sessions.includes(key));
      assert.deepEqual(added, ["session/" + (await hash(token))]);
      assert.equal(read(h, added[0]).revision, 1);
      for (const final of finals)
        assert.equal(
          final.payload.data.changes.find((c) => c.key.startsWith("session/")).key,
          added[0],
          "A replay retains the initially generated session token",
        );
      assert.equal((await auth.session(token)).id, f.admin.id);
      assert.deepEqual(logs, []);
    },
  );

test("a real GAS final-CAS conflict remains a single failed attempt even with HTTP 404 content delivery", async (t) => {
  const h = traceHarness(),
    f = await fixture(h.store),
    pending = await f.auth.createPending(f.adminIdentity);
  configure(t, h, f.secret);
  const before = sessionKeys(h),
    pendingKey = "pending/" + (await hash(pending)),
    pendingBefore = read(h, pendingKey);
  const { requests } = transport(t, h, {
    bridgeStatus: 404,
    beforeCommit: ({ phase, attempt }) => {
      if (phase !== "final" || attempt !== 1) return;
      const account = read(h, "account/" + f.admin.id);
      h.context.traceCommit(h.config, {
        id: randomUUID(),
        changes: [
          {
            key: account.key,
            revision: account.revision,
            value: { ...account.value, credentialVersion: account.value.credentialVersion + 1 },
          },
        ],
      });
    },
  });
  const auth = new SchoolAuth(new GoogleStore(), f.secret);
  await assert.rejects(
    () => auth.finish(pending, { key: f.issued.issuedKey }),
    (error) => error.status === 409,
  );
  const finals = requests.filter((r) => r.phase === "final");
  assert.equal(finals.length, 1);
  assert.deepEqual(finals[0].result, { ok: false, code: "CONFLICT" });
  assert.deepEqual(sessionKeys(h), before);
  assert.deepEqual(read(h, pendingKey), pendingBefore);
  assert.equal(read(h, "rate/" + f.admin.id).value.failures, 1);
});
