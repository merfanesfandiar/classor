import Link from "next/link";
import type { Metadata } from "next";
import { fa } from "@/i18n/fa";
import { SignupForm } from "@/components/auth-forms";

export const metadata: Metadata = {
  title: `${fa.auth.signupTitle} — ${fa.brand.name}`,
};

export default function SignupPage(): React.JSX.Element {
  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="font-display text-xl font-semibold text-fg">
          {fa.auth.signupTitle}
        </h1>
        <p className="text-sm text-fg-secondary">{fa.auth.signupSubtitle}</p>
      </div>
      <SignupForm />
      <p className="text-sm text-fg-secondary">
        {fa.auth.haveAccount}{" "}
        <Link
          href="/login"
          className="font-medium text-accent underline-offset-4 hover:underline"
        >
          {fa.auth.goLogin}
        </Link>
      </p>
    </div>
  );
}
