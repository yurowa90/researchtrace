import { AdminTransferService } from "@/lib/trace/admin-transfer";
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
export async function POST(request: Request) {
  try {
    writeOrigin(request);
    const { store, config } = context();
    const token = await new AdminTransferService(store, config.secret).accept(
      readCookie(request, pendingCookie),
      await parseBody(request),
    );
    const response = json({ ok: true });
    response.headers.append("Set-Cookie", cookie(sessionCookie, token, 8 * 3600));
    response.headers.append("Set-Cookie", cookie(pendingCookie, "", 0));
    return response;
  } catch (e) {
    return failure(e);
  }
}
