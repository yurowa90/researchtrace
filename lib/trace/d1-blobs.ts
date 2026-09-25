import { hash } from "./crypto";
import { Conflict, TraceError, type Store } from "./model";
import type { DirectDriveClient } from "./drive";

export type BlobMapping = { id: string; sha256: string; bytes: number; type: string };

/** D1 pins one immutable physical object. A concurrent Drive create can leave
 * an unreferenced private object, but never changes an already attached PDF. */
export class D1Blobs implements Pick<Store, "putBlob" | "getBlob"> {
  private store: Pick<Store, "get" | "commit">;
  private drive: () => DirectDriveClient;
  constructor(store: Pick<Store, "get" | "commit">, drive: () => DirectDriveClient) {
    this.store = store;
    this.drive = drive;
  }
  private key(id: string) {
    if (!/^[A-Za-z0-9_-]{1,100}$/.test(id)) throw new TraceError("파일 번호를 확인하세요.");
    return "blob/" + id;
  }
  async putBlob(id: string, bytes: Uint8Array, type: string) {
    const key = this.key(id),
      sha256 = await hash(bytes);
    if (
      type !== "application/pdf" ||
      bytes.length > 20 * 1024 * 1024 ||
      !new TextDecoder().decode(bytes.subarray(0, 5)).startsWith("%PDF-")
    )
      throw new TraceError("PDF 파일과 크기를 확인하세요.");
    const prior = await this.store.get<BlobMapping>(key);
    if (prior.value) {
      if (
        prior.value.sha256 !== sha256 ||
        prior.value.bytes !== bytes.length ||
        prior.value.type !== type
      )
        throw new Conflict();
      // Verify the pinned object still exists, is private, and has matching bytes.
      await this.getBlob(id);
      return { id, sha256 };
    }
    const file = await this.drive().uploadPDF(id, bytes);
    if (file.sha256 !== sha256 || file.bytes !== bytes.length)
      throw new TraceError("파일 저장 검증에 실패했습니다.", 503);
    const value: BlobMapping = { id: file.id, sha256, bytes: bytes.length, type };
    try {
      await this.store.commit({
        id: crypto.randomUUID(),
        changes: [{ key, revision: prior.revision, value }],
      });
    } catch (error) {
      // An accepted commit may lose its response, or another identical upload
      // may win the CAS. Read the authority; never replace it or retry a create.
      const winner = await this.store.get<BlobMapping>(key);
      if (
        !winner.value ||
        winner.value.sha256 !== sha256 ||
        winner.value.bytes !== bytes.length ||
        winner.value.type !== type
      )
        throw error;
      await this.getBlob(id);
    }
    return { id, sha256 };
  }
  async getBlob(id: string) {
    const row = await this.store.get<BlobMapping>(this.key(id));
    if (!row.value) throw new TraceError("파일을 찾을 수 없습니다.", 404);
    const file = await this.drive().readFile(row.value.id, {
      scope: "records",
      sha256: row.value.sha256,
    });
    if (
      file.bytes.length !== row.value.bytes ||
      file.metadata.mimeType !== row.value.type ||
      file.sha256 !== row.value.sha256
    )
      throw new TraceError("파일 검증에 실패했습니다.", 503);
    return file.bytes;
  }
}
