import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { fa } from "@/i18n/fa";
import { SESSION_COOKIE, authenticateToken } from "@/server/auth/session";
import { listCoursesForUser } from "@/server/data/courses";
import { AppShell } from "@/components/app-shell";
import { GlossaryEditor } from "@/components/glossary-editor";

export const metadata: Metadata = {
  title: `${fa.glossary.title} — ${fa.brand.name}`,
};
export const dynamic = "force-dynamic";

export default async function GlossaryPage({
  searchParams,
}: {
  searchParams: Promise<{ courseId?: string }>;
}): Promise<React.JSX.Element> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const context = token ? await authenticateToken(token) : null;
  if (!context) redirect("/login");

  const [courses, query] = await Promise.all([
    listCoursesForUser(context.user.id),
    searchParams,
  ]);
  const requested = query.courseId;
  const initialCourseId =
    requested && courses.some((course) => course.id === requested)
      ? requested
      : (courses[0]?.id ?? "");

  return (
    <AppShell email={context.user.email}>
      <GlossaryEditor
        courses={courses.map((course) => ({
          id: course.id,
          title: course.title,
        }))}
        initialCourseId={initialCourseId}
      />
    </AppShell>
  );
}
