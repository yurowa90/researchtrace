import {
  context,
  readCookie,
  pendingCookie,
  writeOrigin,
  parseBody,
  json,
  failure,
} from "@/lib/trace/http";
import { runtimeValue } from "@/lib/site-runtime";
export async function POST(request: Request) {
  try {
    writeOrigin(request);
    const { auth } = context(),
      v = await parseBody(request);
    return json(
      await auth.recoverAdmin(
        readCookie(request, pendingCookie),
        String(v.recoveryKey || ""),
        String(runtimeValue("TRACE_ADMIN_RECOVERY_KEY") || ""),
      ),
    );
  } catch (e) {
    return failure(e);
  }
}
