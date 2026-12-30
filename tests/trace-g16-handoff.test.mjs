import assert from "node:assert/strict";
import test from "node:test";
import { fixture } from "./trace-fixture.mjs";

test("G16: a replacement teacher inherits student work and published feedback, but no counseling access or authorship", async () => {
  const f = await fixture();
  const student = await f.register("g16-student");
  const outgoing = await f.register("g16-outgoing", "teacher");
  const continuing = await f.register("g16-continuing", "teacher");
  const incoming = await f.register("g16-incoming", "teacher");
  const group = await f.group([outgoing, continuing], [student]);
  const sid = student.student.id;
  const view = (who) => f.service.view(who.account, sid);
  const history = (who, id) => f.service.history(who.account, sid, id, 1);
  const bodies = async (who) => (await view(who)).document.entries.map((e) => e.body).sort();

  const question = crypto.randomUUID();
  const note = crypto.randomUUID();
  const feedback = crypto.randomUUID();
  const initial = "빛이 물에 들어가면 어떻게 될까?";
  const privateNote = "개별 상담에서 확인할 사항";
  const sharedNote = "공동 지도 시 준비할 자료";
  const draft = "질문을 구체화할 예시 검토 중";
  const published = "입사각을 바꿀 때 굴절각이 어떻게 달라질지 질문해 보세요.";
  await f.write(student, student, "question", { body: initial }, question);
  await f.write(outgoing, student, "counseling", { body: privateNote }, note);
  await f.write(outgoing, student, "counseling", {
    id: note,
    revision: 1,
    sharedWith: [continuing.account.id],
    body: sharedNote,
  });
  await f.write(outgoing, student, "feedback", { body: draft }, feedback);
  await f.write(outgoing, student, "feedback", {
    id: feedback,
    revision: 1,
    feedbackPublication: "published",
    body: published,
  });
  assert.equal((await history(outgoing, note)).body, privateNote);
  assert.equal((await history(outgoing, feedback)).body, draft);
  await assert.rejects(() => view(incoming), { status: 404 });
  const studentBefore = await view(student);

  await f.group([continuing, incoming], [student], group);
  await assert.rejects(() => view(outgoing), { status: 404 });
  await assert.rejects(() => history(outgoing, note), { status: 404 });
  const withdraw = (who) =>
    f.write(who, student, "feedback", {
      id: feedback,
      revision: 2,
      feedbackPublication: "withdrawn",
    });
  await assert.rejects(() => withdraw(outgoing), { status: 404 });
  await assert.rejects(() => withdraw(incoming), { status: 403 });
  await assert.rejects(
    () => f.write(incoming, student, "question", { id: question, revision: 1 }),
    { status: 403 },
  );
  assert.deepEqual(await view(student), studentBefore);

  const revised = "입사각이 커지면 굴절각도 커질까?";
  await f.write(student, student, "question", { id: question, revision: 1, body: revised });
  const followUp = "두 각을 표로 정리한 뒤 예상과 비교해 보세요.";
  await f.write(incoming, student, "feedback", {
    body: followUp,
    feedbackPublication: "published",
  });
  for (const who of [student, incoming, continuing]) {
    const expected = [revised, published, followUp];
    if (who === continuing) expected.push(sharedNote);
    assert.deepEqual(await bodies(who), expected.sort());
    assert.equal((await history(who, question)).body, initial);
    // Even the named recipient cannot read the version from before sharing.
    await assert.rejects(() => history(who, note), { status: 404 });
    await assert.rejects(() => history(who, feedback), { status: 404 });
  }
  await assert.rejects(() => history(outgoing, question), { status: 404 });
});
