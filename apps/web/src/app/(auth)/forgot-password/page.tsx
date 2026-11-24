import Link from "next/link";
import type { Metadata } from "next";
import { fa } from "@/i18n/fa";
import { ForgotPasswordForm } from "@/components/auth-forms";

export const metadata: Metadata = {
  title: `${fa.auth.forgotTitle} — ${fa.brand.name}`,
};

export default function ForgotPasswordPage(): React.JSX.Element {
  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="font-display text-xl font-semibold text-fg">
          {fa.auth.forgotTitle}
        </h1>
        <p className="text-sm text-fg-secondary">{fa.auth.forgotSubtitle}</p>
      </div>
      <ForgotPasswordForm />
      <p className="text-sm">
        <Link
          href="/login"
          className="text-accent underline-offset-4 hover:underline"
        >
          {fa.auth.goLogin}
        </Link>
      </p>
    </div>
  );
}
