import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { Mic, Upload } from "lucide-react";
import { Button, EmptyState, Sheet } from "@classor/ui";
import { fa } from "@/i18n/fa";
import { authenticateToken } from "@/server/auth/session";
import { SESSION_COOKIE } from "@/server/auth/session";
import { AppShell } from "@/components/app-shell";
import { InstallGuide } from "@/components/install-guide";

export const metadata: Metadata = {
  title: `${fa.dashboard.title} — ${fa.brand.name}`,
};

export const dynamic = "force-dynamic";

export default async function DashboardPage(): Promise<React.JSX.Element> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const context = token ? await authenticateToken(token) : null;
  if (!context) redirect("/login");

  const uploadAction = (
    <Sheet
      trigger={
        <Button>
          <Upload size={16} strokeWidth={1.5} aria-hidden />
          {fa.dashboard.emptyAction}
        </Button>
      }
      title={fa.dashboard.classes}
      description={fa.common.soon}
      closeLabel={fa.common.close}
      side="bottom"
    >
      <p className="text-sm text-fg-secondary">{fa.dashboard.comingSoon}</p>
    </Sheet>
  );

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
      <EmptyState
        icon={Mic}
        title={fa.dashboard.emptyTitle}
        body={fa.dashboard.emptyBody}
        action={uploadAction}
      />
      <InstallGuide />
    </AppShell>
  );
}
