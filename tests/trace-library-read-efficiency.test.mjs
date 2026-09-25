import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { libraryFixture } from "./trace-library-fixture.mjs";

function observeVersionReads(h) {
  const read = h.context.traceRead,
    keys = [];
  h.context.traceRead = (...args) => {
    if (args[1].startsWith("library-version/")) keys.push(args[1]);
    return read(...args);
  };
  return {
    keys,
    reset: () => {
      keys.length = 0;
    },
  };
}
async function seed(h, entries) {
  const changes = entries.flatMap(
    ({
      id,
      published = true,
      audience = "school",
      versionAudience = audience,
      latest = 1,
      missing = false,
    }) => [
      {
        key: "library/" + id,
        revision: 0,
        value: { id, published, audience, latest, present: true },
      },
      ...(latest && !missing
        ? [
            {
              key: "library-version/" + id + "/" + latest,
              revision: 0,
              value: {
                id,
                number: latest,
                audience: versionAudience,
                title: id,
                university: "가상대학교",
                category: "모집요강",
                admissionYear: 2027,
              },
            },
          ]
        : []),
    ],
  );
  for (let i = 0; i < changes.length; i += 100)
    await h.store.commit({ id: randomUUID(), changes: changes.slice(i, i + 100) });
}
const versionKeys = (ids) => ids.map((id) => "library-version/" + id + "/1");
const itemIds = (page) => page.items.map((item) => item.id);

test("list skips metadata-denied version reads while retaining version-level ACLs and admin visibility", async () => {
  const { h, f, s, t, rpc } = await libraryFixture();
  await seed(h, [
    { id: "unpublished", published: false },
    { id: "teacher-only", audience: "teachers" },
    { id: "school-open" },
    { id: "version-teacher-only", versionAudience: "teachers" },
    { id: "missing-latest", missing: true },
    { id: "no-latest", latest: 0 },
  ]);
  const observed = observeVersionReads(h);
  for (const [actor, perspective] of [
    [s.account, undefined],
    [f.admin, "student"],
  ]) {
    observed.reset();
    assert.deepEqual(itemIds(rpc(actor, { action: "list", perspective })), ["school-open"]);
    assert.deepEqual(
      observed.keys,
      versionKeys(["school-open", "version-teacher-only", "missing-latest"]),
    );
  }
  for (const [actor, perspective] of [
    [t.account, undefined],
    [f.admin, "teacher:" + t.account.id],
  ]) {
    observed.reset();
    assert.deepEqual(itemIds(rpc(actor, { action: "list", perspective })), [
      "teacher-only",
      "school-open",
      "version-teacher-only",
    ]);
    assert.deepEqual(
      observed.keys,
      versionKeys(["teacher-only", "school-open", "version-teacher-only", "missing-latest"]),
    );
  }
  observed.reset();
  const admin = rpc(f.admin, { action: "list" });
  assert.deepEqual(itemIds(admin), [
    "unpublished",
    "teacher-only",
    "school-open",
    "version-teacher-only",
    "missing-latest",
    "no-latest",
  ]);
  assert.deepEqual(
    observed.keys,
    versionKeys([
      "unpublished",
      "teacher-only",
      "school-open",
      "version-teacher-only",
      "missing-latest",
    ]),
  );
  assert.equal(admin.items.find((item) => item.id === "missing-latest").number, 0);
  assert.equal(admin.items.find((item) => item.id === "no-latest").number, 0);
});

test("publication, withdrawal and audience transitions take effect on the next list without denied version reads", async () => {
  const { h, f, s, t, rpc, upload, scan, input } = await libraryFixture(),
    source = upload();
  scan();
  rpc(f.admin, input(source.id));
  const observed = observeVersionReads(h);
  function check(actor, perspective, number) {
    observed.reset();
    const page = rpc(actor, { action: "list", perspective });
    assert.deepEqual(
      page.items.map((item) => item.number),
      number ? [number] : [],
    );
    assert.deepEqual(observed.keys, number ? ["library-version/" + source.id + "/" + number] : []);
  }
  check(s.account, undefined, 1);
  const row = h.context.traceRead(h.config, "library/" + source.id);
  rpc(f.admin, {
    action: "withdraw",
    id: source.id,
    revision: row.revision,
    requestId: randomUUID(),
  });
  check(s.account, undefined, 0);
  check(t.account, undefined, 0);
  check(f.admin, "student", 0);
  rpc(f.admin, input(source.id, { audience: "teachers" }));
  check(s.account, undefined, 0);
  check(f.admin, "student", 0);
  check(t.account, undefined, 2);
  rpc(f.admin, input(source.id, { audience: "school" }));
  check(s.account, undefined, 3);
  check(f.admin, "student", 3);
  check(t.account, undefined, 3);
});

