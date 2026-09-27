import { traceConfig } from "./config";
import { GoogleStore } from "./store";
import { d1SchoolStore } from "./d1-runtime";
import { SchoolAuth } from "./auth";
import { SchoolService } from "./service";
import { TraceError } from "./model";
import { ZodError } from "zod";
export const sessionCookie = "__Host-trace-session",
  deviceCookie = "__Host-trace-device",
  pendingCookie = "__Host-trace-pending",
  oauthCookie = "__Host-trace-oauth";
export const cookie = (name: string, value: string, seconds?: number) =>
  name +
  "=" +
  value +
  "; Path=/; Secure; HttpOnly; SameSite=Lax" +
  (seconds === undefined ? "" : "; Max-Age=" + seconds);
export function readCookie(request: Request, name: string) {
  return (
    request.headers
      .get("cookie")
      ?.split(";")
      .map((s) => s.trim())
      .find((s) => s.startsWith(name + "="))
      ?.slice(name.length + 1) || ""
  );
}
export function context() {
  const config = traceConfig(),
    store = config.storage === "d1" ? d1SchoolStore() : new GoogleStore();
  return {
    config,
    store,
    auth: new SchoolAuth(store, config.secret),
    service: new SchoolService(store, config.secret),
  };
}
export function writeOrigin(request: Request) {
  const c = traceConfig();
  if (
    new URL(request.url).origin !== c.origin ||
    request.headers.get("origin") !== c.origin ||
    request.headers.get("sec-fetch-site") === "cross-site"
  )
    throw new TraceError("TRACE 화면에서 다시 실행하세요.", 403);
}
export const json = (data: unknown, status = 200) =>
  Response.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
  });
export function failure(error: unknown) {
  return json(
    {
      ...(error instanceof TraceError && error.code ? { code: error.code } : {}),
      error:
        error instanceof ZodError
          ? "입력 내용을 확인하세요."
          : error instanceof TraceError
            ? error.message
            : "처리하지 못했습니다. 입력을 보존하고 다시 시도하세요.",
    },
    error instanceof TraceError ? error.status : error instanceof ZodError ? 400 : 503,
  );
}
export async function body(request: Request, max = 128000) {
  if (!request.body) throw new TraceError("입력 내용이 없습니다.");
  const reader = request.body.getReader(),
    chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) {
      await reader.cancel();
      throw new TraceError("입력 내용이 너무 큽니다.", 413);
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    bytes.set(c, at);
    at += c.length;
  }
  return bytes;
}
export async function parseBody(request: Request, max = 128000) {
  try {
    return JSON.parse(new TextDecoder().decode(await body(request, max)));
  } catch (e) {
    if (e instanceof TraceError) throw e;
    throw new TraceError("입력 내용을 확인하세요.");
  }
}
