import assert from "node:assert/strict";
import test from "node:test";
import {
  KEY_ALPHABET,
  KEY_DIGITS,
  KEY_LETTERS,
  KEY_SYMBOLS,
  canonicalStudentKey,
  randomLoginKey,
} from "../lib/trace/key-policy.ts";

// 3-A1: 학생 인증키는 헷갈리는 글자(0 1 i l o, 대문자)와 입력하기 어려운 기호를 뺀 36자로 만든 8자리다.
// 숫자·영문·기호가 모두 들어가야 하며, 입력할 때 대소문자와 공백은 구분하지 않는다.
// 무작위 추출은 편향 없는 거절 표집이고, 세 종류가 모두 없으면 8자 초안을 통째로 버린다.

const classOf = (c) =>
  KEY_DIGITS.includes(c) ? "digit" : KEY_LETTERS.includes(c) ? "letter" : "symbol";

test("the key alphabet has 36 unambiguous characters in three classes", () => {
  assert.equal(KEY_DIGITS, "23456789");
  assert.equal(KEY_LETTERS, "abcdefghjkmnpqrstuvwxyz");
  assert.equal(KEY_SYMBOLS, "!?@&/");
  assert.equal(KEY_ALPHABET, KEY_DIGITS + KEY_LETTERS + KEY_SYMBOLS);
  assert.equal(new Set(KEY_ALPHABET).size, 36);
  for (const c of "01ilo") assert.ok(!KEY_ALPHABET.includes(c), c);
  assert.doesNotMatch(KEY_ALPHABET, /[A-Z]/);
});

test("generated keys mix three classes and match the conditional uniform distribution", () => {
  const N = 5000;
  const counts = new Map([...KEY_ALPHABET].map((c) => [c, 0]));
  const perClass = { digit: 0, letter: 0, symbol: 0 };
  const seen = new Set();
  for (let i = 0; i < N; i++) {
    const key = randomLoginKey();
    assert.equal(typeof key, "string");
    assert.equal(key.length, 8);
    const classes = new Set();
    for (const c of key) {
      assert.ok(counts.has(c), "unexpected character");
      counts.set(c, counts.get(c) + 1);
      perClass[classOf(c)]++;
      classes.add(classOf(c));
    }
    assert.equal(classes.size, 3);
    seen.add(key);
  }
  // 1.6×10^12개 공간에서 5,000개가 겹칠 확률은 무시할 만하다.
  assert.equal(seen.size, N);

  // 이론값: 세 종류가 모두 든 8자 키가 균등하게 뽑히면 키 하나에 든 종류별 글자 수의 기댓값은
  // 다항 분포를 (숫자≥1, 영문≥1, 기호≥1) 조건으로 제한해 계산한다(기호 약 1.55, 숫자 약 1.95, 영문 약 4.50).
  const size = { digit: 8, letter: 23, symbol: 5 };
  const fact = (n) => (n <= 1 ? 1 : n * fact(n - 1));
  let total = 0;
  const weighted = { digit: 0, letter: 0, symbol: 0 };
  for (let d = 1; d <= 6; d++)
    for (let l = 1; d + l <= 7; l++) {
      const s = 8 - d - l;
      const w =
        (fact(8) / (fact(d) * fact(l) * fact(s))) *
        size.digit ** d *
        size.letter ** l *
        size.symbol ** s;
      total += w;
      weighted.digit += d * w;
      weighted.letter += l * w;
      weighted.symbol += s * w;
    }
  for (const kind of ["digit", "letter", "symbol"]) {
    const expected = (N * weighted[kind]) / total;
    assert.ok(
      Math.abs(perClass[kind] - expected) < expected * 0.05,
      `${kind}: ${perClass[kind]} vs ${expected.toFixed(0)}`,
    );
    // 같은 종류 안에서는 글자마다 균등해야 한다(±20%).
    const members = [...KEY_ALPHABET].filter((c) => classOf(c) === kind);
    const mean = perClass[kind] / members.length;
    for (const c of members)
      assert.ok(Math.abs(counts.get(c) - mean) < mean * 0.2, `${c}: ${counts.get(c)} vs ${mean}`);
  }
});

test("rejection sampling skips bytes 252 to 255 and redraws drafts missing a class", () => {
  const at = (c) => KEY_ALPHABET.indexOf(c);
  const supply = (values) => {
    let i = 0;
    const next = () => {
      if (i >= values.length) throw new Error("byte supply exhausted");
      return values[i++];
    };
    return { next, used: () => i };
  };
  // 첫 초안: 8자가 모두 영문이어서 버린다.
  const lettersOnly = [..."abcdefgh"].map(at);
  // 둘째 초안: 숫자·영문뿐이라 기호가 없어 버린다(36의 배수를 더해도 같은 글자다).
  const noSymbol = [..."k7m2x3qz"].map((c, i) => at(c) + 36 * (i % 7));
  // 마지막 초안: 252~255 사이사이에 끼워도 글자로 쓰이지 않는다.
  const valid = [
    at("k"),
    252,
    at("7") + 36,
    253,
    at("?") + 72,
    254,
    at("m") + 216,
    255,
    at("2"),
    at("x") + 180,
    at("@"),
    at("q") + 108,
  ];
  const bytes = supply([...lettersOnly, ...noSymbol, ...valid]);
  assert.equal(randomLoginKey(bytes.next), "k7?m2x@q");
  assert.equal(bytes.used(), lettersOnly.length + noSymbol.length + valid.length);
});

test("canonicalStudentKey folds ASCII case, whitespace and full-width forms", () => {
  assert.equal(canonicalStudentKey("K7M? 4TX@"), "k7m?4tx@");
  assert.equal(canonicalStudentKey("\tk7m?\n 4tx@ "), "k7m?4tx@");
  assert.equal(canonicalStudentKey("k7m?　4tx@"), "k7m?4tx@");
  assert.equal(canonicalStudentKey("k7m！ 4tx@"), "k7m!4tx@");
  assert.equal(canonicalStudentKey("Ｋ7m?4tx@"), "k7m?4tx@");
  // 문자 집합 검사는 하지 않는다. 하이픈과 비ASCII 글자는 그대로 남고, 대소문자 변환은 A~Z에만 한다.
  assert.equal(canonicalStudentKey("ab-12!xy"), "ab-12!xy");
  assert.equal(canonicalStudentKey("ÄB"), "Äb");
  assert.equal(canonicalStudentKey("x".repeat(64)), "x".repeat(64));
  for (const raw of ["x".repeat(65), "   ", "", null, 12345678, undefined])
    assert.equal(canonicalStudentKey(raw), null, String(raw));
});
