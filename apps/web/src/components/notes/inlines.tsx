import type { Inline } from "@/lib/note-schema";
import { InlineMath } from "./math";

/**
 * Inline content: text, emphasis, code, math and glossary terms. English and
 * formula fragments are isolated with <bdi>/dir so RTL punctuation never
 * jumps into a Latin run.
 */
export function Inlines({ inlines }: { inlines: Inline[] }): React.JSX.Element {
  return (
    <>
      {inlines.map((part, index) => {
        const key = `${part.type}-${String(index)}`;
        switch (part.type) {
          case "text":
            return <span key={key}>{part.text}</span>;
          case "bold":
            return (
              <strong key={key} className="font-semibold text-fg">
                {part.text}
              </strong>
            );
          case "italic":
            return (
              <em key={key} className="italic">
                {part.text}
              </em>
            );
          case "inlineCode":
            return (
              <code
                key={key}
                dir="ltr"
                className="rounded-sm bg-surface-2 px-1.5 py-0.5 font-mono text-[0.9em]"
              >
                {part.text}
              </code>
            );
          case "inlineMath":
            return <InlineMath key={key} latex={part.latex} />;
          case "glossaryTerm":
            return (
              <span
                key={key}
                title={part.canonical}
                className="border-b border-dotted border-accent-fill text-fg"
              >
                {part.term}
              </span>
            );
        }
      })}
    </>
  );
}
