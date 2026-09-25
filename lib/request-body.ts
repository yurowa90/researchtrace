export class RequestBodyError extends Error {
  readonly status: 400 | 413;
  constructor(status: 400 | 413, message: string) {
    super(message);
    this.name = "RequestBodyError";
    this.status = status;
  }
}

export const JSON_BODY_LIMITS = {
  // The Work file picker accepts 10 MiB; allow its JSON request envelope too.
  profile: { maxBytes: 11 * 1024 * 1024 },
  roster: { maxBytes: 512 * 1024 },
  settings: { maxBytes: 64 * 1024 },
  // Preserve the existing UTF-16 character bounds while limiting UTF-8 input.
  guidance: { maxBytes: 240_000, maxCharacters: 80_000 },
  operations: { maxBytes: 300_000, maxCharacters: 100_000 },
} as const;

const invalid = () =>
  new RequestBodyError(400, "요청 내용을 읽지 못했습니다. 올바른 JSON 객체로 다시 보내세요.");
const tooLarge = () =>
  new RequestBodyError(413, "한 번에 저장할 내용이 너무 큽니다. 내용을 줄여 다시 시도하세요.");

export async function readLimitedJson(
  request: Request,
  limits: { maxBytes: number; maxCharacters?: number },
): Promise<Record<string, unknown>> {
  if (
    !Number.isSafeInteger(limits.maxBytes) ||
    limits.maxBytes < 1 ||
    (limits.maxCharacters !== undefined &&
      (!Number.isSafeInteger(limits.maxCharacters) || limits.maxCharacters < 1))
  )
    throw new RangeError("Invalid JSON request size limit.");
  const declared = request.headers.get("Content-Length");
  if (declared !== null && (!/^\d+$/.test(declared) || !Number.isSafeInteger(Number(declared)))) {
    void request.body?.cancel().catch(() => undefined);
    throw invalid();
  }
  if (declared !== null && Number(declared) > limits.maxBytes) {
    void request.body?.cancel().catch(() => undefined);
    throw tooLarge();
  }
  if (!request.body) throw invalid();
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  let complete = false;
  try {
    reader = request.body.getReader();
    const decoder = new TextDecoder("utf-8", { fatal: true });
    const parts: string[] = [];
    let bytes = 0,
      characters = 0;
    // Consolidate tiny network chunks so their metadata cannot dominate memory.
    const block = new Uint8Array(Math.min(64 * 1024, limits.maxBytes));
    let used = 0;
    const decode = (value: Uint8Array, stream: boolean) => {
      const text = decoder.decode(value, { stream });
      characters += text.length;
      if (limits.maxCharacters !== undefined && characters > limits.maxCharacters) throw tooLarge();
      if (text) parts.push(text);
    };
    while (true) {
      const result = await reader.read();
      if (result.done) break;
      bytes += result.value.byteLength;
      // Reject before concatenation or decoding; Content-Length is not trusted.
      if (bytes > limits.maxBytes) throw tooLarge();
      for (let offset = 0; offset < result.value.byteLength;) {
        const length = Math.min(block.length - used, result.value.byteLength - offset);
        block.set(result.value.subarray(offset, offset + length), used);
        used += length;
        offset += length;
        if (used === block.length) {
          decode(block, true);
          used = 0;
        }
      }
    }
    decode(block.subarray(0, used), false);
    if (declared !== null && bytes !== Number(declared)) throw invalid();
    const value: unknown = JSON.parse(parts.join(""));
    if (!value || typeof value !== "object" || Array.isArray(value)) throw invalid();
    complete = true;
    return value as Record<string, unknown>;
  } catch (error) {
    if (error instanceof RequestBodyError) throw error;
    throw invalid();
  } finally {
    if (!complete) void reader?.cancel().catch(() => undefined);
    reader?.releaseLock();
  }
}

export function requestBodyFailure(error: unknown): Response | null {
  return error instanceof RequestBodyError
    ? Response.json(
        { error: error.message },
        {
          status: error.status,
          headers: { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
        },
      )
    : null;
}

// Keep actionable validation messages while hiding database/driver diagnostics.
// This does not replace domain validation or authorization at the call site.
export function publicRequestError(error: unknown, fallback: string): string {
  if (
    !(error instanceof Error) ||
    error instanceof SyntaxError ||
    error instanceof TypeError ||
    error instanceof RangeError
  )
    return fallback;
  const message = error.message;
  return message &&
    message.length <= 1000 &&
    !/Failed query|D1_ERROR|SQLITE|constraint|no such (?:table|column)|database (?:is locked|disk image)|datatype mismatch|\b(?:SELECT|INSERT|UPDATE|DELETE|ALTER|CREATE|DROP)\b|\bparams:|\b(?:ECONN\w*|ENOTFOUND)\b|fetch failed|(?:^|\n)\s*at\s/i.test(
      message,
    )
    ? message
    : fallback;
}
