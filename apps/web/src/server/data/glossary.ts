import { and, eq, sql } from "drizzle-orm";
import { getDb } from "../db/client.ts";
import { courses, glossaryTerms, type GlossaryTerm } from "../db/schema.ts";

export async function listGlossaryForCourse(
  courseId: string,
): Promise<GlossaryTerm[]> {
  return getDb()
    .select()
    .from(glossaryTerms)
    .where(eq(glossaryTerms.courseId, courseId));
}

export async function createGlossaryTerm(
  courseId: string,
  canonical: string,
  misTranscriptions: string[],
): Promise<GlossaryTerm> {
  const [term] = await getDb()
    .insert(glossaryTerms)
    .values({ courseId, canonical, misTranscriptions })
    .returning();
  if (!term) throw new Error("insert returned no row");
  return term;
}

export async function updateGlossaryTerm(
  termId: string,
  canonical: string,
  misTranscriptions: string[],
): Promise<void> {
  await getDb()
    .update(glossaryTerms)
    .set({ canonical, misTranscriptions })
    .where(eq(glossaryTerms.id, termId));
}

export async function deleteGlossaryTerm(termId: string): Promise<void> {
  await getDb().delete(glossaryTerms).where(eq(glossaryTerms.id, termId));
}

export async function findGlossaryTermById(
  id: string,
): Promise<GlossaryTerm | null> {
  const [term] = await getDb()
    .select()
    .from(glossaryTerms)
    .where(eq(glossaryTerms.id, id))
    .limit(1);
  return term ?? null;
}

/** Glossary terms for a course, scoped to the course owner. */
export async function listGlossaryForCourseOwned(
  courseId: string,
  userId: string,
): Promise<GlossaryTerm[]> {
  return getDb()
    .select({ term: glossaryTerms })
    .from(glossaryTerms)
    .innerJoin(courses, eq(glossaryTerms.courseId, courses.id))
    .where(
      and(eq(glossaryTerms.courseId, courseId), eq(courses.userId, userId)),
    )
    .then((rows) => rows.map((row) => row.term));
}

export async function createGlossaryTermOwned(
  userId: string,
  courseId: string,
  canonical: string,
  misTranscriptions: string[],
): Promise<GlossaryTerm | null> {
  const [course] = await getDb()
    .select({ id: courses.id })
    .from(courses)
    .where(and(eq(courses.id, courseId), eq(courses.userId, userId)))
    .limit(1);
  if (!course) return null;
  const [term] = await getDb()
    .insert(glossaryTerms)
    .values({ courseId, canonical, misTranscriptions })
    .returning();
  return term ?? null;
}

export async function updateGlossaryTermOwned(
  userId: string,
  termId: string,
  canonical: string,
  misTranscriptions: string[],
): Promise<GlossaryTerm | null> {
  const [owned] = await getDb()
    .select({ id: glossaryTerms.id })
    .from(glossaryTerms)
    .innerJoin(courses, eq(glossaryTerms.courseId, courses.id))
    .where(and(eq(glossaryTerms.id, termId), eq(courses.userId, userId)))
    .limit(1);
  if (!owned) return null;
  const [term] = await getDb()
    .update(glossaryTerms)
    .set({ canonical, misTranscriptions, updatedAt: new Date() })
    .where(eq(glossaryTerms.id, termId))
    .returning();
  return term ?? null;
}

export async function deleteGlossaryTermOwned(
  userId: string,
  termId: string,
): Promise<boolean> {
  const deleted = await getDb()
    .delete(glossaryTerms)
    .where(
      and(
        eq(glossaryTerms.id, termId),
        sql`exists (
          select 1 from ${courses}
          where ${courses.id} = ${glossaryTerms.courseId}
            and ${courses.userId} = ${userId}
        )`,
      ),
    )
    .returning({ id: glossaryTerms.id });
  return deleted.length > 0;
}
