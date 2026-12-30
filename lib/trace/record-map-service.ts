import { z } from "zod";
import type { ReviewRetraction } from "./record-extract/types";
import { requireAdmin, requireStudent } from "./access";
import { mac } from "./crypto";
import { catalog, rankActivities } from "./inquiry-links";
import {
  Conflict,
  TraceError,
  type Account,
  type Change,
  type Directory,
  type Store,
  type Student,
  type Versioned,
} from "./model";
import { emptyReviewData, type ReviewData } from "./review-model";
import { type MapBoard, type MapLayer, type MapLayerInput, type MapView } from "./record-map-model";

const id = z.string().regex(/^[A-Za-z0-9_-]{1,80}$/);
const accountId = z.string().regex(/^[A-Za-z0-9_-]{8,80}$/);
const revision = z.number().int().nonnegative();
const text = (max: number) => z.string().trim().max(max);
const unique = <T>(items: T[], key: (item: T) => string) =>
  new Set(items.map(key)).size === items.length;
const refs = z
  .array(id)
  .max(50)
  .refine((items) => unique(items, (item) => item), "근거 번호가 중복되었습니다.");
const reviewStatus = z.enum(["unreviewed", "confirmed", "edited", "excluded"]);
const nodeSchema = z
  .object({
    id,
    type: z.enum([
      "activity",
      "interest",
      "competency",
      "concept",
      "learning",
      "question",
      "output",
    ]),
    label: text(160).min(1),
    note: text(4000),
    grade: z.number().int().min(1).max(3).nullable(),
    semester: z.number().int().min(1).max(2).nullable(),
    stage: z.enum(["start", "explore", "turn", "verify", "expand", "next"]).nullable(),
    evidenceIds: refs,
    reviewStatus,
  })
  .strict()
  .refine(
    (node) => node.semester === null || node.grade !== null,
    "학기를 지정하려면 학년도 선택하세요.",
  );
const edgeSchema = z
  .object({
    id,
    source: id,
    target: id,
    relation: z.enum(["related", "follows", "deepens", "applies", "supports", "produces"]),
    rationale: text(4000),
    evidenceIds: refs,
    reviewStatus,
  })
  .strict();
const activityIds = new Set(catalog.map((activity) => activity.id));
const judgmentSchema = z
  .object({
    evidenceId: id,
    activityId: id,
    verdict: z.enum(["fit", "reject", "hold", "missed"]),
    reason: text(600).min(1),
    question: text(300),
  })
  .strict();
export const mapLayerSchema = z
  .object({
    id: accountId.optional(),
    title: text(200).min(1),
    dataRevision: revision,
    status: z.enum(["draft", "shared"]),
    judgments: z
      .array(judgmentSchema)
      .max(80)
      .refine(
        (items) => unique(items, (item) => JSON.stringify([item.evidenceId, item.activityId])),
        "같은 세특과 활동에는 판단을 하나만 남길 수 있습니다.",
      )
      .optional(),
    nodes: z
      .array(nodeSchema)
      .max(80)
      .refine((items) => unique(items, (item) => item.id), "기록 번호가 중복되었습니다."),
    edges: z
      .array(edgeSchema)
      .max(120)
      .refine((items) => unique(items, (item) => item.id), "연결 번호가 중복되었습니다."),
  })
  .strict();
const requestSchema = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("saveLayer"),
      input: z.object({ revision, layer: mapLayerSchema }).strict(),
    })
    .strict(),
  z
    .object({
      action: z.literal("addComment"),
      input: z
        .object({ revision, layerId: accountId, nodeId: id.nullable(), body: text(2000).min(1) })
        .strict(),
    })
    .strict(),
]);
const bounded = (value: unknown) => {
  if (new TextEncoder().encode(JSON.stringify(value)).length > 1_000_000)
    throw new TraceError("기록 지도 용량 한도에 도달했습니다. 내용을 나누어 저장하세요.", 413);
};
type Scope = {
  account: Versioned<Account> & { value: Account };
  directory: Versioned<Directory> & { value: Directory };
  student: Student;
  archive?: Versioned<Student[]>;
};
type Receipt = { digest: string; result: { saved: true } };
const interpretation = (layer: MapLayerInput) =>
  JSON.stringify({
    title: layer.title,
    dataRevision: layer.dataRevision,
    nodes: layer.nodes,
    edges: layer.edges,
    judgments: layer.judgments ?? [],
  });

