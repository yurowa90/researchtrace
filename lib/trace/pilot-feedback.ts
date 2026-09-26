import { z } from "zod";
import { mac } from "./crypto";
import { Conflict, TraceError, type Account, type Directory, type Store } from "./model";
import { isFeedbackOpen, isTeacherPilot, studentFeedbackOpen } from "./pilot";

export const pilotVersion = "teacher-review-0.1";
export const pilotFeedbackSchema = z
  .object({
    task: z.enum(["overview", "activity", "evaluation", "discussion"]),
    outcome: z.enum(["done", "help", "blocked"]),
    message: z.string().trim().max(1000).default(""),
    expected: z.string().trim().max(1000).default(""),
    nextFix: z.string().trim().max(1000).default(""),
    usefulness: z.number().int().min(1).max(5).nullable().default(null),
  })
  .strict();
export type PilotFeedbackInput = z.infer<typeof pilotFeedbackSchema>;
export type PilotFeedbackItem = PilotFeedbackInput & {
  id: string;
  authorId: string;
  authorName: string;
  version: string;
  createdAt: string;
};
type StoredFeedback = PilotFeedbackItem & { digest: string };
const id = z.string().regex(/^[A-Za-z0-9_-]{8,80}$/);

export class PilotFeedbackService {
  private store: Store;
  private secret: string;
  constructor(store: Store, secret: string) {
    this.store = store;
    this.secret = secret;
  }

  private async scope(expected: Account, admin = false) {
    if (!isFeedbackOpen()) throw new TraceError("의견 수집이 열려 있지 않습니다.", 404);
    const [account, directory] = await this.store.getMany([
      "account/" + id.parse(expected.id),
      "directory",
    ]);
    const actor = account.value as Account | null,
      school = directory.value as Directory | null;
    if (
      !actor?.active ||
      (actor.role === "student" && !studentFeedbackOpen()) ||
      actor.role !== expected.role ||
      actor.credentialVersion !== expected.credentialVersion ||
      !school?.members.some((m) => m.id === actor.id && m.active && m.role === actor.role)
    ) {
      throw new TraceError("현재 사용 가능한 계정으로 다시 로그인하세요.", 403);
    }
    if (admin && actor.role !== "admin")
      throw new TraceError("의견 목록은 관리자만 확인할 수 있습니다.", 403);
    return { account, directory, actor, school };
  }

  async list(expected: Account): Promise<{ items: PilotFeedbackItem[] }> {
    const scope = await this.scope(expected, true);
    const row = await this.store.get<StoredFeedback[]>("pilot-feedback");
    const fresh = await this.scope(expected, true);
    if (
      scope.account.revision !== fresh.account.revision ||
      scope.directory.revision !== fresh.directory.revision
    )
      throw new Conflict();
    return {
      items: (row.value || []).map(({ digest: _digest, ...item }) => {
        void _digest;
        return item;
      }),
    };
  }

  async submit(expected: Account, requestId: string, value: unknown) {
    id.parse(requestId);
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        return await this.submitAttempt(expected, requestId, value);
      } catch (error) {
        if (!(error instanceof Conflict) || attempt === 4) throw error;
        await new Promise((resolve) => setTimeout(resolve, 20 + Math.floor(Math.random() * 131)));
      }
    }
    throw new Conflict();
  }

  private async submitAttempt(expected: Account, requestId: string, value: unknown) {
    const scope = await this.scope(expected);
    if (scope.school.maintenance)
      throw new TraceError("점검 중입니다. 의견을 보존하고 잠시 후 다시 제출하세요.", 409);
    const input = pilotFeedbackSchema.parse(value);
    const digest = await mac(this.secret, "pilot-feedback/" + expected.id, JSON.stringify(input));
    const row = await this.store.get<StoredFeedback[]>("pilot-feedback"),
      items = row.value || [];
    const prior = items.find((item) => item.id === requestId && item.authorId === scope.actor.id);
    if (prior) {
      if (prior.digest !== digest)
        throw new TraceError("같은 요청 번호로 다른 의견을 보낼 수 없습니다.", 409);
      const fresh = await this.scope(expected);
      if (
        scope.account.revision !== fresh.account.revision ||
        scope.directory.revision !== fresh.directory.revision
      )
        throw new Conflict();
      return { saved: true as const };
    }
    if (
      scope.actor.role === "student" &&
      items.filter((item) => item.authorId === scope.actor.id).length >= 5
    )
      throw new TraceError("학생 1인당 의견은 5건까지 보낼 수 있습니다.", 413);
    if (items.length >= (isTeacherPilot() ? 100 : 300))
      throw new TraceError(
        isTeacherPilot()
          ? "이번 시험판의 의견 수집 한도에 도달했습니다. 관리자에게 알려주세요."
          : "의견 수집 한도에 도달했습니다. 관리자에게 알려주세요.",
        413,
      );
    const item: StoredFeedback = {
      ...input,
      id: requestId,
      authorId: scope.actor.id,
      authorName: scope.actor.name,
      version: isTeacherPilot() ? pilotVersion : "tester-feedback-0.1",
      createdAt: new Date().toISOString(),
      digest,
    };
    const nextItems = [...items, item];
    if (
      !isTeacherPilot() &&
      new TextEncoder().encode(JSON.stringify(nextItems)).byteLength > 512 * 1024
    )
      throw new TraceError("의견 저장 용량 한도에 도달했습니다. 관리자에게 알려주세요.", 413);
    // Each CAS attempt has an immutable payload and a fresh commit ID. Google
    // and D1 receipts bind IDs to exact changes; failed CAS leaves no receipt.
    // Lost-response retries deduplicate by author/request ID + digest above.
    await this.store.commit({
      id: "pilot-feedback_" + crypto.randomUUID(),
      changes: [
        { key: scope.account.key, revision: scope.account.revision },
        { key: scope.directory.key, revision: scope.directory.revision },
        { key: row.key, revision: row.revision, value: nextItems },
      ],
    });
    return { saved: true as const };
  }
}
