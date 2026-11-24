import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { fa } from "@/i18n/fa";

export default function NotFound(): React.JSX.Element {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-4 px-6 text-center">
      <h1 className="font-display text-2xl font-bold text-fg">۴۰۴</h1>
      <p className="text-sm text-fg-secondary">
        صفحه‌ای که دنبالش بودی پیدا نشد.
      </p>
      <Link
        href="/"
        className="inline-flex items-center gap-2 text-accent underline-offset-4 hover:underline"
      >
        <ArrowLeft size={16} strokeWidth={1.5} aria-hidden />
        {fa.brand.name}
      </Link>
    </div>
  );
}
