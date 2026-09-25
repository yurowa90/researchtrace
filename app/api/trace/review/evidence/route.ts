import { context, failure, json, readCookie, sessionCookie } from "@/lib/trace/http";
import { EvidenceService } from "@/lib/trace/review-evidence";

export async function GET(request: Request) {
  try {
    const { auth, store } = context(),
      actor = await auth.session(readCookie(request, sessionCookie));
    const query = new URL(request.url).searchParams,
      version = query.get("revision") || "";
    // Pass malformed revisions through as NaN so role checks still precede validation.
    const revision = /^(0|[1-9]\d{0,15})$/.test(version) ? Number(version) : NaN;
    return json(
      await new EvidenceService(store).view(
        actor,
        query.get("student") || "",
        revision,
        query.get("id") || "",
        query.get("archive") === "true",
      ),
    );
  } catch (error) {
    return failure(error);
  }
}
