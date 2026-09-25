const enc = new TextEncoder();
export function base64url(bytes: Uint8Array) {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
export function unbase64url(s: string) {
  if (!/^[A-Za-z0-9_-]+$/.test(s)) throw new Error("Invalid encoding");
  return Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
}
export const randomKey = () => base64url(crypto.getRandomValues(new Uint8Array(32)));
export const hash = async (text: string | Uint8Array) =>
  base64url(
    new Uint8Array(
      await crypto.subtle.digest(
        "SHA-256",
        (typeof text === "string" ? enc.encode(text) : text) as BufferSource,
      ),
    ),
  );
export async function mac(secret: string, purpose: string, value: string) {
  const k = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return base64url(
    new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(purpose + "\n" + value))),
  );
}
export function equal(a: string, b: string) {
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++)
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}
export async function seal(secret: string, purpose: string, data: object) {
  const body = base64url(enc.encode(JSON.stringify(data)));
  return body + "." + (await mac(secret, purpose, body));
}
export async function open<T>(secret: string, purpose: string, token: string): Promise<T | null> {
  try {
    if (token.length > 8000) return null;
    const [body, signature, extra] = token.split(".");
    if (
      extra !== undefined ||
      !body ||
      !signature ||
      !equal(signature, await mac(secret, purpose, body))
    )
      return null;
    return JSON.parse(new TextDecoder().decode(unbase64url(body))) as T;
  } catch {
    return null;
  }
}
export async function encrypt(secret: string, value: unknown) {
  const key = await crypto.subtle.importKey(
    "raw",
    await crypto.subtle.digest("SHA-256", enc.encode(secret)),
    "AES-GCM",
    false,
    ["encrypt"],
  );
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: enc.encode("TRACE-auth-recovery-v1") },
    key,
    enc.encode(JSON.stringify(value)),
  );
  return {
    format: "TRACE-auth-recovery-v1",
    iv: base64url(iv),
    data: base64url(new Uint8Array(ciphertext)),
  };
}
export async function decrypt(
  secret: string,
  envelope: { format: string; iv: string; data: string },
) {
  if (envelope.format !== "TRACE-auth-recovery-v1") throw new Error("Invalid recovery format");
  const key = await crypto.subtle.importKey(
    "raw",
    await crypto.subtle.digest("SHA-256", enc.encode(secret)),
    "AES-GCM",
    false,
    ["decrypt"],
  );
  const result = await crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv: unbase64url(envelope.iv) as BufferSource,
      additionalData: enc.encode(envelope.format),
    },
    key,
    unbase64url(envelope.data) as BufferSource,
  );
  return JSON.parse(new TextDecoder().decode(result));
}
