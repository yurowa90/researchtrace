import assert from "node:assert/strict";
import test from "node:test";
import { validateCustomKey } from "../lib/trace/key-policy.ts";

// 3-A1: 관리자가 학생 인증키를 직접 정할 때의 검사(2026-09-26 사용자 결정).
// 8자 이상, 자동 생성과 같은 36자 집합(헷갈리는 글자·입력하기 어려운 기호 제외), 숫자·영문·기호 혼합,
// 학번·이름 포함 금지, 흔한 단어·자판 연속·순차·반복 금지. 대소문자와 공백은 정규화한 뒤 검사한다.
// 결과는 { ok: true } 또는 { ok: false, reason }뿐이며 입력값을 되풀이하지 않는다.
// 검사 순서가 사유를 정한다: length → charset → classes → contains_number → contains_name
// → common → keyboard → sequence → repeat. 학생 이름·학번은 가상이다.

const context = { year: 2026, number: "32748", name: "한가람" };

test("administrator-chosen keys that look random are accepted", () => {
  for (const key of ["q8?vend!w", "zk4&pr7x", "ZK4&PR7X", " zk4& pr7x ", "mu7?raven&hq"]) {
    const result = validateCustomKey(key, context);
    assert.deepEqual(result, { ok: true }, key);
  }
});

test("administrator-chosen keys are rejected with the first failing reason and never echoed", () => {
  const cases = [
    ["ab2!", "length"],
    ["k7m?".repeat(17), "length"],
    ["k7m?4tx가", "charset"],
    ["k7m?4tx0", "charset"],
    ["k7m?4tx1", "charset"],
    ["k7m?4txi", "charset"],
    ["k7m?4txl", "charset"],
    ["k7m?4txo", "charset"],
    ["k7m#4txa", "charset"],
    ["k7m\\4txa", "charset"],
    ['k7m"4txa', "charset"],
    ["k7m-4txa", "charset"],
    ["abcdefgh", "classes"],
    ["abcd2345", "classes"],
    ["kxmp?tzq", "classes"],
    ["k7mp4tzq", "classes"],
    ["x32748!ab", "contains_number"],
    ["gksrkfkak7!", "contains_name"],
    ["Rkfkak9!", "contains_name"],
    ["hangaram7!", "contains_name"],
    ["xgaram7?", "contains_name"],
    ["teacher7!", "common"],
    ["m@ster9?", "common"],
    ["qwer7!zk", "keyboard"],
    ["x9?fghjm", "keyboard"],
    ["abcd9!xz", "sequence"],
    ["2345!kxm", "sequence"],
    ["k9!zyxwq", "sequence"],
    ["aaa7!bcd", "repeat"],
    ["k7!mk7!m", "repeat"],
  ];
  for (const [key, reason] of cases) {
    const result = validateCustomKey(key, context);
    assert.deepEqual(result, { ok: false, reason }, key);
    const text = JSON.stringify(result);
    assert.ok(!text.includes(key.trim()) && !text.includes(key.trim().toLowerCase()), key);
  }
});

test("name checks cover the full name and the given name in two keyboard and romanized forms", () => {
  // 한가람 → 두벌식 gksrkfkak, 성을 뺀 가람 → rkfkak, 로마자 기본형 hangaram·garam.
  // 변환 결과가 4자보다 짧으면 검사하지 않는다(두 글자 이름의 이름 부분 등).
  assert.deepEqual(validateCustomKey("zk4&gksrkfkak", context), {
    ok: false,
    reason: "contains_name",
  });
  assert.deepEqual(validateCustomKey("garam4&z", { ...context, name: "나가람" }), {
    ok: false,
    reason: "contains_name",
  });
  assert.deepEqual(validateCustomKey("zk4&ramq", { ...context, name: "가람" }), { ok: true });
  assert.deepEqual(validateCustomKey("zk4&rkfkak", { ...context, name: "가람" }), {
    ok: false,
    reason: "contains_name",
  });
});
