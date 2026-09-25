import { z } from "zod";
import { TraceError } from "./model";
import { limitedText } from "./store";
export const aiSchema = z
  .object({
    provider: z.enum(["gemini", "openai"]),
    model: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/),
    key: z
      .string()
      .min(10)
      .max(500)
      .regex(/^[^\s]+$/),
    prompt: z.string().trim().min(1).max(60000),
    confirmed: z.literal(true),
  })
  .strict();
export async function personalAI(input: unknown, fetcher: typeof fetch = fetch) {
  const v = aiSchema.parse(input),
    openai = v.provider === "openai";
  // Keys live only in this request. Provider response bodies/errors are never logged.
  const url = openai
    ? "https://api.openai.com/v1/responses"
    : `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(v.model)}:generateContent`;
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  headers[openai ? "Authorization" : "x-goog-api-key"] = openai ? "Bearer " + v.key : v.key;
  const payload = openai
    ? { model: v.model, input: v.prompt, max_output_tokens: 1500, store: false }
    : {
        contents: [{ role: "user", parts: [{ text: v.prompt }] }],
        generationConfig: { maxOutputTokens: 1500 },
      };
  // Do not forward the key or prompt on a redirect; manual works on Workers.
  let r: Response;
  try {
    r = await fetcher(url, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
      redirect: "manual",
      signal: AbortSignal.timeout(45000),
    });
  } catch {
    throw new TraceError("AI 응답을 받지 못했습니다. 제공자에서 사용 내역을 확인하세요.", 503);
  }
  if (!r.ok) {
    await r.body?.cancel();
    throw new TraceError(
      "AI 요청이 거절되었습니다. 키·모델·잔여 한도를 제공자에서 확인하세요.",
      400,
    );
  }
  let answer = "";
  try {
    const data = JSON.parse(await limitedText(r, 256000));
    answer = openai
      ? (data.output || [])
          .flatMap((o: { content?: { type: string; text?: string }[] }) =>
            (o.content || []).filter((c) => c.type === "output_text").map((c) => c.text || ""),
          )
          .join("\n")
      : (data.candidates || [])
          .flatMap((c: { content?: { parts?: { text?: string }[] } }) =>
            (c.content?.parts || []).map((p) => p.text || ""),
          )
          .join("\n");
  } catch {
    throw new TraceError("AI 응답을 해석하지 못했습니다.", 503);
  }
  if (!answer) throw new TraceError("응답에 글이 없습니다. 요청 내용을 확인하세요.", 400);
  return { answer };
}
