import test from "node:test";
import assert from "node:assert/strict";
import { request } from "node:http";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, writeFile, rm, stat, chmod, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  OWNER_SCOPES,
  REDIRECT_URI,
  loadOwnerClient,
  validateOwnerClient,
  startOwnerConnection,
} from "../scripts/connect-drive-owner.mjs";

const OWNER_EMAIL = "drive-owner@example.test";
const origin = "http://localhost:8977",
  callbackPath = "/oauth/drive/callback";
const client = {
  clientId: "synthetic-client-00000000.apps.googleusercontent.com",
  clientSecret: "synthetic-client-secret",
};
const clientJson = () => ({
  web: {
    client_id: client.clientId,
    client_secret: client.clientSecret,
    redirect_uris: [REDIRECT_URI],
    auth_uri: "https://accounts.google.com/o/oauth2/auth",
    token_uri: "https://oauth2.googleapis.com/token",
  },
});
const credentials = () => ({
  access_token: "synthetic-access-token",
  refresh_token: "synthetic-refresh-token",
  token_type: "Bearer",
  expires_in: 3600,
  scope: OWNER_SCOPES.join(" "),
});
const profile = () => ({
  email: OWNER_EMAIL,
  email_verified: true,
  sub: "synthetic-owner-subject-00001",
});
const code = "synthetic-authorization-code-00001";

