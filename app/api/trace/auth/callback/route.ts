import { context, cookie, readCookie, oauthCookie, pendingCookie } from "@/lib/trace/http";
import { open } from "@/lib/trace/crypto";
import { verifyGoogleToken } from "@/lib/trace/auth";
import { TraceError } from "@/lib/trace/model";
export async function GET(request: Request) {
  let reason:
    | "state"
    | "exchange_network"
    | "exchange_invalid_client"
    | "exchange_invalid_grant"
    | "exchange_invalid_request"
    | "exchange_response"
    | "identity"
    | "access"
    | "storage" = "storage";
  try {
    const { config, auth } = context(),
      q = new URL(request.url).searchParams;
    reason = "state";
    const state = await open<{
      state: string;
      nonce: string;
      verifier: string;
      role: "auto" | "teacher" | "student";
      expires: number;
    }>(config.secret, "oauth", readCookie(request, oauthCookie));
    if (
      !state ||
      !["auto", "teacher", "student"].includes(state.role) ||
      state.expires < Date.now() ||
      q.getAll("state").length !== 1 ||
      q.getAll("code").length !== 1 ||
      q.get("state") !== state.state ||
      !q.get("code") ||
      q.has("error") ||
      (q.has("iss") && q.get("iss") !== "https://accounts.google.com")
    )
      throw new Error();
    // Google's authorization code is single-use. Anonymous starts need no DB
    // write; only a successful exchange may create a one-use pending identity.
    // Workers supports manual redirects. Reject non-2xx responses below so
    // authorization codes and the client secret stay at this exact endpoint.
    reason = "exchange_network";
    const response = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code: q.get("code")!,
        client_id: config.googleClientId,
        client_secret: config.googleClientSecret,
        redirect_uri: config.callback,
        code_verifier: state.verifier,
      }),
      redirect: "manual",
      signal: AbortSignal.timeout(15000),
    });
    reason = "exchange_response";
    const raw = await response.text();
    if (raw.length > 32000) throw new Error();
    const data = JSON.parse(raw) as { error?: unknown; id_token?: unknown } | null;
    if (!response.ok) {
      if (data?.error === "invalid_client") reason = "exchange_invalid_client";
      else if (data?.error === "invalid_grant") reason = "exchange_invalid_grant";
      else if (data?.error === "invalid_request") reason = "exchange_invalid_request";
      throw new Error();
    }
    const token = data?.id_token;
    if (typeof token !== "string") throw new Error();
    reason = "identity";
    const identity = await verifyGoogleToken(token, config.googleClientId, state.nonce);
    reason = "storage";
    const pending = await auth.createPendingForLogin(identity, state.role);
    const headers = new Headers({
      Location: config.origin + "/school?verify=" + pending.role,
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
    });
    headers.append("Set-Cookie", cookie(oauthCookie, "", 0));
    headers.append("Set-Cookie", cookie(pendingCookie, pending.token, 600));
    return new Response(null, { status: 303, headers });
  } catch (error) {
    if (reason === "storage" && error instanceof TraceError && error.status === 403)
      reason = "access";
    // Only a fixed stage code reaches the browser; provider errors, tokens and
    // identity details must never be reflected in the redirect or response.
    const headers = new Headers({
      Location: "/school?login=failed&reason=" + reason,
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
    });
    headers.append("Set-Cookie", cookie(oauthCookie, "", 0));
    headers.append("Set-Cookie", cookie(pendingCookie, "", 0));
    return new Response(null, { status: 303, headers });
  }
}
