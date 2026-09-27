import { runtimeValue } from "@/lib/site-runtime";
import { TraceError } from "./model";
export function traceEnabled() {
  return runtimeValue("TRACE_AUTH_MODE") === "google";
}
export function traceConfig() {
  const origin = String(runtimeValue("TRACE_PUBLIC_ORIGIN") || "");
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    throw new TraceError("학교 사이트의 연결 설정이 필요합니다.", 503);
  }
  if (url.protocol !== "https:" || url.origin !== origin || url.hostname.endsWith(".chatgpt.site"))
    throw new TraceError("Google 로그인용 외부 HTTPS 주소 설정이 필요합니다.", 503);
  const secret = String(runtimeValue("TRACE_AUTH_SECRET") || "");
  const googleClientId = String(runtimeValue("TRACE_GOOGLE_CLIENT_ID") || "");
  const googleClientSecret = String(runtimeValue("TRACE_GOOGLE_CLIENT_SECRET") || "");
  const endpoint = String(runtimeValue("TRACE_SCHOOL_GOOGLE_ENDPOINT") || "");
  const bridgeSecret = String(runtimeValue("TRACE_SCHOOL_GOOGLE_SECRET") || "");
  const storageId = String(runtimeValue("TRACE_SCHOOL_STORAGE_ID") || "");
  const storage = String(runtimeValue("TRACE_SCHOOL_STORAGE") || "google");
  if (
    !traceEnabled() ||
    secret.length < 43 ||
    !googleClientId.endsWith(".apps.googleusercontent.com") ||
    !googleClientSecret ||
    !/^[A-Za-z0-9_-]{20,100}$/.test(storageId) ||
    !["google", "d1"].includes(storage)
  )
    throw new TraceError("학교 사이트의 연결 설정이 필요합니다.", 503);
  if (
    storage === "google" &&
    (bridgeSecret.length < 40 ||
      !/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]{20,}\/exec$/.test(endpoint))
  )
    throw new TraceError("학교 사이트의 연결 설정이 필요합니다.", 503);
  return {
    origin,
    secret,
    googleClientId,
    googleClientSecret,
    endpoint,
    bridgeSecret,
    storageId,
    storage: storage as "google" | "d1",
    callback: origin + "/api/trace/auth/callback",
  };
}

export function studentLoginEnabled() {
  return runtimeValue("TRACE_STUDENT_LOGIN") === "id";
}
export function studentLoginFloorMs(storage: "google" | "d1") {
  const value = runtimeValue("TRACE_STUDENT_LOGIN_FLOOR_MS");
  if (typeof value === "string" && /^\d+$/.test(value) && Number(value) <= 10000)
    return Number(value);
  return storage === "google" ? 2500 : 400;
}
