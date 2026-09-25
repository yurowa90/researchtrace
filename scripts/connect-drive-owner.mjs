import { createServer } from "node:http";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { constants } from "node:fs";
import { open, mkdir, lstat, unlink } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";

export const REDIRECT_URI = "http://localhost:8977/oauth/drive/callback";
export const OWNER_SCOPES = Object.freeze([
  "openid",
  "email",
  "https://www.googleapis.com/auth/drive.readonly",
  "https://www.googleapis.com/auth/drive.file",
]);
const origin = "http://localhost:8977",
  callbackPath = "/oauth/drive/callback",
  startPath = "/oauth/drive/start";
const authorizationEndpoint = "https://accounts.google.com/o/oauth2/v2/auth";
const tokenEndpoint = "https://oauth2.googleapis.com/token";
const userinfoEndpoint = "https://openidconnect.googleapis.com/v1/userinfo";
const messages = {
  OWNER_EMAIL_REQUIRED: "Set TRACE_DRIVE_OWNER_EMAIL to the intended Drive owner before starting.",
  INVALID_CLIENT_FILE: "The private Google web client JSON is invalid.",
  CLIENT_REDIRECT_REQUIRED:
    "Register http://localhost:8977/oauth/drive/callback on the Google web client first.",
  PRIVATE_INPUT_REQUIRED: "The client file must be an owner-only regular file.",
  PRIVATE_OUTPUT_REQUIRED: "Use an owner-only output directory and a new output file.",
  OUTPUT_EXISTS: "The output file already exists and was not replaced.",
  SCOPE_MISMATCH: "The granted scopes do not exactly match the requested minimum scopes.",
  OWNER_MISMATCH: "The verified Google owner account does not match the required account.",
  REFRESH_TOKEN_MISSING: "No refresh token was returned. The connection was not saved.",
  FLOW_EXPIRED: "The one-time connection expired. Start a new local connection.",
  FLOW_CANCELLED: "The local connection was cancelled.",
  ACCESS_DENIED: "Google consent was not granted. The connection was not saved.",
  CONNECTION_FAILED: "The owner connection could not be verified. No credentials were logged.",
};
export class OwnerSetupError extends Error {
  constructor(code = "CONNECTION_FAILED") {
    super(messages[code] || messages.CONNECTION_FAILED);
    this.name = "OwnerSetupError";
    this.code = Object.hasOwn(messages, code) ? code : "CONNECTION_FAILED";
  }
}
const fail = (code) => new OwnerSetupError(code);
const record = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const token = (value) =>
  typeof value === "string" &&
  value.length >= 1 &&
  value.length <= 8192 &&
  !/[\x00-\x20\x7f]/.test(value);
const nonce = () => randomBytes(32).toString("base64url");
const equal = (a, b) =>
  typeof a === "string" &&
  typeof b === "string" &&
  Buffer.byteLength(a) === Buffer.byteLength(b) &&
  timingSafeEqual(Buffer.from(a), Buffer.from(b));
const privateMode = (stat) =>
  (!process.getuid || stat.uid === process.getuid()) && (stat.mode & 0o077) === 0;

export function validateOwnerClient(value) {
  const web = value?.web;
  if (
    !record(web) ||
    typeof web.client_id !== "string" ||
    !/^[A-Za-z0-9_-]{8,250}\.apps\.googleusercontent\.com$/.test(web.client_id) ||
    !token(web.client_secret) ||
    !Array.isArray(web.redirect_uris) ||
    (web.auth_uri !== undefined &&
      web.auth_uri !== "https://accounts.google.com/o/oauth2/auth" &&
      web.auth_uri !== authorizationEndpoint) ||
    (web.token_uri !== undefined && web.token_uri !== tokenEndpoint)
  )
    throw fail("INVALID_CLIENT_FILE");
  if (!web.redirect_uris.includes(REDIRECT_URI)) throw fail("CLIENT_REDIRECT_REQUIRED");
  return Object.freeze({ clientId: web.client_id, clientSecret: web.client_secret });
}

