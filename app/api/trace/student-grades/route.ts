import { z } from "zod";
import {
  context,
  failure,
  json,
  parseBody,
  readCookie,
  sessionCookie,
  writeOrigin,
} from "@/lib/trace/http";
import { StudentGradeService } from "@/lib/trace/student-grade-service";
const envelope = z
  .object({ studentId: z.string(), requestId: z.string(), input: z.unknown() })
  .strict();
export async function GET(request: Request) {
  try {
    const { auth, store } = context(),
      actor = await auth.session(readCookie(request, sessionCookie)),
      query = new URL(request.url).searchParams,
      service = new StudentGradeService(store);
    return json(
      query.get("manage") === "true"
        ? await service.manage(actor, query.get("student") || "")
        : await service.view(actor, query.get("student") || ""),
    );
  } catch (error) {
    return failure(error);
  }
}
export async function POST(request: Request) {
  try {
    writeOrigin(request);
    const { auth, store } = context(),
      actor = await auth.session(readCookie(request, sessionCookie)),
      v = envelope.parse(await parseBody(request, 16000));
    return json(
      await new StudentGradeService(store).write(actor, v.studentId, v.requestId, v.input),
    );
  } catch (error) {
    return failure(error);
  }
}
