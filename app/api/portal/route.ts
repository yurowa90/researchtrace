import {
  JSON_BODY_LIMITS,
  readLimitedJson,
  requestBodyFailure,
  publicRequestError,
} from "@/lib/request-body";
import { rejectCrossSiteWrite } from "@/lib/request-guard";
import { ensureViewer, getPortalData, performPortalAction } from "@/lib/data";
import { StudentLinkConflictError } from "@/lib/school-permissions";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const viewer = await ensureViewer();
    if (!viewer) return Response.json({ error: "로그인이 필요합니다." }, { status: 401 });
    return Response.json(await getPortalData(viewer), {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    const bodyError = requestBodyFailure(error);
    if (bodyError) return bodyError;
    console.error("portal GET failed", error instanceof Error ? error.name : "unknown");
    return Response.json(
      {
        error: publicRequestError(
          error,
          "자료를 처리하지 못했습니다. 잠시 후 다시 시도하고 문제가 계속되면 관리자에게 알려주세요.",
        ),
      },
      {
        status: error instanceof StudentLinkConflictError ? 403 : 500,
        headers: { "Cache-Control": "private, no-store" },
      },
    );
  }
}

export async function POST(request: Request) {
  const rejected = rejectCrossSiteWrite(request);
  if (rejected) return rejected;
  try {
    const viewer = await ensureViewer();
    if (!viewer) return Response.json({ error: "로그인이 필요합니다." }, { status: 401 });
    const body = await readLimitedJson(request, JSON_BODY_LIMITS.profile);
    return Response.json(await performPortalAction(viewer, body));
  } catch (error) {
    const bodyError = requestBodyFailure(error);
    if (bodyError) return bodyError;
    console.error("portal POST failed", error instanceof Error ? error.name : "unknown");
    return Response.json(
      {
        error: publicRequestError(
          error,
          "자료를 처리하지 못했습니다. 잠시 후 다시 시도하고 문제가 계속되면 관리자에게 알려주세요.",
        ),
      },
      { status: 400 },
    );
  }
}
