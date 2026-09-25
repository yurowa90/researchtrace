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
import { hash, randomKey } from "@/lib/trace/crypto";
import { TraceError } from "@/lib/trace/model";
import { z } from "zod";
import { idSchema } from "@/lib/trace/service";
type Ticket = { id: string; actorId: string; version: number; expires: number };
export async function POST(request: Request) {
  try {
    writeOrigin(request);
    const { auth, service, store } = context(),
      v = await parseBody(request);
    if (v.action === "ticket") {
      const actor = await auth.session(readCookie(request, sessionCookie));
      requireAdmin(actor);
      const id = idSchema.parse(v.id);
      await store.rpc("trace.export", {
        id,
        action: "list",
        area: "root",
        actorId: actor.id,
        version: actor.credentialVersion,
      });
      const token = randomKey();
      await store.commit({
        id: crypto.randomUUID(),
        changes: [
          {
            key: "pending/export_" + (await hash(token)),
            revision: 0,
            value: {
              id,
              actorId: actor.id,
              version: actor.credentialVersion,
              expires: Date.now() + 24 * 3600000,
            },
          },
        ],
      });
      return json({ token, expiresHours: 24 });
    }
    const value = z
        .object({
          id: idSchema,
          action: z.enum(["list", "file"]),
          area: z.enum(["root", "originals"]).optional(),
          cursor: z.string().max(5000).optional(),
          fileId: z
            .string()
            .regex(/^[A-Za-z0-9_-]{10,150}$/)
            .optional(),
        })
        .strict()
        .parse(v),
      token = request.headers.get("authorization")?.replace(/^Bearer /, "") || "";
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) throw new TraceError("백업 연결키가 필요합니다.", 401);
    const ticket = await store.get<Ticket>("pending/export_" + (await hash(token)));
    if (!ticket.value || ticket.value.expires < Date.now() || ticket.value.id !== value.id)
      throw new TraceError("백업 연결키가 만료되었거나 잘못되었습니다.", 401);
    const actor = (await service.actor(ticket.value.actorId)).value;
    requireAdmin(actor);
    if (actor.credentialVersion !== ticket.value.version)
      throw new TraceError("백업 연결 권한이 회수되었습니다.", 401);
    return json(
      await store.rpc("trace.export", {
        ...value,
        actorId: actor.id,
        version: actor.credentialVersion,
      }),
    );
  } catch (e) {
    return failure(e);
  }
}
