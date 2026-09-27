// 학생 인증키의 생성·정규화와 관리자 직접 지정 키의 정책을 검사한다.
export const KEY_DIGITS = "23456789";
export const KEY_LETTERS = "abcdefghjkmnpqrstuvwxyz";
export const KEY_SYMBOLS = "!?@&/";
export const KEY_ALPHABET = KEY_DIGITS + KEY_LETTERS + KEY_SYMBOLS;

function hasClasses(key: string) {
  return [KEY_DIGITS, KEY_LETTERS, KEY_SYMBOLS].every((chars) =>
    [...key].some((c) => chars.includes(c)),
  );
}

export function randomLoginKey(nextByte?: () => number): string {
  const buffer = new Uint8Array(64);
  let offset = buffer.length;
  const next =
    nextByte ??
    (() => {
      if (offset === buffer.length) {
        crypto.getRandomValues(buffer);
        offset = 0;
      }
      return buffer[offset++];
    });
  for (;;) {
    let key = "";
    while (key.length < 8) {
      const byte = next();
      if (byte < 252) key += KEY_ALPHABET[byte % 36];
    }
    if (hasClasses(key)) return key;
  }
}

export function canonicalStudentKey(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const key = raw
    .normalize("NFKC")
    .replace(/\s/g, "")
    .replace(/[A-Z]/g, (c) => c.toLowerCase());
  return key.length >= 1 && key.length <= 64 ? key : null;
}

export type CustomKeyReason =
  | "length"
  | "charset"
  | "classes"
  | "contains_number"
  | "contains_name"
  | "common"
  | "keyboard"
  | "sequence"
  | "repeat";
export type CustomKeyResult = { ok: true } | { ok: false; reason: CustomKeyReason };

const initials = [
  "r",
  "r",
  "s",
  "e",
  "e",
  "f",
  "a",
  "q",
  "q",
  "t",
  "t",
  "d",
  "w",
  "w",
  "c",
  "z",
  "x",
  "v",
  "g",
];
const vowels = [
  "k",
  "o",
  "i",
  "o",
  "j",
  "p",
  "u",
  "p",
  "h",
  "hk",
  "ho",
  "hl",
  "y",
  "n",
  "nj",
  "np",
  "nl",
  "b",
  "m",
  "ml",
  "l",
];
const finals = [
  "",
  "r",
  "r",
  "rt",
  "s",
  "sw",
  "sg",
  "e",
  "f",
  "fr",
  "fa",
  "fq",
  "ft",
  "fx",
  "fv",
  "fg",
  "a",
  "q",
  "qt",
  "t",
  "t",
  "d",
  "w",
  "c",
  "z",
  "x",
  "v",
  "g",
];
const romanInitials = [
  "g",
  "kk",
  "n",
  "d",
  "tt",
  "r",
  "m",
  "b",
  "pp",
  "s",
  "ss",
  "",
  "j",
  "jj",
  "ch",
  "k",
  "t",
  "p",
  "h",
];
const romanVowels = [
  "a",
  "ae",
  "ya",
  "yae",
  "eo",
  "e",
  "yeo",
  "ye",
  "o",
  "wa",
  "wae",
  "oe",
  "yo",
  "u",
  "wo",
  "we",
  "wi",
  "yu",
  "eu",
  "ui",
  "i",
];
const romanFinals = [
  "",
  "k",
  "k",
  "k",
  "n",
  "n",
  "n",
  "t",
  "l",
  "k",
  "m",
  "l",
  "l",
  "l",
  "p",
  "l",
  "m",
  "p",
  "p",
  "t",
  "t",
  "ng",
  "t",
  "t",
  "k",
  "t",
  "p",
  "t",
];

function nameForms(raw: string): string[] {
  const name = raw.normalize("NFC").replace(/\s/g, "");
  if (!/^[가-힣]+$/.test(name)) return [name.replace(/[^a-zA-Z]/g, "").toLowerCase()];
  const names = name.length >= 2 ? [name] : [];
  if (name.length >= 3) names.push(name.slice(1));
  return names.flatMap((value) => {
    let keyboard = "",
      roman = "";
    for (const c of value) {
      const syllable = c.charCodeAt(0) - 0xac00;
      const initial = Math.floor(syllable / 588);
      const vowel = Math.floor(syllable / 28) % 21;
      const final = syllable % 28;
      keyboard += initials[initial] + vowels[vowel] + finals[final];
      roman += romanInitials[initial] + romanVowels[vowel] + romanFinals[final];
    }
    return [keyboard, roman];
  });
}

const commonWords = [
  "password",
  "qwerty",
  "teacher",
  "student",
  "master",
  "secret",
  "sarang",
  "haksaeng",
  "sunsaeng",
  "trace",
  "hakgyo",
  "iloveyou",
  "admin",
  "school",
  "korea",
  "seoul",
  "letmein",
  "welcome",
];
const substitutions: Record<string, string> = {
  "@": "a",
  "4": "a",
  "3": "e",
  "5": "s",
  "7": "t",
  "8": "b",
  "9": "g",
  "!": "i",
};

export function validateCustomKey(
  raw: unknown,
  context: { year?: number; number: string; name: string },
): CustomKeyResult {
  const reject = (reason: CustomKeyReason): CustomKeyResult => ({ ok: false, reason });
  const key = canonicalStudentKey(raw);
  if (!key || key.length < 8) return reject("length");
  if ([...key].some((c) => !KEY_ALPHABET.includes(c))) return reject("charset");
  if (!hasClasses(key)) return reject("classes");
  if (/^[0-9]{5}$/.test(context.number) && key.includes(context.number))
    return reject("contains_number");
  if (nameForms(context.name).some((name) => name.length >= 4 && key.includes(name)))
    return reject("contains_name");
  const restored = key.replace(/[@435789!]/g, (c) => substitutions[c]);
  if (commonWords.some((word) => restored.includes(word))) return reject("common");
  const keyboardRows = ["qwertyuiop", "asdfghjkl", "zxcvbnm"].flatMap((row) => [
    row,
    [...row].reverse().join(""),
  ]);
  for (let i = 0; i <= key.length - 4; i++) {
    if (keyboardRows.some((row) => row.includes(key.slice(i, i + 4)))) return reject("keyboard");
  }
  for (let i = 0; i <= key.length - 4; i++) {
    const codes = [...key.slice(i, i + 4)].map((c) => c.charCodeAt(0));
    if ([1, -1].some((step) => codes.slice(1).every((code, j) => code - codes[j] === step)))
      return reject("sequence");
  }
  if (/(.)\1\1/.test(key)) return reject("repeat");
  for (let size = 1; size <= key.length / 2; size++) {
    if (key.length % size === 0 && key.slice(0, size).repeat(key.length / size) === key)
      return reject("repeat");
  }
  return { ok: true };
}
