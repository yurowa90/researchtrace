import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { traceHarness } from "./trace-script-harness.mjs";
import { fixture } from "./trace-fixture.mjs";
export async function libraryFixture() {
  const h = traceHarness(),
    f = await fixture(h.store),
    s = await f.register("library-student"),
    t = await f.register("library-teacher", "teacher");
  const rpc = (actor, value) =>
    h.rpc("trace.library", { ...value, actorId: actor.id, version: actor.credentialVersion });
  const upload = (
    name = "guide.pdf",
    parent = h.folders.get("references"),
    content = "%PDF-reference-one",
  ) => parent.createFile({ name, data: Buffer.from(content) });
  function scan() {
    const id = randomUUID();
    rpc(f.admin, { action: "scan-start", id });
    let result;
    for (let i = 0; i < 500; i++) {
      result = rpc(f.admin, { action: "scan-step", id });
      if (result.status === "complete") break;
    }
    assert.equal(result.status, "complete");
    return result;
  }
  function input(id, extra = {}) {
    const row = h.context.traceRead(h.config, "library/" + id);
    return {
      action: "publish",
      id,
      requestId: randomUUID(),
      revision: row.revision,
      fingerprint: row.value.fingerprint,
      title: "대학 공개자료",
      university: "가상대학교",
      category: "모집요강",
      admissionYear: 2027,
      sourceUrl: "https://university.example.test/admission",
      checkedAt: "2026-09-19",
      notes: "공식 자료를 확인하고 참고하세요.",
      audience: "school",
      ...extra,
    };
  }
  return { h, f, s, t, rpc, upload, scan, input };
}
