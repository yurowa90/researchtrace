import {
  JSON_BODY_LIMITS,
  readLimitedJson,
  requestBodyFailure,
  publicRequestError,
} from "@/lib/request-body";
import { rejectCrossSiteWrite } from "@/lib/request-guard";
import { ensureViewer } from "@/lib/data";
import { guidanceHistory, saveGuidance } from "@/lib/guidance-store";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };
export async function GET(request: Request) {
  try {
    const viewer = await ensureViewer();
    if (!viewer) return Response.json({ error: "로그인이 필요합니다." }, { status: 401, headers });
    return Response.json(
      {
        history: await guidanceHistory(viewer, new URL(request.url).searchParams.get("key") ?? ""),
      },
      { headers },
    );
  } catch (error) {
    const bodyError = requestBodyFailure(error);
    if (bodyError) return bodyError;
    return Response.json(
      { error: publicRequestError(error, "기록을 읽지 못했습니다.") },
      { status: 403, headers },
    );
  }
}
export async function POST(request: Request) {
  const rejected = rejectCrossSiteWrite(request);
  if (rejected) return rejected;
  try {
    const viewer = await ensureViewer();
    if (!viewer) return Response.json({ error: "로그인이 필요합니다." }, { status: 401, headers });
    const body = await readLimitedJson(request, JSON_BODY_LIMITS.guidance);
    return Response.json(await saveGuidance(viewer, body), { headers });
  } catch (error) {
    const bodyError = requestBodyFailure(error);
    if (bodyError) return bodyError;
    return Response.json(
      { error: publicRequestError(error, "저장하지 못했습니다.") },
      { status: 400, headers },
    );
  }
}