function http(session, path, { method = "GET", headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = request(
      {
        hostname: "127.0.0.1",
        port: session.server.address().port,
        method,
        path,
        headers: { Host: "localhost:8977", Connection: "close", ...headers },
      },
      (response) => {
        const parts = [];
        response.on("data", (part) => parts.push(part));
        response.on("end", () =>
          resolve({
            status: response.statusCode,
            headers: response.headers,
            body: Buffer.concat(parts).toString("utf8"),
          }),
        );
      },
    );
    req.on("error", reject);
    req.end(body);
  });
}
async function temporary(t) {
  const directory = await mkdtemp(join(tmpdir(), "trace-owner-synthetic-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}
async function fixture(
  t,
  { tokens = credentials(), identity = profile(), fetcher, ...options } = {},
) {
  const directory = await temporary(t),
    outputFile = join(directory, "owner.json"),
    calls = [];
  const mockFetch = async (url, init) => {
    calls.push({ url, init });
    assert.equal(init.redirect, "error");
    assert.equal(init.credentials, "omit");
    assert.equal(init.cache, "no-store");
    assert.ok(init.signal instanceof AbortSignal);
    if (url === "https://oauth2.googleapis.com/token") return Response.json(tokens);
    assert.equal(url, "https://openidconnect.googleapis.com/v1/userinfo");
    return Response.json(identity);
  };
  const session = await startOwnerConnection({
    client,
    ownerEmail: OWNER_EMAIL,
    outputFile,
    fetcher: fetcher || mockFetch,
    listenPort: 0,
    ...options,
  });
  t.after(() => session.close());
  return { session, outputFile, directory, calls };
}
async function begin(session) {
  const page = await http(session, "/");
  assert.equal(page.status, 200);
  assert.equal(page.headers["cache-control"], "no-store, max-age=0");
  assert.equal(page.headers["referrer-policy"], "same-origin");
  assert.match(page.headers["content-security-policy"], /frame-ancestors 'none'/);
  const nonce = /name="nonce" value="([A-Za-z0-9_-]{43})"/.exec(page.body)?.[1];
  assert.ok(nonce);
  const response = await http(session, "/oauth/drive/start", {
    method: "POST",
    headers: {
      Origin: origin,
      "Content-Type": "application/x-www-form-urlencoded",
      "Sec-Fetch-Site": "same-origin",
    },
    body: new URLSearchParams({ nonce }).toString(),
  });
  assert.equal(response.status, 303);
  const authorization = new URL(response.headers.location);
  return { authorization, nonce };
}
const callback = (authorization, extra = {}) =>
  callbackPath +
  "?" +
  new URLSearchParams({ code, state: authorization.searchParams.get("state"), ...extra });
async function missing(path) {
  await assert.rejects(() => readFile(path), { code: "ENOENT" });
}

test("owner identity must be supplied explicitly before creating files or listening", async (t) => {
  const directory = await temporary(t),
    outputFile = join(directory, "owner.json");
  for (const ownerEmail of [undefined, "", "not-an-email", "<script>@example.test"]) {
    await assert.rejects(
      () => startOwnerConnection({ client, outputFile, ownerEmail, listenPort: 0 }),
      { code: "OWNER_EMAIL_REQUIRED" },
    );
    await missing(outputFile);
  }
});

test("fixed minimal scopes and web-client redirect configuration cannot be expanded", () => {
  assert.deepEqual(validateOwnerClient(clientJson()), client);
  assert.equal(OWNER_SCOPES.includes("https://www.googleapis.com/auth/drive"), false);
  assert.throws(() => validateOwnerClient({ installed: clientJson().web }), {
    code: "INVALID_CLIENT_FILE",
  });
  const foreign = clientJson();
  foreign.web.token_uri = "https://attacker.example.test/token";
  assert.throws(() => validateOwnerClient(foreign), { code: "INVALID_CLIENT_FILE" });
  const redirect = clientJson();
  redirect.web.redirect_uris = [REDIRECT_URI + "/"];
  assert.throws(() => validateOwnerClient(redirect), { code: "CLIENT_REDIRECT_REQUIRED" });
});

test("client JSON must be a private regular file and symlinks are refused", async (t) => {
  const directory = await temporary(t),
    path = join(directory, "client.json");
  await writeFile(path, JSON.stringify(clientJson()), { mode: 0o600 });
  assert.deepEqual(await loadOwnerClient(path), client);
  await chmod(path, 0o644);
  await assert.rejects(() => loadOwnerClient(path), { code: "PRIVATE_INPUT_REQUIRED" });
  await chmod(path, 0o600);
  const alias = join(directory, "alias.json");
  await symlink(path, alias);
  await assert.rejects(() => loadOwnerClient(alias));
});

test("HTTP flow uses offline consent, state and S256 PKCE then stores only verified owner credentials with mode 0600", async (t) => {
  const f = await fixture(t),
    { authorization } = await begin(f.session),
    query = authorization.searchParams;
  assert.equal(
    authorization.origin + authorization.pathname,
    "https://accounts.google.com/o/oauth2/v2/auth",
  );
  assert.equal(query.get("redirect_uri"), REDIRECT_URI);
  assert.equal(query.get("scope"), OWNER_SCOPES.join(" "));
  assert.equal(query.get("response_type"), "code");
  assert.equal(query.get("access_type"), "offline");
  assert.equal(query.get("prompt"), "consent");
  assert.equal(query.get("include_granted_scopes"), "false");
  assert.equal(query.get("login_hint"), OWNER_EMAIL);
  assert.equal(query.get("code_challenge_method"), "S256");
  assert.match(query.get("state"), /^[A-Za-z0-9_-]{43}$/);
  assert.match(query.get("code_challenge"), /^[A-Za-z0-9_-]{43}$/);
  const response = await http(
    f.session,
    callback(authorization, { scope: OWNER_SCOPES.join(" "), authuser: "0", prompt: "consent" }),
  );
  assert.equal(response.status, 200);
  assert.deepEqual(await f.session.completion, {
    status: "saved",
    ownerVerified: true,
    minimumScopesVerified: true,
  });
  const body = f.calls[0].init.body;
  assert.equal(body.get("grant_type"), "authorization_code");
  assert.equal(body.get("redirect_uri"), REDIRECT_URI);
  assert.equal(body.get("code"), code);
  assert.equal(body.get("client_id"), client.clientId);
  assert.equal(body.get("client_secret"), client.clientSecret);
  assert.equal(
    createHash("sha256").update(body.get("code_verifier")).digest("base64url"),
    query.get("code_challenge"),
  );
  assert.equal(f.calls[1].init.headers.Authorization, "Bearer synthetic-access-token");
  const saved = JSON.parse(await readFile(f.outputFile, "utf8"));
  assert.equal(saved.format, "TRACE-drive-owner-oauth-v1");
  assert.equal(saved.ownerEmail, OWNER_EMAIL);
  assert.equal(saved.ownerSubject, profile().sub);
  assert.equal(saved.clientId, client.clientId);
  assert.equal(saved.clientSecret, client.clientSecret);
  assert.equal(saved.refreshToken, credentials().refresh_token);
  assert.deepEqual(saved.scopes, OWNER_SCOPES);
  assert.equal((await stat(f.outputFile)).mode & 0o777, 0o600);
  for (const value of [
    client.clientId,
    client.clientSecret,
    code,
    query.get("state"),
    body.get("code_verifier"),
    credentials().access_token,
    credentials().refresh_token,
  ])
    assert.equal(response.body.includes(value), false);
  assert.equal(JSON.stringify(saved).includes(credentials().access_token), false);
  assert.equal(JSON.stringify(saved).includes(code), false);
});

test("canonical Google userinfo.email scope is accepted without accepting profile", async (t) => {
  const tokens = credentials();
  tokens.scope = tokens.scope.replace("email", "https://www.googleapis.com/auth/userinfo.email");
  const f = await fixture(t, { tokens }),
    { authorization } = await begin(f.session);
  const response = await http(f.session, callback(authorization, { scope: tokens.scope }));
  assert.equal(response.status, 200);
  await f.session.completion;
});

test("Google issuer and both email aliases are accepted and saved as the minimum scope set", async (t) => {
  const tokens = credentials();
  tokens.scope += " https://www.googleapis.com/auth/userinfo.email";
  const f = await fixture(t, { tokens }),
    { authorization } = await begin(f.session);
  const response = await http(
    f.session,
    callback(authorization, {
      iss: "https://accounts.google.com",
      scope: tokens.scope,
      authuser: "0",
      prompt: "consent",
    }),
  );
  assert.equal(response.status, 200);
  await f.session.completion;
  assert.equal(f.calls.length, 2);
  assert.deepEqual(JSON.parse(await readFile(f.outputFile, "utf8")).scopes, OWNER_SCOPES);
});

for (const [name, tokens] of [
  [
    "full Drive write permission",
    { ...credentials(), scope: OWNER_SCOPES.join(" ") + " https://www.googleapis.com/auth/drive" },
  ],
  ["profile scope", { ...credentials(), scope: OWNER_SCOPES.join(" ") + " profile" }],
  [
    "missing Drive scope",
    { ...credentials(), scope: "openid email https://www.googleapis.com/auth/drive.readonly" },
  ],
  ["missing scope result", { ...credentials(), scope: undefined }],
  [
    "extra scope alongside both email aliases",
    {
      ...credentials(),
      scope: OWNER_SCOPES.join(" ") + " https://www.googleapis.com/auth/userinfo.email profile",
    },
  ],
  ["missing refresh token", { ...credentials(), refresh_token: undefined }],
  ["invalid token type", { ...credentials(), token_type: "Basic" }],
])
  test(`connection refuses ${name} before saving`, async (t) => {
    const f = await fixture(t, { tokens }),
      { authorization } = await begin(f.session);
    assert.equal((await http(f.session, callback(authorization))).status, 400);
    await assert.rejects(f.session.completion);
    await missing(f.outputFile);
    assert.equal(f.calls.length, 1);
  });

for (const [name, identity] of [
  ["another owner", { ...profile(), email: "someone-else@example.test" }],
  ["unverified email", { ...profile(), email_verified: false }],
  ["string-valued verification", { ...profile(), email_verified: "true" }],
  ["missing subject", { ...profile(), sub: undefined }],
])
  test(`connection refuses ${name}`, async (t) => {
    const f = await fixture(t, { identity }),
      { authorization } = await begin(f.session);
    assert.equal((await http(f.session, callback(authorization))).status, 400);
    await assert.rejects(f.session.completion, { code: "OWNER_MISMATCH" });
    await missing(f.outputFile);
  });

test("wrong state, duplicate state, wrong callback path and rebinding host cannot consume the pending grant", async (t) => {
  const f = await fixture(t),
    { authorization } = await begin(f.session);
  assert.equal(
    (await http(f.session, callback(authorization, { state: "synthetic-wrong-state" }))).status,
    400,
  );
  assert.equal(
    (
      await http(
        f.session,
        callback(authorization) + "&state=" + authorization.searchParams.get("state"),
      )
    ).status,
    400,
  );
  assert.equal(
    (
      await http(
        f.session,
        "/oauth/drive/other?" +
          new URLSearchParams({ code, state: authorization.searchParams.get("state") }),
      )
    ).status,
    404,
  );
  assert.equal(
    (
      await http(
        f.session,
        "/oauth/drive/x/../callback?" +
          new URLSearchParams({ code, state: authorization.searchParams.get("state") }),
      )
    ).status,
    404,
  );
  assert.equal(
    (await http(f.session, callback(authorization), { headers: { Host: "attacker.example.test" } }))
      .status,
    400,
  );
  assert.equal(f.calls.length, 0);
  await missing(f.outputFile);
  assert.equal((await http(f.session, callback(authorization))).status, 200);
  await f.session.completion;
});

test("wrong or repeated issuer cannot consume the pending grant or reach the token endpoint", async (t) => {
  const f = await fixture(t),
    { authorization } = await begin(f.session);
  for (const iss of [
    "",
    "accounts.google.com",
    "http://accounts.google.com",
    "https://accounts.google.com/",
    "https://accounts.google.com.attacker.example.test",
  ]) {
    assert.equal((await http(f.session, callback(authorization, { iss }))).status, 400);
  }
  assert.equal(
    (
      await http(
        f.session,
        callback(authorization, { iss: "https://accounts.google.com" }) +
          "&iss=https%3A%2F%2Faccounts.google.com",
      )
    ).status,
    400,
  );
  assert.equal(f.calls.length, 0);
  await missing(f.outputFile);
  assert.equal(
    (await http(f.session, callback(authorization, { iss: "https://accounts.google.com" }))).status,
    200,
  );
  await f.session.completion;
});

test("start endpoint requires the local origin and one-time page nonce", async (t) => {
  const f = await fixture(t),
    page = await http(f.session, "/"),
    nonce = /name="nonce" value="([^"]+)"/.exec(page.body)[1];
  for (const [Origin, body] of [
    ["https://attacker.example.test", new URLSearchParams({ nonce })],
    ["null", new URLSearchParams({ nonce })],
    [undefined, new URLSearchParams({ nonce })],
    [origin, new URLSearchParams({ nonce: "wrong" })],
    [origin, new URLSearchParams({ nonce, extra: "x" })],
  ]) {
    const response = await http(f.session, "/oauth/drive/start", {
      method: "POST",
      headers: {
        ...(Origin === undefined ? {} : { Origin }),
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: body.toString(),
    });
    assert.equal(response.status, 403);
  }
  assert.equal(f.calls.length, 0);
  const { authorization } = await begin(f.session);
  assert.equal((await http(f.session, "/", { method: "POST" })).status, 405);
  assert.equal((await http(f.session, callback(authorization))).status, 200);
  await f.session.completion;
});

test("concurrent replay exchanges the authorization code exactly once", async (t) => {
  let release, entered;
  const waiting = new Promise((resolve) => {
    entered = resolve;
  });
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  let calls = 0;
  const f = await fixture(t, {
      fetcher: async (url) => {
        if (url === "https://oauth2.googleapis.com/token") {
          calls++;
          entered();
          await gate;
          return Response.json(credentials());
        }
        return Response.json(profile());
      },
    }),
    { authorization } = await begin(f.session);
  const first = http(f.session, callback(authorization));
  await waiting;
  assert.equal((await http(f.session, callback(authorization))).status, 409);
  assert.equal(calls, 1);
  release();
  assert.equal((await first).status, 200);
  await f.session.completion;
});

test("expired state and expiry during exchange never persist credentials", async (t) => {
  let clock = 0;
  const f = await fixture(t, { now: () => clock }),
    { authorization } = await begin(f.session);
  clock = 600001;
  assert.equal((await http(f.session, callback(authorization))).status, 410);
  await assert.rejects(f.session.completion, { code: "FLOW_EXPIRED" });
  await missing(f.outputFile);
  assert.equal(f.calls.length, 0);
  clock = 0;
  const second = await fixture(t, {
      now: () => clock,
      fetcher: async (url) => {
        if (url === "https://oauth2.googleapis.com/token") return Response.json(credentials());
        clock = 600001;
        return Response.json(profile());
      },
    }),
    flow = await begin(second.session);
  assert.equal((await http(second.session, callback(flow.authorization))).status, 400);
  await assert.rejects(second.session.completion, { code: "FLOW_EXPIRED" });
  await missing(second.outputFile);
});

test("user denial closes the one-time flow without a token request", async (t) => {
  const f = await fixture(t),
    { authorization } = await begin(f.session);
  const response = await http(
    f.session,
    callbackPath +
      "?" +
      new URLSearchParams({
        error: "access_denied",
        state: authorization.searchParams.get("state"),
      }),
  );
  assert.equal(response.status, 400);
  await assert.rejects(f.session.completion, { code: "ACCESS_DENIED" });
  assert.equal(f.calls.length, 0);
  await missing(f.outputFile);
});

test("callback scope expansion is rejected before token exchange", async (t) => {
  const f = await fixture(t),
    { authorization } = await begin(f.session);
  assert.equal(
    (await http(f.session, callback(authorization, { scope: OWNER_SCOPES.join(" ") + " profile" })))
      .status,
    400,
  );
  await assert.rejects(f.session.completion, { code: "SCOPE_MISMATCH" });
  assert.equal(f.calls.length, 0);
  await missing(f.outputFile);
});

for (const [name, response] of [
  ["non-JSON secrets", () => new Response("synthetic-private-provider-secret")],
  [
    "redirect",
    () =>
      new Response(null, {
        status: 302,
        headers: { Location: "https://attacker.example.test/token" },
      }),
  ],
  [
    "oversized metadata",
    () =>
      new Response("{}", {
        headers: { "Content-Type": "application/json", "Content-Length": "1000000" },
      }),
  ],
])
  test(`provider ${name} are not logged or saved`, async (t) => {
    const f = await fixture(t, { fetcher: async () => response() }),
      { authorization } = await begin(f.session);
    const result = await http(f.session, callback(authorization));
    assert.equal(result.status, 400);
    assert.equal(result.body.includes("synthetic-private-provider-secret"), false);
    await assert.rejects(
      f.session.completion,
      (error) => !String(error).includes("synthetic-private-provider-secret"),
    );
    await missing(f.outputFile);
  });

test("existing output, shared output directory and symlinked directory are refused before consent", async (t) => {
  const directory = await temporary(t),
    outputFile = join(directory, "owner.json");
  await writeFile(outputFile, "existing synthetic file", { mode: 0o600 });
  await assert.rejects(
    () => startOwnerConnection({ client, ownerEmail: OWNER_EMAIL, outputFile, listenPort: 0 }),
    { code: "OUTPUT_EXISTS" },
  );
  assert.equal(await readFile(outputFile, "utf8"), "existing synthetic file");
  await chmod(directory, 0o755);
  await assert.rejects(
    () =>
      startOwnerConnection({
        client,
        ownerEmail: OWNER_EMAIL,
        outputFile: join(directory, "new.json"),
        listenPort: 0,
      }),
    { code: "PRIVATE_OUTPUT_REQUIRED" },
  );
  await chmod(directory, 0o700);
  const alias = directory + "-alias";
  await symlink(directory, alias);
  t.after(() => rm(alias));
  await assert.rejects(
    () =>
      startOwnerConnection({
        client,
        ownerEmail: OWNER_EMAIL,
        outputFile: join(alias, "new.json"),
        listenPort: 0,
      }),
    { code: "PRIVATE_OUTPUT_REQUIRED" },
  );
});
