import vinext from "vinext";
import { defineConfig } from "vite";
import hostingConfig from "./.openai/hosting.json";
import { readExecutionProfile } from "./scripts/execution-profile.mjs";
import { sites } from "./build/sites-vite-plugin";
import { fileURLToPath } from "node:url";
import { preparePdfjsAssets } from "./scripts/prepare-pdfjs-assets.mjs";

const SITE_CREATOR_PLACEHOLDER_DATABASE_ID = "00000000-0000-4000-8000-000000000000";

const { d1, r2 } = hostingConfig;

// macOS Seatbelt blocks FSEvents, so Codex previews need polling for HMR.
const isCodexSeatbeltSandbox = process.env.CODEX_SANDBOX === "seatbelt";
const managedLinux = readExecutionProfile() === "managed-linux";

const localBindingConfig = {
  main: "vinext/server/fetch-handler",
  compatibility_flags: ["nodejs_compat"],
  d1_databases: d1
    ? [
        {
          binding: d1,
          database_name: "site-creator-d1",
          database_id: SITE_CREATOR_PLACEHOLDER_DATABASE_ID,
        },
      ]
    : [],
  r2_buckets: r2
    ? [
        {
          binding: r2,
          bucket_name: "site-creator-r2",
        },
      ]
    : [],
};

export default defineConfig(async ({ command, mode }) => {
  await preparePdfjsAssets(fileURLToPath(new URL("./", import.meta.url)));
  const school = process.env.TRACE_BUILD_TARGET === "school";
  const schoolD1 = school && process.env.TRACE_BUILD_STORAGE === "d1";
  const localDemo =
    command === "serve" && mode === "development" && process.env.TRACE_ENABLE_LOCAL_DEMO === "true";
  // Use Miniflare's local Request.cf placeholder unless fetching is requested.
  process.env.CLOUDFLARE_CF_FETCH_ENABLED ??= "false";
  process.env.WRANGLER_SEND_METRICS ??= "false";

  // Keep Wrangler and Miniflare state project-local. These are non-secret tool
  // settings; application environment belongs in ignored `.env*` files.
  process.env.WRANGLER_WRITE_LOGS ??= "false";
  process.env.WRANGLER_LOG_PATH ??= ".wrangler/logs";
  process.env.WRANGLER_REGISTRY_PATH ??= ".wrangler/dev-registry";
  process.env.MINIFLARE_REGISTRY_PATH ??= ".wrangler/registry";

  // Wrangler snapshots its log path while the Cloudflare plugin is imported.
  const { cloudflare } = await import("@cloudflare/vite-plugin");

  return {
    server: {
      ...(managedLinux ? { host: "0.0.0.0", allowedHosts: ["terminal.local"] } : {}),
      ...(isCodexSeatbeltSandbox ? { watch: { useFsEvents: false, usePolling: true } } : {}),
    },
    plugins: [
      vinext(),
      ...(school ? [] : [sites({ mockAuth: !managedLinux })]),
      cloudflare({
        viteEnvironment: { name: "rsc", childEnvironments: ["ssr"] },
        inspectorPort: false,
        config: school
          ? {
              name: schoolD1 ? "researchtrace-school-d1-preview" : "researchtrace-school",
              // Keep previous versions from reaching the live school store through alias URLs.
              ...(!schoolD1 ? { preview_urls: false } : {}),
              main: "vinext/server/fetch-handler",
              compatibility_date: "2026-05-15",
              compatibility_flags: ["nodejs_compat"],
              vars: {
                TRACE_AUTH_MODE: "google",
                ...(schoolD1 ? { TRACE_SCHOOL_STORAGE: "d1" } : {}),
              },
              ...(schoolD1
                ? {
                    d1_databases: [
                      {
                        binding: "TRACE_SCHOOL_DB",
                        database_name: "trace-school-local",
                        database_id: "00000000-0000-4000-8000-000000000001",
                        migrations_dir: fileURLToPath(
                          new URL("./migrations/trace-school", import.meta.url),
                        ),
                      },
                    ],
                  }
                : {}),
            }
          : { ...localBindingConfig, vars: localDemo ? { TRACE_ENABLE_LOCAL_DEMO: "true" } : {} },
      }),
    ],
  };
});
