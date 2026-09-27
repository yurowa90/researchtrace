import { z } from "zod";
import { requireAdmin } from "./access";
import { decrypt, encrypt, equal, hash, mac, randomKey } from "./crypto";
import {
  Conflict,
  TraceError,
  memberOf,
  type Account,
  type Directory,
  type Store,
  type Versioned,
} from "./model";
import type { Identity } from "./auth";

export type AdminInvitation = {
  id: string;
  fromId: string;
  fromVersion: number;
  targetId: string;
  email: string;
  name: string;
  keyHash: string;
  expiresAt: number;
};
type Pending = { identity: Identity; role: "teacher" | "student"; expires: number };
type Receipt = {
  digest: string;
  actorVersion: number;
  invitationId?: string;
  result: Awaited<ReturnType<typeof encrypt>>;
};
type IssuedInvitation = { issuedKey: string; email: string; name: string; expiresAt: number };
const invitationKey = "secure-result/admin-transfer";
const requestSchema = z.string().regex(/^[a-zA-Z0-9_-]{8,80}$/);
const invitationSchema = z
  .object({
    email: z
      .string()
      .trim()
      .email()
      .max(200)
      .transform((s) => s.toLowerCase()),
    name: z.string().trim().min(1).max(80),
  })
  .strict();
const rejected = () =>
  new TraceError("관리자 인계 정보가 유효하지 않습니다. Google 계정과 발급키를 확인하세요.", 403);

export class AdminTransferService {
  store: Store;
  secret: string;
  constructor(store: Store, secret: string) {
    this.store = store;
    this.secret = secret;
  }

  private async administrator(actorId: string) {
    const [a, d] = (await this.store.getMany(["account/" + actorId, "directory"])) as [
      Versioned<Account>,
      Versioned<Directory>,
    ];
    if (!a.value) throw new TraceError("로그인이 필요합니다.", 401);
    requireAdmin(a.value);
    if (!d.value) throw new TraceError("학교 초기 설정이 필요합니다.", 503);
    const admins = d.value.members.filter((m) => m.active && m.role === "admin");
    if (admins.length !== 1 || admins[0].id !== actorId) throw new Conflict();
    return {
      a: a as Versioned<Account> & { value: Account },
      d: d as Versioned<Directory> & { value: Directory },
    };
  }

  async status(actorId: string) {
    const { a } = await this.administrator(actorId);
    const invitation = (await this.store.get<AdminInvitation>(invitationKey)).value;
    if (
      !invitation ||
      invitation.expiresAt <= Date.now() ||
      invitation.fromId !== a.value.id ||
      invitation.fromVersion !== a.value.credentialVersion
    )
      return { pending: null };
    const { email, name, expiresAt } = invitation;
    return { pending: { email, name, expiresAt } };
  }

