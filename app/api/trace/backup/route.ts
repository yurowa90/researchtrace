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
import { idSchema } from "@/lib/trace/service";
import { z } from "zod";
export async function POST(request: Request) {
  try {
    writeOrigin(request);
    const { auth, store } = context(),
      actor = await auth.session(readCookie(request, sessionCookie));
    requireAdmin(actor);
    const v = z
      .object({ id: idSchema, action: z.enum(["start", "status", "step", "rehearse", "cancel"]) })
      .strict()
      .parse(await parseBody(request));
    return json(
      await store.rpc("trace.backup", {
        ...v,
        actorId: actor.id,
        version: actor.credentialVersion,
      }),
    );
  } catch (e) {
    return failure(e);
  }
}
