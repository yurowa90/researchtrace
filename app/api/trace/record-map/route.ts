import { z } from "zod";
import { TraceError } from "@/lib/trace/model";
import {
  context,
  failure,
  json,
  parseBody,
  readCookie,
  sessionCookie,
  writeOrigin,
} from "@/lib/trace/http";
import { RecordMapService } from "@/lib/trace/record-map-service";

const envelope = z
  .object({
    viewerId: z.string().min(1),
    requestId: z.string(),
    studentId: z.string(),
    action: z.string(),
    input: z.unknown(),
  })
  .strict();
export async function GET(request: Request) {
  try {
    const { auth, store, config } = context(),
      actor = await auth.session(readCookie(request, sessionCookie)),
      query = new URL(request.url).searchParams;
    return json(
      await new RecordMapService(store, config.secret).view(
        actor,
        query.get("student") || "",
        query.get("archive") === "true",
      ),
    );
  } catch (error) {
    return failure(error);
  }
}
export async function POST(request: Request) {
  try {
    writeOrigin(request);
    const { auth, store, config } = context(),
      actor = await auth.session(readCookie(request, sessionCookie));
    const data = envelope.parse(await parseBody(request, 1024 * 1024));
    if (data.viewerId !== actor.id)
      throw new TraceError("계정이 바뀌었습니다. 기록 지도를 다시 열어 주세요.", 403);
    return json(
      await new RecordMapService(store, config.secret).write(
        actor.id,
        data.requestId,
        data.studentId,
        data.action,
        data.input,
        actor,
      ),
    );
  } catch (error) {
    return failure(error);
  }
}