test("account, credential and student eligibility revocation rejects before reading any library version", async () => {
  const { h, f, s, t, rpc } = await libraryFixture();
  await seed(h, [{ id: "school-open" }]);
  const observed = observeVersionReads(h);
  async function change(key, update) {
    const row = await h.store.get(key);
    update(row.value);
    await h.store.commit({ id: randomUUID(), changes: [row] });
    observed.reset();
  }
  await change("account/" + t.account.id, (account) => {
    account.active = false;
  });
  assert.throws(() => rpc(t.account, { action: "list" }), /FORBIDDEN/);
  assert.throws(
    () => rpc(f.admin, { action: "list", perspective: "teacher:" + t.account.id }),
    /FORBIDDEN/,
  );
  assert.deepEqual(observed.keys, []);
  await change("account/" + s.account.id, (account) => {
    account.credentialVersion++;
  });
  assert.throws(() => rpc(s.account, { action: "list" }), /FORBIDDEN/);
  assert.deepEqual(observed.keys, []);
  await change("account/" + s.account.id, (account) => {
    account.credentialVersion = s.account.credentialVersion;
  });
  await change("directory", (directory) => {
    directory.students.find((student) => student.id === s.student.id).status = "graduated";
  });
  assert.throws(() => rpc(s.account, { action: "list" }), /FORBIDDEN/);
  assert.deepEqual(observed.keys, []);
});

test("denied entries still count toward the 500-row scan bound and continuation starts at the next row", async () => {
  const { h, f, s, rpc } = await libraryFixture();
  const denied = Array.from({ length: 500 }, (_, i) => ({
    id: "denied-" + i,
    ...(i % 2 ? { audience: "teachers" } : { published: false }),
  }));
  const visible = Array.from({ length: 26 }, (_, i) => ({ id: "visible-" + i }));
  await seed(h, [...denied, ...visible]);
  const observed = observeVersionReads(h);
  for (const [actor, perspective] of [
    [s.account, undefined],
    [f.admin, "student"],
  ]) {
    observed.reset();
    const first = rpc(actor, { action: "list", perspective });
    assert.deepEqual(first.items, []);
    assert.equal(first.nextCursor, 502);
    assert.deepEqual(observed.keys, []);
    const second = rpc(actor, { action: "list", perspective, cursor: first.nextCursor });
    assert.deepEqual(
      itemIds(second),
      visible.slice(0, 25).map((item) => item.id),
    );
    assert.equal(second.nextCursor, 527);
    assert.deepEqual(observed.keys, versionKeys(visible.slice(0, 25).map((item) => item.id)));
    observed.reset();
    const third = rpc(actor, { action: "list", perspective, cursor: second.nextCursor });
    assert.deepEqual(itemIds(third), ["visible-25"]);
    assert.equal(third.nextCursor, null);
    assert.deepEqual(observed.keys, versionKeys(["visible-25"]));
  }
});

test("25-item pages preserve mixed-row cursors and never read unpublished latest versions", async () => {
  const { h, s, rpc } = await libraryFixture();
  const entries = Array.from({ length: 26 }, (_, i) => [
    { id: "hidden-" + i, published: false },
    { id: "visible-" + i },
  ]).flat();
  await seed(h, entries);
  const observed = observeVersionReads(h);
  const first = rpc(s.account, { action: "list" });
  assert.deepEqual(
    itemIds(first),
    Array.from({ length: 25 }, (_, i) => "visible-" + i),
  );
  assert.equal(first.nextCursor, 52);
  assert.deepEqual(observed.keys, versionKeys(itemIds(first)));
  observed.reset();
  const second = rpc(s.account, { action: "list", cursor: first.nextCursor });
  assert.deepEqual(itemIds(second), ["visible-25"]);
  assert.equal(second.nextCursor, null);
  assert.deepEqual(observed.keys, versionKeys(["visible-25"]));
});
