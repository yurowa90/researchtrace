// Public synthetic only. Independent fixture for five-context draft validation.
import { localJointContinuationFixture } from "./local-joint-continuation-corpus.mjs";
import {
  adaptLocalKordoc,
  materializeLocalAnalysisInput,
} from "../../../lib/trace/record-extract/local-candidate.ts";
import {
  analyzeLocalNarratives,
  fingerprintLocalNarrativeInput,
} from "../../../lib/trace/record-extract/local-narrative.ts";
import { analyzeLocalJointNarratives } from "../../../lib/trace/record-extract/local-joint-narratives.ts";
export const emptyFiveContexts = () => ({
  grade: null,
  attendance: null,
  narrative: null,
  narrativeJoint: null,
  narrativeLinks: null,
});
export async function localFiveContextFixture({
  marker = "해당 사항 없음",
  root = "joint",
  mutate,
} = {}) {
  const f = localJointContinuationFixture({ page: "next-page", root });
  const markerId = "p2-b" + f.data.blocks.length;
  f.data.blocks.push({
    type: "table",
    pageNumber: 2,
    table: {
      rows: 2,
      cols: 1,
      cells: [
        [{ text: "과목/세부능력및특기사항", rowSpan: 1, colSpan: 1 }],
        [{ text: marker, rowSpan: 1, colSpan: 1 }],
      ],
    },
  });
  f.context.blockKinds[markerId] = "subject";
  if (mutate) mutate(f, markerId);
  const scope = { viewerId: "synthetic-local-viewer", studentId: "synthetic-local-student" };
  const candidate = await adaptLocalKordoc(
      new TextEncoder().encode(JSON.stringify(f.data)).buffer,
      scope,
    ),
    input = await materializeLocalAnalysisInput(candidate, scope);
  const narrativeContext = {
    ...f.context,
    parentDataDigest: await fingerprintLocalNarrativeInput(input),
  };
  const narrative = JSON.stringify(narrativeContext),
    base = await analyzeLocalNarratives(input, narrative);
  const jointContext = {
    parentDataDigest: base.parentDataDigest,
    narrativeContextDigest: base.contextDigest,
    excludedCatalogueTables: f.excludedCatalogueTables,
  };
  const joint = await analyzeLocalJointNarratives(input, narrative, JSON.stringify(jointContext));
  const linkContext = {
    parentDataDigest: base.parentDataDigest,
    narrativeContextDigest: base.contextDigest,
    jointDigest: joint.jointDigest,
    links: [
      { from: f.source.input, to: f.fragments[0].input },
      { from: f.fragments[0].input, to: f.fragments[1].input },
    ],
    pageFrameHints: f.frameIds.map((blockId) => ({
      blockId,
      profile: "kordoc-bottom-left-footer-1",
    })),
  };
  return {
    f,
    scope,
    candidate,
    input,
    base,
    joint,
    markerId,
    contexts: {
      grade: JSON.stringify(f.context.courseContext),
      attendance: JSON.stringify({ tableKinds: {} }),
      narrative,
      narrativeJoint: JSON.stringify(jointContext),
      narrativeLinks: JSON.stringify(linkContext),
    },
  };
}