  async create(actorId: string, requestId: string, input: unknown): Promise<IssuedInvitation> {
    requestSchema.parse(requestId);
    const v = invitationSchema.parse(input),
      { a, d } = await this.administrator(actorId);
    if (d.value.maintenance)
      throw new TraceError("백업 또는 점검 중입니다. 잠시 후 다시 실행하세요.", 409);
    const targetId = await mac(this.secret, "account-id", v.email),
      digest = await hash(JSON.stringify({ action: "create", input: v }));
    const [target, invitation, receipt] = (await this.store.getMany([
      "account/" + targetId,
      invitationKey,
      "secure-result/admin-transfer_" + actorId + "_" + requestId,
    ])) as [Versioned<Account>, Versioned<AdminInvitation>, Versioned<Receipt>];
    if (receipt.value) {
      if (
        receipt.value.digest !== digest ||
        receipt.value.actorVersion !== a.value.credentialVersion ||
        !invitation.value ||
        invitation.value.id !== receipt.value.invitationId ||
        invitation.value.fromId !== actorId ||
        invitation.value.fromVersion !== a.value.credentialVersion ||
        invitation.value.expiresAt <= Date.now()
      )
        throw new Conflict();
      return decrypt(this.secret, receipt.value.result);
    }
    // A tombstoned account is also ineligible: starting its version at one
    // could otherwise revive a previously issued session.
    if (
      target.revision !== 0 ||
      target.value ||
      d.value.members.some((m) => m.id === targetId || m.email === v.email) ||
      d.value.students.some((s) => s.accountId === targetId)
    )
      throw new TraceError("이미 등록된 계정입니다. 다른 새 관리자 계정을 지정하세요.", 409);
    const id = crypto.randomUUID(),
      issuedKey = randomKey(),
      expiresAt = Date.now() + 24 * 3600000;
    const next: AdminInvitation = {
      id,
      fromId: actorId,
      fromVersion: a.value.credentialVersion,
      targetId,
      ...v,
      keyHash: await mac(this.secret, "admin-transfer/" + id, issuedKey),
      expiresAt,
    };
    const result = { issuedKey, ...v, expiresAt };
    await this.store.commit({
      id: "admin-transfer_" + actorId + "_" + requestId,
      changes: [
        { key: a.key, revision: a.revision },
        { key: d.key, revision: d.revision },
        { key: target.key, revision: target.revision },
        { key: invitation.key, revision: invitation.revision, value: next },
        {
          key: receipt.key,
          revision: receipt.revision,
          value: {
            digest,
            actorVersion: a.value.credentialVersion,
            invitationId: id,
            result: await encrypt(this.secret, result),
          },
        },
      ],
    });
    return result;
  }

  async cancel(actorId: string, requestId: string): Promise<{ cancelled: true }> {
    requestSchema.parse(requestId);
    const { a, d } = await this.administrator(actorId);
    if (d.value.maintenance)
      throw new TraceError("백업 또는 점검 중입니다. 잠시 후 다시 실행하세요.", 409);
    const digest = await hash(JSON.stringify({ action: "cancel" }));
    const [invitation, receipt] = (await this.store.getMany([
      invitationKey,
      "secure-result/admin-transfer_" + actorId + "_" + requestId,
    ])) as [Versioned<AdminInvitation>, Versioned<Receipt>];
    if (receipt.value) {
      if (
        receipt.value.digest !== digest ||
        receipt.value.actorVersion !== a.value.credentialVersion
      )
        throw new Conflict();
      return decrypt(this.secret, receipt.value.result);
    }
    const result = { cancelled: true as const };
    await this.store.commit({
      id: "admin-transfer_" + actorId + "_" + requestId,
      changes: [
        { key: a.key, revision: a.revision },
        { key: d.key, revision: d.revision },
        { key: invitation.key, revision: invitation.revision, value: null },
        {
          key: receipt.key,
          revision: receipt.revision,
          value: {
            digest,
            actorVersion: a.value.credentialVersion,
            result: await encrypt(this.secret, result),
          },
        },
      ],
    });
    return result;
  }

