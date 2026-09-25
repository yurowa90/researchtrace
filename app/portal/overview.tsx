"use client";

import {
  BarChart3,
  BrainCircuit,
  ChevronRight,
  ClipboardCheck,
  FileText,
  ShieldCheck,
  Sparkles,
  Users,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { Fingerprint, Student, StudentActivity, Subject } from "@/lib/portal-types";
import { formatDate, statusClass, statusLabel } from "@/lib/portal-types";
import { SectionHeading, EmptyState } from "@/app/portal/shared";

export function Overview({
  students,
  subjects,
  activities,
  fingerprints,
  onSelectStudent,
  onReview,
  teacher,
}: {
  students: Student[];
  subjects: Subject[];
  activities: StudentActivity[];
  fingerprints: Fingerprint[];
  onSelectStudent: (id: number) => void;
  onReview: (id: number) => void;
  teacher: boolean;
}) {
  const approved = fingerprints.filter((item) => item.status === "approved");
  const pending = fingerprints.filter((item) => item.status === "draft");
  const keywordCounts = new Map<string, number>();
  for (const fingerprint of fingerprints) {
    for (const keyword of fingerprint.keywords) {
      keywordCounts.set(keyword, (keywordCounts.get(keyword) ?? 0) + 1);
    }
  }
  const topKeywords = [...keywordCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12);
  const latest = [...activities].slice(0, 6);

  const stats = [
    {
      label: teacher ? "등록 학생" : "내 활동",
      value: teacher ? students.length : activities.length,
      detail: teacher ? "활성 프로필" : "누적 기록",
      icon: Users,
      color: "#2457d6",
    },
    {
      label: "활동 원문",
      value: activities.length,
      detail: `${subjects.length}개 교과 연결`,
      icon: FileText,
      color: "#0d8b72",
    },
    {
      label: "승인 지문",
      value: approved.length,
      detail: "교사 검토 완료",
      icon: ShieldCheck,
      color: "#7a4cc5",
    },
    {
      label: "검토 대기",
      value: pending.length,
      detail: teacher ? "승인 필요" : "교사 확인 중",
      icon: ClipboardCheck,
      color: "#d56e24",
    },
  ];

  return (
    <>
      <SectionHeading
        eyebrow="Research overview"
        title={teacher ? "학급의 탐구 흐름을 한눈에 봅니다." : "내 활동이 만든 연구 지문입니다."}
        description="원문은 그대로 보존하고, 자동 분석 초안은 교사의 검토를 거쳐 프로필에 반영합니다."
      />
      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="주요 현황">
        {stats.map((stat) => (
          <Card
            key={stat.label}
            className="overflow-hidden border-[#dfe6ef] bg-white shadow-[0_6px_26px_rgba(29,55,90,0.05)]"
          >
            <CardContent className="relative p-5">
              <span className="absolute inset-x-0 top-0 h-1" style={{ background: stat.color }} />
              <div className="flex items-start justify-between">
                <div>
                  <p className="text-sm font-medium text-[#6c7b8f]">{stat.label}</p>
                  <p className="mt-2 text-3xl font-bold tracking-[-0.04em]">{stat.value}</p>
                  <p className="mt-1 text-xs text-[#8794a5]">{stat.detail}</p>
                </div>
                <span
                  className="grid size-10 place-items-center rounded-xl"
                  style={{ background: `${stat.color}14`, color: stat.color }}
                >
                  <stat.icon className="size-5" />
                </span>
              </div>
            </CardContent>
          </Card>
        ))}
      </section>

      <section className="mt-5 grid gap-5 xl:grid-cols-[1.45fr_0.8fr]">
        <Card className="border-[#dfe6ef] shadow-[0_6px_26px_rgba(29,55,90,0.05)]">
          <CardHeader className="flex-row items-center justify-between pb-3">
            <div>
              <CardTitle className="text-lg tracking-[-0.02em]">최근 활동 흐름</CardTitle>
              <p className="mt-1 text-sm text-[#77869a]">
                교과 활동과 분석 상태를 시간순으로 확인합니다.
              </p>
            </div>
            <BarChart3 className="size-5 text-[#2457d6]" />
          </CardHeader>
          <CardContent>
            {latest.length === 0 ? (
              <EmptyState
                icon={FileText}
                title="아직 기록된 활동이 없습니다."
                description="첫 활동 원문을 등록하면 교과별 탐구 흐름이 이곳에 나타납니다."
              />
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow className="border-[#e7ebf1]">
                      <TableHead>학생</TableHead>
                      <TableHead>교과·유형</TableHead>
                      <TableHead>활동</TableHead>
                      <TableHead className="text-right">상태</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {latest.map((activity) => {
                      const student = students.find((item) => item.id === activity.studentId);
                      const subject = subjects.find((item) => item.id === activity.subjectId);
                      return (
                        <TableRow key={activity.id} className="border-[#edf0f4]">
                          <TableCell>
                            <button
                              type="button"
                              onClick={() => student && onSelectStudent(student.id)}
                              className="font-semibold text-[#173a73] hover:underline"
                            >
                              {student?.name ?? "학생"}
                            </button>
                          </TableCell>
                          <TableCell>
                            <div className="flex items-center gap-2">
                              <span
                                className="size-2 rounded-full"
                                style={{ background: subject?.color ?? "#718095" }}
                              />
                              <span className="text-sm">{subject?.name ?? "교과"}</span>
                            </div>
                            <p className="mt-0.5 text-xs text-[#8592a4]">{activity.activityType}</p>
                          </TableCell>
                          <TableCell>
                            <p className="max-w-[360px] truncate font-medium">{activity.title}</p>
                            <p className="mt-0.5 text-xs text-[#8794a5]">
                              {formatDate(activity.activityDate)}
                            </p>
                          </TableCell>
                          <TableCell className="text-right">
                            <Badge variant="outline" className={statusClass(activity.status)}>
                              {statusLabel[activity.status]}
                            </Badge>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="border-[#dfe6ef] bg-[#102b55] text-white shadow-[0_14px_38px_rgba(16,43,85,0.18)]">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <BrainCircuit className="size-5 text-[#77e0c2]" />
              학급 개념 지문
            </CardTitle>
            <p className="text-sm leading-6 text-blue-100/70">
              활동 원문에서 반복적으로 나타난 개념입니다.
            </p>
          </CardHeader>
          <CardContent>
            {topKeywords.length ? (
              <div className="flex min-h-48 flex-wrap content-start gap-2">
                {topKeywords.map(([keyword, count], index) => (
                  <span
                    key={keyword}
                    className="rounded-full border border-white/10 bg-white/8 px-3 py-2 font-medium text-blue-50"
                    style={{
                      fontSize: `${Math.max(13, 18 - index * 0.35)}px`,
                      opacity: Math.max(0.68, 1 - index * 0.025),
                    }}
                  >
                    {keyword} <small className="ml-1 text-[#77e0c2]">{count}</small>
                  </span>
                ))}
              </div>
            ) : (
              <p className="py-16 text-center text-sm text-blue-100/60">
                활동 분석 후 핵심 개념이 표시됩니다.
              </p>
            )}
          </CardContent>
        </Card>
      </section>

      {teacher && pending.length > 0 && (
        <section className="mt-5">
          <Card className="border-[#dfe6ef] shadow-[0_6px_26px_rgba(29,55,90,0.05)]">
            <CardHeader className="flex-row items-center justify-between">
              <div>
                <CardTitle className="text-lg">교사 검토 대기</CardTitle>
                <p className="mt-1 text-sm text-[#77869a]">
                  자동 분석은 승인 전까지 학생의 공식 프로필에 포함되지 않습니다.
                </p>
              </div>
              <Badge className="bg-[#fff1df] text-[#a95315] hover:bg-[#fff1df]">
                {pending.length}건
              </Badge>
            </CardHeader>
            <CardContent className="grid gap-3 lg:grid-cols-2">
              {pending.slice(0, 4).map((fingerprint) => {
                const activity = activities.find((item) => item.id === fingerprint.activityId);
                const student = students.find((item) => item.id === fingerprint.studentId);
                return (
                  <button
                    type="button"
                    key={fingerprint.id}
                    onClick={() => onReview(fingerprint.id)}
                    className="group flex items-center gap-4 rounded-xl border border-[#e3e8ef] p-4 text-left transition hover:border-[#9fb8e3] hover:bg-[#f8faff]"
                  >
                    <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[#eaf0fb] text-[#2457d6]">
                      <Sparkles className="size-5" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-xs text-[#77869a]">
                        {student?.name} · {activity?.activityType}
                      </span>
                      <span className="mt-1 block truncate font-semibold">{activity?.title}</span>
                    </span>
                    <ChevronRight className="size-4 text-[#9aa6b6] group-hover:text-[#2457d6]" />
                  </button>
                );
              })}
            </CardContent>
          </Card>
        </section>
      )}
    </>
  );
}
