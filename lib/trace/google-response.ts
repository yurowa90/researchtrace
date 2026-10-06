export type GoogleResponsePhase = "initial" | "content";
export type GoogleResponseReason =
  "endpoint" | "status" | "location" | "loop" | "hop_limit" | "network" | "aborted";
export type GoogleResponse = {
  response: Response;
  phase: GoogleResponsePhase;
  redirected: boolean;
  redirectHops: number;
};

// Only fixed transport metadata is retained. Fetch errors and Location values
// may contain signed URLs, so neither a cause nor a provider message is kept.
export class GoogleResponseError extends Error {
  readonly kind: "transport" | "redirect";
  readonly phase: GoogleResponsePhase;
  readonly status: number;
  readonly redirectHops: number;
  readonly redirected: boolean;
  readonly reason: GoogleResponseReason;
  readonly elapsedMs: number;
  constructor(
    kind: "transport" | "redirect",
    phase: GoogleResponsePhase,
    status: number,
    redirectHops: number,
    reason: GoogleResponseReason,
    elapsedMs: number,
  ) {
    super("Google storage transport failed.");
    this.name = "GoogleResponseError";
    this.kind = kind;
    this.phase = phase;
    this.status = status;
    this.redirectHops = redirectHops;
    this.redirected = redirectHops > 0;
    this.reason = reason;
    this.elapsedMs = elapsedMs;
  }
}

const maxContentRedirects = 2;
const execEndpoint = /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]{20,}\/exec$/;
function contentLocation(value: string | null): string | null {
  // Require an absolute URL with this exact authority and path. This also
  // excludes userinfo, ports (including explicit :443), fragments and aliases.
  if (
    !value ||
    !/^https:\/\/script\.googleusercontent\.com\/macros\/echo(?:\?[^\s#\\]*)?$/.test(value)
  )
    return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" &&
      url.hostname === "script.googleusercontent.com" &&
      !url.username &&
      !url.password &&
      !url.port &&
      !url.hash &&
      url.pathname === "/macros/echo"
      ? url.href
      : null;
  } catch {
    return null;
  }
}

/** Follow only ContentService response redirects; never repeat the signed POST.
 * The caller owns the shared deadline, final body read, and response size limit.
 */
export async function fetchGoogleResponse(
  endpoint: string,
  envelope: string,
  signal: AbortSignal,
): Promise<GoogleResponse> {
  const started = Date.now();
  let phase: GoogleResponsePhase = "initial",
    status = 0,
    redirectHops = 0;
  const failure = (kind: "transport" | "redirect", reason: GoogleResponseReason) =>
    new GoogleResponseError(
      kind,
      phase,
      status,
      redirectHops,
      reason,
      Math.max(0, Math.round(Date.now() - started)),
    );
  if (!execEndpoint.test(endpoint)) throw failure("redirect", "endpoint");
  if (signal.aborted) throw failure("transport", "aborted");
  let url = endpoint;
  const seen = new Set<string>();
  for (;;) {
    if (signal.aborted) throw failure("transport", "aborted");
    let response: Response;
    try {
      response = await fetch(
        url,
        phase === "initial"
          ? {
              method: "POST",
              body: envelope,
              headers: { "Content-Type": "application/json" },
              redirect: "manual",
              credentials: "omit",
              referrerPolicy: "no-referrer",
              signal,
            }
          : {
              method: "GET",
              redirect: "manual",
              credentials: "omit",
              referrerPolicy: "no-referrer",
              signal,
            },
      );
    } catch {
      throw failure("transport", signal.aborted ? "aborted" : "network");
    }
    status = response.status;
    if (response.status < 300 || response.status >= 400) {
      return { response, phase, redirected: redirectHops > 0, redirectHops };
    }
    // Redirect bodies are unused. Cancel without waiting on a provider stream;
    // the same abort signal still bounds all actual requests and the final body.
    void response.body?.cancel().catch(() => {});
    // Standard 301/302/303 redirects convert the initial POST to GET. Never
    // forward the envelope under method-preserving 307/308 redirects.
    if (![301, 302, 303].includes(response.status)) throw failure("redirect", "status");
    if (redirectHops >= maxContentRedirects) throw failure("redirect", "hop_limit");
    const target = contentLocation(response.headers.get("Location"));
    if (signal.aborted) throw failure("transport", "aborted");
    if (!target) throw failure("redirect", "location");
    if (seen.has(target)) throw failure("redirect", "loop");
    seen.add(target);
    url = target;
    phase = "content";
    redirectHops++;
  }
}
