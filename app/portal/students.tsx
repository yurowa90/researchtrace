"use client";

import { ChevronRight, CircleDot, Network, Plus, Printer, UserPlus, Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type {
  Fingerprint,
  InquiryThread,
  Student,
  StudentActivity,
  Subject,
} from "@/lib/portal-types";
import { formatDate, statusClass, statusLabel } from "@/lib/portal-types";
import { SectionHeading, EmptyState } from "@/app/portal/shared";

export function StudentsView({
  students,
  subjects,
  activities,
  fingerprints,
  onSelect,
  onAdd,
  teacher,
}: {
  students: Student[];
  subjects: Subject[];
  activities: StudentActivity[];
  fingerprints: Fingerprint[];
  onSelect: (id: number) => void;
  onAdd: () => void;
  teacher: boolean;
}) {
  return (
    <>
      <SectionHeading
        eyebrow="People"
        title={teacher ? "학생별 연구 프로필" : "내 연구 프로필"}
        description="활동 수가 아니라 질문·방법·근거·교과 연결이 어떻게 축적되는지 확인합니다."
        action={
          teacher ? (
            <Button onClick={onAdd} className="bg-[#173a73] hover:bg-[#102f61]">
              <UserPlus className="size-4" />
              학생 추가
            </Button>
          ) : undefined
        }
      />
      {students.length === 0 ? (
        <EmptyState
          icon={Users}
          title="검색 조건에 맞는 학생이 없습니다."
          description="검색어를 지우거나 학생 프로필을 추가하세요."
          action={
            teacher ? (
              <Button onClick={onAdd}>
                <Plus className="size-4" />
                학생 추가
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
          {students.map((student) => {
            const studentActivities = activities.filter((item) => item.studentId === student.id);
            const studentPrints = fingerprints.filter((item) => item.studentId === student.id);
            const approved = studentPrints.filter((item) => item.status === "approved");
            const keywords = [...new Set(studentPrints.flatMap((item) => item.keywords))].slice(
              0,
              5,
            );
            const usedSubjects = subjects.filter((subject) =>
              studentActivities.some((item) => item.subjectId === subject.id),
            );
            const progress = Math.min(100, studentActivities.length * 12 + approved.length * 18);
            return (
              <Card
                key={student.id}
                className="group border-[#dfe6ef] bg-white shadow-[0_6px_24px_rgba(29,55,90,0.045)] transition hover:-translate-y-0.5 hover:border-[#a9bde0] hover:shadow-[0_14px_34px_rgba(29,55,90,0.09)]"
              >
                <CardContent className="p-5">
                  <button
                    type="button"
                    className="w-full text-left"
                    onClick={() => onSelect(student.id)}
                  >
                    <div className="flex items-start gap-4">
                      <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-[#e8eef9] text-lg font-bold text-[#1f4b91]">
                        {student.name.replace("예시 학생 ", "")}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2">
                          <span className="font-bold">{student.name}</span>
                          {student.isExample && (
                            <Badge variant="outline" className="text-[10px]">
                              예시
                            </Badge>
                          )}
                        </span>
                        <span className="mt-1 block text-xs text-[#8290a1]">
                          {student.studentNumber} · {student.userId ? "계정 연결" : "계정 미연결"}
                        </span>
                      </span>
                      <ChevronRight className="size-5 text-[#a2adba] transition group-hover:translate-x-0.5 group-hover:text-[#2457d6]" />
                    </div>
                    <div className="mt-5 grid grid-cols-3 divide-x divide-[#e8ecf2] rounded-xl bg-[#f7f9fc] px-2 py-3 text-center">
                      <span>
                        <strong className="block text-lg">{studentActivities.length}</strong>
                        <small className="text-[#7e8c9e]">활동</small>
                      </span>
                      <span>
                        <strong className="block text-lg">{approved.length}</strong>
                        <small className="text-[#7e8c9e]">승인 지문</small>
                      </span>
                      <span>
                        <strong className="block text-lg">{usedSubjects.length}</strong>
                        <small className="text-[#7e8c9e]">교과 연결</small>
                      </span>
                    </div>
                    <div className="mt-4">
                      <div className="mb-2 flex justify-between text-xs">
                        <span className="text-[#77869a]">프로필 축적도</span>
                        <span className="font-semibold text-[#2457d6]">{progress}%</span>
                      </div>
                      <Progress
                        value={progress}
                        className="h-1.5 bg-[#e9eef5] [&>div]:bg-[#2457d6]"
                      />
                    </div>
                    <div className="mt-4 flex min-h-7 flex-wrap gap-1.5">
                      {keywords.length ? (
                        keywords.map((keyword) => (
                          <Badge
                            key={keyword}
                            variant="secondary"
                            className="bg-[#edf2fa] text-[#45617f]"
                          >
                            {keyword}
                          </Badge>
                        ))
                      ) : (
                        <span className="text-xs text-[#95a0af]">분석된 핵심어가 없습니다.</span>
                      )}
                    </div>
                  </button>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </>
  );
}

export function StudentProfileSheet({
  open,
  student,
  activities,
  subjects,
  fingerprints,
  threads,
  onOpenChange,
}: {
  open: boolean;
  student: Student | null;
  activities: StudentActivity[];
  subjects: Subject[];
  fingerprints: Fingerprint[];
  threads: InquiryThread[];
  onOpenChange: (open: boolean) => void;
}) {
  if (!student) return null;
  const studentActivities = activities.filter((item) => item.studentId === student.id);
  const studentPrints = fingerprints.filter((item) => item.studentId === student.id);
  const studentThreads = threads.filter((item) => item.studentId === student.id);
  const keywords = [
    ...new Set(
      studentPrints.filter((item) => item.status === "approved").flatMap((item) => item.keywords),
    ),
  ];
  const competencies = [
    ...new Set(
      studentPrints
        .filter((item) => item.status === "approved")
        .flatMap((item) => item.competencies),
    ),
  ];
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full overflow-y-auto border-l-[#dfe6ef] p-0 sm:max-w-2xl">
        <div className="bg-[#102b55] p-6 text-white sm:p-8">
          <SheetHeader>
            <div className="flex items-start gap-4">
              <span className="grid size-14 place-items-center rounded-2xl bg-[#77e0c2] text-xl font-bold text-[#0c3f39]">
                {student.name.replace("예시 학생 ", "")}
              </span>
              <div>
                <SheetTitle className="text-2xl text-white">{student.name}</SheetTitle>
                <SheetDescription className="mt-1 text-blue-100/70">
                  {student.studentNumber} · {studentActivities.length}개 활동 ·{" "}
                  {studentPrints.filter((item) => item.status === "approved").length}개 승인 지문
                </SheetDescription>
              </div>
            </div>
          </SheetHeader>
          <div className="mt-6 flex flex-wrap gap-2">
            {keywords.length ? (
              keywords.slice(0, 10).map((keyword) => (
                <span
                  key={keyword}
                  className="rounded-full border border-white/12 bg-white/8 px-3 py-1.5 text-sm text-blue-50"
                >
                  {keyword}
                </span>
              ))
            ) : (
              <p className="text-sm text-blue-100/60">승인된 핵심어가 없습니다.</p>
            )}
          </div>
        </div>
        <div className="p-5 sm:p-7">
          <div className="no-print mb-5 flex justify-end">
            <Button variant="outline" size="sm" onClick={() => window.print()}>
              <Printer className="size-4" />
              프로필 PDF 저장
            </Button>
          </div>
          <Tabs defaultValue="profile">
            <TabsList className="grid h-auto w-full grid-cols-3 bg-[#edf1f6] p-1">
              <TabsTrigger value="profile">연구 지문</TabsTrigger>
              <TabsTrigger value="activities">활동 원문</TabsTrigger>
              <TabsTrigger value="threads">탐구 흐름</TabsTrigger>
            </TabsList>
            <TabsContent value="profile" className="mt-5 space-y-5">
              <div className="grid gap-3 sm:grid-cols-2">
                <Card className="border-[#e2e7ee]">
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm text-[#6b7b8f]">드러난 탐구 역량</CardTitle>
                  </CardHeader>
                  <CardContent className="flex flex-wrap gap-2">
                    {competencies.length ? (
                      competencies.map((item) => (
                        <Badge
                          key={item}
                          className="bg-[#e8f6f2] text-[#14705e] hover:bg-[#e8f6f2]"
                        >
                          {item}
                        </Badge>
                      ))
                    ) : (
                      <span className="text-sm text-[#8a96a6]">승인 자료 없음</span>
                    )}
                  </CardContent>
                </Card>
                <Card className="border-[#e2e7ee]">
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm text-[#6b7b8f]">교과 연결</CardTitle>
                  </CardHeader>
                  <CardContent className="flex flex-wrap gap-2">
                    {[
                      ...new Set(
                        studentActivities
                          .map(
                            (activity) =>
                              subjects.find((subject) => subject.id === activity.subjectId)?.name,
                          )
                          .filter(Boolean),
                      ),
                    ].map((name) => (
                      <Badge key={name} variant="outline">
                        {name}
                      </Badge>
                    ))}
                  </CardContent>
                </Card>
              </div>
              {studentPrints.map((fingerprint) => {
                const activity = studentActivities.find(
                  (item) => item.id === fingerprint.activityId,
                );
                return (
                  <Card key={fingerprint.id} className="border-[#e2e7ee]">
                    <CardContent className="p-5">
                      <div className="flex items-center justify-between gap-3">
                        <p className="text-sm font-bold">{activity?.title}</p>
                        <Badge variant="outline" className={statusClass(fingerprint.status)}>
                          {statusLabel[fingerprint.status]}
                        </Badge>
                      </div>
                      <p className="mt-3 text-sm leading-6 text-[#627287]">{fingerprint.summary}</p>
                      <div className="mt-3 flex flex-wrap gap-1.5">
                        {fingerprint.keywords.map((item) => (
                          <Badge key={item} variant="secondary">
                            {item}
                          </Badge>
                        ))}
                      </div>
                      {fingerprint.status === "approved" && fingerprint.questions.length > 0 && (
                        <div className="mt-4 rounded-xl bg-[#f5f8fc] p-4">
                          <p className="text-xs font-bold uppercase tracking-wide text-[#2457d6]">
                            후속 질문
                          </p>
                          <ul className="mt-2 space-y-2 text-sm leading-5">
                            {fingerprint.questions.map((question) => (
                              <li key={question} className="flex gap-2">
                                <CircleDot className="mt-0.5 size-4 shrink-0 text-[#0d8b72]" />
                                {question}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </CardContent>
                  </Card>
                );
              })}
            </TabsContent>
            <TabsContent value="activities" className="mt-5 space-y-4">
              {studentActivities.map((activity) => (
                <article key={activity.id} className="rounded-2xl border border-[#e2e7ee] p-5">
                  <p className="text-xs text-[#78879a]">
                    {formatDate(activity.activityDate)} ·{" "}
                    {subjects.find((item) => item.id === activity.subjectId)?.name} ·{" "}
                    {activity.activityType}
                  </p>
                  <h3 className="mt-1.5 font-bold">{activity.title}</h3>
                  <p className="mt-3 whitespace-pre-wrap text-sm leading-7 text-[#5d6e83]">
                    {activity.rawText}
                  </p>
                  {activity.sourceNote && (
                    <p className="mt-3 border-t border-[#edf0f4] pt-3 text-xs text-[#8794a5]">
                      출처 메모: {activity.sourceNote}
                    </p>
                  )}
                </article>
              ))}
            </TabsContent>
            <TabsContent value="threads" className="mt-5 space-y-4">
              {studentThreads.length ? (
                studentThreads.map((thread) => (
                  <Card key={thread.id} className="border-[#e2e7ee]">
                    <CardContent className="p-5">
                      <Badge variant="outline">탐구 흐름</Badge>
                      <h3 className="mt-3 font-bold">{thread.title}</h3>
                      <p className="mt-2 text-sm leading-6 text-[#627287]">
                        {thread.focusQuestion}
                      </p>
                    </CardContent>
                  </Card>
                ))
              ) : (
                <EmptyState
                  icon={Network}
                  title="연결된 탐구 흐름이 없습니다."
                  description="여러 활동이 하나의 질문으로 이어질 때 탐구 흐름에 표시됩니다."
                />
              )}
            </TabsContent>
          </Tabs>
        </div>
      </SheetContent>
    </Sheet>
  );
}
