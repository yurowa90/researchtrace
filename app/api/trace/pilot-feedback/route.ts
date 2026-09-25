import { z } from "zod";
import {
  context,
  failure,
  json,
  parseBody,
  readCookie,
  sessionCookie,
  writeOrigin,
} from "@/lib/trace/http";
import { PilotFeedbackService } from "@/lib/trace/pilot-feedback";

const envelope = z.object({ requestId: z.string(), input: z.unknown() }).strict();
export async function GET(request: Request) {
  try {
    const { auth, store, config } = context(),
      actor = await auth.session(readCookie(request, sessionCookie));
    return json(await new PilotFeedbackService(store, config.secret).list(actor));
  } catch (error) {
    return failure(error);
  }
}
export async function POST(request: Request) {
  try {
    writeOrigin(request);
    const { auth, store, config } = context(),
      actor = await auth.session(readCookie(request, sessionCookie));
    const data = envelope.parse(await parseBody(request, 16000));
    return json(
      await new PilotFeedbackService(store, config.secret).submit(
        actor,
        data.requestId,
        data.input,
      ),
    );
  } catch (error) {
    return failure(error);
  }
}
