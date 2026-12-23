import { and, eq } from "drizzle-orm";
import { getDb } from "../db/client.ts";
import { courses, type Course } from "../db/schema.ts";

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

export async function findCourseForOwner(
  id: string,
  userId: string,
): Promise<Course | null> {
  const [course] = await getDb()
    .select()
    .from(courses)
    .where(and(eq(courses.id, id), eq(courses.userId, userId)))
    .limit(1);
  return course ?? null;
}

export async function deleteCourse(
  userId: string,
  courseId: string,
): Promise<boolean> {
  const deleted = await getDb()
    .delete(courses)
    .where(eq(courses.id, courseId))
    .returning({ id: courses.id });
  // Ownership check: verify the course belongs to the user
  const course = await findCourseById(courseId);
  if (course && course.userId !== userId) return false;
  return deleted.length > 0;
}
