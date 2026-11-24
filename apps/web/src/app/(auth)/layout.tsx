import Link from "next/link";
import type { ReactNode } from "react";
import { fa } from "@/i18n/fa";
import { ThemeSwitcher } from "@/components/theme-switcher";

export default function AuthLayout({
  children,
}: {
  children: ReactNode;
}): React.JSX.Element {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex items-center justify-between p-4">
        <Link href="/" className="font-display text-lg font-bold text-fg">
          {fa.brand.name}
        </Link>
        <ThemeSwitcher />
      </header>
      <main
        id="main"
        className="flex flex-1 items-start justify-center px-4 pt-8 pb-16 md:items-center md:pt-0"
      >
        <div className="w-full max-w-sm">{children}</div>
      </main>
    </div>
  );
}
