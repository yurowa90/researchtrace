import { context, readCookie, sessionCookie, json, failure } from "@/lib/trace/http";

export async function GET(request: Request) {
  try {
    const { auth, service } = context();
    const actor = await auth.session(readCookie(request, sessionCookie));
    const studentId = new URL(request.url).searchParams.get("student") || "";
    return json(await service.portfolio(actor, studentId));
  } catch (error) {
    return failure(error);
  }
}
