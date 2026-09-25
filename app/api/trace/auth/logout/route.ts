import {
  context,
  cookie,
  readCookie,
  sessionCookie,
  pendingCookie,
  oauthCookie,
  writeOrigin,
  json,
  failure,
} from "@/lib/trace/http";
export async function POST(request: Request) {
  // An untrusted request must not clear any browser authentication state.
  try {
    writeOrigin(request);
  } catch (e) {
    return failure(e);
  }
  const token = readCookie(request, sessionCookie);
  let revocationConfirmed = false;
  try {
    if (/^[A-Za-z0-9_-]{43}$/.test(token)) {
      await context().auth.logout(token);
      revocationConfirmed = true;
    }
  } catch {
    /* Do not claim that a remote session was revoked after a lost response. */
  }
  // Local logout must still finish when Google cannot confirm revocation.
  const response = json({ ok: true, cookiesCleared: true, revocationConfirmed });
  for (const name of [sessionCookie, pendingCookie, oauthCookie])
    response.headers.append("Set-Cookie", cookie(name, "", 0));
  return response;
}
