"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { BookMarked, Check, Pencil, Plus, Trash2, X } from "lucide-react";
import {
  Badge,
  Button,
  buttonClass,
  Card,
  Dialog,
  EmptyState,
  ErrorState,
  Field,
  Input,
  Skeleton,
  useToast,
} from "@classor/ui";
import { fa } from "@/i18n/fa";
import {
  ApiClientError,
  apiDelete,
  apiGet,
  apiPatch,
  apiPost,
} from "@/lib/api-client";
import { parseMisTranscriptions } from "@/lib/glossary-text";

interface CourseOption {
  id: string;
  title: string;
}

interface GlossaryTerm {
  id: string;
  courseId: string;
  canonical: string;
  misTranscriptions: string[];
}

interface GlossaryEditorProps {
  courses: CourseOption[];
  initialCourseId: string;
}

function errorMessage(caught: unknown): string {
  if (caught instanceof ApiClientError) {
    if (caught.code === "GLOSSARY_TERM_EXISTS") return fa.glossary.exists;
    return caught.message;
  }
  return fa.errors.internal;
}

export function GlossaryEditor({
  courses,
  initialCourseId,
}: GlossaryEditorProps): React.JSX.Element {
  const { toast } = useToast();
  const [courseId, setCourseId] = useState(initialCourseId);
  const [terms, setTerms] = useState<GlossaryTerm[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [canonical, setCanonical] = useState("");
  const [misInput, setMisInput] = useState("");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editCanonical, setEditCanonical] = useState("");
  const [editMisInput, setEditMisInput] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<GlossaryTerm | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const load = useCallback(async (targetCourseId: string): Promise<void> => {
    if (!targetCourseId) {
      setTerms([]);
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const data = await apiGet<{ terms: GlossaryTerm[] }>(
        `/api/v1/glossary?courseId=${encodeURIComponent(targetCourseId)}`,
      );
      setTerms(data.terms);
    } catch (caught) {
      setLoadError(
        caught instanceof ApiClientError
          ? caught.message
          : fa.glossary.loadFailed,
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const handle = setTimeout(() => {
      void load(courseId);
    }, 0);
    return () => {
      clearTimeout(handle);
    };
  }, [courseId, load]);

  function selectCourse(nextCourseId: string): void {
    setCourseId(nextCourseId);
    setEditingId(null);
    setTerms([]);
    setLoadError(null);
    setFormError(null);
  }

  const selectedCourse = useMemo(
    () => courses.find((course) => course.id === courseId) ?? null,
    [courses, courseId],
  );

  async function addTerm(): Promise<void> {
    const value = canonical.trim();
    if (!value || !courseId || saving) return;
    setSaving(true);
    setFormError(null);
    try {
      const data = await apiPost<{ term: GlossaryTerm }>("/api/v1/glossary", {
        courseId,
        canonical: value,
        misTranscriptions: parseMisTranscriptions(misInput),
      });
      setTerms((current) => [...current, data.term]);
      setCanonical("");
      setMisInput("");
      toast({ title: fa.glossary.added, variant: "success" });
    } catch (caught) {
      setFormError(errorMessage(caught));
    } finally {
      setSaving(false);
    }
  }

  function startEdit(term: GlossaryTerm): void {
    setEditingId(term.id);
    setEditCanonical(term.canonical);
    setEditMisInput(term.misTranscriptions.join("، "));
    setEditError(null);
    setFormError(null);
  }

  function cancelEdit(): void {
    setEditingId(null);
    setEditCanonical("");
    setEditMisInput("");
    setEditError(null);
  }

  async function saveEdit(termId: string): Promise<void> {
    const value = editCanonical.trim();
    if (!value || savingEdit) return;
    setSavingEdit(true);
    setEditError(null);
    try {
      const data = await apiPatch<{ term: GlossaryTerm }>(
        `/api/v1/glossary/${termId}`,
        {
          canonical: value,
          misTranscriptions: parseMisTranscriptions(editMisInput),
        },
      );
      setTerms((current) =>
        current.map((term) => (term.id === termId ? data.term : term)),
      );
      cancelEdit();
      toast({ title: fa.glossary.updated, variant: "success" });
    } catch (caught) {
      setEditError(errorMessage(caught));
    } finally {
      setSavingEdit(false);
    }
  }

  async function confirmDelete(): Promise<void> {
    if (!pendingDelete || deletingId) return;
    const term = pendingDelete;
    setDeletingId(term.id);
    setDeleteError(null);
    try {
      await apiDelete<{ deleted: boolean }>(`/api/v1/glossary/${term.id}`);
      setTerms((current) => current.filter((item) => item.id !== term.id));
      setPendingDelete(null);
      toast({ title: fa.glossary.deleted, variant: "success" });
    } catch (caught) {
      setDeleteError(errorMessage(caught));
    } finally {
      setDeletingId(null);
    }
  }

  if (courses.length === 0) {
    return (
      <div className="space-y-6">
        <header className="space-y-1">
          <h1 className="font-display text-xl font-semibold text-fg">
            {fa.glossary.title}
          </h1>
          <p className="text-sm text-fg-secondary">{fa.glossary.subtitle}</p>
        </header>
        <EmptyState
          icon={BookMarked}
          title={fa.glossary.noCoursesTitle}
          body={fa.glossary.noCourses}
          action={
            <Link href="/dashboard" className={buttonClass()}>
              {fa.lecture.backToDashboard}
            </Link>
          }
        />
      </div>
    );
  }

  const misPreview = parseMisTranscriptions(misInput);

  return (
    <div className="space-y-6">
      <header className="space-y-1 print-hide">
        <h1 className="font-display text-xl font-semibold text-fg">
          {fa.glossary.title}
        </h1>
        <p className="text-sm text-fg-secondary">{fa.glossary.subtitle}</p>
      </header>

      <Card className="space-y-3">
        <Field label={fa.glossary.selectCourse}>
          {({ id }) => (
            <select
              id={id}
              value={courseId}
              onChange={(event) => {
                selectCourse(event.target.value);
              }}
              className="h-11 w-full rounded-sm border border-border-strong bg-surface px-3 text-base text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            >
              {courses.map((course) => (
                <option key={course.id} value={course.id}>
                  {course.title}
                </option>
              ))}
            </select>
          )}
        </Field>
      </Card>

      <Card className="space-y-4">
        <h2 className="flex items-center gap-2 font-display text-base font-semibold text-fg">
          <Plus
            size={18}
            strokeWidth={1.5}
            aria-hidden
            className="text-accent"
          />
          {fa.glossary.addTitle}
        </h2>
        <div className="grid gap-3 md:grid-cols-2">
          <Field
            label={fa.glossary.canonical}
            error={
              formError && !canonical.trim()
                ? fa.glossary.formInvalid
                : undefined
            }
          >
            {({ id, describedBy }) => (
              <Input
                id={id}
                aria-describedby={describedBy}
                value={canonical}
                onChange={(event) => {
                  setCanonical(event.target.value);
                }}
                placeholder={fa.glossary.canonicalPlaceholder}
                onKeyDown={(event) => {
                  if (event.key === "Enter") void addTerm();
                }}
              />
            )}
          </Field>
          <Field
            label={fa.glossary.misTranscriptions}
            hint={fa.glossary.misSeparatorHint}
          >
            {({ id, describedBy }) => (
              <Input
                id={id}
                aria-describedby={describedBy}
                value={misInput}
                onChange={(event) => {
                  setMisInput(event.target.value);
                }}
                placeholder={fa.glossary.misPlaceholder}
                onKeyDown={(event) => {
                  if (event.key === "Enter") void addTerm();
                }}
              />
            )}
          </Field>
        </div>
        {misPreview.length > 0 && (
          <div className="flex flex-wrap gap-1.5" aria-hidden>
            {misPreview.map((item) => (
              <Badge key={item} variant="neutral">
                {item}
              </Badge>
            ))}
          </div>
        )}
        {formError && (
          <p role="alert" className="text-sm text-danger">
            {formError}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <Button
            onClick={() => {
              void addTerm();
            }}
            loading={saving}
            disabled={!canonical.trim() || !courseId}
          >
            <Plus size={16} strokeWidth={1.5} aria-hidden />
            {fa.glossary.add}
          </Button>
          {selectedCourse && (
            <span className="text-xs text-fg-muted">
              {selectedCourse.title}
            </span>
          )}
        </div>
      </Card>

      <section className="space-y-3" aria-label={fa.glossary.listTitle}>
        <h2 className="flex items-center gap-2 font-display text-base font-semibold text-fg">
          <BookMarked
            size={18}
            strokeWidth={1.5}
            aria-hidden
            className="text-accent"
          />
          {fa.glossary.listTitle}
          {!loading && !loadError && (
            <Badge variant="neutral">
              {new Intl.NumberFormat("fa-IR").format(terms.length)}
            </Badge>
          )}
        </h2>

        {loading && (
          <div className="space-y-2" aria-busy="true">
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
          </div>
        )}

        {!loading && loadError && (
          <ErrorState
            title={fa.glossary.loadFailed}
            body={loadError}
            action={
              <Button
                variant="secondary"
                onClick={() => {
                  void load(courseId);
                }}
              >
                {fa.common.retry}
              </Button>
            }
          />
        )}

        {!loading && !loadError && terms.length === 0 && (
          <p className="rounded-md border border-dashed border-border bg-surface px-4 py-6 text-center text-sm text-fg-secondary">
            {fa.glossary.empty}
          </p>
        )}

        {!loading && !loadError && terms.length > 0 && (
          <ul className="space-y-2">
            {terms.map((term) => {
              const editing = editingId === term.id;
              return (
                <li key={term.id}>
                  <Card className="space-y-3">
                    {editing ? (
                      <div className="space-y-3">
                        <h3 className="text-sm font-medium text-fg">
                          {fa.glossary.editTitle}
                        </h3>
                        <div className="grid gap-3 md:grid-cols-2">
                          <Field
                            label={fa.glossary.canonical}
                            error={
                              editError && !editCanonical.trim()
                                ? fa.glossary.formInvalid
                                : undefined
                            }
                          >
                            {({ id, describedBy }) => (
                              <Input
                                id={id}
                                autoFocus
                                aria-describedby={describedBy}
                                value={editCanonical}
                                onChange={(event) => {
                                  setEditCanonical(event.target.value);
                                }}
                                onKeyDown={(event) => {
                                  if (event.key === "Enter")
                                    void saveEdit(term.id);
                                  if (event.key === "Escape") cancelEdit();
                                }}
                              />
                            )}
                          </Field>
                          <Field
                            label={fa.glossary.misTranscriptions}
                            hint={fa.glossary.misSeparatorHint}
                          >
                            {({ id, describedBy }) => (
                              <Input
                                id={id}
                                aria-describedby={describedBy}
                                value={editMisInput}
                                onChange={(event) => {
                                  setEditMisInput(event.target.value);
                                }}
                                onKeyDown={(event) => {
                                  if (event.key === "Enter")
                                    void saveEdit(term.id);
                                  if (event.key === "Escape") cancelEdit();
                                }}
                              />
                            )}
                          </Field>
                        </div>
                        {editError && (
                          <p role="alert" className="text-sm text-danger">
                            {editError}
                          </p>
                        )}
                        <div className="flex flex-wrap gap-2">
                          <Button
                            size="sm"
                            loading={savingEdit}
                            disabled={!editCanonical.trim()}
                            onClick={() => {
                              void saveEdit(term.id);
                            }}
                          >
                            <Check size={16} strokeWidth={1.5} aria-hidden />
                            {fa.glossary.update}
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={savingEdit}
                            onClick={cancelEdit}
                          >
                            <X size={16} strokeWidth={1.5} aria-hidden />
                            {fa.glossary.cancel}
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <p className="break-words text-sm font-medium text-fg">
                            {term.canonical}
                          </p>
                          {term.misTranscriptions.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-xs text-fg-muted">
                                {fa.glossary.misTranscriptions}:
                              </span>
                              {term.misTranscriptions.map((mis) => (
                                <Badge key={mis} variant="neutral">
                                  {mis}
                                </Badge>
                              ))}
                            </div>
                          )}
                        </div>
                        <div className="flex shrink-0 gap-1">
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              startEdit(term);
                            }}
                            aria-label={`${fa.glossary.edit} ${term.canonical}`}
                          >
                            <Pencil size={15} strokeWidth={1.5} aria-hidden />
                            {fa.glossary.edit}
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              setDeleteError(null);
                              setPendingDelete(term);
                            }}
                            aria-label={`${fa.glossary.delete} ${term.canonical}`}
                          >
                            <Trash2
                              size={15}
                              strokeWidth={1.5}
                              aria-hidden
                              className="text-danger"
                            />
                            {fa.glossary.delete}
                          </Button>
                        </div>
                      </div>
                    )}
                  </Card>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <Dialog
        open={pendingDelete !== null}
        onOpenChange={(open) => {
          if (!open) {
            setPendingDelete(null);
            setDeleteError(null);
          }
        }}
        title={fa.glossary.deleteDialogTitle}
        description={fa.glossary.deleteDialogBody}
        closeLabel={fa.common.close}
      >
        {pendingDelete && (
          <p className="mb-3 rounded-sm bg-surface-2 px-3 py-2 text-sm font-medium text-fg">
            {pendingDelete.canonical}
          </p>
        )}
        {deleteError && (
          <p role="alert" className="mb-3 text-sm text-danger">
            {deleteError}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <Button
            variant="ghost"
            disabled={deletingId !== null}
            onClick={() => {
              setPendingDelete(null);
              setDeleteError(null);
            }}
          >
            {fa.glossary.deleteDialogCancel}
          </Button>
          <Button
            variant="danger"
            loading={deletingId !== null}
            onClick={() => {
              void confirmDelete();
            }}
          >
            {fa.glossary.deleteDialogConfirm}
          </Button>
        </div>
      </Dialog>
    </div>
  );
}
