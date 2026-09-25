"use client";

import * as React from "react";
import { Check, LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { Fingerprint, Student, StudentActivity, Subject } from "@/lib/portal-types";
import { splitTerms } from "@/lib/portal-types";

export function ActivityDialog({
  open,
  onOpenChange,
  students,
  subjects,
  busy,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  students: Student[];
  subjects: Subject[];
  busy: boolean;
  onSave: (
    payload: {
      studentId: number;
      subjectId: number;
      title: string;
      activityType: string;
      activityDate: string;
      sourceNote: string;
      rawText: string;
    },
    file: File | null,
  ) => Promise<void>;
}) {
  const [studentId, setStudentId] = React.useState("");
  const [subjectId, setSubjectId] = React.useState("");
  const [title, setTitle] = React.useState("");
  const [activityType, setActivityType] = React.useState("탐구 보고서");
  const [activityDate, setActivityDate] = React.useState(new Date().toISOString().slice(0, 10));
  const [sourceNote, setSourceNote] = React.useState("");
  const [rawText, setRawText] = React.useState("");
  const [file, setFile] = React.useState<File | null>(null);
  const selectedStudent = students.find((item) => item.id === Number(studentId));
  const availableSubjects = subjects.filter(
    (item) => !selectedStudent || item.classId === selectedStudent.classId,
  );
  React.useEffect(() => {
    if (!studentId && students.length === 1) {
      const timer = window.setTimeout(() => setStudentId(String(students[0].id)), 0);
      return () => window.clearTimeout(timer);
    }
  }, [studentId, students]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>활동 원문 등록</DialogTitle>
          <DialogDescription>
            학생이 실제로 작성한 텍스트를 그대로 넣으세요. 저장 후 분석 초안이 별도 생성됩니다.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 py-2 sm:grid-cols-2">
          <div className="grid gap-2">
            <Label>학생</Label>
            <Select
              value={studentId}
              onValueChange={(value) => {
                setStudentId(value ?? "");
                setSubjectId("");
              }}
            >
              <SelectTrigger className="w-full">
                <SelectValue placeholder="학생 선택" />
              </SelectTrigger>
              <SelectContent>
                {students.map((student) => (
                  <SelectItem key={student.id} value={String(student.id)}>
                    {student.studentNumber} {student.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-2">
            <Label>교과</Label>
            <Select value={subjectId} onValueChange={(value) => setSubjectId(value ?? "")}>
              <SelectTrigger className="w-full">
                <SelectValue placeholder="교과 선택" />
              </SelectTrigger>
              <SelectContent>
                {availableSubjects.map((subject) => (
                  <SelectItem key={subject.id} value={String(subject.id)}>
                    {subject.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-2 sm:col-span-2">
            <Label htmlFor="activity-title">활동 제목</Label>
            <Input
              id="activity-title"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
            />
          </div>
          <div className="grid gap-2">
            <Label>활동 유형</Label>
            <Select
              value={activityType}
              onValueChange={(value) => setActivityType(value ?? "탐구 보고서")}
            >
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {["탐구 보고서", "실험", "독서 논술", "토론", "발표", "자료 분석", "진로 활동"].map(
                  (type) => (
                    <SelectItem key={type} value={type}>
                      {type}
                    </SelectItem>
                  ),
                )}
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="activity-date">활동 날짜</Label>
            <Input
              id="activity-date"
              type="date"
              value={activityDate}
              onChange={(event) => setActivityDate(event.target.value)}
            />
          </div>
          <div className="grid gap-2 sm:col-span-2">
            <Label htmlFor="activity-text">활동 원문</Label>
            <Textarea
              id="activity-text"
              value={rawText}
              onChange={(event) => setRawText(event.target.value)}
              className="min-h-48 leading-6"
              placeholder="학생 보고서, 발표문, 성찰문 등 분석할 원문을 붙여 넣습니다."
            />
            <p className="text-right text-xs text-[#8a96a6]">{rawText.length.toLocaleString()}자</p>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="source-note">출처·맥락 메모</Label>
            <Input
              id="source-note"
              value={sourceNote}
              onChange={(event) => setSourceNote(event.target.value)}
              placeholder="예: 통합과학 수행평가"
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="activity-file">원본 파일(선택, 10MB 이하)</Label>
            <Input
              id="activity-file"
              type="file"
              accept=".pdf,.docx,.txt,.png,.jpg,.jpeg"
              onChange={(event) => setFile(event.target.files?.[0] ?? null)}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            취소
          </Button>
          <Button
            disabled={busy || !studentId || !subjectId || !title.trim() || !rawText.trim()}
            onClick={() =>
              void onSave(
                {
                  studentId: Number(studentId),
                  subjectId: Number(subjectId),
                  title,
                  activityType,
                  activityDate,
                  sourceNote,
                  rawText,
                },
                file,
              )
            }
            className="bg-[#173a73]"
          >
            {busy && <LoaderCircle className="size-4 animate-spin" />}저장하고 분석
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ThreadDialog({
  open,
  onOpenChange,
  students,
  busy,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  students: Student[];
  busy: boolean;
  onSave: (payload: { studentId: number; title: string; focusQuestion: string }) => Promise<void>;
}) {
  const [studentId, setStudentId] = React.useState("");
  const [title, setTitle] = React.useState("");
  const [focusQuestion, setFocusQuestion] = React.useState("");
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>탐구 흐름 만들기</DialogTitle>
          <DialogDescription>여러 활동을 묶을 중심 질문을 먼저 만듭니다.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 py-2">
          <div className="grid gap-2">
            <Label>학생</Label>
            <Select value={studentId} onValueChange={(value) => setStudentId(value ?? "")}>
              <SelectTrigger className="w-full">
                <SelectValue placeholder="학생 선택" />
              </SelectTrigger>
              <SelectContent>
                {students.map((student) => (
                  <SelectItem key={student.id} value={String(student.id)}>
                    {student.studentNumber} {student.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="thread-title">흐름 제목</Label>
            <Input
              id="thread-title"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="예: 변이에서 적응까지"
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="focus-question">중심 질문</Label>
            <Textarea
              id="focus-question"
              value={focusQuestion}
              onChange={(event) => setFocusQuestion(event.target.value)}
              className="min-h-28"
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            취소
          </Button>
          <Button
            disabled={busy || !studentId || !title.trim() || !focusQuestion.trim()}
            onClick={() => void onSave({ studentId: Number(studentId), title, focusQuestion })}
            className="bg-[#173a73]"
          >
            {busy && <LoaderCircle className="size-4 animate-spin" />}만들기
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ReviewDialog({
  open,
  onOpenChange,
  fingerprint,
  activity,
  student,
  busy,
  onSave,
  onApprove,
  onReturn,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  fingerprint: Fingerprint | null;
  activity: StudentActivity | null;
  student: Student | null;
  busy: boolean;
  onSave: (payload: {
    summary: string;
    keywords: string[];
    methods: string[];
    evidence: string[];
    competencies: string[];
    questions: string[];
    subjectLinks: string[];
  }) => Promise<void>;
  onApprove: () => Promise<void>;
  onReturn: () => Promise<void>;
}) {
  const [summary, setSummary] = React.useState("");
  const [keywords, setKeywords] = React.useState("");
  const [methods, setMethods] = React.useState("");
  const [evidence, setEvidence] = React.useState("");
  const [competencies, setCompetencies] = React.useState("");
  const [subjectLinks, setSubjectLinks] = React.useState("");
  const [questions, setQuestions] = React.useState("");
  React.useEffect(() => {
    if (!fingerprint) return;
    const timer = window.setTimeout(() => {
      setSummary(fingerprint.summary);
      setKeywords(fingerprint.keywords.join(", "));
      setMethods(fingerprint.methods.join(", "));
      setEvidence(fingerprint.evidence.join(", "));
      setCompetencies(fingerprint.competencies.join(", "));
      setSubjectLinks(fingerprint.subjectLinks.join(", "));
      setQuestions(fingerprint.questions.join("\n"));
    }, 0);
    return () => window.clearTimeout(timer);
  }, [fingerprint]);
  if (!fingerprint) return null;
  const payload = {
    summary,
    keywords: splitTerms(keywords),
    methods: splitTerms(methods),
    evidence: splitTerms(evidence),
    competencies: splitTerms(competencies),
    subjectLinks: splitTerms(subjectLinks),
    questions: questions
      .split("\n")
      .map((item) => item.trim())
      .filter(Boolean),
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[94vh] overflow-y-auto sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>분석 초안 검토</DialogTitle>
          <DialogDescription>
            {student?.name} · {activity?.title}. 왼쪽 원문과 오른쪽 추론을 대조합니다.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-5 lg:grid-cols-2">
          <section className="rounded-2xl border border-[#e1e7ef] bg-[#f8fafc] p-5">
            <p className="text-xs font-bold uppercase tracking-[0.12em] text-[#65758a]">
              학생 활동 원문
            </p>
            <h3 className="mt-2 font-bold">{activity?.title}</h3>
            <p className="mt-4 max-h-[52vh] overflow-y-auto whitespace-pre-wrap pr-2 text-sm leading-7 text-[#53657a]">
              {activity?.rawText}
            </p>
          </section>
          <section className="space-y-4">
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-800">
              아래 내용은 텍스트 패턴을 바탕으로 생성한 분석 초안입니다. 학생의 실제 역량으로
              단정하지 말고 원문 근거를 확인하세요.
            </div>
            <div className="grid gap-2">
              <Label>요약</Label>
              <Textarea
                value={summary}
                onChange={(event) => setSummary(event.target.value)}
                className="min-h-24"
              />
            </div>
            <TermInput label="핵심 개념" value={keywords} setValue={setKeywords} />
            <div className="grid gap-3 sm:grid-cols-2">
              <TermInput label="탐구 방법" value={methods} setValue={setMethods} />
              <TermInput label="근거 유형" value={evidence} setValue={setEvidence} />
              <TermInput label="드러난 역량" value={competencies} setValue={setCompetencies} />
              <TermInput label="교과 연결" value={subjectLinks} setValue={setSubjectLinks} />
            </div>
            <div className="grid gap-2">
              <Label>후속 질문(한 줄에 하나)</Label>
              <Textarea
                value={questions}
                onChange={(event) => setQuestions(event.target.value)}
                className="min-h-28"
              />
            </div>
          </section>
        </div>
        <DialogFooter className="mt-2 flex-wrap sm:justify-between">
          <Button
            variant="outline"
            className="border-amber-300 text-amber-700"
            disabled={busy}
            onClick={() => void onReturn()}
          >
            보완 필요
          </Button>
          <div className="flex gap-2">
            <Button variant="outline" disabled={busy} onClick={() => void onSave(payload)}>
              수정 저장
            </Button>
            <Button
              disabled={busy || !summary.trim()}
              onClick={() => void onSave(payload).then(onApprove)}
              className="bg-[#0d7b68] hover:bg-[#0b6758]"
            >
              {busy ? (
                <LoaderCircle className="size-4 animate-spin" />
              ) : (
                <Check className="size-4" />
              )}
              수정 저장 후 승인
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function TermInput({
  label,
  value,
  setValue,
}: {
  label: string;
  value: string;
  setValue: (value: string) => void;
}) {
  return (
    <div className="grid gap-2">
      <Label>{label}</Label>
      <Input
        value={value}
        onChange={(event) => setValue(event.target.value)}
        placeholder="쉼표로 구분"
      />
    </div>
  );
}
