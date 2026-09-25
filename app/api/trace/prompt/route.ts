import {
  context,
  readCookie,
  sessionCookie,
  writeOrigin,
  parseBody,
  json,
  failure,
} from "@/lib/trace/http";
import { z } from "zod";
import { idSchema } from "@/lib/trace/service";
export async function POST(request: Request) {
  try {
    writeOrigin(request);
    const { auth, service } = context(),
      actor = await auth.session(readCookie(request, sessionCookie)),
      v = z
        .object({ studentId: idSchema, entryIds: z.array(idSchema).max(20) })
        .parse(await parseBody(request));
    return json({ prompt: await service.prompt(actor, v.studentId, v.entryIds) });
  } catch (e) {
    return failure(e);
  }
}
