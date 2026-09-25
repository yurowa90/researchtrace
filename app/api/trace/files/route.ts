import {
  context,
  readCookie,
  sessionCookie,
  writeOrigin,
  body,
  json,
  failure,
} from "@/lib/trace/http";
import { isTeacherPilot, pilotFilesUnavailable } from "@/lib/trace/pilot";
import { TraceError } from "@/lib/trace/model";
export async function POST(request: Request) {
  try {
    writeOrigin(request);
    const { auth, service } = context(),
      actor = await auth.session(readCookie(request, sessionCookie));
    if (isTeacherPilot()) throw new TraceError(pilotFilesUnavailable, 503);
    const q = new URL(request.url).searchParams,
      bytes = await body(request, 20 * 1024 * 1024);
    return json(
      await service.attach(
        actor.id,
        q.get("requestId") || "",
        q.get("student") || "",
        Number(q.get("year")),
        q.get("name") || "",
        bytes,
        "application/pdf",
      ),
    );
  } catch (e) {
    return failure(e);
  }
}
export async function GET(request: Request) {
  try {
    const { auth, service } = context(),
      actor = await auth.session(readCookie(request, sessionCookie));
    if (isTeacherPilot()) throw new TraceError(pilotFilesUnavailable, 503);
    const q = new URL(request.url).searchParams,
      { file, bytes } = await service.file(actor, q.get("student") || "", q.get("id") || "");
    return new Response(bytes as BodyInit, {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": "attachment; filename*=UTF-8''" + encodeURIComponent(file.name),
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (e) {
    return failure(e);
  }
}
