import { open, constants } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { DirectDriveClient, createOwnerTokenProvider } from "../lib/trace/drive.ts";

const scopes = ["records", "references", "results", "backups"];
const folderMime = "application/vnd.google-apps.folder";
function invalid() {
  throw Error("Drive owner preflight failed. Credentials and provider responses are omitted.");
}

// Read-only network validation. No files, shares, credentials or database rows
// are created or changed; token renewal is the only POST.
export async function checkDriveOwner({ credentials, folders, fetcher = fetch }) {
  const expectedOwner = folders?.ownerEmail;
  if (
    typeof expectedOwner !== "string" ||
    !/^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(expectedOwner)
  )
    invalid();
  if (
    credentials?.format !== "TRACE-drive-owner-oauth-v1" ||
    credentials.ownerEmail !== expectedOwner ||
    folders?.ownerEmail !== expectedOwner ||
    folders.purpose !== "synthetic-test-only"
  )
    invalid();
  if (
    !/^[A-Za-z0-9_-]{20,100}$/.test(folders.parentTraceRoot || "") ||
    Object.values(Object.fromEntries(["root", ...scopes].map((k) => [k, folders[k]]))).includes(
      folders.parentTraceRoot,
    )
  )
    invalid();
  const counts = { tokenRefresh: 0, identity: 0, drive: 0 };
  const countedFetch = async (url, init) => {
    const value = String(url);
    if (value === "https://oauth2.googleapis.com/token") counts.tokenRefresh++;
    else if (value === "https://openidconnect.googleapis.com/v1/userinfo") counts.identity++;
    else counts.drive++;
    return fetcher(url, init);
  };
  try {
    const token = createOwnerTokenProvider(credentials, countedFetch);
    const identityResponse = await countedFetch(
      "https://openidconnect.googleapis.com/v1/userinfo",
      {
        headers: { Authorization: "Bearer " + (await token()) },
        redirect: "error",
        credentials: "omit",
        signal: AbortSignal.timeout(15_000),
      },
    );
    if (!identityResponse.ok || !identityResponse.body) invalid();
    const reader = identityResponse.body.getReader();
    let bytes = 0,
      text = "";
    const decoder = new TextDecoder();
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      bytes += part.value.length;
      if (bytes > 16_384) {
        await reader.cancel();
        invalid();
      }
      text += decoder.decode(part.value, { stream: true });
    }
    const identity = JSON.parse(text + decoder.decode());
    if (
      identity.email !== expectedOwner ||
      identity.email_verified !== true ||
      identity.sub !== credentials.ownerSubject
    )
      invalid();
    const drive = new DirectDriveClient(folders, token, countedFetch);
    const root = await drive.assertOwnerOnly(folders.root);
    if (root.mimeType !== folderMime || root.parentId !== folders.parentTraceRoot) invalid();
    // Verify the actual TRACE parent too, without widening the application's root.
    const parentView = new DirectDriveClient(
      { ...folders, root: folders.parentTraceRoot },
      token,
      countedFetch,
    );
    if ((await parentView.assertOwnerOnly(folders.parentTraceRoot)).mimeType !== folderMime)
      invalid();
    for (const scope of scopes) {
      const folder = await drive.getSourceMetadata(folders[scope], scope);
      if (folder.mimeType !== folderMime || folder.parentId !== folders.root) invalid();
    }
    const page = await drive.listReferenceFiles({ pageSize: 1 });
    return {
      ownerVerified: true,
      privateFoldersVerified: 6,
      referenceListingVerified: true,
      referenceSampleCount: page.files.length,
      tokenCacheReused: counts.tokenRefresh === 1,
      requests: counts,
      writeVerified: false,
      copyVerified: false,
      remoteWorkerVerified: false,
    };
  } catch {
    invalid();
  }
}

async function privateJson(path) {
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.mode & 0o077 || stat.size > 65_536) invalid();
    return JSON.parse(await handle.readFile("utf8"));
  } finally {
    await handle.close();
  }
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try {
    const args = process.argv.slice(2);
    if (args.length !== 4 || args[0] !== "--credentials" || args[2] !== "--folders") throw Error();
    const credentials = await privateJson(args[1]),
      folders = await privateJson(args[3]);
    console.log(JSON.stringify(await checkDriveOwner({ credentials, folders })));
  } catch {
    console.error(
      "Drive owner preflight failed. Check the private input files and owner connection; no provider details are logged.",
    );
    process.exitCode = 1;
  }
}
