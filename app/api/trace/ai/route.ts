import {
  context,
  readCookie,
  sessionCookie,
  writeOrigin,
  parseBody,
  json,
  failure,
} from "@/lib/trace/http";
import { personalAI } from "@/lib/trace/ai";
export async function POST(request: Request) {
  try {
    writeOrigin(request);
    const { auth } = context();
    await auth.session(readCookie(request, sessionCookie));
    return json(await personalAI(await parseBody(request)));
  } catch (e) {
    return failure(e);
  }
}
