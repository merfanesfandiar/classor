"use client";

import { useSearchParams } from "next/navigation";
import { ResetPasswordForm } from "@/components/auth-forms";

export function ResetTokenReader(): React.JSX.Element {
  const token = useSearchParams().get("token") ?? "";
  return <ResetPasswordForm token={token} />;
}
