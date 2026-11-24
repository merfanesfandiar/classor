import { Suspense } from "react";
import type { Metadata } from "next";
import { fa } from "@/i18n/fa";
import { ResetTokenReader } from "./reset-token-reader";

export const metadata: Metadata = {
  title: `${fa.auth.resetTitle} — ${fa.brand.name}`,
};

export default function ResetPasswordPage(): React.JSX.Element {
  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="font-display text-xl font-semibold text-fg">
          {fa.auth.resetTitle}
        </h1>
        <p className="text-sm text-fg-secondary">{fa.auth.resetSubtitle}</p>
      </div>
      <Suspense fallback={null}>
        <ResetTokenReader />
      </Suspense>
    </div>
  );
}
