import { runtimeValue } from "@/lib/site-runtime";

// A missing NODE_ENV must never enable a privileged demo account. The Vite
// development entry forwards this explicit flag only to its local Worker.
export function localDemoEnabled() {
  return (
    process.env.NODE_ENV === "development" && runtimeValue("TRACE_ENABLE_LOCAL_DEMO") === "true"
  );
}