export async function loadOwnerClient(path) {
  let handle;
  try {
    handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
    const stat = await handle.stat();
    if (!stat.isFile() || !privateMode(stat) || stat.size < 1 || stat.size > 65536)
      throw fail("PRIVATE_INPUT_REQUIRED");
    const buffer = Buffer.alloc(65537),
      { bytesRead } = await handle.read(buffer);
    if (bytesRead > 65536) throw fail("INVALID_CLIENT_FILE");
    return validateOwnerClient(JSON.parse(buffer.subarray(0, bytesRead).toString("utf8")));
  } catch (error) {
    throw error instanceof OwnerSetupError ? error : fail("INVALID_CLIENT_FILE");
  } finally {
    await handle?.close();
  }
}

function exactScopes(raw) {
  if (typeof raw !== "string" || raw.length > 4096) throw fail("SCOPE_MISMATCH");
  // Google can return both email aliases; they grant the same permission.
  const scopes = raw
    .trim()
    .split(/\s+/)
    .map((scope) => (scope === "https://www.googleapis.com/auth/userinfo.email" ? "email" : scope));
  const set = new Set(scopes);
  if (set.size !== OWNER_SCOPES.length || OWNER_SCOPES.some((scope) => !set.has(scope)))
    throw fail("SCOPE_MISMATCH");
  return [...OWNER_SCOPES];
}

function bounded(promise, signal) {
  if (signal.aborted) return Promise.reject(fail());
  return new Promise((resolve, reject) => {
    const abort = () => reject(fail());
    signal.addEventListener("abort", abort, { once: true });
    Promise.resolve(promise)
      .then(resolve, () => reject(fail()))
      .finally(() => signal.removeEventListener("abort", abort));
  });
}

async function jsonResponse(response, signal, limit = 65536) {
  if (!response.ok || !response.body || response.redirected) {
    await response.body?.cancel();
    throw fail();
  }
  const contentType = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  const length = response.headers.get("content-length");
  if (
    contentType !== "application/json" ||
    (length !== null && (!/^\d+$/.test(length) || Number(length) > limit))
  ) {
    await response.body.cancel();
    throw fail();
  }
  const reader = response.body.getReader(),
    chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await bounded(reader.read(), signal);
      if (done) break;
      size += value.byteLength;
      if (size > limit) throw fail();
      chunks.push(Buffer.from(value));
    }
    const value = JSON.parse(Buffer.concat(chunks, size).toString("utf8"));
    if (!record(value)) throw fail();
    return value;
  } catch {
    await reader.cancel().catch(() => {});
    throw fail();
  } finally {
    reader.releaseLock();
  }
}

async function exchange(client, code, verifier, fetcher, signal, ownerEmail) {
  const body = new URLSearchParams({
    client_id: client.clientId,
    client_secret: client.clientSecret,
    code,
    grant_type: "authorization_code",
    redirect_uri: REDIRECT_URI,
    code_verifier: verifier,
  });
  const response = await bounded(
    fetcher(tokenEndpoint, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body,
      redirect: "error",
      credentials: "omit",
      cache: "no-store",
      signal,
    }),
    signal,
  );
  const credentials = await jsonResponse(response, signal);
  exactScopes(credentials.scope);
  if (
    credentials.token_type !== "Bearer" ||
    !token(credentials.access_token) ||
    !Number.isSafeInteger(credentials.expires_in) ||
    credentials.expires_in < 1
  )
    throw fail();
  if (!token(credentials.refresh_token)) throw fail("REFRESH_TOKEN_MISSING");
  const profile = await jsonResponse(
    await bounded(
      fetcher(userinfoEndpoint, {
        method: "GET",
        headers: {
          Authorization: "Bearer " + credentials.access_token,
          Accept: "application/json",
        },
        redirect: "error",
        credentials: "omit",
        cache: "no-store",
        signal,
      }),
      signal,
    ),
    signal,
    16384,
  );
  if (
    profile.email_verified !== true ||
    typeof profile.email !== "string" ||
    profile.email !== ownerEmail ||
    typeof profile.sub !== "string" ||
    !/^[A-Za-z0-9_-]{1,255}$/.test(profile.sub)
  )
    throw fail("OWNER_MISMATCH");
  return { refreshToken: credentials.refresh_token, ownerSubject: profile.sub };
}