function validateEvidence(layer: MapLayerInput, data: ReviewData) {
  const available = new Map([...data.grades, ...data.activities].map((row) => [row.id, row]));
  const nodes = new Map(layer.nodes.map((node) => [node.id, node]));
  if (
    layer.status === "shared" &&
    !layer.judgments?.length &&
    !layer.nodes.some((node) => node.reviewStatus !== "excluded")
  )
    throw new TraceError("공유하려면 근거가 있는 기록이나 탐구 판단을 하나 이상 작성하세요.");
  const suggestions = new Map<string, Set<string>>();
  for (const { evidenceId, activityId, verdict } of layer.judgments ?? []) {
    const row = available.get(evidenceId);
    if (!row || !("kind" in row) || row.kind !== "subject")
      throw new TraceError("현재 학생부 자료에 있는 세특을 선택하세요.");
    if (!activityIds.has(activityId)) throw new TraceError("등록된 참고 활동을 선택하세요.");
    if (verdict === "hold") continue;
    let shown = suggestions.get(evidenceId);
    if (!shown) {
      shown = new Set(
        rankActivities(row)
          .slice(0, 5)
          .map(({ activity }) => activity.id),
      );
      suggestions.set(evidenceId, shown);
    }
    if (shown.has(activityId) ? verdict === "missed" : verdict !== "missed")
      throw new TraceError("세특에 표시한 추천 목록과 탐구 판단이 일치하지 않습니다.");
  }
  for (const node of layer.nodes) {
    if (node.evidenceIds.some((ref) => !available.has(ref)))
      throw new TraceError("현재 학생부 자료에 있는 근거를 선택하세요.");
    const required =
      node.reviewStatus !== "excluded" &&
      (layer.status === "shared" ||
        node.reviewStatus === "confirmed" ||
        node.reviewStatus === "edited");
    if (required && (!node.note || !node.evidenceIds.length))
      throw new TraceError("확인하거나 공유할 기록에는 근거와 해석 설명을 함께 입력하세요.");
    // A year/semester is a source fact, not a date inferred from the teacher's interpretation.
    if (
      node.evidenceIds.some((ref) => {
        const row = available.get(ref)!;
        return (
          (node.grade !== null && row.grade !== node.grade) ||
          (node.semester !== null && row.semester !== node.semester)
        );
      })
    )
      throw new TraceError(
        "기록의 학년·학기를 근거 자료와 맞추세요. 여러 학년의 근거는 학년·학기를 지정하지 않고 연결하세요.",
      );
  }
  for (const edge of layer.edges) {
    const source = nodes.get(edge.source),
      target = nodes.get(edge.target);
    if (!source || !target || source.id === target.id)
      throw new TraceError("서로 다른 두 기록을 연결하세요.");
    if (edge.evidenceIds.some((ref) => !available.has(ref)))
      throw new TraceError("현재 학생부 자료에 있는 연결 근거를 선택하세요.");
    if (
      edge.reviewStatus !== "excluded" &&
      (source.reviewStatus === "excluded" || target.reviewStatus === "excluded")
    )
      throw new TraceError("제외한 기록의 연결도 제외 상태로 지정하세요.");
    const required =
      edge.reviewStatus !== "excluded" &&
      (layer.status === "shared" ||
        edge.reviewStatus === "confirmed" ||
        edge.reviewStatus === "edited");
    if (
      required &&
      (!edge.rationale ||
        !edge.evidenceIds.some((ref) => source.evidenceIds.includes(ref)) ||
        !edge.evidenceIds.some((ref) => target.evidenceIds.includes(ref)))
    )
      throw new TraceError(
        "확인하거나 공유할 연결에는 양쪽 기록의 근거와 연결 이유를 함께 입력하세요.",
      );
    if (
      edge.reviewStatus !== "excluded" &&
      (edge.relation === "follows" || edge.relation === "deepens") &&
      source.grade !== null &&
      target.grade !== null &&
      (source.grade > target.grade ||
        (source.grade === target.grade &&
          source.semester !== null &&
          target.semester !== null &&
          source.semester > target.semester))
    )
      throw new TraceError("이어짐·질문 심화 연결의 학년·학기 순서를 확인하세요.");
  }
}

