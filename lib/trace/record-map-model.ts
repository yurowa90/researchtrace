import type { ReviewView } from "./review-model";

export const mapNodeTypes = {
  activity: "활동",
  interest: "관심사",
  competency: "역량",
  concept: "개념",
  learning: "배움",
  question: "탐구 질문",
  output: "산출물",
} as const;
export const mapRelations = {
  related: "관련됨",
  follows: "이어짐",
  deepens: "질문 심화",
  applies: "개념 적용",
  supports: "근거로 뒷받침",
  produces: "산출물 생성",
} as const;
export const mapReviewStates = {
  unreviewed: "미검토",
  confirmed: "확인",
  edited: "수정 후 확인",
  excluded: "제외",
} as const;
export const mapStages = {
  start: "시작",
  explore: "탐색",
  turn: "전환",
  verify: "검증",
  expand: "확장",
  next: "다음 질문",
} as const;
export type MapNodeType = keyof typeof mapNodeTypes;
export type MapReviewState = keyof typeof mapReviewStates;
export type MapStage = keyof typeof mapStages;
export type MapNode = {
  id: string;
  type: MapNodeType;
  label: string;
  note: string;
  grade: number | null;
  semester: number | null;
  stage: MapStage | null;
  evidenceIds: string[];
  reviewStatus: MapReviewState;
};
export type MapEdge = {
  id: string;
  source: string;
  target: string;
  relation: keyof typeof mapRelations;
  rationale: string;
  evidenceIds: string[];
  reviewStatus: MapReviewState;
};
export type InquiryJudgment = {
  evidenceId: string;
  activityId: string;
  verdict: "fit" | "reject" | "hold" | "missed";
  reason: string;
  question: string;
};
export type MapLayerInput = {
  id?: string;
  title: string;
  dataRevision: number;
  status: "draft" | "shared";
  nodes: MapNode[];
  edges: MapEdge[];
  judgments?: InquiryJudgment[];
};
export type MapLayer = MapLayerInput & {
  id: string;
  authorId: string;
  authorName: string;
  createdAt: string;
  updatedAt: string;
  retracted?: boolean;
};
export type MapComment = {
  id: string;
  layerId: string;
  nodeId: string | null;
  authorId: string;
  authorName: string;
  body: string;
  createdAt: string;
};
export type MapBoard = { layers: MapLayer[]; comments: MapComment[] };
export type MapView = {
  student: ReviewView["student"];
  viewer: ReviewView["viewer"];
  dataRevision: number;
  revision: number;
  maintenance: boolean;
  readOnly: boolean;
  layers: MapLayer[];
  comments: MapComment[];
};
