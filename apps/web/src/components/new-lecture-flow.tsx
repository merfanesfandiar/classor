"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Sparkles } from "lucide-react";
import { Button, Card, Field, Input } from "@classor/ui";
import { fa } from "@/i18n/fa";
import { ApiClientError, apiPost } from "@/lib/api-client";

interface CourseOption {
  id: string;
  title: string;
}

export function NewLectureFlow({
  courses,
}: {
  courses: CourseOption[];
}): React.JSX.Element {
  const router = useRouter();
  const [createdCourses, setCreatedCourses] = useState<CourseOption[]>([]);
  const [selectedCourseId, setSelectedCourseId] = useState(
    courses[0]?.id ?? "",
  );
  const [newCourseTitle, setNewCourseTitle] = useState("");
  const [showNewCourse, setShowNewCourse] = useState(courses.length === 0);
  const [lectureTitle, setLectureTitle] = useState("");
  const [creatingCourse, setCreatingCourse] = useState(false);
  const [creatingLecture, setCreatingLecture] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const courseList: CourseOption[] = [
    ...courses,
    ...createdCourses.filter(
      (created) => !courses.some((course) => course.id === created.id),
    ),
  ];
  const courseId =
    selectedCourseId &&
    courseList.some((course) => course.id === selectedCourseId)
      ? selectedCourseId
      : (courseList[0]?.id ?? "");

  function messageFor(caught: unknown): string {
    return caught instanceof ApiClientError
      ? caught.message
      : fa.errors.internal;
  }

  async function createCourse(): Promise<void> {
    const title = newCourseTitle.trim();
    if (!title || creatingCourse) return;
    setCreatingCourse(true);
    setError(null);
    try {
      const result = await apiPost<{ course: CourseOption }>(
        "/api/v1/courses",
        { title },
      );
      setCreatedCourses((current) => [...current, result.course]);
      setSelectedCourseId(result.course.id);
      setNewCourseTitle("");
      setShowNewCourse(false);
    } catch (caught) {
      setError(messageFor(caught));
    } finally {
      setCreatingCourse(false);
    }
  }

  async function createLecture(): Promise<void> {
    const title = lectureTitle.trim();
    if (!courseId || !title || creatingLecture) return;
    setCreatingLecture(true);
    setError(null);
    try {
      const result = await apiPost<{ lecture: { id: string } }>(
        "/api/v1/lectures",
        { courseId, title },
      );
      router.push(`/lectures/${result.lecture.id}`);
    } catch (caught) {
      setError(messageFor(caught));
      setCreatingLecture(false);
    }
  }

  return (
    <Card className="space-y-5 print-hide">
      <div className="flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent">
          <Sparkles size={20} strokeWidth={1.5} aria-hidden />
        </span>
        <div className="space-y-1">
          <h2 className="font-display text-lg font-semibold text-fg">
            {fa.dashboard.newLectureTitle}
          </h2>
          <p className="text-sm text-fg-secondary">
            {fa.dashboard.newLectureSubtitle}
          </p>
        </div>
      </div>

      {courseList.length > 0 && !showNewCourse && (
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_auto] sm:items-end">
          <Field label={fa.course.select}>
            {({ id }) => (
              <select
                id={id}
                value={courseId}
                onChange={(event) => {
                  setSelectedCourseId(event.target.value);
                }}
                className="h-11 w-full rounded-sm border border-border-strong bg-surface px-3 text-base text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
              >
                {courseList.map((course) => (
                  <option key={course.id} value={course.id}>
                    {course.title}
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
                onChange={(event) => {
                  setLectureTitle(event.target.value);
                }}
                placeholder={fa.lecture.titlePlaceholder}
                onKeyDown={(event) => {
                  if (event.key === "Enter") void createLecture();
                }}
              />
            )}
          </Field>
          <Button
            onClick={() => {
              void createLecture();
            }}
            loading={creatingLecture}
            disabled={!lectureTitle.trim() || !courseId}
          >
            <Plus size={16} strokeWidth={1.5} aria-hidden />
            {fa.lecture.create}
          </Button>
        </div>
      )}

      {courseList.length > 0 && !showNewCourse && (
        <button
          type="button"
          onClick={() => {
            setShowNewCourse(true);
          }}
          className="inline-flex items-center gap-1.5 rounded-sm text-sm text-fg-secondary transition-colors hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        >
          <Plus size={14} strokeWidth={1.5} aria-hidden />
          {fa.course.newTitle}
        </button>
      )}

      {showNewCourse && (
        <div className="space-y-3 rounded-md border border-border bg-background p-4">
          <h3 className="text-sm font-medium text-fg">
            {fa.dashboard.newCourseTitle}
          </h3>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="flex-1">
              <Field label={fa.course.newTitle}>
                {({ id }) => (
                  <Input
                    autoFocus
                    id={id}
                    value={newCourseTitle}
                    onChange={(event) => {
                      setNewCourseTitle(event.target.value);
                    }}
                    placeholder={fa.course.newPlaceholder}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") void createCourse();
                    }}
                  />
                )}
              </Field>
            </div>
            <div className="flex gap-2">
              <Button
                variant={courseList.length === 0 ? "primary" : "secondary"}
                onClick={() => {
                  void createCourse();
                }}
                loading={creatingCourse}
                disabled={!newCourseTitle.trim()}
              >
                {fa.course.create}
              </Button>
              {courseList.length > 0 && (
                <Button
                  variant="ghost"
                  onClick={() => {
                    setShowNewCourse(false);
                    setNewCourseTitle("");
                  }}
                  disabled={creatingCourse}
                >
                  {fa.common.cancel}
                </Button>
              )}
            </div>
          </div>
        </div>
      )}

      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </Card>
  );
}
