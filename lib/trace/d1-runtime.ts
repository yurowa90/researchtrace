import { runtimeValue } from "@/lib/site-runtime";
import { traceConfig } from "./config";
import { D1Store } from "./d1-store";
import { D1Blobs } from "./d1-blobs";
import { DirectDriveClient, createOwnerTokenProvider } from "./drive";
import { TraceError } from "./model";
import { D1Library } from "./d1-library";
import { D1Backup } from "./d1-backup";
import type { Store } from "./model";

const value = (key: string) => String(runtimeValue(key) || "");
// One owner token cache per active configuration, never a user login token.
let cachedDrive: { signature: string; client: DirectDriveClient } | undefined;
export function ownerDrive() {
  const credentials = {
    clientId: value("TRACE_DRIVE_CLIENT_ID"),
    clientSecret: value("TRACE_DRIVE_CLIENT_SECRET"),
    refreshToken: value("TRACE_DRIVE_REFRESH_TOKEN"),
  };
  const folders = {
    root: value("TRACE_DRIVE_ROOT"),
    records: value("TRACE_DRIVE_RECORDS"),
    references: value("TRACE_DRIVE_REFERENCES"),
    results: value("TRACE_DRIVE_RESULTS"),
    backups: value("TRACE_DRIVE_BACKUPS"),
    ownerEmail: value("TRACE_DRIVE_OWNER_EMAIL"),
  };
  if (
    !credentials.clientId.endsWith(".apps.googleusercontent.com") ||
    !credentials.clientSecret ||
    !credentials.refreshToken
  )
    throw new TraceError(
      "관리자의 Drive 저장소 연결이 필요합니다. 로그인과 기록 기능은 계속 사용할 수 있습니다.",
      503,
    );
  const signature = JSON.stringify([credentials, folders]);
  if (cachedDrive?.signature !== signature)
    cachedDrive = {
      signature,
      client: new DirectDriveClient(folders, createOwnerTokenProvider(credentials)),
    };
  return cachedDrive.client;
}

export class D1SchoolStore extends D1Store {
  private driveConnection: () => DirectDriveClient;
  constructor(
    db: D1Database,
    blobs: Pick<Store, "putBlob" | "getBlob">,
    drive: () => DirectDriveClient,
  ) {
    super(db, blobs);
    this.driveConnection = drive;
  }
  async rpc<T>(operation: string, input: unknown): Promise<T> {
    if (operation === "trace.library")
      return (await new D1Library(this, {
        listReferenceFiles: (input) => this.driveConnection().listReferenceFiles(input),
        getSourceMetadata: (...args) => this.driveConnection().getSourceMetadata(...args),
        readFile: (...args) => this.driveConnection().readFile(...args),
        copyVerified: (...args) => this.driveConnection().copyVerified(...args),
      }).rpc(input)) as T;
    if (
      ["trace.backup", "trace.recovery", "trace.restoreAuth", "trace.export"].includes(operation)
    ) {
      const config = traceConfig();
      return (await new D1Backup(this, this.driveConnection, {
        storageId: config.storageId,
        authSecret: config.secret,
        backupSecret: value("TRACE_BACKUP_SECRET"),
      }).rpc(operation, input)) as T;
    }
    throw new TraceError("D1 저장소에서 이 작업의 준비가 필요합니다.", 503);
  }
}

export function d1SchoolStore() {
  const db = runtimeValue("TRACE_SCHOOL_DB") as D1Database | undefined;
  if (!db || typeof db.prepare !== "function" || typeof db.batch !== "function")
    throw new TraceError("학교 D1 저장소 연결이 필요합니다.", 503);
  // Deliberately lazy: text/auth reads never call Google or require Drive secrets.
  let requestDrive: DirectDriveClient | undefined;
  const drive = () => (requestDrive ??= ownerDrive().forRequest());
  const store: D1SchoolStore = new D1SchoolStore(
    db,
    { putBlob: (...args) => blobs.putBlob(...args), getBlob: (...args) => blobs.getBlob(...args) },
    drive,
  );
  const blobs: D1Blobs = new D1Blobs(store, drive);
  return store;
}
