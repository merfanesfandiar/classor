"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BookMarked,
  LayoutDashboard,
  LogOut,
  LogOutIcon,
  Menu,
} from "lucide-react";
import { DropdownMenu, cn, type MenuItem } from "@classor/ui";
import { fa } from "@/i18n/fa";
import { apiPost } from "@/lib/api-client";
import { ThemeSwitcher } from "@/components/theme-switcher";

interface AppShellProps {
  email: string;
  children: React.ReactNode;
}

const navItems = [
  { href: "/dashboard", label: fa.dashboard.home, icon: LayoutDashboard },
  { href: "/glossary", label: fa.glossary.manage, icon: BookMarked },
] as const;

function isActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function AppShell({
  email,
  children,
}: AppShellProps): React.JSX.Element {
  const router = useRouter();
  const pathname = usePathname();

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
          <Link
            href="/dashboard"
            className="rounded-sm font-display text-lg font-bold text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          >
            {fa.brand.name}
          </Link>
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

      <div className="mx-auto flex w-full max-w-5xl flex-1 gap-6 px-4 pb-20 md:px-6 md:pb-0">
        <aside className="hidden w-52 shrink-0 py-6 md:block">
          <nav aria-label={fa.dashboard.navLabel} className="space-y-1">
            {navItems.map((item) => {
              const active = isActive(pathname, item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex h-11 items-center gap-3 rounded-md px-3 text-sm transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus",
                    active
                      ? "bg-accent-soft font-medium text-accent"
                      : "text-fg-secondary hover:bg-surface-2 hover:text-fg",
                  )}
                >
                  <item.icon size={18} strokeWidth={1.5} aria-hidden />
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </aside>

        <main id="main" className="min-w-0 flex-1 py-6 md:py-8">
          {children}
        </main>
      </div>

      <nav
        aria-label={fa.dashboard.navLabel}
        className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-background/95 backdrop-blur md:hidden"
      >
        <div className="mx-auto flex h-16 max-w-md items-center justify-around px-2">
          {navItems.map((item) => {
            const active = isActive(pathname, item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex min-w-16 flex-col items-center gap-0.5 rounded-md px-2 py-1 text-xs transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus",
                  active ? "font-medium text-accent" : "text-fg-secondary",
                )}
              >
                <item.icon size={20} strokeWidth={1.5} aria-hidden />
                {item.label}
              </Link>
            );
          })}
          <DropdownMenu
            trigger={
              <button
                type="button"
                aria-label={fa.dashboard.account}
                className="flex min-w-16 flex-col items-center gap-0.5 rounded-md px-2 py-1 text-xs text-fg-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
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
