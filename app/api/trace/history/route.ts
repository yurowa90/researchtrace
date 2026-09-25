import { context, readCookie, sessionCookie, json, failure } from "@/lib/trace/http";
export async function GET(request: Request) {
  try {
    const { auth, service } = context(),
      actor = await auth.session(readCookie(request, sessionCookie)),
      q = new URL(request.url).searchParams;
    return json(
      await service.history(
        actor,
        q.get("student") || "",
        q.get("entry") || "",
        Number(q.get("revision")),
      ),
    );
  } catch (e) {
    return failure(e);
  }
}
