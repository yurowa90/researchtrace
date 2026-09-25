"use client";

import * as React from "react";
import { LoaderCircle } from "lucide-react";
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
import type { Classroom } from "@/lib/portal-types";

export function ClassDialog({
  open,
  onOpenChange,
  busy,
  admin,
  staffUsers,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  busy: boolean;
  admin: boolean;
  staffUsers: Array<{ id: number; displayName: string; email: string; role: "admin" | "teacher" }>;
  onSave: (payload: {
    name: string;
    grade: number;
    schoolYear: number;
    teacherId?: number;
  }) => Promise<void>;
}) {
  const [name, setName] = React.useState("");
  const [grade, setGrade] = React.useState("2");
  const [schoolYear, setSchoolYear] = React.useState(String(new Date().getFullYear()));
  const [teacherId, setTeacherId] = React.useState("");
  React.useEffect(() => {
    if (admin && !teacherId && staffUsers.length) {
      const timer = window.setTimeout(() => setTeacherId(String(staffUsers[0].id)), 0);
      return () => window.clearTimeout(timer);
    }
  }, [admin, staffUsers, teacherId]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>학급 추가</DialogTitle>
          <DialogDescription>
            새 학급에는 통합과학·과학탐구실험·생명과학 교과가 기본으로 생성됩니다.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 py-2">
          <div className="grid gap-2">
            <Label htmlFor="class-name">학급명</Label>
            <Input
              id="class-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="예: 2학년 생명과학 연구반"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-2">
              <Label>학년</Label>
              <Select value={grade} onValueChange={(value) => setGrade(value ?? "2")}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="2">2학년</SelectItem>
                  <SelectItem value="3">3학년</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="school-year">학년도</Label>
              <Input
                id="school-year"
                type="number"
                value={schoolYear}
                onChange={(event) => setSchoolYear(event.target.value)}
              />
            </div>
          </div>
          {admin && (
            <div className="grid gap-2">
              <Label>담당 교사</Label>
              <Select value={teacherId} onValueChange={(value) => setTeacherId(value ?? "")}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="담당 교사 선택" />
                </SelectTrigger>
                <SelectContent>
                  {staffUsers.map((user) => (
                    <SelectItem key={user.id} value={String(user.id)}>
                      {user.displayName} · {user.role === "admin" ? "관리자" : "담임"}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            취소
          </Button>
          <Button
            disabled={busy || !name.trim() || (admin && !teacherId)}
            onClick={() =>
              void onSave({
                name,
                grade: Number(grade),
                schoolYear: Number(schoolYear),
                teacherId: admin ? Number(teacherId) : undefined,
              })
            }
            className="bg-[#173a73]"
          >
            {busy && <LoaderCircle className="size-4 animate-spin" />}
            학급 만들기
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function SubjectDialog({
  open,
  onOpenChange,
  classroom,
  busy,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  classroom?: Classroom;
  busy: boolean;
  onSave: (payload: { classId: number; name: string; color: string }) => Promise<void>;
}) {
  const [name, setName] = React.useState("");
  const [color, setColor] = React.useState("#2457d6");
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>교과 추가</DialogTitle>
          <DialogDescription>
            {classroom?.name ?? "현재 학급"}에서 사용할 교과를 추가합니다.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 py-2">
          <div className="grid gap-2">
            <Label htmlFor="subject-name">교과명</Label>
            <Input
              id="subject-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="예: 고급 생명과학"
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="subject-color">구분 색상</Label>
            <div className="flex items-center gap-3">
              <Input
                id="subject-color"
                type="color"
                value={color}
                onChange={(event) => setColor(event.target.value)}
                className="h-11 w-20 p-1"
              />
              <Input value={color} onChange={(event) => setColor(event.target.value)} />
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            취소
          </Button>
          <Button
            disabled={busy || !classroom || !name.trim()}
            onClick={() => classroom && void onSave({ classId: classroom.id, name, color })}
            className="bg-[#173a73]"
          >
            {busy && <LoaderCircle className="size-4 animate-spin" />}
            교과 추가
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function StudentDialog({
  open,
  onOpenChange,
  classrooms,
  defaultClassId,
  busy,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  classrooms: Classroom[];
  defaultClassId: number | null;
  busy: boolean;
  onSave: (payload: {
    classId: number;
    studentNumber: string;
    name: string;
    email: string;
  }) => Promise<void>;
}) {
  const [classId, setClassId] = React.useState("");
  const [studentNumber, setStudentNumber] = React.useState("");
  const [name, setName] = React.useState("");
  const [email, setEmail] = React.useState("");
  React.useEffect(() => {
    if (open) {
      const next =
        defaultClassId && classrooms.some((item) => item.id === defaultClassId)
          ? defaultClassId
          : classrooms[0]?.id;
      const timer = window.setTimeout(() => setClassId(next ? String(next) : ""), 0);
      return () => window.clearTimeout(timer);
    }
  }, [classrooms, defaultClassId, open]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>학생 프로필 추가</DialogTitle>
          <DialogDescription>
            학급을 지정하고 학생 이메일을 입력하면 같은 이메일의 학생 계정을 안전하게 연결합니다.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 py-2">
          <div className="grid gap-2">
            <Label>소속 학급</Label>
            <Select value={classId} onValueChange={(value) => setClassId(value ?? "")}>
              <SelectTrigger className="w-full">
                <SelectValue placeholder="학급 선택" />
              </SelectTrigger>
              <SelectContent>
                {classrooms.map((classroom) => (
                  <SelectItem key={classroom.id} value={String(classroom.id)}>
                    {classroom.name} · {classroom.grade}학년
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="student-number">학번</Label>
            <Input
              id="student-number"
              value={studentNumber}
              onChange={(event) => setStudentNumber(event.target.value)}
              placeholder="예: 20104"
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="student-name">이름</Label>
            <Input
              id="student-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="student-email">학생 계정 이메일(선택)</Label>
            <Input
              id="student-email"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            취소
          </Button>
          <Button
            disabled={busy || !classId || !studentNumber.trim() || !name.trim()}
            onClick={() => void onSave({ classId: Number(classId), studentNumber, name, email })}
            className="bg-[#173a73]"
          >
            {busy && <LoaderCircle className="size-4 animate-spin" />}추가
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
