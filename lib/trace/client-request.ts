export const RESULT_UNKNOWN = "RESULT_UNKNOWN";
const unknownMessage = "확인 시간이 길어져 결과를 알 수 없습니다. 잠시 후 다시 확인해 주세요.";

/** One attempt with a deadline covering both headers and the complete body. */
export async function requestJson<T>(
  url: string,
  init: RequestInit = {},
  { timeoutMs }: { timeoutMs: number },
): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const aborted = () =>
    Object.assign(new Error("요청 확인을 중단했습니다."), { name: "AbortError" });
  let cancel: (() => void) | undefined;
  const deadline = new Promise<never>((_, reject) => {
    cancel = () => {
      reject(aborted());
      controller.abort();
    };
    if (init.signal?.aborted) cancel();
    else init.signal?.addEventListener("abort", cancel, { once: true });
    timer = setTimeout(() => {
      reject(Object.assign(new Error(unknownMessage), { code: RESULT_UNKNOWN }));
      controller.abort();
    }, timeoutMs);
  });
  try {
    const attempt = async () => {
      if (controller.signal.aborted) throw aborted();
      const response = await fetch(url, { ...init, cache: "no-store", signal: controller.signal });
      const text = await response.text();
      let value: T & { error?: string; code?: string };
      try {
        value = JSON.parse(text);
      } catch {
        throw Object.assign(new Error("응답을 확인하지 못했습니다. 잠시 후 다시 확인해 주세요."), {
          status: response.status,
        });
      }
      if (!response.ok)
        throw Object.assign(new Error(value?.error || "처리하지 못했습니다."), {
          status: response.status,
          code: value?.code,
        });
      return value;
    };
    return await Promise.race([deadline, attempt()]);
  } finally {
    clearTimeout(timer);
    if (cancel) init.signal?.removeEventListener("abort", cancel);
  }
}
