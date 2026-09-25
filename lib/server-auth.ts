import { getChatGPTUser, type ChatGPTUser } from "@/app/chatgpt-auth";
import { localDemoEnabled } from "@/lib/local-demo";
import { traceEnabled } from "@/lib/trace/config";

export async function getRequestUser(): Promise<ChatGPTUser | null> {
  // Portable Google mode must never fall back to trusted Sites headers/demo.
  if (traceEnabled()) return null;
  const user = await getChatGPTUser();
  if (user) return user;

  if (localDemoEnabled()) {
    return {
      userId: "local-demo-teacher",
      email: "teacher@example.school",
      displayName: "담임 교사",
      fullName: "담임 교사",
    };
  }

  return null;
}
