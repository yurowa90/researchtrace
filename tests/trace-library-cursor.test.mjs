import test from "node:test";
import assert from "node:assert/strict";
import { encodeLibraryCursor, decodeLibraryCursor } from "../lib/trace/library-cursor.ts";
import { randomKey, unbase64url } from "../lib/trace/crypto.ts";
const scope = {
  actorId: "synthetic-student",
  version: 1,
  perspective: "",
  query: "",
  year: 0,
  category: "",
  state: "",
};
test("D1 cursor hides source IDs and is bound to viewer, credentials, perspective and search", async () => {
  const secret = randomKey(),
    source = "library/unpublished-synthetic-source",
    token = await encodeLibraryCursor(secret, source, scope);
  assert.equal(await decodeLibraryCursor(secret, token, scope), source);
  assert.equal(new TextDecoder().decode(unbase64url(token)).includes(source), false);
  for (const change of [
    { actorId: "another-student" },
    { version: 2 },
    { perspective: "student" },
    { query: "changed" },
    { year: 2027 },
    { category: "new" },
    { state: "pending" },
  ])
    await assert.rejects(
      () => decodeLibraryCursor(secret, token, { ...scope, ...change }),
      (e) => e.status === 400,
    );
  await assert.rejects(
    () => decodeLibraryCursor(randomKey(), token, scope),
    (e) => e.status === 400,
  );
  await assert.rejects(
    () => decodeLibraryCursor(secret, source, scope),
    (e) => e.status === 400,
  );
  assert.equal(await decodeLibraryCursor(secret, "2", scope), 2);
});
test("D1 cursor refuses tampering and expiration without exposing source or token", async () => {
  const secret = randomKey(),
    token = await encodeLibraryCursor(secret, "library/synthetic-source", scope);
  await assert.rejects(
    () => decodeLibraryCursor(secret, token.slice(0, -10) + "corrupted", scope),
    (e) => e.status === 400 && !e.message.includes("synthetic"),
  );
  const now = Date.now;
  try {
    Date.now = () => now() + 16 * 60000;
    await assert.rejects(
      () => decodeLibraryCursor(secret, token, scope),
      (e) => e.status === 400,
    );
  } finally {
    Date.now = now;
  }
});
