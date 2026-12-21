"use client";

import { useCallback, useEffect, useState } from "react";
import { Button, Card, Input, Field } from "@classor/ui";
import { fa } from "@/i18n/fa";
import { apiPost } from "@/lib/api-client";

interface Term {
  id: string;
  canonical: string;
  misTranscriptions: string[];
}

export default function GlossaryPage(): React.JSX.Element {
  const [courseId, setCourseId] = useState("");
  const [terms, setTerms] = useState<Term[]>([]);
  const [canonical, setCanonical] = useState("");
  const [misInput, setMisInput] = useState("");
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (): Promise<void> => {
    if (!courseId) return;
    const res = await fetch(`/api/v1/glossary?courseId=${courseId}`, {
      cache: "no-store",
    });
    if (res.ok) {
      const data = (await res.json()) as { terms: Term[] };
      setTerms(data.terms);
    }
  }, [courseId]);

  useEffect(() => {
    const handle = setTimeout(() => {
      void load();
    }, 0);
    return () => {
      clearTimeout(handle);
    };
  }, [courseId, load]);

  async function add(): Promise<void> {
    if (!canonical.trim() || !courseId) return;
    setError(null);
    try {
      const mis = misInput
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      await apiPost("/api/v1/glossary", {
        courseId,
        canonical: canonical.trim(),
        misTranscriptions: mis,
      });
      setCanonical("");
      setMisInput("");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : fa.errors.internal);
    }
  }

  async function remove(id: string): Promise<void> {
    await fetch(`/api/v1/glossary?id=${id}`, { method: "DELETE" });
    await load();
  }

  return (
    <div className="mx-auto w-full max-w-3xl space-y-6 px-4 py-6 md:px-6">
      <h1 className="font-display text-xl font-semibold text-fg">
        {fa.glossary.title}
      </h1>
      <Card>
        <div className="space-y-3">
          <Field label={fa.course.select}>
            {({ id }) => (
              <Input
                id={id}
                value={courseId}
                onChange={(e) => {
                  setCourseId(e.target.value);
                }}
                placeholder="شناسهٔ دوره"
              />
            )}
          </Field>
          <div className="grid gap-3 md:grid-cols-2">
            <Field label={fa.glossary.canonical}>
              {({ id }) => (
                <Input
                  id={id}
                  value={canonical}
                  onChange={(e) => {
                    setCanonical(e.target.value);
                  }}
                  placeholder="مثلاً derivative"
                />
              )}
            </Field>
            <Field label={fa.glossary.misTranscriptions}>
              {({ id }) => (
                <Input
                  id={id}
                  value={misInput}
                  onChange={(e) => {
                    setMisInput(e.target.value);
                  }}
                  placeholder="مشتق، درایویتیو"
                />
              )}
            </Field>
          </div>
          <Button
            onClick={() => void add()}
            disabled={!canonical.trim() || !courseId}
          >
            {fa.glossary.add}
          </Button>
          {error && <p className="text-sm text-danger">{error}</p>}
        </div>
      </Card>

      <ul className="space-y-2">
        {terms.map((term) => (
          <li
            key={term.id}
            className="flex items-center justify-between rounded-md border border-border bg-surface px-4 py-3"
          >
            <div>
              <span className="font-medium text-fg">{term.canonical}</span>
              {term.misTranscriptions.length > 0 && (
                <span className="ms-2 text-xs text-fg-muted">
                  ← {term.misTranscriptions.join("، ")}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => void remove(term.id)}
              className="text-xs text-danger hover:underline"
            >
              {fa.common.delete}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
