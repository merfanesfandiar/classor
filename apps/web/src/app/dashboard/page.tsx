import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { Mic } from "lucide-react";
import { EmptyState } from "@classor/ui";
import { fa } from "@/i18n/fa";
import { authenticateToken } from "@/server/auth/session";
import { SESSION_COOKIE } from "@/server/auth/session";
import { listCoursesForUser } from "@/server/data/courses";
import { listLecturesForUser } from "@/server/data/lectures";
import { AppShell } from "@/components/app-shell";
import { InstallGuide } from "@/components/install-guide";
import { NewLectureFlow } from "@/components/new-lecture-flow";

export const metadata: Metadata = {
  title: `${fa.dashboard.title} — ${fa.brand.name}`,
};
export const dynamic = "force-dynamic";

export default async function DashboardPage(): Promise<React.JSX.Element> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const context = token ? await authenticateToken(token) : null;
  if (!context) redirect("/login");

  const [courses, lectures] = await Promise.all([
    listCoursesForUser(context.user.id),
    listLecturesForUser(context.user.id),
  ]);

  const isEmpty = courses.length === 0;

  return (
    <AppShell email={context.user.email}>
      <header className="mb-6 space-y-1">
        <h1 className="font-display text-xl font-semibold text-fg">
          {fa.dashboard.title}
        </h1>
        <p className="text-sm text-fg-secondary">
          {fa.dashboard.welcome}، {context.user.email}
        </p>
      </header>

      {isEmpty ? (
        <EmptyState
          icon={Mic}
          title={fa.dashboard.emptyTitle}
          body={fa.dashboard.emptyBody}
          action={<NewLectureFlow courses={courses} />}
        />
      ) : (
        <div className="space-y-6">
          <NewLectureFlow courses={courses} />
          <section className="space-y-3">
            <h2 className="font-display text-lg font-semibold text-fg">
              {fa.dashboard.recentLectures}
            </h2>
            <ul className="space-y-2">
              {lectures.map((lecture) => (
                <li key={lecture.id}>
                  <a
                    href={`/lectures/${lecture.id}`}
                    className="flex items-center justify-between rounded-md border border-border bg-surface px-4 py-3 transition-colors hover:bg-surface-2"
                  >
                    <span className="text-sm font-medium text-fg">
                      {lecture.title}
                    </span>
                    <span className="text-xs text-fg-muted">
                      {lecture.status}
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}
      <InstallGuide />
    </AppShell>
  );
}
