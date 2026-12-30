"use client";

import {
  cloneElement,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type ReactElement,
} from "react";
import {
  mapNodeTypes,
  mapRelations,
  mapReviewStates,
  mapStages,
  type MapEdge,
  type MapLayer,
  type MapLayerInput,
  type MapNode,
  type MapView,
} from "@/lib/trace/record-map-model";
import type { ReviewView } from "@/lib/trace/review-model";
import { evidencePaths } from "@/lib/trace/g36-evidence-paths";
import { mapNeighborhood } from "@/lib/trace/record-map-neighborhood";
import { evidencePerspectives } from "@/lib/trace/evidence-perspectives";
import { filterMapNodes } from "@/lib/trace/map-review-filters";
import type { ResearchNote } from "@/lib/trace/inquiry-links";
import { verdicts } from "./inquiry-judgment";
import { catalog } from "@/lib/trace/inquiry-links";
import { InquiryPerspectives } from "./inquiry-perspectives";
import { InquiryLinks } from "./inquiry-links";
import "./record-map.css";

type Props = {
  onAccessLost?: (expired: boolean) => void;
  notes?: ResearchNote[];
  view: ReviewView;
  disabled?: boolean;
  onDirty?: (dirty: boolean) => void;
  onEvidence: (dataRevision: number, id: string) => void;
};
type Mode = "map" | "flow" | "scene" | "competency" | "wiki";
type Selection = { kind: "node" | "edge"; id: string } | null;
type Evidence = { id: string; label: string };
const modes: { id: Mode; label: string }[] = [
  { id: "map", label: "연결 지도" },
  { id: "flow", label: "성장 흐름" },
  { id: "scene", label: "탐구 장면" },
  { id: "competency", label: "역량 구조" },
  { id: "wiki", label: "근거 위키" },
];
const nodeTypes = Object.entries(mapNodeTypes) as [MapNode["type"], string][];
const stages = Object.entries(mapStages) as [NonNullable<MapNode["stage"]>, string][];
const states = Object.entries(mapReviewStates) as [MapNode["reviewStatus"], string][];
const relations = Object.entries(mapRelations) as [MapEdge["relation"], string][];
const blank = (revision: number): MapLayerInput => ({
  title: "나의 기록 지도",
  dataRevision: revision,
  status: "draft",
  nodes: [],
  edges: [],
});
const draftOf = (layer: MapLayer): MapLayerInput => ({
  id: layer.id,
  ...(layer.judgments ? { judgments: layer.judgments.map((item) => ({ ...item })) } : {}),
  title: layer.title,
  dataRevision: layer.dataRevision,
  status: layer.status,
  nodes: layer.nodes.map((node) => ({ ...node, evidenceIds: [...node.evidenceIds] })),
  edges: layer.edges.map((edge) => ({ ...edge, evidenceIds: [...edge.evidenceIds] })),
});
const reviewed = (item: MapNode | MapEdge) =>
  item.reviewStatus === "confirmed" || item.reviewStatus === "edited";
class MapRequestError extends Error {
  constructor(
    message: string,
    readonly status = 0,
  ) {
    super(message);
  }
}
async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { ...init, credentials: "same-origin", cache: "no-store" });
  const result = (await response.json().catch(() => null)) as { error?: string } | null;
  if (!response.ok)
    throw new MapRequestError(
      typeof result?.error === "string" ? result.error : "기록 지도 요청을 확인하지 못했습니다.",
      response.status,
    );
  if (!result || typeof result !== "object")
    throw new MapRequestError("서버 응답을 확인하지 못했습니다.");
  return result as T;
}
function Field({
  label,
  children,
}: {
  label: string;
  children: ReactElement<{ "aria-labelledby"?: string }>;
}) {
  const id = useId();
  return (
    <label className="map-field">
      <span id={id}>{label}</span>
      {cloneElement(children, { "aria-labelledby": id })}
    </label>
  );
}
function Empty({ children }: { children: ReactNode }) {
  return <p className="map-empty">{children}</p>;
}
function Badge({ status }: { status: MapNode["reviewStatus"] }) {
  return <span className={`map-review-state map-state-${status}`}>{mapReviewStates[status]}</span>;
}
function EvidenceButtons({
  ids,
  revision,
  open,
}: {
  ids: string[];
  revision: number;
  open: Props["onEvidence"];
}) {
  return ids.length ? (
    <div className="map-source-buttons">
      {ids.map((id) => (
        <button key={id} type="button" onClick={() => open(revision, id)}>
          근거 {id} <span>v{revision}</span>
        </button>
      ))}
    </div>
  ) : (
    <p className="map-muted">연결한 원문 근거가 없습니다.</p>
  );
}

