import {
  context,
  readCookie,
  sessionCookie,
  writeOrigin,
  parseBody,
  json,
  failure,
} from "@/lib/trace/http";
export async function GET(request: Request) {
  try {
    const { auth, service } = context(),
      { actor, directory } = await auth.sessionWithDirectory(readCookie(request, sessionCookie)),
      q = new URL(request.url).searchParams;
    return json(
      await service.view(
        actor,
        q.get("student") || undefined,
        q.get("perspective") || undefined,
        Math.min(10000, Math.max(0, Number(q.get("page")) || 0)),
        q.get("archive") === "true",
        directory,
      ),
    );
  } catch (e) {
    return failure(e);
  }
}
export async function POST(request: Request) {
  try {
    writeOrigin(request);
    const { auth, service } = context(),
      actor = await auth.session(readCookie(request, sessionCookie)),
      data = await parseBody(request);
    return json(await service.write(actor.id, data.requestId, data.action, data.input));
  } catch (e) {
    return failure(e);
  }
}
