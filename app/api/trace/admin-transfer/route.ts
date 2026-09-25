import { z } from "zod";
import {
  context,
  readCookie,
  sessionCookie,
  writeOrigin,
  parseBody,
  json,
  failure,
} from "@/lib/trace/http";
import { AdminTransferService } from "@/lib/trace/admin-transfer";

const input = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("create"),
      requestId: z.string().uuid(),
      email: z.string().email().max(200),
      name: z.string().trim().min(1).max(80),
    })
    .strict(),
  z.object({ action: z.literal("cancel"), requestId: z.string().uuid() }).strict(),
]);
export async function GET(request: Request) {
  try {
    const { auth, store, config } = context(),
      actor = await auth.session(readCookie(request, sessionCookie));
    return json(await new AdminTransferService(store, config.secret).status(actor.id));
  } catch (error) {
    return failure(error);
  }
}
export async function POST(request: Request) {
  try {
    writeOrigin(request);
    const { auth, store, config } = context(),
      actor = await auth.session(readCookie(request, sessionCookie));
    const body = input.parse(await parseBody(request)),
      service = new AdminTransferService(store, config.secret);
    return json(
      body.action === "create"
        ? await service.create(actor.id, body.requestId, { email: body.email, name: body.name })
        : await service.cancel(actor.id, body.requestId),
    );
  } catch (error) {
    return failure(error);
  }
}