  async accept(pendingToken: string, input: unknown): Promise<string> {
    if (!/^[A-Za-z0-9_-]{43}$/.test(pendingToken)) throw rejected();
    const fields = z
      .object({ key: z.string().trim().min(1).max(200) })
      .strict()
      .parse(input);
    const [p, i] = (await this.store.getMany([
      "pending/" + (await hash(pendingToken)),
      invitationKey,
    ])) as [Versioned<Pending>, Versioned<AdminInvitation>];
    if (
      !p.value ||
      p.value.expires <= Date.now() ||
      p.value.role !== "teacher" ||
      !i.value ||
      i.value.expiresAt <= Date.now() ||
      p.value.identity.email !== i.value.email
    )
      throw rejected();
    const identity = p.value.identity,
      invitation = i.value,
      targetId = await mac(this.secret, "account-id", identity.email);
    if (invitation.targetId !== targetId || invitation.fromId === targetId) throw rejected();
    const [a, d, target, subject, rate] = (await this.store.getMany([
      "account/" + invitation.fromId,
      "directory",
      "account/" + targetId,
      "subject/" + (await hash(identity.sub)),
      "rate/admin-transfer_" + targetId,
    ])) as [
      Versioned<Account>,
      Versioned<Directory>,
      Versioned<Account>,
      Versioned<{ accountId: string }>,
      Versioned<{ failures: number; until: number }>,
    ];
    if (
      !a.value?.active ||
      a.value.role !== "admin" ||
      a.value.credentialVersion !== invitation.fromVersion ||
      !d.value
    )
      throw rejected();
    const admins = d.value.members.filter((m) => m.active && m.role === "admin");
    if (
      admins.length !== 1 ||
      admins[0].id !== a.value.id ||
      a.value.id !== invitation.fromId ||
      target.revision !== 0 ||
      target.value ||
      d.value.members.some((m) => m.id === targetId || m.email === identity.email) ||
      d.value.students.some((s) => s.accountId === targetId) ||
      (subject.value && subject.value.accountId !== targetId)
    )
      throw rejected();
    if (d.value.maintenance)
      throw new TraceError("백업 또는 점검 중입니다. 잠시 후 다시 실행하세요.", 409);
    const now = Date.now(),
      withinWindow = rate.value && rate.value.until > now;
    if (withinWindow && rate.value!.failures >= 5)
      throw new TraceError("인계 시도가 많습니다. 15분 후 다시 시도하세요.", 429);
    // Reserve the attempt before inspecting the key. The counter survives
    // new OAuth attempts and invitation replacement for the same target.
    await this.store.commit({
      id: crypto.randomUUID(),
      changes: [
        { key: p.key, revision: p.revision },
        { key: i.key, revision: i.revision },
        {
          key: rate.key,
          revision: rate.revision,
          value: {
            failures: (withinWindow ? rate.value!.failures : 0) + 1,
            until: withinWindow ? rate.value!.until : now + 900000,
          },
        },
      ],
    });
    rate.revision++;
    if (
      !equal(
        invitation.keyHash,
        await mac(this.secret, "admin-transfer/" + invitation.id, fields.key),
      ) ||
      p.value.expires <= Date.now() ||
      invitation.expiresAt <= Date.now()
    )
      throw rejected();
    const oldAccount: Account = {
      ...a.value,
      allStudents: false,
      credentialVersion: a.value.credentialVersion + 1,
    };
    if (oldAccount.email?.endsWith("@goedu.kr")) oldAccount.role = "teacher";
    else oldAccount.active = false;
    const account: Account = {
      id: targetId,
      email: identity.email,
      name: invitation.name,
      role: "admin",
      active: true,
      allStudents: false,
      studentId: null,
      subject: identity.sub,
      credentialVersion: 1,
      credentialHash: await mac(this.secret, "credential/" + targetId, fields.key),
      identityHash: "",
    };
    const directory: Directory = {
      ...d.value,
      members: [
        ...d.value.members.map((m) => (m.id === oldAccount.id ? memberOf(oldAccount) : m)),
        memberOf(account),
      ],
    };
    const sessionToken = randomKey();
    await this.store.commit({
      id: crypto.randomUUID(),
      changes: [
        { key: p.key, revision: p.revision, value: null },
        { key: i.key, revision: i.revision, value: null },
        { key: rate.key, revision: rate.revision, value: null },
        { key: a.key, revision: a.revision, value: oldAccount },
        { key: d.key, revision: d.revision, value: directory },
        { key: target.key, revision: target.revision, value: account },
        { key: subject.key, revision: subject.revision, value: { accountId: targetId } },
        {
          key: "session/" + (await hash(sessionToken)),
          revision: 0,
          value: {
            accountId: targetId,
            version: account.credentialVersion,
            expires: Date.now() + 8 * 3600000,
            revoked: false,
          },
        },
      ],
    });
    return sessionToken;
  }
}
