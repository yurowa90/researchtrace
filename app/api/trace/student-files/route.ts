import { z } from "zod";
import {
  context,
  readCookie,
  sessionCookie,
  writeOrigin,
  parseBody,
  json,
  failure,
} from "@/lib/trace/http";
import { requireAdmin } from "@/lib/trace/access";
import { isTeacherPilot } from "@/lib/trace/pilot";
import { TraceError, type Store } from "@/lib/trace/model";
import { studentFileImportSchema, studentFileDetachSchema } from "@/lib/trace/student-file-service";

const jobId = z.string().regex(/^[A-Za-z0-9_-]{8,150}$/);
const year = z.number().int().min(2000).max(2100);
const post = z.discriminatedUnion("action", [
  z.object({ action: z.literal("scan-start"), id: jobId, year }).strict(),
  z.object({ action: z.enum(["scan-step", "scan-cancel"]), id: jobId }).strict(),
  studentFileImportSchema.extend({ action: z.literal("import") }).strict(),
  studentFileDetachSchema.extend({ action: z.literal("detach") }).strict(),
]);
const get = z.discriminatedUnion("action", [
  z.object({ action: z.literal("capabilities") }).strict(),
  z.object({ action: z.literal("status"), id: jobId }).strict(),
  z
    .object({
      action: z.literal("list"),
      year: z.coerce.number().int().min(2000).max(2100),
      cursor: z.coerce.number().int().min(2).optional(),
      limit: z.coerce.number().int().min(1).max(100).optional(),
    })
    .strict(),
]);
const unavailable = () => new TraceError("학생부 가져오기 연결을 준비해 주세요.", 503);

export async function GET(request: Request) {
  try {
    const { auth, service, store, config } = context();
    const actor = await auth.session(readCookie(request, sessionCookie));
    requireAdmin(actor);
    const query = [...new URL(request.url).searchParams];
    if (new Set(query.map(([key]) => key)).size !== query.length)
      throw new TraceError("요청 내용을 확인하세요.");
    const input = get.parse({ action: "capabilities", ...Object.fromEntries(query) });
    const sourceStore: Store = store;
    if (isTeacherPilot() || config.storage !== "google" || !sourceStore.studentFiles) {
      if (input.action === "capabilities") return json({ available: false });
      throw unavailable();
    }
    if (input.action === "capabilities") {
      const capability = await sourceStore.studentFiles<{ available: boolean; version?: number }>(
        actor,
        input,
      );
      if (capability.available && capability.version !== 2)
        return json({ available: false, reason: "SCRIPT_OUTDATED" });
      return json(capability);
    }
    if (input.action === "status")
      return json(await sourceStore.studentFiles(actor, { action: "scan-status", id: input.id }));
    return json(await service.studentFileSources(actor, input.year));
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: Request) {
  try {
    writeOrigin(request);
    const { auth, service, store, config } = context();
    const actor = await auth.session(readCookie(request, sessionCookie));
    requireAdmin(actor);
    if (isTeacherPilot() || config.storage !== "google") throw unavailable();
    const input = post.parse(await parseBody(request, 4000));
    const { action, ...value } = input;
    if (action === "import") return json(await service.importDriveFile(actor, value));
    if (action === "detach") return json(await service.detachFile(actor, value));
    const sourceStore: Store = store;
    if (!sourceStore.studentFiles) throw unavailable();
    return json(await sourceStore.studentFiles(actor, { ...value, action }));
  } catch (error) {
    return failure(error);
  }
}
