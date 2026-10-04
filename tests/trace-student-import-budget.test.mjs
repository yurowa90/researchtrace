import test from "node:test";
import assert from "node:assert/strict";
import { hash } from "../lib/trace/crypto.ts";
import {
  ready,
  routeEnvironment,
  request,
  origin,
  endpoint,
} from "./trace-student-import-helper.mjs";

// Model the normal Apps Script POST -> ContentService GET transport, rather
// than counting one signed RPC as one external fetch. No network is used.
async function cohort(t) {
  const x = await ready(900);
  const candidates = await Promise.all(
    Array.from({ length: 900 }, async (_, index) => {
      const grade = Math.floor(index / 300) + 1;
      const classNumber = Math.floor((index % 300) / 30) + 1;
      const number = `${grade}${String(classNumber).padStart(2, "0")}${String((index % 30) + 1).padStart(2, "0")}`;
      return {
        id: await hash("synthetic-import-budget/" + number),
        name: "가상명부" + number,
        number,
        grade,
        className: `${classNumber}반`,
        year: 2026,
        status: "active",
        accountId: null,
      };
    }),
  );
  await x.change("directory", (directory) => {
    const numbers = new Set(directory.students.map((student) => student.number));
    return {
      ...directory,
      students: directory.students.concat(
        candidates
          .filter((student) => !numbers.has(student.number))
          .slice(0, 900 - directory.students.length),
      ),
    };
  });
  assert.equal((await x.svc.directory()).value.students.length, 900);
  routeEnvironment(t, x.f, x.h);
  const pending = new Map();
  const operations = [];
  let fetches = 0;
  t.mock.method(globalThis, "fetch", async (url, init) => {
    fetches++;
    assert.ok(fetches <= 50, "synthetic external-fetch budget exceeded");
    assert.equal(init.redirect, "manual");
    const address = String(url);
    if (address === endpoint) {
      const payload = JSON.parse(JSON.parse(init.body).payload);
      operations.push(payload);
      const data = JSON.parse(x.h.context.doPost({ postData: { contents: init.body } }).text);
      const location =
        "https://script.googleusercontent.com/macros/echo?synthetic=" + operations.length;
      pending.set(location, data);
      return new Response(null, { status: 302, headers: { location } });
    }
    assert.equal(init.method, "GET");
    assert.ok(pending.has(address), "only the fixture redirect may be followed");
    const result = pending.get(address);
    pending.delete(address);
    return Response.json(result);
  });
  return { x, operations, fetches: () => fetches };
}

for (const action of ["list", "import"])
  test(`900-source / 900-student ${action} stays within the normal redirected transport budget`, async (t) => {
    const { x, operations, fetches } = await cohort(t);
    const { GET, POST } = await import("../app/api/trace/student-files/route.ts");
    const response =
      action === "list"
        ? await GET(
            new Request(origin + "/api/trace/student-files?action=list&year=2026", {
              headers: { cookie: "__Host-trace-session=" + x.f.adminToken },
            }),
          )
        : await POST(request(x.f.adminToken, "", { action: "import", ...x.input() }));
    const result = await response.json();
    assert.equal(
      response.status,
      200,
      JSON.stringify({ result, fetches: fetches(), rpcs: operations.length }),
    );
    if (action === "list") assert.equal(result.items.length, 900);
    else {
      assert.equal(result.saved, true);
      assert.equal((await x.attachments()).length, 1);
    }
    const pages = operations.filter(
      (operation) =>
        operation.operation === "trace.studentFiles" && operation.data.action === "list",
    );
    assert.equal(pages.length, 9);
    assert.equal(fetches(), operations.length * 2);
    assert.ok(fetches() <= 50);
    t.diagnostic(
      JSON.stringify({
        syntheticOnly: true,
        action,
        students: 900,
        sources: 900,
        signedRpcs: operations.length,
        externalFetches: fetches(),
      }),
    );
  });
