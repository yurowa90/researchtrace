"use client";

import * as React from "react";
import {
  ArrowRight,
  BrainCircuit,
  Check,
  ClipboardCheck,
  FilePlus2,
  FileText,
  LoaderCircle,
  Plus,
  Sparkles,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { Fingerprint, Student, StudentActivity, Subject } from "@/lib/portal-types";
import { formatDate, statusClass, statusLabel } from "@/lib/portal-types";
import { SectionHeading, EmptyState } from "@/app/portal/shared";

export function ActivitiesView({
  activities,
  students,
  subjects,
  fingerprints,
  files,
  onAdd,
  onAnalyze,
  busy,
}: {
  activities: StudentActivity[];
  students: Student[];
  subjects: Subject[];
  fingerprints: Fingerprint[];
  files: Array<{ id: number; activityId: number; originalName: string; sizeBytes: number }>;
  onAdd: () => void;
  onAnalyze: (activityId: number) => void;
  busy: boolean;
}) {
  const [subjectFilter, setSubjectFilter] = React.useState("all");
  const filtered =
    subjectFilter === "all"
      ? activities
      : activities.filter((item) => item.subjectId === Number(subjectFilter));
  return (
    <>
      <SectionHeading
        eyebrow="Research outputs"
        title="활동 원문과 분석 기록"
        description="보고서·논술·토론·실험 기록을 원문 그대로 보존하고 분석 지문과 나란히 관리합니다."
        action={
          <div className="flex gap-2">
            <Select
              value={subjectFilter}
              onValueChange={(value) => setSubjectFilter(value ?? "all")}
            >
              <SelectTrigger className="h-10 min-w-36 bg-white">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">전체 교과</SelectItem>
                {subjects.map((subject) => (
                  <SelectItem value={String(subject.id)} key={subject.id}>
                    {subject.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button onClick={onAdd} className="bg-[#173a73] hover:bg-[#102f61]">
              <FilePlus2 className="size-4" />
              활동 등록
            </Button>
          </div>
        }
      />
      {filtered.length === 0 ? (
        <EmptyState
          icon={FileText}
          title="등록된 활동이 없습니다."
          description="활동 원문을 붙여 넣으면 자동 분석 초안을 만들고 교사 검토 대기열에 올립니다."
          action={
            <Button onClick={onAdd}>
              <Plus className="size-4" />첫 활동 등록
            </Button>
          }
        />
      ) : (
        <div className="space-y-3">
          {filtered.map((activity) => {
            const student = students.find((item) => item.id === activity.studentId);
            const subject = subjects.find((item) => item.id === activity.subjectId);
            const fingerprint = fingerprints.find((item) => item.activityId === activity.id);
            const attachments = files.filter((item) => item.activityId === activity.id);
            return (
              <Card
                key={activity.id}
                className="border-[#dfe6ef] shadow-[0_4px_20px_rgba(29,55,90,0.04)]"
              >
                <CardContent className="p-5">
                  <div className="grid gap-5 lg:grid-cols-[1fr_0.9fr]">
                    <div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-[#718095]">
                        <span className="font-semibold text-[#173a73]">{student?.name}</span>
                        <span>·</span>
                        <span className="inline-flex items-center gap-1.5">
                          <i
                            className="size-2 rounded-full"
                            style={{ background: subject?.color }}
                          />
                          {subject?.name}
                        </span>
                        <span>·</span>
                        <span>{activity.activityType}</span>
                        <span>·</span>
                        <span>{formatDate(activity.activityDate)}</span>
                      </div>
                      <h2 className="mt-2 text-lg font-bold tracking-[-0.02em]">
                        {activity.title}
                      </h2>
                      <p className="mt-3 line-clamp-4 text-sm leading-6 text-[#5f7085]">
                        {activity.rawText}
                      </p>
                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        <Badge variant="outline" className={statusClass(activity.status)}>
                          {statusLabel[activity.status]}
                        </Badge>
                        {attachments.map((file) => (
                          <Badge
                            key={file.id}
                            variant="secondary"
                            className="bg-[#f0f3f7] text-[#617187]"
                          >
                            <FileText className="mr-1 size-3" />
                            {file.originalName}
                          </Badge>
                        ))}
                        {activity.sourceNote && (
                          <span className="text-xs text-[#8a96a6]">
                            출처 메모: {activity.sourceNote}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="rounded-2xl border border-[#e4e9f0] bg-[#f8fafc] p-4">
                      <div className="flex items-center justify-between">
                        <p className="flex items-center gap-2 text-sm font-bold">
                          <BrainCircuit className="size-4 text-[#2457d6]" />
                          분석 지문
                        </p>
                        {!fingerprint && (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busy}
                            onClick={() => onAnalyze(activity.id)}
                          >
                            {busy ? (
                              <LoaderCircle className="size-4 animate-spin" />
                            ) : (
                              <Sparkles className="size-4" />
                            )}
                            분석
                          </Button>
                        )}
                      </div>
                      {fingerprint ? (
                        <>
                          <p className="mt-3 line-clamp-3 text-sm leading-6 text-[#627287]">
                            {fingerprint.summary}
                          </p>
                          <div className="mt-3 flex flex-wrap gap-1.5">
                            {fingerprint.keywords.slice(0, 6).map((keyword) => (
                              <Badge
                                key={keyword}
                                className="bg-white text-[#345878] hover:bg-white"
                              >
                                {keyword}
                              </Badge>
                            ))}
                          </div>
                        </>
                      ) : (
                        <p className="mt-4 text-sm leading-6 text-[#8794a5]">
                          원문은 저장되었지만 분석 초안이 아직 없습니다.
                        </p>
                      )}
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </>
  );
}

export function ReviewsView({
  fingerprints,
  activities,
  students,
  onReview,
}: {
  fingerprints: Fingerprint[];
  activities: StudentActivity[];
  students: Student[];
  onReview: (id: number) => void;
}) {
  const pending = fingerprints.filter((item) => item.status === "draft");
  const resolved = fingerprints.filter((item) => item.status !== "draft");
  return (
    <>
      <SectionHeading
        eyebrow="Teacher review"
        title="자동 분석 검토·승인"
        description="핵심어와 역량은 사실이 아니라 텍스트 기반 추론입니다. 원문을 대조한 뒤 수정하거나 승인합니다."
      />
      <div className="grid gap-5 xl:grid-cols-[1.2fr_0.8fr]">
        <Card className="border-[#dfe6ef]">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <ClipboardCheck className="size-5 text-[#2457d6]" />
              검토 대기{" "}
              <Badge className="bg-[#eaf0fb] text-[#2457d6] hover:bg-[#eaf0fb]">
                {pending.length}
              </Badge>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {pending.length === 0 ? (
              <EmptyState
                icon={Check}
                title="검토할 분석이 없습니다."
                description="새 활동을 분석하면 이곳에 초안이 나타납니다."
              />
            ) : (
              pending.map((fingerprint) => {
                const activity = activities.find((item) => item.id === fingerprint.activityId);
                const student = students.find((item) => item.id === fingerprint.studentId);
                return (
                  <button
                    type="button"
                    key={fingerprint.id}
                    onClick={() => onReview(fingerprint.id)}
                    className="w-full rounded-2xl border border-[#e2e7ee] p-4 text-left transition hover:border-[#9db5df] hover:bg-[#f8faff]"
                  >
                    <div className="flex items-start justify-between gap-4">
                      <div>
                        <p className="text-xs font-semibold text-[#2457d6]">
                          {student?.name} · {activity?.activityType}
                        </p>
                        <h2 className="mt-1 font-bold">{activity?.title}</h2>
                      </div>
                      <ArrowRight className="mt-1 size-4 shrink-0 text-[#8b98a8]" />
                    </div>
                    <p className="mt-3 line-clamp-2 text-sm leading-6 text-[#65758a]">
                      {fingerprint.summary}
                    </p>
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {fingerprint.keywords.slice(0, 5).map((keyword) => (
                        <Badge key={keyword} variant="secondary">
                          {keyword}
                        </Badge>
                      ))}
                    </div>
                  </button>
                );
              })
            )}
          </CardContent>
        </Card>
        <Card className="border-[#dfe6ef]">
          <CardHeader>
            <CardTitle className="text-lg">처리 기록</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {resolved.length === 0 ? (
              <p className="py-16 text-center text-sm text-[#8794a5]">
                승인 또는 보완 처리된 기록이 없습니다.
              </p>
            ) : (
              resolved.slice(0, 10).map((fingerprint) => {
                const activity = activities.find((item) => item.id === fingerprint.activityId);
                return (
                  <div
                    key={fingerprint.id}
                    className="flex items-center gap-3 border-b border-[#edf0f4] py-3 last:border-0"
                  >
                    <span
                      className={`grid size-8 place-items-center rounded-full ${fingerprint.status === "approved" ? "bg-emerald-50 text-emerald-600" : "bg-amber-50 text-amber-600"}`}
                    >
                      {fingerprint.status === "approved" ? (
                        <Check className="size-4" />
                      ) : (
                        <ArrowRight className="size-4" />
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold">{activity?.title}</p>
                      <p className="text-xs text-[#8794a5]">
                        {fingerprint.status === "approved" ? "승인됨" : "보완 필요"}
                      </p>
                    </div>
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
