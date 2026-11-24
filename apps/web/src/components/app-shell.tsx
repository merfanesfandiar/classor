"use client";

import { useRouter } from "next/navigation";
import { LogOut, LogOutIcon, Menu, Monitor } from "lucide-react";
import { DropdownMenu, type MenuItem } from "@classor/ui";
import { fa } from "@/i18n/fa";
import { apiPost } from "@/lib/api-client";
import { ThemeSwitcher } from "@/components/theme-switcher";

interface AppShellProps {
  email: string;
  children: React.ReactNode;
}

const navItems = [
  { href: "/dashboard", label: fa.dashboard.home, icon: Monitor, soon: false },
  { href: "/classes", label: fa.dashboard.classes, icon: Monitor, soon: true },
] as const;

export function AppShell({
  email,
  children,
}: AppShellProps): React.JSX.Element {
  const router = useRouter();

  async function logout(): Promise<void> {
    await apiPost("/api/v1/auth/logout", {}).catch(() => undefined);
    router.push("/login");
    router.refresh();
  }

  async function logoutAll(): Promise<void> {
    await apiPost("/api/v1/auth/logout-all", {}).catch(() => undefined);
    router.push("/login");
    router.refresh();
  }

  const accountItems: MenuItem[] = [
    {
      label: fa.auth.logout,
      icon: <LogOutIcon size={16} strokeWidth={1.5} aria-hidden />,
      onSelect: () => void logout(),
    },
    {
      label: fa.auth.logoutAll,
      icon: <LogOut size={16} strokeWidth={1.5} aria-hidden />,
      onSelect: () => void logoutAll(),
      danger: true,
    },
  ];

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-30 border-b border-border bg-background/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between px-4 md:px-6">
          <span className="font-display text-lg font-bold text-fg">
            {fa.brand.name}
          </span>
          <div className="flex items-center gap-1">
            <ThemeSwitcher />
            <DropdownMenu
              trigger={
                <button
                  type="button"
                  aria-label={fa.dashboard.account}
                  className="flex h-11 items-center gap-2 rounded-md px-2 text-sm text-fg-secondary transition-colors duration-[var(--duration-fast)] hover:bg-surface-2 hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                >
                  <span className="hidden sm:inline">{email}</span>
                  <span className="flex size-8 items-center justify-center rounded-full bg-accent-soft text-xs font-medium text-accent">
                    {email.charAt(0).toUpperCase()}
                  </span>
                </button>
              }
              items={accountItems}
              label={fa.dashboard.account}
            />
          </div>
        </div>
      </header>

      <div className="mx-auto flex w-full max-w-5xl flex-1 gap-6 px-4 md:px-6">
        <aside className="hidden w-56 shrink-0 py-6 md:block">
          <nav aria-label={fa.dashboard.home} className="space-y-1">
            {navItems.map((item) => (
              <span
                key={item.label}
                className="flex h-11 items-center gap-3 rounded-md px-3 text-sm text-fg-secondary"
                aria-disabled={item.soon}
              >
                <item.icon size={18} strokeWidth={1.5} aria-hidden />
                {item.label}
                {item.soon && (
                  <span className="ms-auto text-xs text-fg-muted">
                    {fa.common.soon}
                  </span>
                )}
              </span>
            ))}
          </nav>
        </aside>

        <main id="main" className="flex-1 py-6 md:py-8">
          {children}
        </main>
      </div>

      <nav
        aria-label={fa.dashboard.home}
        className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-background/95 backdrop-blur md:hidden"
      >
        <div className="mx-auto flex h-16 max-w-md items-center justify-around px-2">
          {navItems.map((item) => (
            <span
              key={item.label}
              className="flex flex-col items-center gap-0.5 text-xs text-fg-secondary"
              aria-disabled={item.soon}
            >
              <item.icon size={20} strokeWidth={1.5} aria-hidden />
              {item.label}
            </span>
          ))}
          <DropdownMenu
            trigger={
              <button
                type="button"
                aria-label={fa.dashboard.account}
                className="flex flex-col items-center gap-0.5 text-xs text-fg-secondary"
              >
                <Menu size={20} strokeWidth={1.5} aria-hidden />
                {fa.dashboard.account}
              </button>
            }
            items={accountItems}
            label={fa.dashboard.account}
          />
        </div>
      </nav>
    </div>
  );
}
