import { z } from "zod";
import { context, readCookie, sessionCookie, writeOrigin, parseBody, json, failure } from "@/lib/trace/http";
import { requireAdmin } from "@/lib/trace/access";
import { TraceError } from "@/lib/trace/model";
import { isTeacherPilot } from "@/lib/trace/pilot";

const id = z.string().uuid();
const driveId = z.string().regex(/^[A-Za-z0-9_-]{3,100}$/);
const requestSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start"), id, folderId: driveId, year: z.number().int().min(2000).max(2100) }).strict(),
  z.object({ action: z.literal("step"), id }).strict(),
  z.object({ action: z.literal("status"), id }).strict(),
  z.object({ action: z.literal("cancel"), id }).strict(),
  z.object({ action: z.literal("import"), id, fileId: driveId, studentId: id, requestId: id }).strict(),
]);
const unavailable = "Drive 학생부 가져오기 연결을 준비 중입니다. 학생을 선택한 뒤 학생부 PDF 탭에서 직접 등록할 수 있습니다.";

export async function GET(request: Request) {
  try {
    const { auth, store, config } = context();
    const actor = await auth.session(readCookie(request, sessionCookie));
    requireAdmin(actor);
    if (isTeacherPilot() || config.storage !== "google") return json({ available: false, reason: unavailable });
    // Older Apps Script installations do not support this operation. Hide the
    // importer until both deployments agree; direct PDF registration still works.
    try {
      const result = await store.rpc<{ available?: boolean }>("trace.studentFiles", { action: "capabilities", actorId: actor.id, version: actor.credentialVersion });
      return json(result?.available === true ? { available: true } : { available: false, reason: unavailable });
    } catch { return json({ available: false, reason: unavailable }); }
  } catch (error) { return failure(error); }
}

export async function POST(request: Request) {
  try {
    writeOrigin(request);
    const { auth, store, config } = context();
    const actor = await auth.session(readCookie(request, sessionCookie));
    requireAdmin(actor);
    if (isTeacherPilot() || config.storage !== "google") throw new TraceError(unavailable, 503);
    const input = requestSchema.parse(await parseBody(request, 4000));
    return json(await store.rpc("trace.studentFiles", { ...input, actorId: actor.id, version: actor.credentialVersion }));
  } catch (error) { return failure(error); }
}
