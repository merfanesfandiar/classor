import { cookies } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { BookMarked, ChevronLeft, FileText, Mic } from "lucide-react";
import { Badge, Card, EmptyState } from "@classor/ui";
import { fa } from "@/i18n/fa";
import { authenticateToken } from "@/server/auth/session";
import { SESSION_COOKIE } from "@/server/auth/session";
import { listCoursesForUser } from "@/server/data/courses";
import { listLecturesForUser } from "@/server/data/lectures";
import { AppShell } from "@/components/app-shell";
import { InstallGuide } from "@/components/install-guide";
import { NewLectureFlow } from "@/components/new-lecture-flow";
import {
  lectureStatusLabel,
  lectureStatusVariant,
} from "@/components/lectures/labels";
import {
  formatClock,
  formatDateTime,
  formatNumber,
} from "@/components/lectures/format";

export const metadata: Metadata = {
  title: `${fa.dashboard.title} — ${fa.brand.name}`,
};
export const dynamic = "force-dynamic";

type CourseRow = Awaited<ReturnType<typeof listCoursesForUser>>[number];
type LectureRow = Awaited<ReturnType<typeof listLecturesForUser>>[number];

function byNewest(a: LectureRow, b: LectureRow): number {
  return b.createdAt.getTime() - a.createdAt.getTime();
}

export default async function DashboardPage(): Promise<React.JSX.Element> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const context = token ? await authenticateToken(token) : null;
  if (!context) redirect("/login");

  const [courses, lectures] = await Promise.all([
    listCoursesForUser(context.user.id),
    listLecturesForUser(context.user.id),
  ]);

  const byCourse = new Map<string, LectureRow[]>();
  for (const course of courses) byCourse.set(course.id, []);
  for (const lecture of [...lectures].sort(byNewest)) {
    const list = byCourse.get(lecture.courseId);
    if (list) list.push(lecture);
  }
  const hasLectures = lectures.length > 0;

  return (
    <AppShell email={context.user.email}>
      <div className="space-y-8">
        <header className="space-y-1">
          <h1 className="font-display text-xl font-semibold text-fg">
            {fa.dashboard.title}
          </h1>
          <p className="text-sm text-fg-secondary">
            {fa.dashboard.welcome}، {context.user.email}
          </p>
        </header>

        <NewLectureFlow courses={courses} />

        {!hasLectures && courses.length === 0 ? (
          <EmptyState
            icon={Mic}
            title={fa.dashboard.emptyTitle}
            body={fa.dashboard.emptyBody}
          />
        ) : (
          <section className="space-y-6" aria-label={fa.dashboard.coursesTitle}>
            <h2 className="font-display text-lg font-semibold text-fg">
              {fa.dashboard.coursesTitle}
            </h2>
            {courses.map((course: CourseRow) => {
              const items = byCourse.get(course.id) ?? [];
              return (
                <Card key={course.id} className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <h3 className="font-display text-base font-semibold text-fg">
                        {course.title}
                      </h3>
                      <Badge variant="neutral">
                        {formatNumber(items.length)} {fa.dashboard.lectureCount}
                      </Badge>
                    </div>
                    <Link
                      href={`/glossary?courseId=${course.id}`}
                      className="inline-flex h-9 items-center gap-1.5 rounded-md px-2.5 text-sm text-fg-secondary transition-colors hover:bg-surface-2 hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                    >
                      <BookMarked size={16} strokeWidth={1.5} aria-hidden />
                      {fa.dashboard.manageGlossary}
                    </Link>
                  </div>

                  {items.length === 0 ? (
                    <p className="rounded-md bg-surface-2 px-4 py-3 text-sm text-fg-secondary">
                      {fa.dashboard.noLecturesInCourse}
                    </p>
                  ) : (
                    <ul className="space-y-2">
                      {items.map((lecture) => (
                        <li key={lecture.id}>
                          <Link
                            href={`/lectures/${lecture.id}`}
                            className="group flex items-center gap-3 rounded-md border border-border bg-background px-4 py-3 transition-colors duration-[var(--duration-fast)] hover:border-border-strong hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                          >
                            <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent">
                              <FileText
                                size={18}
                                strokeWidth={1.5}
                                aria-hidden
                              />
                            </span>
                            <span className="min-w-0 flex-1 space-y-1">
                              <span className="block truncate text-sm font-medium text-fg">
                                {lecture.title}
                              </span>
                              <span className="flex flex-wrap items-center gap-2 text-xs text-fg-muted">
                                <Badge
                                  variant={lectureStatusVariant(lecture.status)}
                                >
                                  {lectureStatusLabel(lecture.status)}
                                </Badge>
                                {lecture.durationMs !== null && (
                                  <span className="tabular-nums">
                                    {formatClock(lecture.durationMs)}
                                  </span>
                                )}
                                <span>
                                  {formatDateTime(
                                    lecture.createdAt.toISOString(),
                                  )}
                                </span>
                              </span>
                            </span>
                            <ChevronLeft
                              size={18}
                              strokeWidth={1.5}
                              aria-hidden
                              className="shrink-0 text-fg-muted transition-transform duration-[var(--duration-fast)] group-hover:-translate-x-0.5"
                            />
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>
              );
            })}
          </section>
        )}
      </div>
      <InstallGuide />
    </AppShell>
  );
}