export class RecordMapService {
  store: Store;
  secret: string;
  constructor(store: Store, secret: string) {
    this.store = store;
    this.secret = secret;
  }
  private async scope(
    actorId: string,
    sid: string,
    archive = false,
    expected?: Account,
  ): Promise<Scope> {
    accountId.parse(actorId);
    const [account, directory] = await this.store.getMany(["account/" + actorId, "directory"]);
    const actor = account.value as Account | null,
      d = directory.value as Directory | null;
    if (!actor?.active || (expected && actor.credentialVersion !== expected.credentialVersion))
      throw new TraceError("로그인이 필요합니다.", 401);
    if (actor.role !== "teacher" && actor.role !== "admin")
      throw new TraceError("기록 지도는 교사만 열람할 수 있습니다.", 403);
    accountId.parse(sid);
    if (!d) throw new TraceError("학교 초기 설정이 필요합니다.", 503);
    if (
      !d.members.some(
        (member) => member.id === actor.id && member.active && member.role === actor.role,
      )
    )
      throw new TraceError("로그인이 필요합니다.", 401);
    let old: Versioned<Student[]> | undefined;
    if (archive) {
      requireAdmin(actor);
      old = await this.store.get<Student[]>("archive-index");
    }
    const student = requireStudent(actor, sid, {
      ...d,
      students: old ? [...d.students, ...(old.value || [])] : d.students,
    });
    return {
      account: { ...account, value: actor },
      directory: { ...directory, value: d },
      student,
      archive: old,
    };
  }
  private async recheck(scope: Scope, archive = false) {
    const fresh = await this.scope(
      scope.account.value.id,
      scope.student.id,
      archive,
      scope.account.value,
    );
    if (
      fresh.account.revision !== scope.account.revision ||
      fresh.directory.revision !== scope.directory.revision ||
      fresh.archive?.revision !== scope.archive?.revision
    )
      throw new Conflict();
  }
  async view(
    actor: Account,
    sid: string,
    archive = false,
  ): Promise<
    MapView & {
      retractions: ReviewRetraction[];
      retracted: boolean;
      layers: (MapLayer & { retracted: boolean; retraction?: ReviewRetraction })[];
    }
  > {
    const scope = await this.scope(actor.id, sid, archive, actor);
    const [data, board] = await this.store.getMany(["review-data/" + sid, "review-map/" + sid]);
    const value = board.value as MapBoard | null;
    const layers = (value?.layers || []).filter(
      (layer) =>
        layer.status === "shared" ||
        layer.authorId === scope.account.value.id ||
        scope.account.value.role === "admin",
    );
    const shared = new Set(
      layers.filter((layer) => layer.status === "shared").map((layer) => layer.id),
    );
    const revisions = [...new Set([data.revision, ...layers.map((layer) => layer.dataRevision)])];
    const retractionRows = await this.store.getMany(
      revisions.map((rev) => "audit/review-retraction/" + sid + "/" + rev),
    );
    const retractions = retractionRows.flatMap((row) =>
      row.value ? [row.value as ReviewRetraction] : [],
    );
    const snapshots = [data, board, ...retractionRows];
    const current = await this.store.getMany(snapshots.map((row) => row.key));
    if (current.some((row, i) => row.revision !== snapshots[i].revision)) throw new Conflict();
    await this.recheck(scope, archive);
    const s = scope.student,
      a = scope.account.value;
    return {
      student: {
        id: s.id,
        name: s.name,
        number: s.number,
        grade: s.grade,
        year: s.year,
        className: s.className,
        status: s.status,
      },
      viewer: { id: a.id, name: a.name, role: a.role as "teacher" | "admin" },
      dataRevision: data.revision,
      revision: board.revision,
      maintenance: scope.directory.value.maintenance,
      readOnly: s.status !== "active",
      layers: layers.map((layer) => {
        const retraction = retractions.find((r) => r.revision === layer.dataRevision);
        return { ...layer, retracted: !!retraction, ...(retraction ? { retraction } : {}) };
      }),
      retractions,
      retracted: retractions.some((r) => r.revision === data.revision),
      comments: (value?.comments || []).filter((comment) => shared.has(comment.layerId)),
    };
  }
  async write(
    actorId: string,
    requestId: string,
    sid: string,
    action: string,
    input: unknown,
    sessionActor?: Account,
  ) {
    accountId.parse(requestId);
    const scope = await this.scope(actorId, sid, false, sessionActor),
      actor = scope.account.value;
    if (scope.directory.value.maintenance)
      throw new TraceError(
        "백업 또는 점검 중입니다. 입력을 보존하고 잠시 후 다시 저장하세요.",
        409,
      );
    if (scope.student.status !== "active")
      throw new TraceError("졸업생 기록 지도는 읽기 전용입니다.", 403);
    const request = requestSchema.parse({ action, input });
    bounded(request.input);
    const digest = await mac(
      this.secret,
      "map-request/" + actorId,
      JSON.stringify({ studentId: sid, ...request }),
    );
    const receipt = await this.store.get<Receipt>("secure-result/" + actorId + "_map_" + requestId);
    if (receipt.value) {
      if (receipt.value.digest !== digest)
        throw new TraceError("요청 번호가 다른 입력에 사용되었습니다.", 409);
      await this.recheck(scope);
      return receipt.value.result;
    }
    const [dataRow, boardRow] = await this.store.getMany([
      "review-data/" + sid,
      "review-map/" + sid,
    ]);
    if (request.input.revision !== boardRow.revision) throw new Conflict();
    const board: MapBoard = structuredClone(
      (boardRow.value as MapBoard | null) || { layers: [], comments: [] },
    );
    if (request.action === "saveLayer") {
      const layer = request.input.layer,
        prior = layer.id ? board.layers.find((item) => item.id === layer.id) : undefined;
      if (layer.id && (!prior || prior.authorId !== actor.id))
        throw new TraceError("본인이 작성한 기록 지도만 수정할 수 있습니다.", 403);
      if (!prior && board.layers.some((item) => item.id === requestId)) throw new Conflict();
      if (prior?.judgments?.length && layer.judgments === undefined)
        throw new TraceError("기존 탐구 판단이 누락되었습니다. 지도를 다시 불러오세요.", 409);
      const withdraw =
        prior?.status === "shared" &&
        layer.status === "draft" &&
        interpretation(prior) === interpretation(layer);
      if (
        !withdraw &&
        (layer.dataRevision !== dataRow.revision ||
          (prior && prior.dataRevision !== layer.dataRevision))
      )
        throw new TraceError(
          "학생부 자료가 변경되었습니다. 기존 지도를 보존하고 새 지도를 작성하세요.",
          409,
        );
      if (!withdraw)
        validateEvidence(layer, (dataRow.value as ReviewData | null) || emptyReviewData());
      if (!prior && board.layers.length >= 30)
        throw new TraceError("기록 지도 개수 한도에 도달했습니다.", 413);
      const now = new Date().toISOString();
      const saved: MapLayer = {
        ...layer,
        id: prior?.id || requestId,
        authorId: actor.id,
        authorName: prior?.authorName || actor.name,
        createdAt: prior?.createdAt || now,
        updatedAt: now,
      };
      board.layers = [...board.layers.filter((item) => item.id !== saved.id), saved];
    } else {
      const value = request.input,
        layer = board.layers.find((item) => item.id === value.layerId);
      if (!layer || layer.status !== "shared")
        throw new TraceError("공유된 기록 지도를 선택하세요.", 404);
      if (value.nodeId !== null && !layer.nodes.some((node) => node.id === value.nodeId))
        throw new TraceError("지도에 있는 기록을 선택하세요.", 404);
      if (board.comments.some((comment) => comment.id === requestId)) throw new Conflict();
      if (board.comments.length >= 300)
        throw new TraceError("토론 댓글 개수 한도에 도달했습니다.", 413);
      board.comments.push({
        id: requestId,
        layerId: layer.id,
        nodeId: value.nodeId,
        authorId: actor.id,
        authorName: actor.name,
        body: value.body,
        createdAt: new Date().toISOString(),
      });
    }
    bounded(board);
    const result = { saved: true as const };
    const changes: Change[] = [
      { key: scope.account.key, revision: scope.account.revision },
      { key: scope.directory.key, revision: scope.directory.revision },
      { key: dataRow.key, revision: dataRow.revision },
    ];
    if (boardRow.value)
      changes.push({
        key: "review-map-history/" + sid + "/" + boardRow.revision,
        revision: 0,
        value: boardRow.value,
      });
    changes.push(
      { key: boardRow.key, revision: boardRow.revision, value: board },
      { key: receipt.key, revision: receipt.revision, value: { digest, result } },
    );
    await this.store.commit({ id: "map_" + actorId + "_" + requestId, changes });
    return result;
  }
}
