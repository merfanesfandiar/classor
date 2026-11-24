import Link from "next/link";
import { ArrowLeft, Mic, Upload, NotebookPen } from "lucide-react";
import { Badge, buttonClass } from "@classor/ui";
import { fa } from "@/i18n/fa";
import { ThemeSwitcher } from "@/components/theme-switcher";

/**
 * Design decision: the artifact sells the product. Instead of a hero + feature
 * cards, the landing is an editorial spread — a short promise on the start
 * side, and a real sample of the output (a note) on the end side. The three
 * steps are one connected strip, not three boxes. Everything shown is honest:
 * the sample is labeled as a sample, and the footer says what this build is.
 */
export default function LandingPage(): React.JSX.Element {
  const steps = [
    { icon: Mic, title: fa.landing.step1, body: fa.landing.step1Body },
    { icon: Upload, title: fa.landing.step2, body: fa.landing.step2Body },
    { icon: NotebookPen, title: fa.landing.step3, body: fa.landing.step3Body },
  ];

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between px-4 py-4 md:px-6">
        <span className="font-display text-lg font-bold text-fg">
          {fa.brand.name}
        </span>
        <div className="flex items-center gap-1">
          <ThemeSwitcher />
          <Link href="/login" className={buttonClass("ghost", "sm")}>
            {fa.auth.goLogin}
          </Link>
        </div>
      </header>

      <main id="main" className="mx-auto w-full max-w-5xl flex-1 px-4 md:px-6">
        <section className="grid items-center gap-10 py-10 md:grid-cols-2 md:gap-12 md:py-16">
          <div className="space-y-6">
            <h1 className="font-display text-2xl font-bold leading-snug text-fg md:text-3xl">
              {fa.landing.heroTitle}
            </h1>
            <p className="max-w-md text-md text-fg-secondary">
              {fa.landing.heroBody}
            </p>
            <div className="flex items-center gap-3">
              <Link href="/signup" className={buttonClass("primary", "lg")}>
                {fa.landing.cta}
                <ArrowLeft size={18} strokeWidth={1.5} aria-hidden />
              </Link>
            </div>
          </div>

          <article className="rounded-lg border border-border bg-surface p-6 md:p-8">
            <div className="mb-4 flex items-center justify-between">
              <Badge variant="accent">{fa.landing.sampleLabel}</Badge>
              <span className="text-xs text-fg-muted">
                {fa.landing.sampleCourse}
              </span>
            </div>
            <div className="font-reading space-y-4 text-fg">
              <h2 className="font-display text-lg font-semibold">
                {fa.landing.sampleTitle}
              </h2>
              <p className="text-base leading-8">
                {fa.landing.sampleBodyStart}{" "}
                <bdi lang="en" className="font-sans">
                  derivative
                </bdi>{" "}
                {fa.landing.sampleBodyEnd}
              </p>
              <p
                dir="ltr"
                className="overflow-x-auto rounded-sm bg-surface-2 px-4 py-3 text-start font-mono text-sm"
              >
                f′(x) = lim (h→0) [f(x+h) − f(x)] / h
              </p>
              <div className="rounded-sm border-s-2 border-accent-fill bg-accent-soft px-4 py-3">
                <p className="mb-1 text-xs font-medium text-accent">
                  {fa.landing.sampleElaborationLabel}
                </p>
                <p className="text-sm leading-7 text-fg-secondary">
                  {fa.landing.sampleElaboration}
                </p>
              </div>
            </div>
          </article>
        </section>

        <section
          aria-label={fa.landing.stepsLabel}
          className="border-t border-border py-10"
        >
          <ol className="grid gap-8 md:grid-cols-3 md:gap-6">
            {steps.map((step, index) => (
              <li key={step.title} className="flex gap-4 md:flex-col md:gap-3">
                <div className="flex items-center gap-3">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-surface-2 text-fg-secondary">
                    <step.icon size={20} strokeWidth={1.5} aria-hidden />
                  </span>
                  <span className="font-display text-md font-semibold text-fg">
                    <span className="text-accent">
                      {new Intl.NumberFormat("fa-IR").format(index + 1)}.
                    </span>{" "}
                    {step.title}
                  </span>
                </div>
                <p className="text-sm text-fg-secondary md:ps-13">
                  {step.body}
                </p>
              </li>
            ))}
          </ol>
        </section>
      </main>

      <footer className="border-t border-border">
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-2 px-4 py-6 text-sm text-fg-muted md:flex-row md:items-center md:justify-between md:px-6">
          <p>{fa.landing.honestNote}</p>
          <p>{fa.brand.tagline}</p>
        </div>
      </footer>
    </div>
  );
}
