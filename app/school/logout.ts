export type LogoutResult = { cookiesCleared: boolean; revocationConfirmed: boolean };

export async function requestSchoolLogout(fetcher: typeof fetch = fetch): Promise<LogoutResult> {
  try {
    const response = await fetcher("/api/trace/auth/logout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
      cache: "no-store",
      credentials: "same-origin",
      mode: "same-origin",
      redirect: "error",
    });
    const result = (await response.json()) as Partial<LogoutResult> & { ok?: boolean };
    if (
      response.ok &&
      result?.ok === true &&
      result.cookiesCleared === true &&
      typeof result.revocationConfirmed === "boolean"
    )
      return { cookiesCleared: true, revocationConfirmed: result.revocationConfirmed };
  } catch {
    /* A lost response cannot prove that browser cookies or the remote session were cleared. */
  }
  return { cookiesCleared: false, revocationConfirmed: false };
}

export function logoutMessage(result: LogoutResult) {
  if (!result.cookiesCleared)
    return "화면의 개인정보는 지웠지만 로그아웃 완료를 확인하지 못했습니다. 로그아웃을 다시 확인하거나 이 창을 닫아 주세요.";
  if (!result.revocationConfirmed)
    return "이 브라우저에서 로그아웃했습니다. 서버의 세션 종료는 확인하지 못했습니다.";
  return "로그아웃했습니다.";
}
