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
    const result = await auth.bootstrap(
      readCookie(request, pendingCookie),
      String(v.setupKey || ""),
      String(runtimeValue("TRACE_BOOTSTRAP_KEY") || ""),
      "",
      String(v.schoolName || ""),
      String(v.name || ""),
    );
    return json({ issuedKey: result.issuedKey });
  } catch (e) {
    return failure(e);
  }
}
