import { SchoolPortal } from "./portal";
import { schoolPortalFlags } from "@/lib/trace/pilot";
import { traceEnabled } from "@/lib/trace/config";
export const dynamic = "force-dynamic";
export const metadata = { title: "TRACE | 학교 연구 기록" };
export default function SchoolPage() {
  return <SchoolPortal enabled={traceEnabled()} {...schoolPortalFlags()} />;
}
