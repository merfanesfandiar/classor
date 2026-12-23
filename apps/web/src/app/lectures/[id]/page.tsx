import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { fa } from "@/i18n/fa";
import { SESSION_COOKIE, authenticateToken } from "@/server/auth/session";
import { forUser } from "@/server/data/scope";
import { AppShell } from "@/components/app-shell";
import { LectureWorkspace } from "@/components/lectures/lecture-workspace";

export const metadata: Metadata = {
  title: `${fa.lecture.title} — ${fa.brand.name}`,
};
export const dynamic = "force-dynamic";

export default async function LectureDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<React.JSX.Element> {
  const { id } = await params;
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const context = token ? await authenticateToken(token) : null;
  if (!context) redirect("/login");

  const scope = forUser(context.user.id);
  const lecture = await scope.lectures.findById(id);
  if (!lecture) notFound();
  const course = await scope.courses.findById(lecture.courseId);

  return (
    <AppShell email={context.user.email}>
      <LectureWorkspace
        lectureId={lecture.id}
        courseTitle={course?.title ?? ""}
      />
    </AppShell>
  );
}
