"use client";

import * as React from "react";
import { Archive, BookOpenText, Link2, Network, Plus, ShieldCheck, UserPlus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { Classroom, InquiryThread, Student, StudentActivity } from "@/lib/portal-types";
import { formatDate } from "@/lib/portal-types";
import { SectionHeading, EmptyState } from "@/app/portal/shared";

export function ThreadsView({
  threads,
  links,
  activities,
  students,
  onAdd,
  onLink,
  busy,
}: {
  threads: InquiryThread[];
  links: Array<{ threadId: number; activityId: number; sequence: number }>;
  activities: StudentActivity[];
  students: Student[];
  onAdd: () => void;
  onLink: (threadId: number, activityId: number) => void;
  busy: boolean;
}) {
  const [selections, setSelections] = React.useState<Record<number, string>>({});
  return (
    <>
      <SectionHeading
        eyebrow="Inquiry pathways"
        title="활동을 탐구 흐름으로 연결합니다."
        description="서로 다른 교과에서 나온 활동을 하나의 중심 질문 아래 배치해 학생의 질문 발전 과정을 봅니다."
        action={
          <Button onClick={onAdd} className="bg-[#173a73] hover:bg-[#102f61]">
            <Link2 className="size-4" />
            탐구 흐름 만들기
          </Button>
        }
      />
      {threads.length === 0 ? (
        <EmptyState
          icon={Network}
          title="연결된 탐구 흐름이 없습니다."
          description="반복되는 관심 개념이나 후속 질문을 중심으로 여러 활동을 연결하세요."
          action={
            <Button onClick={onAdd}>
              <Plus className="size-4" />첫 흐름 만들기
            </Button>
          }
        />
      ) : (
        <div className="grid gap-5 lg:grid-cols-2">
          {threads.map((thread) => {
            const student = students.find((item) => item.id === thread.studentId);
            const threadLinks = links
              .filter((item) => item.threadId === thread.id)
              .sort((a, b) => a.sequence - b.sequence);
            const linkedActivities = threadLinks
              .map((link) => activities.find((activity) => activity.id === link.activityId))
              .filter(Boolean) as StudentActivity[];
            const linkedIds = new Set(linkedActivities.map((activity) => activity.id));
            const available = activities.filter(
              (activity) => activity.studentId === thread.studentId && !linkedIds.has(activity.id),
            );
            return (
              <Card key={thread.id} className="overflow-hidden border-[#dfe6ef]">
                <div className="h-1.5 bg-gradient-to-r from-[#2457d6] via-[#2f88c8] to-[#77e0c2]" />
                <CardHeader>
                  <div className="flex items-center justify-between">
                    <Badge variant="outline" className="text-[#2457d6]">
                      {student?.name}
                    </Badge>
                    <Badge variant="secondary">
                      {thread.status === "active"
                        ? "진행 중"
                        : thread.status === "complete"
                          ? "완료"
                          : "구성 중"}
                    </Badge>
                  </div>
                  <CardTitle className="mt-2 text-xl">{thread.title}</CardTitle>
                  <p className="mt-1 text-sm leading-6 text-[#5f7085]">{thread.focusQuestion}</p>
                </CardHeader>
                <CardContent>
                  {linkedActivities.length ? (
                    <ol className="relative space-y-4 border-l border-[#cfd9e6] pl-5">
                      {linkedActivities.map((activity, index) => (
                        <li key={activity.id} className="relative">
                          <span className="absolute -left-[27px] top-1 grid size-4 place-items-center rounded-full border-2 border-white bg-[#2457d6] text-[9px] text-white">
                            {index + 1}
                          </span>
                          <p className="text-xs text-[#8592a4]">
                            {formatDate(activity.activityDate)} · {activity.activityType}
                          </p>
                          <p className="mt-0.5 font-semibold">{activity.title}</p>
                        </li>
                      ))}
                    </ol>
                  ) : (
                    <p className="rounded-xl bg-[#f7f9fc] p-4 text-sm text-[#7d8b9d]">
                      아직 연결된 활동이 없습니다.
                    </p>
                  )}
                  {available.length > 0 && (
                    <div className="mt-5 flex gap-2 border-t border-[#edf0f4] pt-4">
                      <Select
                        value={selections[thread.id] ?? ""}
                        onValueChange={(value) =>
                          setSelections((current) => ({
                            ...current,
                            [thread.id]: value ?? "",
                          }))
                        }
                      >
                        <SelectTrigger className="min-w-0 flex-1">
                          <SelectValue placeholder="연결할 활동 선택" />
                        </SelectTrigger>
                        <SelectContent>
                          {available.map((activity) => (
                            <SelectItem key={activity.id} value={String(activity.id)}>
                              {activity.title}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <Button
                        variant="outline"
                        disabled={busy || !selections[thread.id]}
                        onClick={() => onLink(thread.id, Number(selections[thread.id]))}
                      >
                        <Link2 className="size-4" />
                        연결
                      </Button>
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </>
  );
}

export function SettingsView({
  classroom,
  students,
  pendingUsers,
  onApprove,
  onArchive,
  onAddClass,
  onAddSubject,
  busy,
}: {
  classroom?: Classroom;
  students: Student[];
  pendingUsers: Array<{ id: number; email: string; displayName: string; createdAt: string }>;
  onApprove: (userId: number, studentId: number) => void;
  onArchive: (studentId: number) => void;
  onAddClass: () => void;
  onAddSubject: () => void;
  busy: boolean;
}) {
  const [mapping, setMapping] = React.useState<Record<number, string>>({});
  return (
    <>
      <SectionHeading
        eyebrow="Administration"
        title="학급과 접근 권한"
        description="학생 계정은 교사가 기존 학생 프로필과 연결한 뒤에만 본인 자료를 열람할 수 있습니다."
        action={
          <div className="flex gap-2">
            <Button variant="outline" onClick={onAddSubject}>
              <BookOpenText className="size-4" />
              교과 추가
            </Button>
            <Button onClick={onAddClass} className="bg-[#173a73] hover:bg-[#102f61]">
              <Plus className="size-4" />
              학급 추가
            </Button>
          </div>
        }
      />
      <div className="grid gap-5 xl:grid-cols-[0.8fr_1.2fr]">
        <div className="space-y-5">
          <Card className="border-[#dfe6ef]">
            <CardHeader>
              <CardTitle className="text-lg">학급 정보</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <Label className="text-[#77869a]">학급명</Label>
                <p className="mt-1 font-semibold">{classroom?.name ?? "학급 없음"}</p>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label className="text-[#77869a]">학년도</Label>
                  <p className="mt-1 font-semibold">{classroom?.schoolYear}</p>
                </div>
                <div>
                  <Label className="text-[#77869a]">학년</Label>
                  <p className="mt-1 font-semibold">{classroom?.grade}학년</p>
                </div>
              </div>
              <div className="rounded-xl bg-[#edf3fc] p-4">
                <p className="text-xs font-semibold text-[#56708f]">학생 연결 코드</p>
                <p className="mt-1 font-mono text-lg font-bold tracking-[0.08em] text-[#173a73]">
                  {classroom?.inviteCode}
                </p>
                <p className="mt-2 text-xs leading-5 text-[#718095]">
                  코드는 학급 식별용입니다. 사이트 접근 권한과 학생 프로필 연결은 별도로 승인합니다.
                </p>
              </div>
            </CardContent>
          </Card>
          <Card className="border-[#dfe6ef]">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-lg">
                <ShieldCheck className="size-5 text-[#0d8b72]" />
                데이터 처리 원칙
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm leading-6 text-[#637389]">
              <p>활동 원문과 시스템 분석을 별도 기록으로 보관합니다.</p>
              <p>분석 초안은 교사 승인 전 공식 프로필에 포함하지 않습니다.</p>
              <p>학생은 연결된 본인 프로필만 열람합니다.</p>
              <p>자료 공개·공유는 기본적으로 비활성화합니다.</p>
            </CardContent>
          </Card>
        </div>
        <div className="space-y-5">
          <Card className="border-[#dfe6ef]">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-lg">
                <UserPlus className="size-5 text-[#2457d6]" />
                승인 대기 계정 <Badge variant="secondary">{pendingUsers.length}</Badge>
              </CardTitle>
            </CardHeader>
            <CardContent>
              {pendingUsers.length === 0 ? (
                <p className="py-12 text-center text-sm text-[#8794a5]">
                  승인 대기 중인 계정이 없습니다.
                </p>
              ) : (
                <div className="space-y-3">
                  {pendingUsers.map((user) => (
                    <div
                      key={user.id}
                      className="grid gap-3 rounded-xl border border-[#e3e8ef] p-4 sm:grid-cols-[1fr_220px_auto] sm:items-center"
                    >
                      <div>
                        <p className="font-semibold">{user.displayName}</p>
                        <p className="mt-0.5 text-xs text-[#7e8c9e]">{user.email}</p>
                      </div>
                      <Select
                        value={mapping[user.id] ?? ""}
                        onValueChange={(value) =>
                          setMapping((current) => ({ ...current, [user.id]: value ?? "" }))
                        }
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue placeholder="연결할 학생 선택" />
                        </SelectTrigger>
                        <SelectContent>
                          {students
                            .filter((student) => !student.userId)
                            .map((student) => (
                              <SelectItem key={student.id} value={String(student.id)}>
                                {student.studentNumber} {student.name}
                              </SelectItem>
                            ))}
                        </SelectContent>
                      </Select>
                      <Button
                        disabled={busy || !mapping[user.id]}
                        onClick={() => onApprove(user.id, Number(mapping[user.id]))}
                      >
                        승인
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
          <Card className="border-[#dfe6ef]">
            <CardHeader>
              <CardTitle className="text-lg">학생 계정 연결</CardTitle>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>학생</TableHead>
                    <TableHead>이메일</TableHead>
                    <TableHead>상태</TableHead>
                    <TableHead className="text-right">관리</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {students.map((student) => (
                    <TableRow key={student.id}>
                      <TableCell>
                        <p className="font-semibold">{student.name}</p>
                        <p className="text-xs text-[#8794a5]">{student.studentNumber}</p>
                      </TableCell>
                      <TableCell className="text-sm text-[#68788d]">
                        {student.email ?? "미등록"}
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant="outline"
                          className={
                            student.userId
                              ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                              : ""
                          }
                        >
                          {student.userId ? "연결됨" : "미연결"}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={busy}
                          onClick={() => onArchive(student.id)}
                          className="text-[#7b8797]"
                        >
                          <Archive className="size-4" />
                          보관
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  );
}