async function privateOutput(path) {
  const directory = dirname(resolve(path));
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const stat = await lstat(directory);
  if (!stat.isDirectory() || !privateMode(stat)) throw fail("PRIVATE_OUTPUT_REQUIRED");
  try {
    await lstat(path);
    throw fail("OUTPUT_EXISTS");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}

async function saveCredentials(path, credentials, assertActive) {
  await privateOutput(path);
  let handle,
    created = false;
  try {
    assertActive();
    handle = await open(
      path,
      constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW,
      0o600,
    );
    created = true;
    await handle.writeFile(JSON.stringify(credentials) + "\n");
    await handle.sync();
    assertActive();
    if (!privateMode(await handle.stat())) throw fail("PRIVATE_OUTPUT_REQUIRED");
  } catch (error) {
    if (created) await unlink(path).catch(() => {});
    throw error instanceof OwnerSetupError
      ? error
      : fail(error.code === "EEXIST" ? "OUTPUT_EXISTS" : "CONNECTION_FAILED");
  } finally {
    await handle?.close();
  }
}

function html(message, form = "") {
  return (
    '<!doctype html><html lang="ko"><meta charset="utf-8"><title>TRACE Drive 소유자 연결</title>' +
    '<meta name="viewport" content="width=device-width,initial-scale=1"><body><h1>TRACE Drive 소유자 연결</h1><p>' +
    message +
    "</p>" +
    form +
    "</body></html>"
  );
}

function send(response, status, body, extra = {}) {
  response.writeHead(status, {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store, max-age=0",
    Pragma: "no-cache",
    // Native form POSTs need their same-origin Origin; no-referrer makes it null.
    "Referrer-Policy": "same-origin",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Content-Security-Policy":
      "default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self' https://accounts.google.com",
    ...extra,
  });
  response.end(body);
}

async function requestBody(request) {
  const contentType = request.headers["content-type"]?.split(";")[0].trim().toLowerCase();
  if (contentType !== "application/x-www-form-urlencoded") throw fail();
  const chunks = [];
  let length = 0;
  for await (const chunk of request) {
    length += chunk.length;
    if (length > 1024) throw fail();
    chunks.push(chunk);
  }
  return new URLSearchParams(Buffer.concat(chunks).toString("utf8"));
}

/** Defaults are fixed for the one-time owner setup. listenPort:0 and injected
 * fetch/clock exist only for synthetic tests; OAuth redirect URI remains fixed. */
export async function startOwnerConnection({
  client,
  outputFile,
  ownerEmail,
  fetcher = fetch,
  now = Date.now,
  listenPort = 8977,
  ttlMs = 10 * 60 * 1000,
} = {}) {
  if (
    typeof ownerEmail !== "string" ||
    !/^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(ownerEmail)
  )
    throw fail("OWNER_EMAIL_REQUIRED");
  if (
    !record(client) ||
    !token(client.clientSecret) ||
    !/^[A-Za-z0-9_-]{8,250}\.apps\.googleusercontent\.com$/.test(client.clientId) ||
    typeof outputFile !== "string" ||
    !outputFile.length ||
    ![0, 8977].includes(listenPort) ||
    !Number.isSafeInteger(ttlMs) ||
    ttlMs < 1 ||
    ttlMs > 10 * 60 * 1000
  )
    throw fail();
  await privateOutput(outputFile);
  const startNonce = nonce(),
    expiresAt = now() + ttlMs,
    stop = new AbortController();
  let phase = "ready",
    state,
    verifier,
    resolveCompletion,
    rejectCompletion,
    timer;
  const completion = new Promise((resolve, reject) => {
    resolveCompletion = resolve;
    rejectCompletion = reject;
  });
  completion.catch(() => {});
  function finish(error) {
    if (["complete", "failed"].includes(phase)) return;
    phase = error ? "failed" : "complete";
    state = undefined;
    verifier = undefined;
    clearTimeout(timer);
    stop.abort();
    server.close();
    if (error) rejectCompletion(error instanceof OwnerSetupError ? error : fail());
    else resolveCompletion({ status: "saved", ownerVerified: true, minimumScopesVerified: true });
  }
  const server = createServer((request, response) => {
    const handle = async () => {
      const peer = request.socket.remoteAddress;
      if (
        !["127.0.0.1", "::ffff:127.0.0.1"].includes(peer) ||
        request.headers.host !== "localhost:8977" ||
        request.rawHeaders.filter(
          (value, index) => index % 2 === 0 && value.toLowerCase() === "host",
        ).length !== 1 ||
        !request.url?.startsWith("/") ||
        request.url.startsWith("//") ||
        request.url.length > 16384
      ) {
        send(response, 400, html("요청을 확인할 수 없습니다."));
        return;
      }
      const url = new URL(request.url, origin);
      if (
        url.origin !== origin ||
        url.hash ||
        request.url.split("?")[0] !== url.pathname ||
        !["/", startPath, callbackPath].includes(url.pathname)
      ) {
        send(response, 404, html("페이지를 찾을 수 없습니다."));
        return;
      }
      if (now() >= expiresAt) {
        send(response, 410, html("연결 시간이 만료되었습니다. 도우미를 다시 실행하세요."));
        finish(fail("FLOW_EXPIRED"));
        return;
      }
      if (["exchanging", "complete", "failed"].includes(phase)) {
        send(response, 409, html("이 연결 요청은 이미 사용되었습니다."));
        return;
      }
      if (request.method === "GET" && url.pathname === "/" && !url.search) {
        if (phase !== "ready") {
          send(response, 409, html("이미 시작한 Google 동의 창에서 계속 진행하세요."));
          return;
        }
        send(
          response,
          200,
          html(
            ownerEmail +
              " 계정으로 연결합니다. 요청 권한은 계정 이메일 확인, Drive 파일 읽기, TRACE가 만들거나 사용자가 선택한 파일 관리입니다. Google 동의 화면에서 권한을 검토하세요.",
            `<form method="post" action="${startPath}"><input type="hidden" name="nonce" value="${startNonce}"><button type="submit">Google 소유자 연결 시작</button></form>`,
          ),
        );
        return;
      }
      if (request.method === "POST" && url.pathname === startPath && !url.search) {
        if (
          phase !== "ready" ||
          request.headers.origin !== origin ||
          (request.headers["sec-fetch-site"] && request.headers["sec-fetch-site"] !== "same-origin")
        ) {
          send(response, 403, html("로컬 시작 화면에서 다시 실행하세요."));
          return;
        }
        const body = await requestBody(request);
        if ([...body.keys()].length !== 1 || !equal(body.get("nonce"), startNonce)) {
          send(response, 403, html("로컬 시작 화면에서 다시 실행하세요."));
          return;
        }
        state = nonce();
        verifier = nonce();
        phase = "pending";
        const authorization = new URL(authorizationEndpoint);
        authorization.search = new URLSearchParams({
          client_id: client.clientId,
          redirect_uri: REDIRECT_URI,
          response_type: "code",
          scope: OWNER_SCOPES.join(" "),
          access_type: "offline",
          prompt: "consent",
          include_granted_scopes: "false",
          login_hint: ownerEmail,
          state,
          code_challenge: createHash("sha256").update(verifier).digest("base64url"),
          code_challenge_method: "S256",
        }).toString();
        send(response, 303, html("Google 동의 화면으로 이동합니다."), {
          Location: authorization.href,
        });
        return;
      }
      if (request.method !== "GET" || url.pathname !== callbackPath) {
        send(response, 405, html("허용되지 않는 요청입니다."));
        return;
      }
      const allowed = new Set(["code", "state", "scope", "authuser", "prompt", "error", "iss"]);
      if (
        phase !== "pending" ||
        [...url.searchParams.keys()].some(
          (key) => !allowed.has(key) || url.searchParams.getAll(key).length !== 1,
        ) ||
        (url.searchParams.has("iss") &&
          url.searchParams.get("iss") !== "https://accounts.google.com") ||
        !equal(url.searchParams.get("state"), state) ||
        !!url.searchParams.get("code") === !!url.searchParams.get("error")
      ) {
        send(response, 400, html("인증 응답을 확인할 수 없습니다."));
        return;
      }
      if (url.searchParams.has("scope")) exactScopes(url.searchParams.get("scope"));
      const code = url.searchParams.get("code");
      if (url.searchParams.has("error")) {
        send(response, 400, html("Google 동의가 완료되지 않았습니다."));
        finish(fail("ACCESS_DENIED"));
        return;
      }
      if (!token(code)) {
        send(response, 400, html("인증 응답을 확인할 수 없습니다."));
        return;
      }
      // Consume the one-time state before any outbound call. A second callback
      // cannot exchange the same authorization code while the first is pending.
      const oneTimeVerifier = verifier;
      phase = "exchanging";
      state = undefined;
      verifier = undefined;
      const signal = AbortSignal.any([stop.signal, AbortSignal.timeout(30000)]);
      const owner = await exchange(client, code, oneTimeVerifier, fetcher, signal, ownerEmail);
      const assertActive = () => {
        if (phase !== "exchanging" || now() >= expiresAt || signal.aborted)
          throw fail("FLOW_EXPIRED");
      };
      assertActive();
      await saveCredentials(
        outputFile,
        {
          format: "TRACE-drive-owner-oauth-v1",
          ownerEmail,
          ownerSubject: owner.ownerSubject,
          clientId: client.clientId,
          clientSecret: client.clientSecret,
          refreshToken: owner.refreshToken,
          scopes: [...OWNER_SCOPES],
          createdAt: new Date(now()).toISOString(),
        },
        assertActive,
      );
      send(
        response,
        200,
        html("소유자 확인과 비공개 파일 저장이 완료되었습니다. 이 창을 닫으세요."),
      );
      finish();
    };
    handle().catch((error) => {
      if (!response.headersSent)
        send(response, 400, html("연결을 완료하지 못했습니다. 도우미를 다시 실행하세요."));
      else response.end();
      finish(error);
    });
  });
  server.headersTimeout = 10000;
  server.requestTimeout = 15000;
  server.keepAliveTimeout = 1000;
  await new Promise((resolve, reject) => {
    server.once("error", () => reject(fail()));
    server.listen(listenPort, "127.0.0.1", resolve);
  });
  timer = setTimeout(() => finish(fail("FLOW_EXPIRED")), ttlMs);
  timer.unref();
  return {
    startUrl: origin + "/",
    server,
    completion,
    close() {
      finish(fail("FLOW_CANCELLED"));
      server.closeAllConnections();
    },
  };
}

async function main() {
  const args = process.argv.slice(2),
    get = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
  if (
    args.length !== 4 ||
    args.filter((arg) => arg === "--client-file").length !== 1 ||
    args.filter((arg) => arg === "--output").length !== 1 ||
    !get("--client-file") ||
    !get("--output")
  )
    throw fail();
  const client = await loadOwnerClient(resolve(get("--client-file"))),
    session = await startOwnerConnection({
      client,
      outputFile: resolve(get("--output")),
      ownerEmail: process.env.TRACE_DRIVE_OWNER_EMAIL,
    });
  const cancel = () => session.close();
  process.once("SIGINT", cancel);
  process.once("SIGTERM", cancel);
  console.log("Open the local setup page: " + session.startUrl);
  try {
    console.log(JSON.stringify(await session.completion));
  } finally {
    process.removeListener("SIGINT", cancel);
    process.removeListener("SIGTERM", cancel);
    session.close();
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  main().catch((error) => {
    console.error(error instanceof OwnerSetupError ? error.message : messages.CONNECTION_FAILED);
    process.exitCode = 1;
  });
