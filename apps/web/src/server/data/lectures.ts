import { and, eq } from "drizzle-orm";
import { getDb } from "../db/client.ts";
import {
  courses,
  lectureSessions,
  type Course,
  type LectureSession,
} from "../db/schema.ts";

export async function createCourse(
  userId: string,
  title: string,
): Promise<Course> {
  const [course] = await getDb()
    .insert(courses)
    .values({ userId, title })
    .returning();
  if (!course) throw new Error("insert returned no row");
  return course;
}

export async function listCoursesForUser(userId: string): Promise<Course[]> {
  return getDb().select().from(courses).where(eq(courses.userId, userId));
}

export async function findCourseById(id: string): Promise<Course | null> {
  const [course] = await getDb()
    .select()
    .from(courses)
    .where(eq(courses.id, id))
    .limit(1);
  return course ?? null;
}

export async function deleteCourse(
  userId: string,
  courseId: string,
): Promise<boolean> {
  const course = await findCourseById(courseId);
  if (!course || course.userId !== userId) return false;
  const deleted = await getDb()
    .delete(courses)
    .where(and(eq(courses.id, courseId), eq(courses.userId, userId)))
    .returning({ id: courses.id });
  return deleted.length > 0;
}

export async function createLecture(
  userId: string,
  courseId: string,
  title: string,
): Promise<LectureSession> {
  const [lecture] = await getDb()
    .insert(lectureSessions)
    .values({ userId, courseId, title })
    .returning();
  if (!lecture) throw new Error("insert returned no row");
  return lecture;
}

export async function findLectureById(
  id: string,
): Promise<LectureSession | null> {
  const [lecture] = await getDb()
    .select()
    .from(lectureSessions)
    .where(eq(lectureSessions.id, id))
    .limit(1);
  return lecture ?? null;
}

export async function listLecturesForUser(
  userId: string,
): Promise<LectureSession[]> {
  return getDb()
    .select()
    .from(lectureSessions)
    .where(eq(lectureSessions.userId, userId));
}

export async function listLecturesForCourse(
  courseId: string,
): Promise<LectureSession[]> {
  return getDb()
    .select()
    .from(lectureSessions)
    .where(eq(lectureSessions.courseId, courseId));
}

export async function updateLectureStatus(
  lectureId: string,
  status: string,
  durationMs?: number,
): Promise<void> {
  await getDb()
    .update(lectureSessions)
    .set({ status, ...(durationMs !== undefined ? { durationMs } : {}) })
    .where(eq(lectureSessions.id, lectureId));
}

export async function updateLectureStatusForOwner(
  userId: string,
  lectureId: string,
  status: string,
  durationMs?: number,
): Promise<boolean> {
  const updated = await getDb()
    .update(lectureSessions)
    .set({
      status,
      ...(durationMs !== undefined ? { durationMs } : {}),
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(lectureSessions.id, lectureId),
        eq(lectureSessions.userId, userId),
      ),
    )
    .returning({ id: lectureSessions.id });
  return updated.length > 0;
}

export async function deleteLecture(
  userId: string,
  lectureId: string,
): Promise<boolean> {
  const lecture = await findLectureById(lectureId);
  if (!lecture || lecture.userId !== userId) return false;
  const deleted = await getDb()
    .delete(lectureSessions)
    .where(
      and(
        eq(lectureSessions.id, lectureId),
        eq(lectureSessions.userId, userId),
      ),
    )
    .returning({ id: lectureSessions.id });
  return deleted.length > 0;
}

export async function findLectureWithOwner(
  lectureId: string,
  userId: string,
): Promise<LectureSession | null> {
  const [lecture] = await getDb()
    .select()
    .from(lectureSessions)
    .where(
      and(
        eq(lectureSessions.id, lectureId),
        eq(lectureSessions.userId, userId),
      ),
    )
    .limit(1);
  return lecture ?? null;
}
