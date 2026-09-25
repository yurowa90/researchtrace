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
import { validateRecovery } from "@/lib/trace/recovery";
import { hash } from "@/lib/trace/crypto";
import { TraceError } from "@/lib/trace/model";
import { z } from "zod";
import { idSchema } from "@/lib/trace/service";
export async function POST(request: Request) {
  try {
    writeOrigin(request);
    const { auth, store, config } = context(),
      actor = await auth.session(readCookie(request, sessionCookie));
    requireAdmin(actor);
    const v = z
      .object({
        id: idSchema,
        key: z.string().min(43).max(100),
        page: z.number().int().min(0),
        parts: z.array(z.object({ format: z.string(), iv: z.string(), data: z.string() })).max(100),
      })
      .strict()
      .parse(await parseBody(request, 8000000));
    const recovery = await validateRecovery(v.parts, v.key);
    if (recovery.storageId !== config.storageId || recovery.authSecret !== config.secret)
      throw new TraceError("현재 학교에서 만든 복구 파일을 선택하세요.");
    const pages = Math.ceil(recovery.rows.length / 40);
    if (v.page >= pages) throw new TraceError("복구 페이지를 확인하세요.");
    const digest = await hash(JSON.stringify(v.parts));
    return json(
      await store.rpc("trace.restoreAuth", {
        id: v.id,
        actorId: actor.id,
        version: actor.credentialVersion,
        page: v.page,
        digest,
        directoryDigest: recovery.directoryDigest,
        rows: recovery.rows.slice(v.page * 40, (v.page + 1) * 40),
        final: v.page === pages - 1,
      }),
    );
  } catch (e) {
    return failure(e);
  }
}
