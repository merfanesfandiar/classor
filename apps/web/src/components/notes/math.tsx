"use client";

import katex from "katex";
import "katex/dist/katex.min.css";
import { useMemo } from "react";
import { cn } from "@classor/ui";

/**
 * Formula rendering. LaTeX arrives from an untrusted LLM pipeline, so KaTeX
 * runs with `trust: false` (no \href / \htmlClass / raw HTML injection) and
 * never renders input as HTML. Unknown macros throw inside our try/catch and
 * fall back to showing the raw LaTeX in a readable RTL-safe code span.
 */
function renderLatex(latex: string, displayMode: boolean): string | null {
  try {
    return katex.renderToString(latex, {
      displayMode,
      throwOnError: true,
      trust: false,
      strict: "ignore",
      output: "htmlAndMathml",
    });
  } catch {
    return null;
  }
}

function LatexFallback({
  latex,
  className,
}: {
  latex: string;
  className?: string | undefined;
}): React.JSX.Element {
  return (
    <code
      dir="ltr"
      className={cn(
        "inline-block rounded-sm bg-surface-2 px-1.5 py-0.5 font-mono text-[0.9em] text-fg",
        className,
      )}
    >
      {latex}
    </code>
  );
}

export function InlineMath({ latex }: { latex: string }): React.JSX.Element {
  const html = useMemo(() => renderLatex(latex, false), [latex]);
  if (!html) return <LatexFallback latex={latex} />;
  return (
    <span
      dir="ltr"
      className="inline-block align-middle leading-none"
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

export function DisplayMath({ latex }: { latex: string }): React.JSX.Element {
  const html = useMemo(() => renderLatex(latex, true), [latex]);
  if (!html) {
    return (
      <div className="overflow-x-auto py-2 text-center">
        <LatexFallback latex={latex} className="text-left" />
      </div>
    );
  }
  return (
    <div
      dir="ltr"
      className="my-2 overflow-x-auto py-2 text-center text-[1.15em] leading-[1.6]"
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
