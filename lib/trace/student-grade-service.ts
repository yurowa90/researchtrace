import { TraceError, type Account, type Store } from "./model";
export class StudentGradeService {
  readonly store: Store;
  constructor(store: Store) {
    this.store = store;
  }
  async view(_actor: Account, _studentId: string): Promise<unknown> {
    throw new TraceError("P2 성적 공개 미구현", 501);
  }
  async manage(_actor: Account, _studentId: string): Promise<unknown> {
    throw new TraceError("P2 성적 공개 미구현", 501);
  }
  async write(
    _actor: Account,
    _studentId: string,
    _requestId: string,
    _input: unknown,
  ): Promise<unknown> {
    throw new TraceError("P2 성적 공개 미구현", 501);
  }
}
