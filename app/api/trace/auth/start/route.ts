import { context, cookie, oauthCookie, failure } from "@/lib/trace/http";
import { hash, randomKey, seal } from "@/lib/trace/crypto";
import { TraceError } from "@/lib/trace/model";
export async function GET(request: Request) {
  try {
    const { config } = context(),
      query = new URL(request.url).searchParams,
      role = query.get("role") || "auto";
    if (query.getAll("role").length > 1 || !["auto", "teacher", "student"].includes(role))
      throw new TraceError("로그인 요청을 다시 시작하세요.");
    const state = randomKey(),
      nonce = randomKey(),
      verifier = randomKey(),
      expires = Date.now() + 600000;
    const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    for (const [k, v] of Object.entries({
      client_id: config.googleClientId,
      redirect_uri: config.callback,
      response_type: "code",
      scope: "openid email",
      state,
      nonce,
      code_challenge: await hash(verifier),
      code_challenge_method: "S256",
      prompt: "select_account",
    }))
      url.searchParams.set(k, v);
    return new Response(null, {
      status: 302,
      headers: {
        Location: url.toString(),
        "Set-Cookie": cookie(
          oauthCookie,
          await seal(config.secret, "oauth", { state, nonce, verifier, role, expires }),
          600,
        ),
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
      },
    });
  } catch (e) {
    return failure(e);
  }
}
