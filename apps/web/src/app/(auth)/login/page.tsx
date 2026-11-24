import Link from "next/link";
import type { Metadata } from "next";
import { fa } from "@/i18n/fa";
import { LoginForm } from "@/components/auth-forms";

export const metadata: Metadata = {
  title: `${fa.auth.loginTitle} — ${fa.brand.name}`,
};

export default function LoginPage(): React.JSX.Element {
  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="font-display text-xl font-semibold text-fg">
          {fa.auth.loginTitle}
        </h1>
        <p className="text-sm text-fg-secondary">{fa.auth.loginSubtitle}</p>
      </div>
      <LoginForm />
      <div className="flex items-center justify-between text-sm">
        <Link
          href="/forgot-password"
          className="text-accent underline-offset-4 hover:underline"
        >
          {fa.auth.goForgot}
        </Link>
        <span className="text-fg-secondary">
          {fa.auth.noAccount}{" "}
          <Link
            href="/signup"
            className="font-medium text-accent underline-offset-4 hover:underline"
          >
            {fa.auth.goSignup}
          </Link>
        </span>
      </div>
    </div>
  );
}
