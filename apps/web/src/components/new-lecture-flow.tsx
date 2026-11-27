"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Card, Input, Field } from "@classor/ui";
import { fa } from "@/i18n/fa";
import { apiPost } from "@/lib/api-client";

interface Course {
  id: string;
  title: string;
}

export function NewLectureFlow({
  courses,
}: {
  courses: Course[];
}): React.JSX.Element {
  const router = useRouter();
  const [courseId, setCourseId] = useState(courses[0]?.id ?? "");
  const [newCourseTitle, setNewCourseTitle] = useState("");
  const [lectureTitle, setLectureTitle] = useState("");
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function createCourse(): Promise<void> {
    if (!newCourseTitle.trim()) return;
    setCreating(true);
    setError(null);
    try {
      const result = await apiPost<{ course: Course }>("/api/v1/courses", {
        title: newCourseTitle.trim(),
      });
      setCourseId(result.course.id);
      setNewCourseTitle("");
    } catch (e) {
      setError(e instanceof Error ? e.message : fa.errors.internal);
    } finally {
      setCreating(false);
    }
  }

  async function createLecture(): Promise<void> {
    if (!courseId || !lectureTitle.trim()) return;
    setCreating(true);
    setError(null);
    try {
      const result = await apiPost<{ lecture: { id: string } }>(
        "/api/v1/lectures",
        {
          courseId,
          title: lectureTitle.trim(),
        },
      );
      router.push(`/lectures/${result.lecture.id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : fa.errors.internal);
    } finally {
      setCreating(false);
    }
  }

  return (
    <Card>
      <div className="space-y-4">
        <h2 className="font-display text-lg font-semibold text-fg">
          {fa.lecture.newTitle}
        </h2>
        {courses.length === 0 ? (
          <div className="space-y-3">
            <Field label={fa.course.newTitle}>
              {({ id }) => (
                <Input
                  id={id}
                  value={newCourseTitle}
                  onChange={(e) => {
                    setNewCourseTitle(e.target.value);
                  }}
                  placeholder={fa.course.newPlaceholder}
                />
              )}
            </Field>
            <Button
              onClick={() => {
                void createCourse();
              }}
              loading={creating}
              disabled={!newCourseTitle.trim()}
            >
              {fa.course.create}
            </Button>
          </div>
        ) : (
          <div className="space-y-3">
            <Field label={fa.course.select}>
              {({ id }) => (
                <select
                  id={id}
                  value={courseId}
                  onChange={(e) => {
                    setCourseId(e.target.value);
                  }}
                  className="h-11 w-full rounded-sm border border-border-strong bg-surface px-3 text-base text-fg"
                >
                  {courses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field label={fa.lecture.title}>
              {({ id }) => (
                <Input
                  id={id}
                  value={lectureTitle}
                  onChange={(e) => {
                    setLectureTitle(e.target.value);
                  }}
                  placeholder={fa.lecture.titlePlaceholder}
                />
              )}
            </Field>
            <div className="flex gap-2">
              <Button
                onClick={() => {
                  void createLecture();
                }}
                loading={creating}
                disabled={!lectureTitle.trim()}
              >
                {fa.lecture.create}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setNewCourseTitle("");
                }}
              >
                {fa.course.addNew}
              </Button>
            </div>
            {newCourseTitle === "" && (
              <div className="space-y-2 border-t border-border pt-3">
                <Field label={fa.course.newTitle}>
                  {({ id }) => (
                    <Input
                      id={id}
                      value={newCourseTitle}
                      onChange={(e) => {
                        setNewCourseTitle(e.target.value);
                      }}
                      placeholder={fa.course.newPlaceholder}
                    />
                  )}
                </Field>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    void createCourse();
                  }}
                  loading={creating}
                  disabled={!newCourseTitle.trim()}
                >
                  {fa.course.create}
                </Button>
              </div>
            )}
          </div>
        )}
        {error && <p className="text-sm text-danger">{error}</p>}
      </div>
    </Card>
  );
}
