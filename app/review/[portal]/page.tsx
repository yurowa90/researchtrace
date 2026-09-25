import Link from "next/link";
import { notFound } from "next/navigation";
import { TeacherPortal } from "@/app/teacher-portal";
import { StudentPortal } from "@/app/student-portal";
import { chatGPTSignInPath } from "@/app/chatgpt-auth";
import { ensureViewer } from "@/lib/data";
import { isSchoolAdmin } from "@/lib/school-permissions";
import { portalLink, schoolSite } from "@/lib/site-runtime";

export const dynamic = "force-dynamic";
type Props = { params: Promise<{ portal: string }> };

export async function generateMetadata({ params }: Props) {
  const { portal } = await params;
  return { title: `${portal === "teacher" ? "교사" : "학생"} 화면 검토 | TRACE 학교 관리자` };
}

export default async function PortalReview({ params }: Props) {
  const { portal } = await params;
  if (portal !== "teacher" && portal !== "student") notFound();
  const basePath = `/review/${portal}`;
  const site = schoolSite();
  if (!site.isHome || !["admin", "unified"].includes(site.mode)) {
    return (
      <main className="mx-auto max-w-xl space-y-4 p-8">
        <h1 className="text-2xl font-bold">관리자 사이트에서 화면을 검토하세요</h1>
        <p>학교 관리자가 현재 보관된 자료로 교사·학생 화면을 확인하는 공간입니다.</p>
        {portalLink("TRACE_ADMIN_PORTAL_URL") && (
          <a className="inline-block underline" href={portalLink("TRACE_ADMIN_PORTAL_URL")!}>
            관리자 사이트
          </a>
        )}
      </main>
    );
  }
  // Keep the actual administrator identity. Each data API rechecks its stored
  // role and scope; this page does not impersonate a teacher or a student.
  const result = await ensureViewer()
    .then((viewer) => ({ viewer, failed: false }))
    .catch(() => ({ viewer: null, failed: true }));
  if (result.failed)
    return (
      <main className="mx-auto max-w-xl space-y-4 p-8">
        <h1 className="text-2xl font-bold">접근 권한을 확인하지 못했습니다</h1>
        <p>로그인과 학교 자료 연결 상태를 확인한 뒤 다시 접속하세요.</p>
        <Link className="inline-block underline" href="/">
          관리자 시작 화면
        </Link>
      </main>
    );
  if (!result.viewer)
    return (
      <main className="mx-auto max-w-xl space-y-4 p-8">
        <h1 className="text-2xl font-bold">로그인이 필요합니다</h1>
        <a className="inline-block underline" href={chatGPTSignInPath(basePath)} target="_top">
          관리자 계정으로 로그인
        </a>
      </main>
    );
  if (!isSchoolAdmin(result.viewer))
    return (
      <main className="mx-auto max-w-xl space-y-4 p-8">
        <h1 className="text-2xl font-bold">관리자 전용 검토 화면입니다</h1>
        <p>승인된 학교 관리자 계정으로 접속하세요.</p>
        <Link className="inline-block underline" href="/">
          시작 화면
        </Link>
      </main>
    );
  return portal === "teacher" ? (
    <TeacherPortal adminUrl="/" basePath={basePath} reviewMode />
  ) : (
    <StudentPortal adminUrl="/" basePath={basePath} />
  );
}
