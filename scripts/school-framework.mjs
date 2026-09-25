// Portable Google-auth build: no Sites auth injection. D1 is opt-in, with a
// separate preview Worker name; this command never creates a remote database.
process.env.TRACE_BUILD_TARGET = "school";
if (process.argv.includes("--d1")) {
  process.env.TRACE_BUILD_STORAGE = "d1";
  process.argv = process.argv.filter((arg) => arg !== "--d1");
}
await import("./run-framework.mjs");
