import {
  JSON_BODY_LIMITS,
  readLimitedJson,
  requestBodyFailure,
  publicRequestError,
} from "@/lib/request-body";
import { ensureViewer } from "@/lib/data";
import {
  getStudentReport,
  getStudentHistory,
  saveStudentGuidance,
  StudentAccessError,
} from "@/lib/student-data";
import { SharedStorageSetupError } from "@/lib/google-bridge";
import { SiteAccessError } from "@/lib/site-runtime";
import { rejectCrossSiteWrite } from "@/lib/request-guard";
import { StudentLinkConflictError } from "@/lib/school-permissions";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
function failure(error: unknown) {
  const bodyError = requestBodyFailure(error);
  if (bodyError) return bodyError;
  if (error instanceof SharedStorageSetupError)
    return Response.json(
      {
        state: "setup",
        error:
          "학교 자료 연결을 준비하고 있습니다. 연결이 완료되면 학생 계정으로 사용할 수 있습니다.",
      },
      { status: 503, headers },
    );
  if (
    error instanceof StudentAccessError ||
    error instanceof SiteAccessError ||
    error instanceof StudentLinkConflictError
  )
    return Response.json({ state: "forbidden", error: error.message }, { status: 403, headers });
  return Response.json(
    { error: publicRequestError(error, "자료를 처리하지 못했습니다. 다시 확인해 주세요.") },
    { status: 400, headers },
  );
}
export async function GET(request: Request) {
  try {
    const viewer = await ensureViewer();
    if (!viewer)
      return Response.json(
        { state: "login", error: "로그인이 필요합니다." },
        { status: 401, headers },
      );
    if (viewer.status === "pending") return Response.json({ state: "pending" }, { headers });
    const params = new URL(request.url).searchParams,
      raw = params.get("student"),
      studentId = raw === null ? undefined : Number(raw);
    if (studentId !== undefined && (!Number.isSafeInteger(studentId) || studentId < 1))
      throw new StudentAccessError();
    const key = params.get("history");
    return Response.json(
      key !== null
        ? { history: await getStudentHistory(viewer, key, studentId) }
        : await getStudentReport(viewer, studentId),
      { headers },
    );
  } catch (error) {
    return failure(error);
  }
}
export async function POST(request: Request) {
  const rejected = rejectCrossSiteWrite(request);
  if (rejected) return rejected;
  try {
    const viewer = await ensureViewer();
    if (!viewer) return Response.json({ error: "로그인이 필요합니다." }, { status: 401, headers });
    const body = await readLimitedJson(request, JSON_BODY_LIMITS.guidance);
    return Response.json(await saveStudentGuidance(viewer, body), { headers });
  } catch (error) {
    return failure(error);
  }
}
