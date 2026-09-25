import {
  context,
  cookie,
  readCookie,
  pendingCookie,
  sessionCookie,
  writeOrigin,
  parseBody,
  json,
  failure,
} from "@/lib/trace/http";
import { GoogleVerificationRequired, LoginRejected } from "@/lib/trace/auth";
export async function POST(request: Request) {
  try {
    writeOrigin(request);
    const { auth } = context();
    const token = await auth.finish(readCookie(request, pendingCookie), await parseBody(request));
    const response = json({ ok: true });
    response.headers.append("Set-Cookie", cookie(sessionCookie, token, 8 * 3600));
    response.headers.append("Set-Cookie", cookie(pendingCookie, "", 0));
    return response;
  } catch (e) {
    if (e instanceof GoogleVerificationRequired) {
      const response = json({ error: e.message, code: e.code }, e.status);
      response.headers.append("Set-Cookie", cookie(pendingCookie, "", 0));
      return response;
    }
    if (e instanceof LoginRejected)
      return json(
        {
          error: e.message + " 문의 코드: " + e.diagnosticId,
          code: e.code,
          diagnosticId: e.diagnosticId,
        },
        e.status,
      );
    return failure(e);
  }
}
