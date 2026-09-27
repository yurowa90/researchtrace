import { normalizeLoginId, formatLoginId, loginIdOf } from "./login-id";
import { canonicalStudentKey } from "./key-policy";
import { equal, hash, mac, randomKey, encrypt, decrypt } from "./crypto";
import { memberOf } from "./model";
import { TraceError, type Store, type Account, type Directory, type Versioned } from "./model";
import type { AdminInvitation } from "./admin-transfer";
export type Identity = { sub: string; email: string; hd?: string };
export type LoginRole = "auto" | "teacher" | "student";
type Pending = { identity: Identity; role: "teacher" | "student"; expires: number };
type Session = { accountId: string; version: number; expires: number; revoked: boolean };
export class GoogleVerificationRequired extends TraceError {
  readonly code = "LOGIN_GOOGLE_REQUIRED";
  constructor() {
    super(
      "Google 계정 확인이 만료되었거나 이 브라우저에서 확인되지 않았습니다. ‘1. Google 계정 확인’부터 다시 진행하세요.",
      401,
    );
  }
}
export class LoginRejected extends TraceError {
  readonly code = "LOGIN_REJECTED";
  readonly diagnosticId = crypto.randomUUID();
  constructor(message = "로그인 정보를 확인하거나 관리자에게 발급정보를 문의하세요.") {
    super(message, 403);
  }
}
export const STUDENT_LOGIN_MESSAGE =
  "아이디 또는 인증키가 맞지 않거나 잠시 로그인이 제한되었습니다. 15분 뒤 다시 시도하고, 계속 안 되면 담임 선생님께 문의하세요.";
type StudentRate = {
  failures: number;
  until: number;
  devices: Record<string, number>;
  trustEpoch: number;
};
type TrustedDevice = {
  epoch: number;
  since: number;
  lastLoginAt: number;
  failures: number;
  until: number;
};
const issuedStudentIds = new Map<string, { at: number; ids: Map<string, boolean> }>();
type LoginRejectionReason =
  | "account_context"
  | "directory_context"
  | "credential"
  | "google_policy"
  | "student_context"
  | "student_identity"
  | "subject_index";
