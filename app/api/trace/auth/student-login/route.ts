import { z } from "zod";
import { studentLoginEnabled, studentLoginFloorMs } from "@/lib/trace/config";
import { LoginRejected } from "@/lib/trace/auth";
import { randomKey } from "@/lib/trace/crypto";
import {
  context,
  cookie,
  readCookie,
  deviceCookie,
  sessionCookie,
  writeOrigin,
  parseBody,
  json,
  failure,
} from "@/lib/trace/http";

const schema = z.object({ loginId: z.string().max(40), key: z.string().max(256) }).strict();
export async function POST(request: Request) {
  const started = performance.now();
  if (!studentLoginEnabled()) return json({ error: "찾을 수 없습니다." }, 404);
  let device = "",
    newDevice = false,
    floor = 0;
  try {
    writeOrigin(request);
    const input = schema.parse(await parseBody(request, 2048));
    device = readCookie(request, deviceCookie);
    newDevice = !/^[A-Za-z0-9_-]{43}$/.test(device);
    if (newDevice) device = randomKey();
    const { auth, config } = context();
    floor = studentLoginFloorMs(config.storage);
    const result = await auth.studentLogin(input.loginId, input.key, device);
    const response = json({ ok: true });
    response.headers.append("Set-Cookie", cookie(sessionCookie, result.session));
    response.headers.append("Set-Cookie", cookie(deviceCookie, result.device, 34560000));
    return response;
  } catch (e) {
    if (e instanceof LoginRejected) {
      const remaining = floor - (performance.now() - started);
      if (remaining > 0) await new Promise((resolve) => setTimeout(resolve, Math.ceil(remaining)));
      const response = json(
        {
          error: e.message + " 문의 코드: " + e.diagnosticId,
          code: e.code,
          diagnosticId: e.diagnosticId,
        },
        e.status,
      );
      if (newDevice) response.headers.append("Set-Cookie", cookie(deviceCookie, device, 34560000));
      return response;
    }
    return failure(e);
  }
}
