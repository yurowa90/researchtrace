"use client";

import * as React from "react";
import { FileText, ShieldCheck, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import type { Viewer } from "@/lib/portal-types";

export function SectionHeading({
  eyebrow,
  title,
  description,
  action,
}: {
  eyebrow: string;
  title: string;
  description?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <p className="text-xs font-bold uppercase tracking-[0.13em] text-[#2457d6]">{eyebrow}</p>
        <h1 className="mt-1.5 text-[clamp(1.65rem,3vw,2.35rem)] font-bold tracking-[-0.045em] text-[#102342]">
          {title}
        </h1>
        {description && (
          <p className="mt-2 max-w-3xl text-[15px] leading-6 text-[#68788d]">{description}</p>
        )}
      </div>
      {action}
    </div>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon: typeof FileText;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="grid min-h-64 place-items-center rounded-2xl border border-dashed border-[#cfd9e6] bg-white p-8 text-center">
      <div>
        <span className="mx-auto grid size-12 place-items-center rounded-2xl bg-[#eaf0fb] text-[#2457d6]">
          <Icon className="size-6" />
        </span>
        <h2 className="mt-4 font-bold text-[#17345e]">{title}</h2>
        <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-[#718095]">{description}</p>
        {action && <div className="mt-5">{action}</div>}
      </div>
    </div>
  );
}

export function PortalSkeleton() {
  return (
    <div className="min-h-screen bg-[#f4f7fb] p-6 lg:pl-[280px]">
      <div className="mx-auto max-w-6xl space-y-6">
        <div className="flex justify-between">
          <Skeleton className="h-14 w-64" />
          <Skeleton className="h-11 w-80" />
        </div>
        <div className="grid gap-4 md:grid-cols-4">
          {Array.from({ length: 4 }).map((_, index) => (
            <Skeleton key={index} className="h-32 rounded-2xl" />
          ))}
        </div>
        <div className="grid gap-5 lg:grid-cols-[1.5fr_1fr]">
          <Skeleton className="h-[440px] rounded-2xl" />
          <Skeleton className="h-[440px] rounded-2xl" />
        </div>
      </div>
    </div>
  );
}

export function PortalError({ message, retry }: { message: string; retry: () => Promise<void> }) {
  return (
    <main className="grid min-h-screen place-items-center bg-[#f4f7fb] px-6">
      <Card className="w-full max-w-lg border-[#dfe5ee] shadow-lg">
        <CardContent className="p-8 text-center">
          <X className="mx-auto size-10 text-rose-500" />
          <h1 className="mt-4 text-xl font-bold">자료를 불러오지 못했습니다.</h1>
          <p className="mt-2 text-sm leading-6 text-[#66768a]">{message}</p>
          <Button className="mt-6 bg-[#173a73]" onClick={() => void retry()}>
            다시 시도
          </Button>
        </CardContent>
      </Card>
    </main>
  );
}

export function PendingAccess({ viewer }: { viewer: Viewer }) {
  const blocked = viewer.status === "suspended",
    linking = viewer.id === 0;
  return (
    <main className="grid min-h-screen place-items-center bg-[#f4f7fb] px-6">
      <Card className="w-full max-w-lg border-[#dfe5ee] shadow-lg">
        <CardContent className="p-8">
          <ShieldCheck className="size-10 text-[#2457d6]" />
          <h1 className="mt-5 text-2xl font-bold">
            {blocked
              ? "계정 또는 사이트 연결이 중지되어 있습니다."
              : linking
                ? "기존 학교 계정과의 연결 승인을 기다리고 있습니다."
                : "학교 계정 승인을 기다리고 있습니다."}
          </h1>
          <p className="mt-3 leading-7 text-[#66768a]">
            {viewer.email} 계정으로 접속했습니다.{" "}
            {blocked
              ? "학교 관리자에게 계정과 연결 상태 확인을 요청해야 합니다. 학생 기록은 삭제되지 않습니다."
              : linking
                ? "연결 요청을 저장했습니다. 학교 관리자가 본인 확인 후 기존 계정에 연결하면 누적된 학생 기록을 이어서 볼 수 있습니다."
                : "학교 관리자가 담임 역할을 승인하거나 담당 교사가 등록된 학생과 계정을 연결하면 허용된 자료를 열람할 수 있습니다."}
          </p>
          <Button variant="outline" className="mt-5" onClick={() => window.location.reload()}>
            승인 상태 다시 확인
          </Button>
        </CardContent>
      </Card>
    </main>
  );
}
