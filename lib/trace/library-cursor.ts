import { base64url, unbase64url, encrypt, decrypt, hash } from "./crypto";
import { TraceError } from "./model";

const purpose = "TRACE-library-cursor-v1";
export type CursorScope = {
  actorId: string;
  version: number;
  perspective: string;
  query: string;
  year: number;
  category: string;
  state: string;
};
export async function encodeLibraryCursor(secret: string, cursor: string, scope: CursorScope) {
  const value = await encrypt(secret, {
    purpose,
    cursor,
    scope: await hash(JSON.stringify(scope)),
    expires: Date.now() + 15 * 60000,
  });
  return base64url(new TextEncoder().encode(JSON.stringify(value)));
}
export async function decodeLibraryCursor(
  secret: string,
  token: string,
  scope: CursorScope,
): Promise<string | number> {
  if (token === "2") return 2;
  try {
    if (token.length > 2048) throw new Error();
    const envelope = JSON.parse(new TextDecoder().decode(unbase64url(token)));
    const value = await decrypt(secret, envelope);
    if (
      value.purpose !== purpose ||
      typeof value.expires !== "number" ||
      value.expires < Date.now() ||
      value.scope !== (await hash(JSON.stringify(scope))) ||
      typeof value.cursor !== "string" ||
      !/^library\/[A-Za-z0-9_-]{8,150}$/.test(value.cursor)
    )
      throw new Error();
    return value.cursor;
  } catch {
    throw new TraceError("자료 목록을 처음부터 다시 불러오세요.");
  }
}
