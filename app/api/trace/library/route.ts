import { z } from "zod";
import { Buffer } from "node:buffer";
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
import { libraryId, publicationSchema, type Material, type LibraryPage } from "@/lib/trace/library";
import { encodeLibraryCursor, decodeLibraryCursor } from "@/lib/trace/library-cursor";
import { hash } from "@/lib/trace/crypto";
import { TraceError } from "@/lib/trace/model";
import { isTeacherPilot, pilotLibraryUnavailable } from "@/lib/trace/pilot";

const scan = z
  .object({
    action: z.enum(["scan-start", "scan-step", "scan-status", "scan-cancel"]),
    id: z.string().uuid(),
  })
  .strict();
const withdraw = z
  .object({
    action: z.literal("withdraw"),
    id: libraryId,
    requestId: z.string().uuid(),
    revision: z.number().int().positive(),
  })
  .strict();
export async function POST(request: Request) {
  try {
    writeOrigin(request);
    const { auth, store } = context(),
      actor = await auth.session(readCookie(request, sessionCookie));
    requireAdmin(actor);
    const value = z.union([publicationSchema, scan, withdraw]).parse(await parseBody(request));
    if (isTeacherPilot() && ["scan-start", "scan-step", "publish"].includes(value.action))
      throw new TraceError(pilotLibraryUnavailable, 503);
    return json(
      await store.rpc("trace.library", {
        ...value,
        actorId: actor.id,
        version: actor.credentialVersion,
      }),
    );
  } catch (e) {
    return failure(e);
  }
}
export async function GET(request: Request) {
  try {
    const { auth, store, config } = context(),
      actor = await auth.session(readCookie(request, sessionCookie)),
      q = new URL(request.url).searchParams;
    const common = {
      actorId: actor.id,
      version: actor.credentialVersion,
      perspective: q.get("perspective") || "",
    };
    const action = q.get("action") || "list";
    if (isTeacherPilot() && action === "file") throw new TraceError(pilotLibraryUnavailable, 503);
    if (action === "list") {
      const rawCursor = q.get("cursor") || "2";
      const input = z
        .object({
          query: z.string().max(200),
          year: z.number().int().min(0).max(2100),
          category: z.string().max(50),
          state: z.enum(["", "pending"]),
        })
        .parse({
          query: q.get("q") || "",
          year: Number(q.get("year") || 0),
          category: q.get("category") || "",
          state: q.get("state") || "",
        });
      const scope = { ...common, ...input };
      const cursor =
        config.storage === "d1"
          ? await decodeLibraryCursor(config.secret, rawCursor, scope)
          : z.number().int().min(2).parse(Number(rawCursor));
      const result = await store.rpc<LibraryPage>("trace.library", {
        action,
        ...common,
        ...input,
        cursor,
      });
      // Raw keyset keys can identify an unpublished Drive source. Keep them
      // server-side and bind an opaque browser cursor to this viewer and query.
      if (config.storage === "d1" && typeof result.nextCursor === "string")
        result.nextCursor = await encodeLibraryCursor(config.secret, result.nextCursor, scope);
      return json(result);
    }
    if (!["detail", "file"].includes(action)) throw new TraceError("자료 요청을 확인하세요.");
    const id = libraryId.parse(q.get("id")),
      number = z
        .number()
        .int()
        .positive()
        .parse(Number(q.get("number")));
    const data = await store.rpc<
      Material & { base64?: string; bytes?: Uint8Array; sha256?: string }
    >("trace.library", { action, id, number, ...common });
    if (action === "detail") return json(data);
    if ((!data.base64 && !data.bytes) || !data.file)
      throw new TraceError("자료를 찾을 수 없습니다.", 404);
    const bytes = data.bytes ? Buffer.from(data.bytes) : Buffer.from(data.base64!, "base64");
    if (bytes.length !== data.file.bytes || (await hash(bytes)) !== data.sha256)
      throw new TraceError("자료 파일 검증에 실패했습니다.", 503);
    return new Response(bytes, {
      headers: {
        "Content-Type": /\.pdf$/i.test(data.file.name)
          ? "application/pdf"
          : "application/octet-stream",
        "Content-Disposition": "attachment; filename*=UTF-8''" + encodeURIComponent(data.file.name),
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (e) {
    return failure(e);
  }
}
