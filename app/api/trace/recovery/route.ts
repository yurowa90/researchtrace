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
import { encrypt } from "@/lib/trace/crypto";
import { z } from "zod";
import type { Versioned } from "@/lib/trace/model";
export async function POST(request: Request) {
  try {
    writeOrigin(request);
    const { auth, store, config } = context(),
      actor = await auth.session(readCookie(request, sessionCookie));
    requireAdmin(actor);
    const v = z
      .object({
        key: z.string().regex(/^[A-Za-z0-9_-]{43,100}$/),
        cursor: z.number().int().min(2),
        directoryRevision: z.number().int().optional(),
      })
      .strict()
      .parse(await parseBody(request));
    const data = await store.rpc<{
      rows: Versioned[];
      nextCursor: number | null;
      directoryRevision: number;
      directoryDigest: string;
    }>("trace.recovery", {
      cursor: v.cursor,
      directoryRevision: v.directoryRevision,
      actorId: actor.id,
      version: actor.credentialVersion,
    });
    return json({
      envelope: await encrypt(v.key, {
        format: "TRACE-auth-part-v1",
        storageId: config.storageId,
        authSecret: config.secret,
        cursor: v.cursor,
        ...data,
      }),
      nextCursor: data.nextCursor,
      directoryRevision: data.directoryRevision,
    });
  } catch (e) {
    return failure(e);
  }
}