export function RecordMap(props: Props) {
  return (
    <MapWorkspace
      key={`${props.view.student.id}/${props.view.viewer.id}/${props.view.student.status}`}
      {...props}
    />
  );
}
function MapWorkspace({ notes, view, disabled, onDirty, onEvidence, onAccessLost }: Props) {
  const [board, setBoard] = useState<MapView | null>(null),
    [draft, setDraft] = useState<MapLayerInput | null>(null);
  const [layerId, setLayerId] = useState(""),
    [dirty, setDirty] = useState(false),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false);
  const [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [conflict, setConflict] = useState(false);
  const baseline = useRef("");
  const [diverged, setDiverged] = useState(false);
  const [explore, setExplore] = useState(false);
  const [mode, setMode] = useState<Mode>("map"),
    [selected, setSelected] = useState<Selection>(null),
    [query, setQuery] = useState(""),
    [typeFilter, setTypeFilter] = useState(""),
    [gradeFilter, setGradeFilter] = useState(""),
    [statusFilter, setStatusFilter] = useState(""),
    [evidenceFilter, setEvidenceFilter] = useState("");
  const [zoom, setZoom] = useState(1),
    [showList, setShowList] = useState(false),
    [compare, setCompare] = useState<string[]>([]);
  const [commentLayer, setCommentLayer] = useState(""),
    [commentNode, setCommentNode] = useState(""),
    [commentBody, setCommentBody] = useState("");
  const draftRef = useRef<MapLayerInput | null>(null),
    dirtyRef = useRef(false),
    revisionRef = useRef(0),
    selectedLayerRef = useRef("");
  const controller = useRef<AbortController | null>(null),
    sequence = useRef(0),
    alive = useRef(true),
    saving = useRef(false);
  const receipt = useRef<{ signature: string; id: string } | null>(null),
    prefix = useId();
  const unsaved = dirty || Boolean(commentBody.trim());
  const evidence = useMemo<Evidence[]>(
    () => [
      ...view.data.grades.map((row) => ({
        id: row.id,
        label: `${row.grade}-${row.semester} ${row.subject} · 성적`,
      })),
      ...view.data.activities.map((row) => ({
        id: row.id,
        label: `${row.grade}학년 ${row.subject || row.area} · ${row.text.slice(0, 65)}`,
      })),
    ],
    [view.data],
  );
  const clearPrivate = useCallback(() => {
    setBoard(null);
    baseline.current = "";
    setDiverged(false);
    setDraft(null);
    draftRef.current = null;
    setDirty(false);
    dirtyRef.current = false;
    setCommentBody("");
    setCommentNode("");
    setCommentLayer("");
    setCompare([]);
    setSelected(null);
    setStatusFilter("");
    setEvidenceFilter("");
    receipt.current = null;
  }, []);
  const load = useCallback(
    async (rebase = false) => {
      controller.current?.abort();
      const abort = new AbortController();
      controller.current = abort;
      const seq = ++sequence.current;
      setLoading(true);
      setError("");
      try {
        const next = await request<MapView>(
          `/api/trace/record-map?student=${encodeURIComponent(view.student.id)}${view.student.status === "graduated" ? "&archive=true" : ""}`,
          { signal: abort.signal },
        );
        if (!alive.current || seq !== sequence.current) return;
        if (
          next.student?.id !== view.student.id ||
          next.viewer?.id !== view.viewer.id ||
          !["admin", "teacher"].includes(next.viewer?.role)
        )
          throw new MapRequestError("현재 계정의 자료 접근 권한을 확인하지 못했습니다.", 403);
        setBoard(next);
        if (!dirtyRef.current) {
          const current = next.layers.find((layer) => layer.id === selectedLayerRef.current);
          const own = next.layers
            .filter(
              (layer) =>
                layer.authorId === next.viewer.id && layer.dataRevision === next.dataRevision,
            )
            .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
          const target = current || own;
          const value = target ? draftOf(target) : blank(next.dataRevision);
          baseline.current = target ? JSON.stringify(value) : "";
          setDiverged(false);
          draftRef.current = value;
          setDraft(value);
          selectedLayerRef.current = target?.id || "";
          setLayerId(target?.id || "");
          revisionRef.current = next.revision;
        } else if (selectedLayerRef.current) {
          const prior = next.layers.find((l) => l.id === selectedLayerRef.current);
          if (
            !prior ||
            prior.authorId !== next.viewer.id ||
            JSON.stringify(draftOf(prior)) !== baseline.current
          ) {
            setDiverged(true);
            setConflict(true);
            setNotice("");
            setError("다른 창에서 이 지도를 수정했습니다. 기존 저장본을 덮어쓸 수 없습니다.");
            return;
          }
          if (rebase) revisionRef.current = next.revision;
        } else if (rebase) revisionRef.current = next.revision;
        if (rebase) {
          setConflict(false);
          setNotice(
            "최신 저장본을 확인했습니다. 작성 중인 내용은 유지됩니다. 교사별 저장본과 대조한 뒤 다시 저장하세요.",
          );
        }
      } catch (caught) {
        if (!alive.current || seq !== sequence.current || abort.signal.aborted) return;
        if (caught instanceof MapRequestError && [401, 403, 404].includes(caught.status)) {
          onAccessLost?.(caught.status === 401);
          clearPrivate();
        }
        setError(caught instanceof Error ? caught.message : "기록 지도를 불러오지 못했습니다.");
      } finally {
        if (alive.current && seq === sequence.current) setLoading(false);
      }
    },
    [view.student.id, view.student.status, view.viewer.id, clearPrivate, onAccessLost],
  );
  useEffect(() => {
    alive.current = true;
    queueMicrotask(() => {
      if (alive.current) void load();
    });
    return () => {
      alive.current = false;
      controller.current?.abort();
    };
  }, [load]);
  useEffect(() => {
    onDirty?.(unsaved);
  }, [onDirty, unsaved]);
  useEffect(() => () => onDirty?.(false), [onDirty]);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (unsaved) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);
  const currentLayer = board?.layers.find((layer) => layer.id === layerId);
  // A refresh may fall back to the viewer's own layer. Never move their draft with it.
  const targetMissing = Boolean(
    (commentLayer && commentLayer !== layerId) ||
    (commentNode && !currentLayer?.nodes.some((node) => node.id === commentNode)),
  );
  const isOwn = !currentLayer || currentLayer.authorId === view.viewer.id;
  const sourceMismatch = Boolean(board && board.dataRevision !== view.dataRevision);
  const old = Boolean(
    draft &&
    (draft.dataRevision !== board?.dataRevision || draft.dataRevision !== view.dataRevision),
  );
  const blocked = Boolean(
    disabled ||
    !board ||
    loading ||
    busy ||
    board.readOnly ||
    board.maintenance ||
    view.readOnly ||
    view.maintenance,
  );
  const locked = blocked || !isOwn || old;
  const update = (value: MapLayerInput) => {
    if (locked) return;
    draftRef.current = value;
    dirtyRef.current = true;
    setDraft(value);
    setDirty(true);
    setNotice("");
  };
  const chooseLayer = (id: string) => {
    if (
      !board ||
      (unsaved && !window.confirm("저장하지 않은 지도와 댓글을 버리고 다른 지도를 여시겠습니까?"))
    )
      return;
    const layer = board.layers.find((item) => item.id === id);
    const next = layer ? draftOf(layer) : blank(board.dataRevision);
    baseline.current = layer ? JSON.stringify(next) : "";
    setDiverged(false);
    setDraft(next);
    draftRef.current = next;
    setLayerId(id);
    selectedLayerRef.current = id;
    setDirty(false);
    dirtyRef.current = false;
    setSelected(null);
    setCommentBody("");
    setCommentNode("");
    setCommentLayer("");
    setConflict(false);
    setNotice("");
    setError("");
    receipt.current = null;
    revisionRef.current = board.revision;
  };
  const mutate = async (action: "saveLayer" | "addComment", input: unknown) => {
    if (blocked || !board || saving.current) return;
    saving.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    const signature = JSON.stringify({ studentId: view.student.id, action, input });
    if (receipt.current?.signature !== signature)
      receipt.current = { signature, id: crypto.randomUUID() };
    try {
      const result = await request<{ saved: boolean }>("/api/trace/record-map", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          viewerId: view.viewer.id,
          requestId: receipt.current.id,
          studentId: view.student.id,
          action,
          input,
        }),
      });
      if (!alive.current) return;
      if (result.saved !== true)
        throw new MapRequestError(
          "저장 결과를 확인하지 못했습니다. 같은 내용으로 다시 시도할 수 있습니다.",
        );
      if (action === "saveLayer") {
        dirtyRef.current = false;
        setDirty(false);
      } else {
        setCommentBody("");
        setCommentNode("");
        setCommentLayer("");
      }
      receipt.current = null;
      setConflict(false);
      setNotice(action === "saveLayer" ? "기록 지도를 저장했습니다." : "토론 의견을 등록했습니다.");
      await load();
    } catch (caught) {
      if (!alive.current) return;
      if (caught instanceof MapRequestError && caught.status === 409) setConflict(true);
      if (caught instanceof MapRequestError && [401, 403, 404].includes(caught.status)) {
        onAccessLost?.(caught.status === 401);
        clearPrivate();
      }
      setError(
        caught instanceof Error
          ? caught.message
          : "저장 결과를 확인하지 못했습니다. 입력을 유지했으니 다시 시도해 주세요.",
      );
    } finally {
      saving.current = false;
      if (alive.current) setBusy(false);
    }
  };
  const save = (status: "draft" | "shared") => {
    if (!draft || locked || conflict) return;
    if (draft.judgments?.some((j) => !j.reason.trim())) {
      setError("탐구 연결의 검토한 활동에서 판단 이유를 입력하거나 해당 판단을 지워 주세요.");
      return;
    }
    if (!draft.title.trim() || draft.nodes.some((node) => !node.label.trim())) {
      setError("지도 제목과 모든 항목의 이름을 입력해 주세요.");
      return;
    }
    if (
      draft.nodes.some(
        (node) =>
          node.reviewStatus !== "excluded" &&
          (status === "shared" || reviewed(node)) &&
          (!node.note.trim() || !node.evidenceIds.length),
      ) ||
      draft.edges.some(
        (edge) =>
          edge.reviewStatus !== "excluded" &&
          (status === "shared" || reviewed(edge)) &&
          (!edge.rationale.trim() || !edge.evidenceIds.length),
      )
    ) {
      setError(
        "확인하거나 공유할 항목과 연결에는 해석 이유와 원문 근거가 필요합니다. 검토에서 제외한 항목은 예외입니다.",
      );
      return;
    }
    void mutate("saveLayer", { revision: revisionRef.current, layer: { ...draft, status } });
  };
  const addNode = () => {
    if (!draft || locked) return;
    if (draft.nodes.length >= 80) {
      setError("한 지도에는 항목을 80개까지 기록할 수 있습니다.");
      return;
    }
    const node: MapNode = {
      id: crypto.randomUUID(),
      type: "activity",
      label: "",
      note: "",
      grade: null,
      semester: null,
      stage: null,
      evidenceIds: [],
      reviewStatus: "unreviewed",
    };
    update({ ...draft, nodes: [...draft.nodes, node] });
    setSelected({ kind: "node", id: node.id });
  };
  const addEdge = () => {
    if (!draft || locked || draft.nodes.length < 2) return;
    if (draft.edges.length >= 120) {
      setError("한 지도에는 연결을 120개까지 기록할 수 있습니다.");
      return;
    }
    const source =
        selected?.kind === "node"
          ? draft.nodes.find((node) => node.id === selected.id) || draft.nodes[0]
          : draft.nodes[0],
      target = draft.nodes.find((node) => node.id !== source.id)!;
    const edge: MapEdge = {
      id: crypto.randomUUID(),
      source: source.id,
      target: target.id,
      relation: "related",
      rationale: "",
      evidenceIds: [...new Set([...source.evidenceIds, ...target.evidenceIds])].slice(0, 50),
      reviewStatus: "unreviewed",
    };
    update({ ...draft, edges: [...draft.edges, edge] });
    setSelected({ kind: "edge", id: edge.id });
  };
  const selectedNode =
    selected?.kind === "node" ? draft?.nodes.find((node) => node.id === selected.id) : undefined;
  const selectedEdge =
    selected?.kind === "edge" ? draft?.edges.find((edge) => edge.id === selected.id) : undefined;
  const updateNode = (patch: Partial<MapNode>) => {
    if (draft && selectedNode)
      update({
        ...draft,
        nodes: draft.nodes.map((node) =>
          node.id === selectedNode.id ? { ...node, ...patch } : node,
        ),
      });
  };
  const updateEdge = (patch: Partial<MapEdge>) => {
    if (draft && selectedEdge)
      update({
        ...draft,
        edges: draft.edges.map((edge) =>
          edge.id === selectedEdge.id ? { ...edge, ...patch } : edge,
        ),
      });
  };
  const removeSelected = () => {
    if (
      !draft ||
      locked ||
      !selected ||
      !window.confirm(
        selected.kind === "node"
          ? "이 항목과 이 항목에 연결된 관계를 지도에서 삭제할까요? 원문 자료는 유지됩니다."
          : "이 연결을 지도에서 삭제할까요?",
      )
    )
      return;
    update(
      selected.kind === "node"
        ? {
            ...draft,
            nodes: draft.nodes.filter((node) => node.id !== selected.id),
            edges: draft.edges.filter(
              (edge) => edge.source !== selected.id && edge.target !== selected.id,
            ),
          }
        : { ...draft, edges: draft.edges.filter((edge) => edge.id !== selected.id) },
    );
    setSelected(null);
  };
  const visibleNodes = filterMapNodes(draft?.nodes || [], {
    query,
    type: typeFilter,
    grade: gradeFilter,
    status: statusFilter,
    evidence: evidenceFilter,
  });
  const visibleIds = new Set(visibleNodes.map((node) => node.id)),
    visibleEdges =
      draft?.edges.filter((edge) => visibleIds.has(edge.source) && visibleIds.has(edge.target)) ||
      [];
  const observations =
    draft?.nodes.filter((node) => reviewed(node) && node.evidenceIds.length).slice(0, 5) || [];
  const comparedLayers = compare
    .map((id) => board?.layers.find((layer) => layer.id === id))
    .filter((layer): layer is MapLayer => Boolean(layer));
  const sharedComments = board?.comments.filter((comment) => comment.layerId === layerId) || [];
  return (
    <section className="record-map" aria-label="학생부 기록 지도">
      <header className="map-heading">
        <div>
          <span className="map-eyebrow">교사별 근거와 해석</span>
          <h3>기록 지도</h3>
          <p>같은 기록에서 발견한 연결을 각자의 관점으로 남기고 함께 검토합니다.</p>
        </div>
        <button type="button" disabled={loading || busy} onClick={() => void load(true)}>
          지도 새로 불러오기
        </button>
      </header>
      <p className="map-muted">
        원문에서 확인한 내용만 연결하세요. 공유 상태와 교사 검토 상태는 별개이며, 자동 점수나 성장
        이야기를 생성하지 않습니다.
      </p>
      {loading && <p role="status">기록 지도를 불러오는 중입니다…</p>}
      {error && (
        <div className="map-alert" role="alert">
          {error}
          {diverged && board && draft ? (
            <>
              {!old && isOwn && (
                <button
                  type="button"
                  disabled={blocked || !!commentBody.trim()}
                  onClick={() => {
                    const next = { ...draft, status: "draft" as const };
                    delete next.id;
                    setLayerId("");
                    selectedLayerRef.current = "";
                    baseline.current = "";
                    revisionRef.current = board.revision;
                    receipt.current = null;
                    setDiverged(false);
                    setConflict(false);
                    setError("");
                    update(next);
                    setNotice("새 비공개 초안으로 분리했습니다. 저장하면 두 지도 모두 남습니다.");
                  }}
                >
                  내 입력을 새 초안으로 분리
                </button>
              )}
              <button type="button" disabled={blocked} onClick={() => chooseLayer(layerId)}>
                저장본 다시 열기
              </button>
            </>
          ) : (
            conflict && (
              <p>
                다른 변경과 충돌했습니다. 입력은 유지됩니다. ‘지도 새로 불러오기’로 최신 저장본과
                대조한 뒤 저장하세요.
              </p>
            )
          )}
        </div>
      )}
      {notice && (
        <p className="map-notice" role="status">
          {notice}
        </p>
      )}
      {!board || !draft ? (
        !loading && (
          <Empty>
            기록 지도에 접근할 수 없습니다. 권한과 연결 상태를 확인한 뒤 새로 불러오세요.
          </Empty>
        )
      ) : (
        <>
          <div className="map-toolbar">
            <Field label="교사별 기록 지도">
              <select
                value={layerId}
                onChange={(event) => chooseLayer(event.target.value)}
                disabled={busy}
              >
                <option value="">현재 자료로 새 지도 작성</option>
                {board.layers.map((layer) => (
                  <option key={layer.id} value={layer.id}>
                    {layer.authorName} · {layer.title} · v{layer.dataRevision} ·{" "}
                    {layer.status === "shared" ? "교사 공유" : "비공개 초안"}
                  </option>
                ))}
              </select>
            </Field>
            <span className="map-badge">자료 v{draft.dataRevision}</span>
            {(currentLayer as (MapLayer & { retracted?: boolean }) | undefined)?.retracted && (
              <p className="map-info">철회된 자료에 근거한 기록 지도입니다. 재검토가 필요합니다.</p>
            )}
            <span className="map-badge">
              {draft.status === "shared" ? "교사 공유" : "비공개 초안"}
            </span>
            {unsaved && <span className="map-badge map-unsaved">저장하지 않은 내용</span>}
          </div>
          {(!isOwn || old || board.readOnly || board.maintenance) && (
            <p className="map-info">
              {board.readOnly
                ? "졸업생의 기록 지도는 관리자만 열람할 수 있으며 수정할 수 없습니다."
                : board.maintenance
                  ? "자료 점검 중에는 변경할 수 없습니다."
                  : sourceMismatch
                    ? "학생부 자료 버전이 달라졌습니다. 위쪽의 ‘평가 자료 새로 불러오기’로 원문 자료를 갱신한 뒤 현재 자료로 새 지도를 작성하세요. 작성 중인 해석은 자동으로 옮기지 않습니다."
                    : old
                      ? "과거 자료에 연결된 지도입니다. 당시 버전의 근거를 열람할 수 있습니다. 새 해석은 현재 자료로 새 지도를 작성하세요."
                      : "다른 교사의 지도입니다. 작성자의 해석을 열람하고 공유 지도에서 토론할 수 있습니다."}
            </p>
          )}
          <div className="map-title-row">
            <Field label="지도 제목">
              <input
                maxLength={200}
                value={draft.title}
                disabled={locked}
                onChange={(event) => update({ ...draft, title: event.target.value })}
              />
            </Field>
            <span className="map-muted">
              {currentLayer?.authorName || view.viewer.name} · {draft.nodes.length}개 항목 /{" "}
              {draft.edges.length}개 연결
            </span>
          </div>
          <section className="map-observations">
            <h4>핵심 관찰</h4>
            <p className="map-muted">
              근거가 있고 교사가 확인한 항목 중 앞의 5개를 보여줍니다. 중요도 순위가 아닙니다.
            </p>
            {observations.length ? (
              <div className="map-observation-list">
                {observations.map((node) => (
                  <article key={node.id}>
                    <button
                      type="button"
                      className="map-text-button"
                      onClick={() => setSelected({ kind: "node", id: node.id })}
                    >
                      {node.label || "이름 미입력"}
                    </button>
                    <Badge status={node.reviewStatus} />
                    <p>{node.note}</p>
                    <EvidenceButtons
                      ids={node.evidenceIds}
                      revision={draft.dataRevision}
                      open={onEvidence}
                    />
                  </article>
                ))}
              </div>
            ) : (
              <Empty>
                원문 근거를 연결하고 검토 상태를 ‘확인’ 또는 ‘수정 후 확인’으로 바꾸면 관찰 내용이
                나타납니다.
              </Empty>
            )}
          </section>
          {!old && !board.readOnly && !board.maintenance && !view.readOnly && !view.maintenance && (
            <>
              <button type="button" aria-expanded={explore} onClick={() => setExplore(!explore)}>
                탐구 연결
              </button>
              {explore && (
                <InquiryLinks
                  key={JSON.stringify([layerId, draft.dataRevision, board.revision])}
                  rows={view.data.activities}
                  notes={notes ?? []}
                  draft={draft}
                  locked={locked}
                  open={onEvidence}
                  update={update}
                  add={(next) => {
                    if (locked) return;
                    update(next);
                    setQuery("");
                    setTypeFilter("");
                    setGradeFilter("");
                    setStatusFilter("");
                    setEvidenceFilter("");
                    setSelected({ kind: "node", id: next.nodes[next.nodes.length - 1].id });
                    setMode("map");
                    setExplore(false);
                    setNotice(
                      "미검토 항목 3개와 연결 2개를 추가했습니다. 비공개 초안을 저장해 주세요.",
                    );
                  }}
                />
              )}
            </>
          )}
          <div className="map-modes" aria-label="기록 지도 보기 방식">
            {modes.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-pressed={mode === item.id}
                onClick={() => {
                  setExplore(false);
                  setMode(item.id);
                }}
              >
                {item.label}
              </button>
            ))}
          </div>
          <div className="map-toolbar">
            <Field label="지도 검색">
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="항목 이름 · 해석 내용"
              />
            </Field>
            <Field label="항목 종류">
              <select value={typeFilter} onChange={(event) => setTypeFilter(event.target.value)}>
                <option value="">모든 종류</option>
                {nodeTypes.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="지도 학년 필터">
              <select value={gradeFilter} onChange={(event) => setGradeFilter(event.target.value)}>
                <option value="">모든 학년</option>
                {[1, 2, 3].map((grade) => (
                  <option value={grade} key={grade}>
                    {grade}학년
                  </option>
                ))}
                <option value="unset">시점 미지정 · 여러 학년</option>
              </select>
            </Field>
            <Field label="지도 검토 상태 필터">
              <select
                value={statusFilter}
                onChange={(event) => {
                  setStatusFilter(event.target.value);
                  setSelected(null);
                }}
              >
                <option value="">모든 검토 상태</option>
                {Object.entries(mapReviewStates).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="지도 근거 연결 필터">
              <select
                value={evidenceFilter}
                onChange={(event) => {
                  setEvidenceFilter(event.target.value);
                  setSelected(null);
                }}
              >
                <option value="">모든 근거 연결 상태</option>
                <option value="linked">근거 연결 있음</option>
                <option value="missing">근거 연결 없음</option>
              </select>
            </Field>
            <button type="button" disabled={locked} onClick={addNode}>
              항목 추가
            </button>
            <button type="button" disabled={locked || draft.nodes.length < 2} onClick={addEdge}>
              연결 추가
            </button>
          </div>
          <div className="map-workspace">
            <div className="map-main">
              {!draft.nodes.length && mode === "map" ? (
                <Empty>
                  아직 작성한 항목이 없습니다. ‘항목 추가’로 활동·질문·배움 등을 적고 원문 근거를
                  연결하세요.
                </Empty>
              ) : draft.nodes.length > 0 && !visibleNodes.length ? (
                <Empty>검색 조건에 맞는 항목이 없습니다.</Empty>
              ) : mode === "map" ? (
                <>
                  <div className="map-view-tools">
                    <button
                      type="button"
                      onClick={() => setZoom((value) => Math.max(0.5, value - 0.25))}
                      disabled={zoom <= 0.5 || showList}
                    >
                      축소
                    </button>
                    <span>{Math.round(zoom * 100)}%</span>
                    <button
                      type="button"
                      onClick={() => setZoom((value) => Math.min(2, value + 0.25))}
                      disabled={zoom >= 2 || showList}
                    >
                      확대
                    </button>
                    <button type="button" onClick={() => setZoom(1)} disabled={showList}>
                      배율 초기화
                    </button>
                    <button
                      type="button"
                      aria-pressed={showList}
                      onClick={() => setShowList((value) => !value)}
                    >
                      {showList ? "그림으로 보기" : "목록으로 보기"}
                    </button>
                  </div>
                  {showList ? (
                    <MapList nodes={visibleNodes} edges={visibleEdges} select={setSelected} />
                  ) : (
                    <MapGraph
                      nodes={visibleNodes}
                      edges={visibleEdges}
                      selection={selected}
                      select={setSelected}
                      zoom={zoom}
                      prefix={prefix}
                    />
                  )}
                  <p className="map-muted">
                    항목과 연결을 선택하면 옆에서 이유·근거를 확인합니다. 제외된 항목은 흐리게
                    표시되며 화살표는 교사가 입력한 관계 방향입니다.
                  </p>
                </>
              ) : mode === "wiki" ? (
                <EvidenceWiki
                  data={old || currentLayer?.retracted || view.retracted ? null : view.data}
                  nodes={visibleNodes}
                  edges={visibleEdges}
                  selection={selected}
                  select={setSelected}
                  revision={draft.dataRevision}
                  open={onEvidence}
                />
              ) : mode === "flow" ? (
                <div className="map-timeline">
                  {[1, 2, 3, null].map((grade) => (
                    <section key={grade ?? "unknown"} className="map-timeline-year">
                      <h4>{grade ? `${grade}학년` : "시점 미지정 · 여러 학년"}</h4>
                      {[1, 2, null].map((semester) => {
                        const items = visibleNodes.filter(
                          (node) => node.grade === grade && node.semester === semester,
                        );
                        return items.length ? (
                          <section className="map-timeline-term" key={semester ?? "unknown"}>
                            <h5>{semester ? `${semester}학기` : "학기 미지정"}</h5>
                            {items.map((node) => (
                              <div key={node.id}>
                                <NodeCard node={node} select={setSelected} />
                                <Related nodeId={node.id} layer={draft} select={setSelected} />
                              </div>
                            ))}
                          </section>
                        ) : null;
                      })}
                      {!visibleNodes.some((node) => node.grade === grade) && (
                        <p className="map-muted">기록 없음</p>
                      )}
                    </section>
                  ))}
                  <p className="map-muted">
                    근거의 학년·학기 순서로 배치합니다. 시간의 흐름 자체가 성장이나 인과관계를
                    뜻하지 않습니다.
                  </p>
                </div>
              ) : mode === "scene" ? (
                <div className="map-stage-grid">
                  {[...stages, [null, "단계 미지정"] as const].map(([stage, label]) => (
                    <section key={stage ?? "unset"} className="map-stage">
                      <h4>{label}</h4>
                      {visibleNodes
                        .filter((node) => node.stage === stage)
                        .map((node) => (
                          <div key={node.id}>
                            <NodeCard node={node} select={setSelected} />
                            <Related nodeId={node.id} layer={draft} select={setSelected} />
                          </div>
                        ))}
                      {!visibleNodes.some((node) => node.stage === stage) && (
                        <p className="map-muted">기록 없음</p>
                      )}
                    </section>
                  ))}
                </div>
              ) : (
                <div className="map-scene-grid">
                  {visibleNodes
                    .filter((node) => node.type === "competency")
                    .map((node) => (
                      <section key={node.id} className="map-scene">
                        <NodeCard node={node} select={setSelected} />
                        <h5>역량 해석을 뒷받침하는 연결</h5>
                        <Related nodeId={node.id} layer={draft} select={setSelected} />
                      </section>
                    ))}
                  {!visibleNodes.some((node) => node.type === "competency") && (
                    <Empty>
                      교사가 역량 항목과 근거 관계를 작성하면 구조가 나타납니다. 활동 수를 역량
                      점수로 환산하지 않습니다.
                    </Empty>
                  )}
                </div>
              )}
            </div>
            <aside className="map-detail" aria-label="선택한 기록 상세">
              {selectedNode ? (
                <>
                  <div className="map-detail-heading">
                    <h4>항목 상세</h4>
                    <Badge status={selectedNode.reviewStatus} />
                  </div>
                  <fieldset disabled={locked}>
                    <Field label="항목 이름">
                      <input
                        maxLength={160}
                        value={selectedNode.label}
                        onChange={(event) => updateNode({ label: event.target.value })}
                      />
                    </Field>
                    <Field label="종류">
                      <select
                        value={selectedNode.type}
                        onChange={(event) =>
                          updateNode({ type: event.target.value as MapNode["type"] })
                        }
                      >
                        {nodeTypes.map(([value, label]) => (
                          <option key={value} value={value}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label="해석 · 관찰 이유">
                      <textarea
                        maxLength={4000}
                        value={selectedNode.note}
                        onChange={(event) => updateNode({ note: event.target.value })}
                        placeholder="원문에서 확인한 사실과 교사의 해석을 구분해 적어 주세요."
                      />
                    </Field>
                    <div className="map-two-fields">
                      <Field label="학년">
                        <select
                          value={selectedNode.grade ?? ""}
                          onChange={(event) =>
                            updateNode({
                              grade: event.target.value ? Number(event.target.value) : null,
                              ...(!event.target.value ? { semester: null } : {}),
                            })
                          }
                        >
                          <option value="">미지정</option>
                          {[1, 2, 3].map((value) => (
                            <option value={value} key={value}>
                              {value}학년
                            </option>
                          ))}
                        </select>
                      </Field>
                      <Field label="학기">
                        <select
                          disabled={!selectedNode.grade}
                          value={selectedNode.semester ?? ""}
                          onChange={(event) =>
                            updateNode({
                              semester: event.target.value ? Number(event.target.value) : null,
                            })
                          }
                        >
                          <option value="">미지정</option>
                          <option value="1">1학기</option>
                          <option value="2">2학기</option>
                        </select>
                      </Field>
                    </div>
                    <Field label="탐구 장면 단계">
                      <select
                        value={selectedNode.stage || ""}
                        onChange={(event) =>
                          updateNode({ stage: (event.target.value as MapNode["stage"]) || null })
                        }
                      >
                        <option value="">미지정</option>
                        {stages.map(([value, label]) => (
                          <option key={value} value={value}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label="교사 검토 상태">
                      <select
                        value={selectedNode.reviewStatus}
                        onChange={(event) =>
                          updateNode({
                            reviewStatus: event.target.value as MapNode["reviewStatus"],
                          })
                        }
                      >
                        {states.map(([value, label]) => (
                          <option key={value} value={value}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </Field>
                  </fieldset>
                  <EvidenceButtons
                    ids={selectedNode.evidenceIds}
                    revision={draft.dataRevision}
                    open={onEvidence}
                  />
                  {!locked && (
                    <EvidencePicker
                      evidence={evidence}
                      ids={selectedNode.evidenceIds}
                      setIds={(ids) => updateNode({ evidenceIds: ids })}
                    />
                  )}
                  <button
                    type="button"
                    className="map-delete"
                    disabled={locked}
                    onClick={removeSelected}
                  >
                    항목 삭제
                  </button>
                </>
              ) : selectedEdge ? (
                <>
                  <div className="map-detail-heading">
                    <h4>연결 상세</h4>
                    <Badge status={selectedEdge.reviewStatus} />
                  </div>
                  <fieldset disabled={locked}>
                    <Field label="출발 항목">
                      <select
                        value={selectedEdge.source}
                        onChange={(event) => updateEdge({ source: event.target.value })}
                      >
                        {draft.nodes
                          .filter((node) => node.id !== selectedEdge.target)
                          .map((node) => (
                            <option key={node.id} value={node.id}>
                              {node.label || "이름 미입력"}
                            </option>
                          ))}
                      </select>
                    </Field>
                    <Field label="도착 항목">
                      <select
                        value={selectedEdge.target}
                        onChange={(event) => updateEdge({ target: event.target.value })}
                      >
                        {draft.nodes
                          .filter((node) => node.id !== selectedEdge.source)
                          .map((node) => (
                            <option key={node.id} value={node.id}>
                              {node.label || "이름 미입력"}
                            </option>
                          ))}
                      </select>
                    </Field>
                    <Field label="연결 관계">
                      <select
                        value={selectedEdge.relation}
                        onChange={(event) =>
                          updateEdge({ relation: event.target.value as MapEdge["relation"] })
                        }
                      >
                        {relations.map(([value, label]) => (
                          <option key={value} value={value}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label="연결 이유">
                      <textarea
                        value={selectedEdge.rationale}
                        maxLength={4000}
                        onChange={(event) => updateEdge({ rationale: event.target.value })}
                        placeholder="두 기록을 연결한 이유를 원문 근거와 함께 적어 주세요."
                      />
                    </Field>
                    <Field label="교사 검토 상태">
                      <select
                        value={selectedEdge.reviewStatus}
                        onChange={(event) =>
                          updateEdge({
                            reviewStatus: event.target.value as MapEdge["reviewStatus"],
                          })
                        }
                      >
                        {states.map(([value, label]) => (
                          <option key={value} value={value}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </Field>
                  </fieldset>
                  <p className="map-muted">
                    새 연결의 근거에는 양쪽 항목의 근거가 처음 제안됩니다. 실제 연결 이유를
                    뒷받침하는 근거만 남겨 주세요.
                  </p>
                  <EvidenceButtons
                    ids={selectedEdge.evidenceIds}
                    revision={draft.dataRevision}
                    open={onEvidence}
                  />
                  {!locked && (
                    <EvidencePicker
                      evidence={evidence}
                      ids={selectedEdge.evidenceIds}
                      setIds={(ids) => updateEdge({ evidenceIds: ids })}
                    />
                  )}
                  <button
                    type="button"
                    className="map-delete"
                    disabled={locked}
                    onClick={removeSelected}
                  >
                    연결 삭제
                  </button>
                </>
              ) : (
                <Empty>
                  항목이나 연결을 선택하세요. 새 항목을 추가한 뒤 여기에서 해석과 근거를 입력할 수
                  있습니다.
                </Empty>
              )}
            </aside>
          </div>
          {isOwn && (
            <div className="map-actions">
              {!!draft.judgments?.length && (
                <p className="map-muted">
                  검토한 활동 {draft.judgments.length}개 · 지도를 공유하면 판단 이유와 상담 질문도
                  담당 교사에게 공개됩니다.
                </p>
              )}
              {old && currentLayer?.status === "shared" && (
                <button
                  type="button"
                  disabled={blocked || conflict || unsaved}
                  onClick={() =>
                    void mutate("saveLayer", {
                      revision: board.revision,
                      layer: { ...draftOf(currentLayer), status: "draft" },
                    })
                  }
                >
                  이전 판본 공유 철회
                </button>
              )}
              <button type="button" disabled={locked || conflict} onClick={() => save("draft")}>
                {draft.status === "shared" ? "공유 철회하고 초안 저장" : "비공개 초안 저장"}
              </button>
              <button
                type="button"
                className="map-primary"
                disabled={locked || conflict || (!draft.nodes.length && !draft.judgments?.length)}
                onClick={() => save("shared")}
              >
                담당 교사와 지도 공유
              </button>
            </div>
          )}
          <section className="map-comparison">
            <h4>교사 관점 비교</h4>
            <p className="map-muted">
              위 필터는 현재 지도 보기에 적용됩니다. 비교는 선택한 저장 지도 전체를 표시합니다.
              저장된 지도 두 개를 골라 이유와 근거를 나란히 비교합니다.{" "}
              {view.viewer.role === "admin"
                ? "관리자는 다른 교사의 비공개 초안도 열람할 수 있습니다."
                : "다른 교사의 비공개 초안은 보이지 않습니다."}
            </p>
            <div className="map-compare-select">
              {[0, 1].map((index) => (
                <Field key={index} label={`비교할 지도 ${index + 1}`}>
                  <select
                    value={compare[index] || ""}
                    onChange={(event) =>
                      setCompare((value) => {
                        const next = [...value];
                        next[index] = event.target.value;
                        return next;
                      })
                    }
                  >
                    <option value="">지도 선택</option>
                    {board.layers
                      .filter((layer) => layer.id !== compare[1 - index])
                      .map((layer) => (
                        <option key={layer.id} value={layer.id}>
                          {layer.authorName} · {layer.title} · v{layer.dataRevision}
                        </option>
                      ))}
                  </select>
                </Field>
              ))}
            </div>
            <InquiryPerspectives layers={comparedLayers} open={onEvidence} />
            <EvidencePerspectiveComparison layers={comparedLayers} open={onEvidence} />
            <div className="map-compare-grid">
              {comparedLayers.map((layer) => (
                <LayerComparison key={layer.id} layer={layer} open={onEvidence} />
              ))}
            </div>
          </section>
          <section className="map-discussion">
            <h4>이 지도에 대한 교사 토론</h4>
            {commentBody.trim() &&
            (commentLayer !== layerId || currentLayer?.status !== "shared") ? (
              <>
                <p role="status">
                  이전 지도의 공유가 종료되었습니다. 등록하지 않은 의견은 이 화면에만 남아 있으니
                  필요하면 복사하세요.
                </p>
                <Field label="보관한 기록 지도 토론 의견">
                  <textarea value={commentBody} readOnly />
                </Field>
                <button
                  type="button"
                  disabled={blocked}
                  onClick={() => {
                    if (!window.confirm("등록하지 않은 토론 의견을 지우시겠습니까?")) return;
                    setCommentBody("");
                    setCommentNode("");
                    setCommentLayer("");
                  }}
                >
                  의견 지우기
                </button>
              </>
            ) : currentLayer?.status === "shared" ? (
              <>
                <p className="map-muted">
                  {currentLayer.authorName} 선생님의 ‘{currentLayer.title}’에 남기는 의견입니다.
                  원문 근거와 관점의 차이를 함께 적어 주세요.
                </p>
                <div className="map-comment-list">
                  {sharedComments.map((comment) => (
                    <article key={comment.id}>
                      <strong>{comment.authorName}</strong>
                      <span>{new Date(comment.createdAt).toLocaleString("ko-KR")}</span>
                      {comment.nodeId && (
                        <p className="map-muted">
                          대상:{" "}
                          {currentLayer.nodes.find((node) => node.id === comment.nodeId)?.label ||
                            "삭제된 항목"}
                        </p>
                      )}
                      <p>{comment.body}</p>
                    </article>
                  ))}
                  {!sharedComments.length && <Empty>아직 토론 의견이 없습니다.</Empty>}
                </div>
                <Field label="토론 대상 항목">
                  <select
                    value={targetMissing ? ":missing:" : commentNode}
                    disabled={blocked || old}
                    onChange={(event) => {
                      setCommentNode(event.target.value);
                      setCommentLayer(layerId);
                    }}
                  >
                    {targetMissing && (
                      <option value=":missing:" disabled>
                        대상을 다시 선택하세요
                      </option>
                    )}
                    <option value="">지도 전체</option>
                    {currentLayer.nodes.map((node) => (
                      <option key={node.id} value={node.id}>
                        {node.label}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="기록 지도 토론 의견">
                  <textarea
                    value={commentBody}
                    maxLength={2000}
                    disabled={blocked || old}
                    onChange={(event) => {
                      setCommentBody(event.target.value);
                      if (!commentLayer) setCommentLayer(layerId);
                    }}
                  />
                </Field>
                <button
                  type="button"
                  disabled={blocked || old || conflict || targetMissing || !commentBody.trim()}
                  onClick={() =>
                    void mutate("addComment", {
                      revision: board.revision,
                      layerId,
                      nodeId: commentNode || null,
                      body: commentBody,
                    })
                  }
                >
                  지도 의견 등록
                </button>
              </>
            ) : (
              <Empty>
                지도를 공유하면 이 학생을 담당하는 교사들과 관점을 비교하고 토론할 수 있습니다.
              </Empty>
            )}
          </section>
        </>
      )}
    </section>
  );
}

function EvidencePicker({
  evidence,
  ids,
  setIds,
}: {
  evidence: Evidence[];
  ids: string[];
  setIds: (ids: string[]) => void;
}) {
  const [search, setSearch] = useState("");
  const matches = evidence.filter((item) =>
    `${item.id} ${item.label}`.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()),
  );
  return (
    <details className="map-evidence-picker">
      <summary>원문 근거 선택 ({ids.length}/50)</summary>
      <Field label="근거 목록 검색">
        <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} />
      </Field>
      {!evidence.length && (
        <p className="map-muted">
          등록한 성적·활동 자료가 없습니다. 관리자가 자료를 등록한 뒤 근거를 선택할 수 있습니다.
        </p>
      )}
      <div className="map-evidence-options">
        {matches.map((item) => (
          <label key={item.id}>
            <input
              type="checkbox"
              checked={ids.includes(item.id)}
              disabled={!ids.includes(item.id) && ids.length >= 50}
              onChange={() =>
                setIds(
                  ids.includes(item.id) ? ids.filter((id) => id !== item.id) : [...ids, item.id],
                )
              }
            />
            <span>
              <strong>{item.id}</strong> {item.label}
            </span>
          </label>
        ))}
      </div>
      {evidence.length > 0 && !matches.length && (
        <p className="map-muted">검색에 맞는 근거가 없습니다.</p>
      )}
    </details>
  );
}
function NodeCard({ node, select }: { node: MapNode; select: (selection: Selection) => void }) {
  return (
    <article className={`map-node-card ${node.reviewStatus === "excluded" ? "map-excluded" : ""}`}>
      <span className="map-node-kind">
        {mapNodeTypes[node.type]}
        {node.grade && ` · ${node.grade}학년`}
        {node.semester && ` ${node.semester}학기`}
      </span>
      <button
        type="button"
        className="map-text-button"
        onClick={() => select({ kind: "node", id: node.id })}
      >
        {node.label || "이름 미입력"}
      </button>
      <Badge status={node.reviewStatus} />
      <p>{node.note || "해석 미입력"}</p>
      <span className="map-muted">원문 근거 {node.evidenceIds.length}개</span>
    </article>
  );
}
function Related({
  nodeId,
  layer,
  select,
}: {
  nodeId: string;
  layer: MapLayerInput;
  select: (selection: Selection) => void;
}) {
  const edges = layer.edges.filter((edge) => edge.source === nodeId || edge.target === nodeId);
  return edges.length ? (
    <ul className="map-related">
      {edges.map((edge) => (
        <li key={edge.id} className={edge.reviewStatus === "excluded" ? "map-excluded" : ""}>
          <button
            type="button"
            className="map-text-button"
            onClick={() => select({ kind: "edge", id: edge.id })}
          >
            {layer.nodes.find((node) => node.id === edge.source)?.label || "이름 미입력"} →{" "}
            {layer.nodes.find((node) => node.id === edge.target)?.label || "이름 미입력"}
          </button>
          <span>{mapRelations[edge.relation]}</span>
          <Badge status={edge.reviewStatus} />
          <p>{edge.rationale || "연결 이유 미입력"}</p>
        </li>
      ))}
    </ul>
  ) : (
    <p className="map-muted">아직 연결한 기록이 없습니다.</p>
  );
}
function MapList({
  nodes,
  edges,
  select,
}: {
  nodes: MapNode[];
  edges: MapEdge[];
  select: (selection: Selection) => void;
}) {
  return (
    <div className="map-accessible-list">
      <h4>항목 목록</h4>
      {nodes.map((node) => (
        <NodeCard key={node.id} node={node} select={select} />
      ))}
      <h4>연결 목록</h4>
      {edges.map((edge) => (
        <article key={edge.id}>
          <button
            type="button"
            className="map-text-button"
            onClick={() => select({ kind: "edge", id: edge.id })}
          >
            {nodes.find((node) => node.id === edge.source)?.label || "이름 미입력"} →{" "}
            {nodes.find((node) => node.id === edge.target)?.label || "이름 미입력"}
          </button>
          <p>
            {mapRelations[edge.relation]} · {edge.rationale || "연결 이유 미입력"}
          </p>
          <Badge status={edge.reviewStatus} />
        </article>
      ))}
      {!edges.length && <p className="map-muted">연결 기록이 없습니다.</p>}
    </div>
  );
}
function EvidenceWiki({
  data,
  nodes,
  edges,
  selection,
  select,
  revision,
  open,
}: {
  data: ReviewView["data"] | null;
  nodes: MapNode[];
  edges: MapEdge[];
  selection: Selection;
  select: (selection: Selection) => void;
  revision: number;
  open: Props["onEvidence"];
}) {
  const node = selection?.kind === "node" ? nodes.find((n) => n.id === selection.id) : null;
  const prefix = useId();
  const neighborhood = mapNeighborhood(nodes, edges, node?.id || null);
  const paths = node && data ? evidencePaths(nodes, edges, node.id, data) : [];
  return (
    <section className="map-wiki" aria-label="기록 근거 위키">
      <p className="map-muted">
        교사가 작성한 해석과 연결입니다. 자동 사실 판정이나 입시 점수가 아닙니다. 검색·학년 필터에
        보이는 항목과 연결만 표시합니다.
      </p>
      <nav aria-label="위키 항목 목록">
        {nodes.map((item) => (
          <button
            type="button"
            key={item.id}
            aria-pressed={node?.id === item.id}
            aria-label={`위키 항목 ${item.label || "이름 미입력"}`}
            onClick={() => select({ kind: "node", id: item.id })}
          >
            {item.label || "이름 미입력"}
          </button>
        ))}
      </nav>
      {node ? (
        <article>
          <h4>{node.label || "이름 미입력"}</h4>
          <p>
            {mapNodeTypes[node.type]} · {node.grade ? `${node.grade}학년` : "시점 미지정"}
            {node.semester ? ` ${node.semester}학기` : ""}
          </p>
          <Badge status={node.reviewStatus} />
          {data && node.reviewStatus !== "excluded" && (
            <section className="map-paths" aria-label="교과·탐구·진로 경로">
              <h5>교과·탐구·진로 경로</h5>
              <p className="map-muted">
                현재 보이는 항목에서 세 단계까지 따라갑니다. 화살표는 교사가 연결한 방향입니다.
                관심사와 탐구 질문은 교사의 해석이나 제안입니다. 학생의 실제 활동은 원문에서
                확인하세요.
              </p>
              {!paths.length && (
                <p>이 범위에 교과·세특·진로활동 원문이나 탐구 질문, 관심사가 없습니다.</p>
              )}
              {paths.map(({ node: target, steps, reviewed, sources }) => (
                <div className="map-path" key={target.id}>
                  <div className="map-path-heading">
                    <strong>
                      {mapNodeTypes[target.type]} ·{" "}
                      {steps.length ? steps.length + "단계" : "선택 항목"}
                    </strong>
                    <span className={reviewed ? "map-state-confirmed" : "map-state-unreviewed"}>
                      {reviewed ? "교사 검토 완료" : "검토 필요"}
                    </span>
                  </div>
                  <div className="map-path-steps">
                    <span>{node.label || "이름 미입력"}</span>
                    {steps.map((step) => (
                      <span key={step.edge.id}>
                        <span>
                          {step.reverse ? "←" : "→"} {mapRelations[step.edge.relation]}
                        </span>{" "}
                        <button
                          type="button"
                          onClick={() => select({ kind: "node", id: step.node.id })}
                        >
                          {step.node.label || "이름 미입력"}
                        </button>
                      </span>
                    ))}
                  </div>
                  {steps.length > 0 && (
                    <details>
                      <summary>단계별 연결 이유</summary>
                      {steps.map(({ edge }, index) => (
                        <p key={edge.id}>
                          {index + 1}단계 · {mapReviewStates[edge.reviewStatus]} ·{" "}
                          {edge.rationale || "연결 이유 미입력"}
                        </p>
                      ))}
                    </details>
                  )}
                  {sources.map((source) => (
                    <button key={source.id} type="button" onClick={() => open(revision, source.id)}>
                      {source.label} 원문
                    </button>
                  ))}
                </div>
              ))}
              <p className="map-muted">
                원문은 가장 가까운 항목에 한 번씩 표시합니다. 제외된 항목과 연결은 건너뜁니다.
              </p>
            </section>
          )}
          <section aria-label="선택 항목 주변 연결">
            <h5>주변 연결 그림</h5>
            <p className="map-muted">
              선택 항목에 직접 연결된 항목만 표시합니다. 화살표는 교사가 작성한 연결 방향이며,
              항목을 누르면 해당 문서로 이동합니다. 관계 설명과 검토 상태는 아래 목록에서
              확인하세요.
            </p>
            <MapGraph
              nodes={neighborhood.nodes}
              edges={neighborhood.edges}
              selection={selection}
              select={select}
              zoom={1}
              prefix={prefix}
              selectableEdges={false}
            />
          </section>
          <h5>교사 해석 · 관찰</h5>
          <p className="map-wiki-body">{node.note || "해석 미입력"}</p>
          <h5>원문 근거 · v{revision}</h5>
          <EvidenceButtons ids={node.evidenceIds} revision={revision} open={open} />
          {(["out", "in"] as const).map((direction) => {
            const related = edges.filter((e) =>
              direction === "out" ? e.source === node.id : e.target === node.id,
            );
            return (
              <section key={direction}>
                <h5>{direction === "out" ? "나가는 연결" : "들어오는 연결"}</h5>
                {related.length ? (
                  related.map((edge) => {
                    const other = nodes.find(
                      (n) => n.id === (direction === "out" ? edge.target : edge.source),
                    );
                    return (
                      <article
                        key={edge.id}
                        className={edge.reviewStatus === "excluded" ? "map-excluded" : ""}
                      >
                        <button
                          type="button"
                          aria-label={`연결 항목 ${other?.label || "이름 미입력"}`}
                          onClick={() => select({ kind: "node", id: other!.id })}
                        >
                          {other?.label || "이름 미입력"}
                        </button>
                        <p>{mapRelations[edge.relation]}</p>
                        <Badge status={edge.reviewStatus} />
                        <p className="map-wiki-body">{edge.rationale || "연결 이유 미입력"}</p>
                        <EvidenceButtons ids={edge.evidenceIds} revision={revision} open={open} />
                      </article>
                    );
                  })
                ) : (
                  <p className="map-muted">연결 기록이 없습니다.</p>
                )}
              </section>
            );
          })}
        </article>
      ) : (
        <Empty>위키 항목을 선택하면 해석·원문 근거·연결 방향을 함께 읽을 수 있습니다.</Empty>
      )}
    </section>
  );
}
function MapGraph({
  nodes,
  edges,
  selection,
  select,
  zoom,
  prefix,
  selectableEdges = true,
}: {
  nodes: MapNode[];
  edges: MapEdge[];
  selection: Selection;
  select: (selection: Selection) => void;
  zoom: number;
  prefix: string;
  selectableEdges?: boolean;
}) {
  const kinds = nodeTypes.filter(([kind]) => nodes.some((node) => node.type === kind));
  const width = Math.max(620, kinds.length * 175 + 30),
    height = Math.max(
      320,
      Math.max(...kinds.map(([kind]) => nodes.filter((node) => node.type === kind).length)) * 125 +
        90,
    );
  const positions = new Map<string, { x: number; y: number }>();
  kinds.forEach(([kind], column) =>
    nodes
      .filter((node) => node.type === kind)
      .forEach((node, row) => positions.set(node.id, { x: 30 + column * 175, y: 65 + row * 125 })),
  );
  return (
    <div
      className="map-canvas"
      tabIndex={0}
      aria-label={
        selectableEdges
          ? "기록 연결 그림. 항목과 관계를 키보드로 선택할 수 있으며 목록 보기도 제공합니다."
          : "주변 연결 그림. 항목을 키보드로 선택할 수 있습니다. 관계 설명은 아래 목록에서 확인하세요."
      }
    >
      <svg
        viewBox={`0 0 ${width} ${height}`}
        style={{ width: `${width * zoom}px`, height: `${height * zoom}px` }}
        aria-label="교사가 작성한 기록 연결 지도"
        role="group"
      >
        <defs>
          <marker
            id={`${prefix}-arrow`}
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="5"
            markerHeight="5"
            orient="auto-start-reverse"
          >
            <path d="M 0 0 L 10 5 L 0 10 z" fill="#708f92" />
          </marker>
        </defs>
        {kinds.map(([, label], i) => (
          <text className="map-graph-heading" key={label} x={30 + i * 175} y="33">
            {label}
          </text>
        ))}
        {edges.map((edge) => {
          const from = positions.get(edge.source)!,
            to = positions.get(edge.target)!;
          const forward = from.x <= to.x;
          const startX = from.x + (forward ? 145 : 0),
            endX = to.x + (forward ? 0 : 145),
            startY = from.y + 36,
            endY = to.y + 36;
          const same = from.x === to.x;
          const path = same
            ? `M ${from.x + 145} ${startY} C ${from.x + 170} ${startY}, ${to.x + 170} ${endY}, ${to.x + 145} ${endY}`
            : `M ${startX} ${startY} C ${(startX + endX) / 2} ${startY}, ${(startX + endX) / 2} ${endY}, ${endX} ${endY}`;
          const label = `${nodes.find((node) => node.id === edge.source)?.label || "이름 미입력"} → ${nodes.find((node) => node.id === edge.target)?.label || "이름 미입력"}: ${mapRelations[edge.relation]}`;
          return (
            <g
              key={edge.id}
              role={selectableEdges ? "button" : "img"}
              tabIndex={selectableEdges ? 0 : undefined}
              aria-label={`${label}${edge.reviewStatus === "excluded" ? " · 제외" : ""}`}
              aria-pressed={
                selectableEdges ? selection?.kind === "edge" && selection.id === edge.id : undefined
              }
              className={`map-graph-edge ${edge.reviewStatus === "excluded" ? "map-excluded" : ""}`}
              onClick={selectableEdges ? () => select({ kind: "edge", id: edge.id }) : undefined}
              onKeyDown={(event) => {
                if (selectableEdges && (event.key === "Enter" || event.key === " ")) {
                  event.preventDefault();
                  select({ kind: "edge", id: edge.id });
                }
              }}
            >
              <title>
                {label} · {edge.rationale || "연결 이유 미입력"}
              </title>
              <path d={path} className="map-edge-hit" />
              <path d={path} className="map-edge-line" markerEnd={`url(#${prefix}-arrow)`} />
              <text
                x={same ? startX + 15 : (startX + endX) / 2}
                y={(startY + endY) / 2 - 6}
                textAnchor="middle"
              >
                {mapRelations[edge.relation]}
              </text>
            </g>
          );
        })}
        {nodes.map((node) => {
          const pos = positions.get(node.id)!;
          return (
            <g
              key={node.id}
              role="button"
              tabIndex={0}
              aria-label={`${mapNodeTypes[node.type]}: ${node.label || "이름 미입력"}, ${mapReviewStates[node.reviewStatus]}`}
              aria-pressed={selection?.kind === "node" && selection.id === node.id}
              className={`map-graph-node ${node.reviewStatus === "excluded" ? "map-excluded" : ""}`}
              transform={`translate(${pos.x} ${pos.y})`}
              onClick={() => select({ kind: "node", id: node.id })}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  select({ kind: "node", id: node.id });
                }
              }}
            >
              <title>
                {node.label || "이름 미입력"} · {node.note}
              </title>
              <rect width="145" height="76" rx="12" />
              <text x="12" y="25" className="map-node-label">
                {node.label.length > 10
                  ? `${node.label.slice(0, 10)}…`
                  : node.label || "이름 미입력"}
              </text>
              <text x="12" y="46">
                {mapReviewStates[node.reviewStatus]}
              </text>
              <text x="12" y="64">
                근거 {node.evidenceIds.length}개{node.grade ? ` · ${node.grade}학년` : ""}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
function LayerComparison({ layer, open }: { layer: MapLayer; open: Props["onEvidence"] }) {
  return (
    <article className="map-compare-column">
      <h5>
        {layer.authorName} · {layer.title}
      </h5>
      <p className="map-muted">
        자료 v{layer.dataRevision} · {layer.status === "shared" ? "교사 공유" : "비공개 초안"}
      </p>
      {layer.retracted && <p className="map-info">철회된 판본의 판단은 비교에서 제외했습니다.</p>}
      {!layer.retracted &&
        layer.judgments?.map((j) => (
          <section key={JSON.stringify([j.activityId, j.evidenceId])}>
            <strong>
              {j.activityId} {catalog.find((a) => a.id === j.activityId)?.title} ·{" "}
              {verdicts[j.verdict]}
            </strong>
            <p>{j.reason}</p>
            {j.question && <p>후속 상담 질문 · {j.question}</p>}
            <EvidenceButtons ids={[j.evidenceId]} revision={layer.dataRevision} open={open} />
          </section>
        ))}
      {layer.nodes.map((node) => (
        <section key={node.id}>
          <strong>{node.label}</strong>
          <span className="map-node-kind">{mapNodeTypes[node.type]}</span>
          <Badge status={node.reviewStatus} />
          <p>{node.note || "해석 미입력"}</p>
          <EvidenceButtons ids={node.evidenceIds} revision={layer.dataRevision} open={open} />
        </section>
      ))}
      {layer.edges.length > 0 && <h5>연결 이유</h5>}
      {layer.edges.map((edge) => (
        <section key={edge.id}>
          <strong>
            {layer.nodes.find((node) => node.id === edge.source)?.label} →{" "}
            {layer.nodes.find((node) => node.id === edge.target)?.label}
          </strong>
          <p>
            {mapRelations[edge.relation]} · {edge.rationale || "연결 이유 미입력"}
          </p>
          <Badge status={edge.reviewStatus} />
          <EvidenceButtons ids={edge.evidenceIds} revision={layer.dataRevision} open={open} />
        </section>
      ))}
      {!layer.nodes.length && !layer.judgments?.length && <Empty>작성된 항목이 없습니다.</Empty>}
    </article>
  );
}

function EvidencePerspectiveComparison({
  layers,
  open,
}: {
  layers: MapLayer[];
  open: Props["onEvidence"];
}) {
  const rows = evidencePerspectives(layers);
  const message =
    layers.length < 2
      ? "비교할 지도 두 개를 선택하세요."
      : layers[0].dataRevision !== layers[1].dataRevision
        ? "서로 다른 자료 판본이므로 같은 근거로 묶어 비교할 수 없습니다."
        : "두 지도에 함께 연결된 근거가 없습니다.";
  return (
    <section className="map-perspectives" aria-label="같은 근거의 교사 관점 비교">
      <h5>같은 근거의 교사 관점 비교</h5>
      <p className="map-muted">
        같은 판본의 근거에 연결된 항목 해석을 지도별로 보여줍니다. 자동 합의·정답 판정이 아니며,
        관계 이유는 아래 지도별 목록에서 확인하세요.
      </p>
      {!rows.length ? (
        <Empty>{message}</Empty>
      ) : (
        rows.map((row) => (
          <article key={JSON.stringify([row.revision, row.evidenceId])}>
            <h5>
              근거 {row.evidenceId} · 자료 v{row.revision}
            </h5>
            <EvidenceButtons ids={[row.evidenceId]} revision={row.revision} open={open} />
            <div className="map-compare-grid">
              {row.perspectives.map((perspective) => (
                <section key={perspective.layerId} className="map-perspective-column">
                  <h5>
                    {perspective.authorName} · {perspective.title}
                  </h5>
                  {perspective.nodes.map((node) => (
                    <section
                      key={node.id}
                      className={node.reviewStatus === "excluded" ? "map-excluded" : ""}
                    >
                      <strong>{node.label || "이름 미입력"}</strong>
                      <span className="map-node-kind">{mapNodeTypes[node.type]}</span>
                      <Badge status={node.reviewStatus} />
                      <p className="map-wiki-body">{node.note || "해석 미입력"}</p>
                    </section>
                  ))}
                </section>
              ))}
            </div>
          </article>
        ))
      )}
    </section>
  );
}