export class SchoolAuth {
  store: Store;
  secret: string;
  constructor(store: Store, secret: string) {
    this.store = store;
    this.secret = secret;
  }
  async studentLogin(loginId: string, key: string, deviceToken: string) {
    const rejected = (reason: string) => {
      const error = new LoginRejected(STUDENT_LOGIN_MESSAGE);
      console.warn(
        JSON.stringify({ event: "trace_login_rejected", reason, diagnosticId: error.diagnosticId }),
      );
      return error;
    };
    const normalized = normalizeLoginId(loginId);
    if (!normalized) throw rejected("student_id_format");
    const credential = canonicalStudentKey(key);
    if (!credential) throw rejected("student_key_format");
    if (!/^[A-Za-z0-9_-]{43}$/.test(deviceToken)) throw rejected("student_id_format");
    const id = formatLoginId(normalized.year, normalized.number);
    const cached = issuedStudentIds.get(this.secret);
    if (cached && Date.now() - cached.at < 10000 && cached.ids.get(id) !== true)
      throw rejected(cached.ids.has(id) ? "student_not_loginable" : "student_id_unknown");
    const directory = await this.store.get<Directory>("directory");
    const students = directory.value?.students.filter((s) => s.status === "active") || [];
    // This index is roster eligibility only; account eligibility is checked afresh below.
    const ids = new Map<string, boolean>();
    for (const student of students) {
      const login = loginIdOf(student);
      if (login)
        ids.set(
          login,
          Boolean(
            student.accountId &&
            directory.value?.members.some(
              (m) => m.id === student.accountId && m.active && m.role === "student",
            ),
          ),
        );
    }
    issuedStudentIds.set(this.secret, { at: Date.now(), ids });
    const matches = students.filter(
      (s) => s.year === normalized.year && s.number === normalized.number,
    );
    if (!matches.length) throw rejected("student_id_unknown");
    if (matches.length > 1) throw rejected("student_id_ambiguous");
    const student = matches[0];
    if (!student.accountId) throw rejected("student_not_loginable");
    const aid = student.accountId,
      deviceHash = await hash(deviceToken);
    const [account, rate, trusted] = (await this.store.getMany([
      "account/" + aid,
      "rate/" + aid + "/id-login",
      "rate/" + aid + "/trusted/" + deviceHash,
    ])) as [Versioned<Account>, Versioned<StudentRate>, Versioned<TrustedDevice>];
    const a = account.value;
    if (
      !a?.active ||
      a.role !== "student" ||
      a.email !== null ||
      a.id !== aid ||
      a.studentId !== student.id ||
      !/^[A-Za-z0-9_-]{43}$/.test(a.credentialHash) ||
      !directory.value?.members.some((m) => m.id === aid && m.active && m.role === "student")
    )
      throw rejected("student_not_loginable");
    const now = Date.now(),
      epoch = rate.value?.trustEpoch ?? 0;
    const isTrusted = Boolean(trusted.value && trusted.value.epoch === epoch);
    const aggregate: StudentRate =
      rate.value && rate.value.until > now
        ? rate.value
        : { failures: 0, until: now + 900000, devices: {}, trustEpoch: epoch };
    const own =
      trusted.value && trusted.value.until > now
        ? trusted.value
        : {
            epoch,
            since: trusted.value?.since ?? now,
            lastLoginAt: trusted.value?.lastLoginAt ?? now,
            failures: 0,
            until: now + 900000,
          };
    if (
      isTrusted
        ? own.failures >= 5
        : aggregate.failures >= 20 || (aggregate.devices[deviceHash] ?? 0) >= 5
    )
      throw rejected("student_locked");
    try {
      await this.store.commit({
        id: crypto.randomUUID(),
        changes: [
          isTrusted
            ? {
                key: trusted.key,
                revision: trusted.revision,
                value: { ...own, failures: own.failures + 1 },
              }
            : {
                key: rate.key,
                revision: rate.revision,
                value: {
                  ...aggregate,
                  failures: aggregate.failures + 1,
                  devices: {
                    ...aggregate.devices,
                    [deviceHash]: (aggregate.devices[deviceHash] ?? 0) + 1,
                  },
                },
              },
        ],
      });
    } catch {
      throw rejected("student_reservation");
    }
    if (!equal(a.credentialHash, await mac(this.secret, "credential/" + aid, credential)))
      throw rejected("credential");
    const session = randomKey(),
      device = randomKey();
    await this.store.commit({
      id: crypto.randomUUID(),
      changes: [
        {
          key: "rate/" + aid + "/trusted/" + (await hash(device)),
          revision: 0,
          value: { epoch, since: now, lastLoginAt: now, failures: 0, until: 0 },
        },
        ...(isTrusted ? [{ key: trusted.key, revision: trusted.revision + 1, value: null }] : []),
        { key: account.key, revision: account.revision },
        {
          key: "session/" + (await hash(session)),
          revision: 0,
          value: {
            accountId: aid,
            version: a.credentialVersion,
            expires: Date.now() + 8 * 3600000,
            revoked: false,
          },
        },
      ],
    });
    return { session, device };
  }
  async createPending(identity: Identity, role: LoginRole = "auto") {
    return (await this.createPendingForLogin(identity, role)).token;
  }
  async createPendingForLogin(identity: Identity, requestedRole: LoginRole = "auto") {
    if (!["auto", "teacher", "student"].includes(requestedRole))
      throw new TraceError("로그인 요청을 다시 시작하세요.");
    const account = await this.store.get<Account>(
      "account/" + (await mac(this.secret, "account-id", identity.email.toLowerCase())),
    );
    // Role hints remain compatible with old links, but active accounts always
    // select their verification screen from the administrator's registration.
    const role = account.value?.active && account.value.role === "student" ? "student" : "teacher";
    if (!account.value?.active) {
      const [directory, invitation] = (await this.store.getMany([
        "directory",
        "secure-result/admin-transfer",
      ])) as [Versioned<Directory>, Versioned<AdminInvitation>];
      const eligible = account.revision === 0 && !account.value && requestedRole !== "student";
      const invited =
        eligible &&
        invitation.value?.email === identity.email &&
        invitation.value.targetId === account.key.slice("account/".length) &&
        invitation.value.expiresAt > Date.now();
      if (
        !invited &&
        (!eligible ||
          directory.value ||
          identity.hd !== "goedu.kr" ||
          !identity.email.endsWith("@goedu.kr"))
      )
        throw new TraceError("등록된 계정인지 관리자에게 확인하세요.", 403);
    }
    const token = randomKey(),
      key = "pending/" + (await hash(token));
    await this.store.commit({
      id: crypto.randomUUID(),
      changes: [{ key, revision: 0, value: { identity, role, expires: Date.now() + 600000 } }],
    });
    return { token, role };
  }
  async session(token: string) {
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) throw new TraceError("로그인이 필요합니다.", 401);
    const s = await this.store.get<Session>("session/" + (await hash(token)));
    if (!s.value || s.value.revoked || s.value.expires < Date.now())
      throw new TraceError("다시 로그인해 주세요.", 401);
    const a = await this.store.get<Account>("account/" + s.value.accountId);
    if (!a.value?.active || a.value.credentialVersion !== s.value.version)
      throw new TraceError("다시 로그인해 주세요.", 401);
    if (a.value.role === "student") {
      const d = await this.store.get<Directory>("directory");
      if (
        !d.value?.students.some(
          (x) =>
            x.id === a.value!.studentId && x.accountId === a.value!.id && x.status === "active",
        )
      )
        throw new TraceError("다시 로그인해 주세요.", 401);
    }
    return a.value;
  }
  // School reads need the directory as well as the actor. Keep this context
  // within one request; other APIs can use session() without the extra read.
  async sessionWithDirectory(
    token: string,
  ): Promise<{ actor: Account; directory: Versioned<Directory> }> {
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) throw new TraceError("로그인이 필요합니다.", 401);
    const s = await this.store.get<Session>("session/" + (await hash(token)));
    if (!s.value || s.value.revoked || s.value.expires < Date.now())
      throw new TraceError("다시 로그인해 주세요.", 401);
    const [a, d] = (await this.store.getMany(["account/" + s.value.accountId, "directory"])) as [
      Versioned<Account>,
      Versioned<Directory>,
    ];
    if (!a.value?.active || a.value.credentialVersion !== s.value.version)
      throw new TraceError("다시 로그인해 주세요.", 401);
    if (
      a.value.role === "student" &&
      !d.value?.students.some(
        (x) => x.id === a.value!.studentId && x.accountId === a.value!.id && x.status === "active",
      )
    )
      throw new TraceError("다시 로그인해 주세요.", 401);
    return { actor: a.value, directory: d };
  }
  async logout(token: string) {
    if (!token) return;
    const s = await this.store.get<Session>("session/" + (await hash(token)));
    if (s.value)
      await this.store.commit({
        id: crypto.randomUUID(),
        changes: [{ key: s.key, revision: s.revision, value: { ...s.value, revoked: true } }],
      });
  }
  async finish(token: string, fields: Record<string, unknown>) {
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) throw new GoogleVerificationRequired();
    const p = await this.store.get<Pending>("pending/" + (await hash(token)));
    const rejected = (reason: LoginRejectionReason) => {
      const error = new LoginRejected();
      // Log only a fixed stage and an unrelated random identifier. Account,
      // Google identity, input, hashes and request data must stay out of logs.
      console.warn(
        JSON.stringify({ event: "trace_login_rejected", reason, diagnosticId: error.diagnosticId }),
      );
      return error;
    };
    if (!p.value || p.value.expires < Date.now()) throw new GoogleVerificationRequired();
    const identity = p.value.identity,
      id = await mac(this.secret, "account-id", identity.email.toLowerCase());
    // These keys are known after pending identity validation. A batched read
    // is not a transaction; both reservation and final CAS guards stay below.
    const [a, r, d, subject] = (await this.store.getMany([
      "account/" + id,
      "rate/" + id,
      "directory",
      "subject/" + (await hash(identity.sub)),
    ])) as [
      Versioned<Account>,
      Versioned<{ failures: number; until: number }>,
      Versioned<Directory>,
      Versioned<{ accountId: string }>,
    ];
    if (r.value && r.value.until > Date.now() && r.value.failures >= 5)
      throw new TraceError("로그인 시도가 많습니다. 15분 후 다시 시도하세요.", 429);
    // Reserve an attempt before comparing any secret. Concurrent losers do not
    // evaluate credentials and must retry against the new durable counter.
    await this.store.commit({
      id: crypto.randomUUID(),
      changes: [
        { key: p.key, revision: p.revision },
        {
          key: r.key,
          revision: r.revision,
          value: {
            failures: (r.value && r.value.until > Date.now() ? r.value.failures : 0) + 1,
            until: r.value && r.value.until > Date.now() ? r.value.until : Date.now() + 900000,
          },
        },
      ],
    });
    r.revision++;
    const account = a.value;
    const field = (name: string) =>
      typeof fields[name] === "string" ? String(fields[name]).trim() : "";
    const registeredRole = account?.role === "student" ? "student" : "teacher";
    let firstFailure: LoginRejectionReason | undefined;
    const checked = (reason: LoginRejectionReason, valid: boolean) => {
      if (!valid && !firstFailure) firstFailure = reason;
      return valid;
    };
    // Preserve the original short-circuit order: later credential/identity
    // comparisons are never evaluated after an earlier rejection.
    let valid = checked(
      "account_context",
      Boolean(
        account?.active &&
        account.email === identity.email &&
        (!account.subject || account.subject === identity.sub),
      ),
    );
    valid =
      valid &&
      checked(
        "directory_context",
        p.value.role === registeredRole &&
          Boolean(
            d.value?.members.some((m) => m.id === id && m.active && m.role === account?.role),
          ),
      );
    valid =
      valid &&
      checked(
        "credential",
        equal(
          account?.credentialHash || "",
          await mac(this.secret, "credential/" + id, field("key")),
        ),
      );
    if (registeredRole === "teacher") {
      valid =
        valid &&
        checked(
          "google_policy",
          Boolean(
            account &&
            account.email === identity.email &&
            (account.role === "admin"
              ? account.subject === identity.sub
              : account.role === "teacher" &&
                identity.hd === "goedu.kr" &&
                identity.email.endsWith("@goedu.kr")),
          ),
        );
    } else {
      valid =
        valid &&
        checked(
          "student_context",
          account?.role === "student" &&
            Boolean(
              d.value?.students.some(
                (s) => s.id === account?.studentId && s.accountId === id && s.status === "active",
              ),
            ),
        );
      valid =
        valid &&
        checked(
          "student_identity",
          equal(
            account?.identityHash || "",
            await mac(
              this.secret,
              "identity/" + id,
              [field("name"), field("number"), field("birthDate")].join("\n"),
            ),
          ),
        );
    }
    if (!valid || !account || !d.value) {
      throw rejected(firstFailure || "account_context");
    }
    // A Google subject cannot be attached to two school accounts.
    if (subject.value && subject.value.accountId !== id) throw rejected("subject_index");
    const sessionToken = randomKey(),
      session: Session = {
        accountId: id,
        version: account.credentialVersion,
        expires: Date.now() + 8 * 3600000,
        revoked: false,
      };
    await this.store.commit({
      id: crypto.randomUUID(),
      changes: [
        { key: p.key, revision: p.revision, value: null },
        { key: r.key, revision: r.revision, value: null },
        { key: a.key, revision: a.revision, value: { ...account, subject: identity.sub } },
        { key: d.key, revision: d.revision },
        { key: subject.key, revision: subject.revision, value: { accountId: id } },
        { key: "session/" + (await hash(sessionToken)), revision: 0, value: session },
      ],
    });
    return sessionToken;
  }
  async bootstrap(
    token: string,
    provided: string,
    expected: string,
    schoolId: string,
    schoolName: string,
    name: string,
  ) {
    if (expected.length < 43 || !equal(provided, expected))
      throw new TraceError("초기 설정 정보를 확인하세요.", 403);
    // Old recovery fixtures may retain a known internal ID. Public bootstrap
    // supplies no ID; it is never a login credential for this single school.
    const internalSchoolId = schoolId || "trace-" + randomKey().slice(0, 20);
    if (
      !/^[A-Za-z0-9_-]{3,40}$/.test(internalSchoolId) ||
      !schoolName.trim() ||
      schoolName.length > 100 ||
      !name.trim() ||
      name.length > 80
    )
      throw new TraceError("학교와 관리자 이름을 확인하세요.");
    const p = await this.store.get<Pending>("pending/" + (await hash(token)));
    if (
      !p.value ||
      p.value.expires < Date.now() ||
      p.value.role !== "teacher" ||
      p.value.identity.hd !== "goedu.kr" ||
      !p.value.identity.email.endsWith("@goedu.kr")
    )
      throw new TraceError("관리자 Google 계정으로 다시 로그인하세요.", 403);
    const d = await this.store.get<Directory>("directory"),
      receipt = await this.store.get<{ format: string; iv: string; data: string }>(
        "bootstrap-result",
      );
    const id = await mac(this.secret, "account-id", p.value.identity.email);
    if (d.value) {
      const current = await this.store.get<Account>("account/" + id);
      if (
        current.value?.active &&
        current.value.role === "admin" &&
        current.value.subject === p.value.identity.sub &&
        receipt.value
      ) {
        const saved = await decrypt(this.secret, receipt.value);
        if (saved.ownerId === id && saved.version === current.value.credentialVersion)
          return saved.result;
      }
      throw new TraceError("이미 초기 설정된 학교입니다.", 409);
    }
    const key = randomKey(),
      schoolKey = randomKey();
    const account: Account = {
      id,
      email: p.value.identity.email,
      name: name.trim(),
      role: "admin",
      active: true,
      allStudents: false,
      studentId: null,
      subject: p.value.identity.sub,
      credentialVersion: 1,
      credentialHash: await mac(this.secret, "credential/" + id, key),
      identityHash: "",
    };
    const directory: Directory = {
      schoolId: internalSchoolId,
      schoolName: schoolName.trim(),
      members: [memberOf(account)],
      students: [],
      groups: [],
      references: [],
      maintenance: false,
    };
    const result = { issuedKey: key, schoolKey, schoolId: internalSchoolId };
    await this.store.commit({
      id: crypto.randomUUID(),
      changes: [
        { key: p.key, revision: p.revision },
        { key: d.key, revision: d.revision, value: directory },
        { key: "account/" + id, revision: 0, value: account },
        {
          key: "security",
          revision: 0,
          value: { schoolKeyHash: await mac(this.secret, "school-key", schoolKey) },
        },
        { key: "subject/" + (await hash(account.subject!)), revision: 0, value: { accountId: id } },
        {
          key: receipt.key,
          revision: receipt.revision,
          value: await encrypt(this.secret, {
            ownerId: id,
            version: account.credentialVersion,
            result,
          }),
        },
      ],
    });
    return result;
  }
  async recoverAdmin(token: string, provided: string, expected: string) {
    const rejected = () => new TraceError("관리자 계정과 복구 정보를 확인하세요.", 403);
    if (expected.length < 43 || !equal(provided, expected)) throw rejected();
    const p = await this.store.get<Pending>("pending/" + (await hash(token)));
    if (!p.value || p.value.expires < Date.now() || p.value.role !== "teacher") throw rejected();
    const id = await mac(this.secret, "account-id", p.value.identity.email),
      a = await this.store.get<Account>("account/" + id);
    if (
      !a.value?.active ||
      a.value.role !== "admin" ||
      a.value.email !== p.value.identity.email ||
      a.value.subject !== p.value.identity.sub
    )
      throw rejected();
    const receipt = await this.store.get<{ format: string; iv: string; data: string }>(
      "secure-result/recovery_" + (await hash(token)),
    );
    if (receipt.value) {
      const saved = await decrypt(this.secret, receipt.value);
      if (saved.version !== a.value.credentialVersion)
        throw new TraceError(
          "더 최근에 발급된 키가 있습니다. Google 로그인부터 복구를 다시 시작하세요.",
          409,
        );
      return saved.result;
    }
    const rate = await this.store.get("rate/" + id);
    const key = randomKey(),
      result = { issuedKey: key };
    a.value.credentialHash = await mac(this.secret, "credential/" + id, key);
    a.value.credentialVersion++;
    await this.store.commit({
      id: crypto.randomUUID(),
      changes: [
        { key: p.key, revision: p.revision },
        { key: a.key, revision: a.revision, value: a.value },
        { key: rate.key, revision: rate.revision, value: null },
        {
          key: receipt.key,
          revision: receipt.revision,
          value: await encrypt(this.secret, { version: a.value.credentialVersion, result }),
        },
      ],
    });
    return result;
  }
}
export async function verifyGoogleToken(
  token: string,
  clientId: string,
  nonce: string,
  fetcher: typeof fetch = fetch,
): Promise<Identity> {
  try {
    if (token.length > 12000) throw new Error();
    const parts = token.split(".");
    if (parts.length !== 3) throw new Error();
    const decode = (s: string) =>
      Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
    const header = JSON.parse(new TextDecoder().decode(decode(parts[0])));
    const claims = JSON.parse(new TextDecoder().decode(decode(parts[1])));
    if (header.alg !== "RS256" || typeof header.kid !== "string" || header.kid.length > 200)
      throw new Error();
    const now = Date.now() / 1000;
    if (
      !["https://accounts.google.com", "accounts.google.com"].includes(claims.iss) ||
      claims.aud !== clientId ||
      (claims.azp && claims.azp !== clientId) ||
      !Number.isFinite(claims.exp) ||
      claims.exp <= now ||
      !Number.isFinite(claims.iat) ||
      claims.iat > now + 60 ||
      claims.nonce !== nonce ||
      claims.email_verified !== true ||
      typeof claims.email !== "string" ||
      claims.email.length > 200 ||
      typeof claims.sub !== "string" ||
      !claims.sub ||
      claims.sub.length > 255
    )
      throw new Error();
    // Keep key discovery at Google's fixed endpoint, including on Workers.
    const response = await fetcher("https://www.googleapis.com/oauth2/v3/certs", {
      redirect: "manual",
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw new Error();
    const raw = await response.text();
    if (raw.length > 65536) throw new Error();
    const jwks = JSON.parse(raw) as { keys: Array<JsonWebKey & { kid: string }> };
    const key = jwks.keys.find(
      (k) => k.kid === header.kid && k.kty === "RSA" && k.alg === "RS256" && k.use === "sig",
    );
    if (!key) throw new Error();
    const imported = await crypto.subtle.importKey(
      "jwk",
      key,
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["verify"],
    );
    if (
      !(await crypto.subtle.verify(
        "RSASSA-PKCS1-v1_5",
        imported,
        decode(parts[2]),
        new TextEncoder().encode(parts[0] + "." + parts[1]),
      ))
    )
      throw new Error();
    return { sub: claims.sub, email: claims.email.toLowerCase(), hd: claims.hd };
  } catch {
    throw new TraceError("Google 계정 인증을 확인하지 못했습니다. 다시 로그인해 주세요.", 403);
  }
}
export type AuthRow = Versioned<Account>;
