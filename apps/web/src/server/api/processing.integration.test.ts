import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { hashPassword } from "../auth/password.ts";
import { createSession } from "../data/sessions.ts";
import { generateOpaqueToken, hashToken } from "../auth/tokens.ts";
import { createUser } from "../data/users.ts";
import { createCourse } from "../data/courses.ts";
import { createLecture } from "../data/lectures.ts";
import { applyTestDatabaseUrl, testDb } from "../../test/db.ts";
import { getRedis } from "../auth/rate-limit.ts";
import { SESSION_COOKIE } from "../auth/session.ts";
import {
  audioFiles,
  glossaryTerms,
  lectureSessions,
  processingJobs,
  transcriptSegments,
} from "../db/schema.ts";
import {
  GET as internalJobGet,
  PATCH as internalJobPatch,
  POST as internalJobClaim,
  PUT as internalTranscriptPut,
} from "../../app/api/v1/internal/processing/jobs/[jobId]/route.ts";
import { POST as internalJobComplete } from "../../app/api/v1/internal/processing/jobs/[jobId]/complete/route.ts";
import { POST as internalJobFail } from "../../app/api/v1/internal/processing/jobs/[jobId]/fail/route.ts";
import { POST as retentionCleanup } from "../../app/api/v1/internal/retention/cleanup/route.ts";
import { POST as retryPost } from "../../app/api/v1/lectures/[id]/retry/route.ts";
import { POST as cancelPost } from "../../app/api/v1/lectures/[id]/cancel/route.ts";
import { PATCH as segmentPatch } from "../../app/api/v1/lectures/[id]/transcript/segments/[segmentId]/route.ts";
import {
  GET as glossaryGet,
  POST as glossaryPost,
} from "../../app/api/v1/glossary/route.ts";
import {
  DELETE as glossaryDelete,
  PATCH as glossaryPatch,
} from "../../app/api/v1/glossary/[id]/route.ts";
import { GET as transcriptGet } from "../../app/api/v1/lectures/[id]/transcript/route.ts";
import { canAdvanceJobStatus } from "../data/processing-jobs.ts";

const s3mocks = vi.hoisted(() => ({
  deleteObject: vi.fn(() => Promise.resolve(undefined)),
}));
const enqueue = vi.hoisted(() =>
  vi.fn(() => Promise.resolve({ queued: true })),
);

vi.mock("@/server/storage/s3", () => ({
  getSignedInternalAudioUrl: vi.fn(() =>
    Promise.resolve("https://storage.test/internal-signed?token=1"),
  ),
  deleteObject: s3mocks.deleteObject,
}));

vi.mock("@/server/processing/client", () => ({
  enqueueLectureJob: enqueue,
}));

applyTestDatabaseUrl();
const db = testDb();
const ORIGIN = "http://localhost:3000";
const INTERNAL_TOKEN = process.env.PROCESSING_INTERNAL_TOKEN ?? "";
const SEGMENTS = [
  { startMs: 0, endMs: 3000, text: "پشته یک ساختمان دادهٔ LIFO است." },
  {
    startMs: 3000,
    endMs: 6000,
    text: "عملیات push و pop داریم.",
    confidence: 0.9,
    uncertain: true,
  },
];

interface Actor {
  userId: string;
  cookie: string;
  courseId: string;
  lectureId: string;
  audioFileId: string;
  jobId: string;
}

async function makeActor(label: string): Promise<Actor> {
  const user = await createUser(
    `${label}@example.test`,
    await hashPassword("correct horse battery staple"),
  );
  const token = generateOpaqueToken();
  await createSession(user.id, hashToken(token), new Date(Date.now() + 60_000));
  const course = await createCourse(user.id, "ساختمان داده");
  const lecture = await createLecture(user.id, course.id, "جلسهٔ پشته");
  const [audio] = await db
    .insert(audioFiles)
    .values({
      lectureSessionId: lecture.id,
      storageKey: `lectures/${lecture.id}/audio.m4a`,
      originalFilename: "lecture.m4a",
      mimeType: "audio/mp4",
      sizeBytes: 1_000_000,
      durationMs: 600_000,
      status: "uploaded",
      uploadedAt: new Date(),
    })
    .returning();
  if (!audio) throw new Error("audio insert failed");
  await db.insert(glossaryTerms).values({
    courseId: course.id,
    canonical: "درخت دودویی جستجو",
    misTranscriptions: ["درخت دو دویی جستجو"],
  });
  const [job] = await db
    .insert(processingJobs)
    .values({ lectureSessionId: lecture.id })
    .returning();
  if (!job) throw new Error("job insert failed");
  return {
    userId: user.id,
    cookie: `${SESSION_COOKIE}=${token}`,
    courseId: course.id,
    lectureId: lecture.id,
    audioFileId: audio.id,
    jobId: job.id,
  };
}

function userRequest(
  method: string,
  path: string,
  options: { cookie?: string; body?: unknown } = {},
): Request {
  const headers: Record<string, string> = { Origin: ORIGIN };
  if (options.cookie) headers.Cookie = options.cookie;
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  return new Request(`${ORIGIN}${path}`, {
    method,
    headers,
    ...(options.body !== undefined
      ? { body: JSON.stringify(options.body) }
      : {}),
  });
}

function internalRequest(
  method: string,
  path: string,
  options: { body?: unknown; token?: string | null } = {},
): Request {
  const headers: Record<string, string> = {};
  const token = options.token === undefined ? INTERNAL_TOKEN : options.token;
  if (token !== null) headers["X-Internal-Token"] = token;
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  return new Request(`${ORIGIN}${path}`, {
    method,
    headers,
    ...(options.body !== undefined
      ? { body: JSON.stringify(options.body) }
      : {}),
  });
}

async function json(response: Response): Promise<Record<string, unknown>> {
  return (await response.json()) as Record<string, unknown>;
}

async function errorCode(response: Response): Promise<string> {
  const body = await json(response);
  return (body.error as { code: string }).code;
}

function jobParams(jobId: string) {
  return { params: Promise.resolve({ jobId }) };
}

async function claim(
  actor: Actor,
  workerId = "worker-test",
): Promise<Response> {
  return internalJobClaim(
    internalRequest("POST", `/api/v1/internal/processing/jobs/${actor.jobId}`, {
      body: { workerId },
    }),
    jobParams(actor.jobId),
  );
}

async function patch(
  actor: Actor,
  body: Record<string, unknown>,
): Promise<Response> {
  return internalJobPatch(
    internalRequest(
      "PATCH",
      `/api/v1/internal/processing/jobs/${actor.jobId}`,
      {
        body,
      },
    ),
    jobParams(actor.jobId),
  );
}

async function putTranscript(
  actor: Actor,
  version: "raw" | "corrected",
  segments: unknown = SEGMENTS,
): Promise<Response> {
  return internalTranscriptPut(
    internalRequest(
      "PUT",
      `/api/v1/internal/processing/jobs/${actor.jobId}?version=${version}`,
      { body: { language: "fa", segments } },
    ),
    jobParams(actor.jobId),
  );
}

async function complete(actor: Actor): Promise<Response> {
  return internalJobComplete(
    internalRequest(
      "POST",
      `/api/v1/internal/processing/jobs/${actor.jobId}/complete`,
    ),
    jobParams(actor.jobId),
  );
}

async function fail(
  actor: Actor,
  options: { deadLettered?: boolean; code?: string } = {},
): Promise<Response> {
  return internalJobFail(
    internalRequest(
      "POST",
      `/api/v1/internal/processing/jobs/${actor.jobId}/fail`,
      {
        body: {
          code: options.code ?? "TRANSCRIPTION_FAILED",
          reason: "پردازش این جلسه ناموفق بود. دوباره تلاش کن.",
          detail: "test failure",
          deadLettered: options.deadLettered ?? false,
        },
      },
    ),
    jobParams(actor.jobId),
  );
}

async function readJob(actor: Actor) {
  const job = await db.query.processingJobs.findFirst({
    where: (table, { eq: eqOp }) => eqOp(table.id, actor.jobId),
  });
  if (!job) throw new Error("job missing");
  return job;
}

beforeEach(async () => {
  await db.execute(sql`TRUNCATE app.users CASCADE`);
  await getRedis().flushdb();
  s3mocks.deleteObject.mockClear();
  enqueue.mockReset();
  enqueue.mockResolvedValue({ queued: true });
});

describe("job state machine and internal callbacks", () => {
  it("requires the shared internal token on every internal route", async () => {
    const actor = await makeActor("alice");
    const missing = await internalJobGet(
      internalRequest(
        "GET",
        `/api/v1/internal/processing/jobs/${actor.jobId}`,
        {
          token: null,
        },
      ),
      jobParams(actor.jobId),
    );
    expect(missing.status).toBe(403);
    const wrong = await internalJobClaim(
      internalRequest(
        "POST",
        `/api/v1/internal/processing/jobs/${actor.jobId}`,
        {
          token: "wrong-token",
          body: { workerId: "w" },
        },
      ),
      jobParams(actor.jobId),
    );
    expect(wrong.status).toBe(403);
    const cleanup = await retentionCleanup(
      internalRequest("POST", `/api/v1/internal/retention/cleanup`, {
        token: null,
      }),
    );
    expect(cleanup.status).toBe(403);
  });

  it("claim is atomic, advances through stages, stores both transcripts, and completes", async () => {
    const actor = await makeActor("alice");

    const claimed = await claim(actor);
    expect(claimed.status).toBe(200);
    const bundle = await json(claimed);
    expect(bundle).toMatchObject({
      audioUrl: "https://storage.test/internal-signed?token=1",
      glossary: [["درخت دودویی جستجو", ["درخت دو دویی جستجو"]]],
      job: { status: "preparing", attemptCount: 1 },
    });

    // A second concurrent claim loses.
    const secondClaim = await claim(actor, "worker-two");
    expect(secondClaim.status).toBe(409);
    expect(await errorCode(secondClaim)).toBe("NOT_CLAIMABLE");

    expect(canAdvanceJobStatus("preparing", "transcribing")).toBe(true);
    expect(canAdvanceJobStatus("correcting", "preparing")).toBe(false);

    const transcribing = await patch(actor, {
      status: "transcribing",
      stage: "transcribing",
      progressPercent: 25,
      checkpoint: { version: 1, chunks: {} },
    });
    expect(transcribing.status).toBe(200);

    const backwards = await patch(actor, { status: "preparing" });
    expect(backwards.status).toBe(409);
    expect(await errorCode(backwards)).toBe("INVALID_TRANSITION");

    // Terminal statuses are not accepted over PATCH.
    for (const status of ["ready", "failed", "cancelled", "uploaded"]) {
      const rejected = await patch(actor, { status });
      expect(rejected.status).toBe(400);
    }

    // Bad timeline is rejected before persistence.
    const badTimeline = await putTranscript(actor, "raw", [
      { startMs: 5000, endMs: 1000, text: "برعکس" },
    ]);
    expect(badTimeline.status).toBe(400);

    const raw = await putTranscript(actor, "raw");
    expect(raw.status).toBe(200);
    // Idempotent replace: same version delivered twice does not duplicate rows.
    const rawAgain = await putTranscript(actor, "raw");
    expect(rawAgain.status).toBe(200);

    const correcting = await patch(actor, {
      status: "correcting",
      stage: "correcting",
      progressPercent: 80,
    });
    expect(correcting.status).toBe(200);
    const corrected = await putTranscript(actor, "corrected", [
      { ...SEGMENTS[0], uncertain: false },
      { ...SEGMENTS[1], uncertain: false },
    ]);
    expect(corrected.status).toBe(200);

    const completed = await complete(actor);
    expect(completed.status).toBe(200);
    expect((await json(completed)).job).toMatchObject({
      status: "ready",
      progressPercent: 100,
      stage: "ready",
    });
    const lecture = await db.query.lectureSessions.findFirst({
      where: (table, { eq: eqOp }) => eqOp(table.id, actor.lectureId),
    });
    expect(lecture?.status).toBe("ready");

    // Owner reads both versions with ordered segments.
    for (const version of ["raw", "corrected"] as const) {
      const response = await transcriptGet(
        userRequest(
          "GET",
          `/api/v1/lectures/${actor.lectureId}/transcript?version=${version}`,
          { cookie: actor.cookie },
        ),
        { params: Promise.resolve({ id: actor.lectureId }) },
      );
      const body = await json(response);
      const transcript = body.transcript as { segments: unknown[] };
      expect(transcript.segments).toHaveLength(2);
    }
    const rawRow = await db.query.transcripts.findFirst({
      where: (table, { eq: eqOp, and: andOp }) =>
        andOp(
          eqOp(table.lectureSessionId, actor.lectureId),
          eqOp(table.version, "raw"),
        ),
    });
    if (!rawRow) throw new Error("raw transcript missing");
    const storedSegments = await db
      .select()
      .from(transcriptSegments)
      .where(eq(transcriptSegments.transcriptId, rawRow.id));
    expect(storedSegments).toHaveLength(2);
  });

  it("cancelling stops worker callbacks, cannot be overwritten by complete/fail", async () => {
    const actor = await makeActor("alice");
    await claim(actor);
    const cancel = await cancelPost(
      userRequest("POST", `/api/v1/lectures/${actor.lectureId}/cancel`, {
        cookie: actor.cookie,
        body: {},
      }),
      { params: Promise.resolve({ id: actor.lectureId }) },
    );
    expect(cancel.status).toBe(200);
    expect((await json(cancel)).job).toMatchObject({ status: "cancelled" });

    const progressAfterCancel = await patch(actor, {
      status: "transcribing",
      progressPercent: 50,
    });
    expect(progressAfterCancel.status).toBe(409);
    expect(await errorCode(progressAfterCancel)).toBe("CANCELLED");

    const putAfterCancel = await putTranscript(actor, "raw");
    expect(putAfterCancel.status).toBe(409);

    const completeAfterCancel = await complete(actor);
    expect(completeAfterCancel.status).toBe(200);
    expect((await json(completeAfterCancel)).job).toBeNull();

    const failAfterCancel = await fail(actor);
    expect(failAfterCancel.status).toBe(200);
    expect((await json(failAfterCancel)).job).toBeNull();

    const job = await readJob(actor);
    expect(job.status).toBe("cancelled");
    const lecture = await db.query.lectureSessions.findFirst({
      where: (table, { eq: eqOp }) => eqOp(table.id, actor.lectureId),
    });
    expect(lecture?.status).toBe("cancelled");
    // A cancelled job is not claimable again without a manual retry.
    const reclaim = await claim(actor);
    expect(reclaim.status).toBe(409);
  });

  it("retryable failures can be retried; dead-lettered jobs require manual retry", async () => {
    const actor = await makeActor("alice");
    await claim(actor);
    const failed = await fail(actor, { deadLettered: false });
    expect(failed.status).toBe(200);
    expect((await json(failed)).job).toMatchObject({ status: "failed" });
    expect((await readJob(actor)).deadLetteredAt).toBeNull();

    // Automatic retry can claim the failed, non-dead-lettered job.
    const reclaim = await claim(actor, "worker-retry");
    expect(reclaim.status).toBe(200);
    expect((await json(reclaim)).job).toMatchObject({ attemptCount: 2 });

    // Dead-letter it now.
    await fail(actor, { deadLettered: true });
    const deadClaim = await claim(actor);
    expect(deadClaim.status).toBe(409);
    expect((await readJob(actor)).deadLetteredAt).not.toBeNull();

    // Manual retry resets attempts/dead-letter and re-enqueues.
    const retry = await retryPost(
      userRequest("POST", `/api/v1/lectures/${actor.lectureId}/retry`, {
        cookie: actor.cookie,
        body: {},
      }),
      { params: Promise.resolve({ id: actor.lectureId }) },
    );
    expect(retry.status).toBe(200);
    expect((await json(retry)).job).toMatchObject({
      status: "uploaded",
      attemptCount: 0,
      deadLettered: false,
    });
    expect(enqueue).toHaveBeenCalledTimes(1);
    expect((await claim(actor, "worker-manual")).status).toBe(200);
  });

  it("retry reports 503 and marks failed when processing is unavailable", async () => {
    const actor = await makeActor("alice");
    await claim(actor);
    await fail(actor, { deadLettered: true });
    enqueue.mockResolvedValueOnce({ queued: false });
    const retry = await retryPost(
      userRequest("POST", `/api/v1/lectures/${actor.lectureId}/retry`, {
        cookie: actor.cookie,
        body: {},
      }),
      { params: Promise.resolve({ id: actor.lectureId }) },
    );
    expect(retry.status).toBe(503);
    const job = await readJob(actor);
    expect(job.status).toBe("failed");
    expect(job.deadLetteredAt).not.toBeNull();
  });

  it("retry is rejected for ready jobs and cross-user requests", async () => {
    const alice = await makeActor("alice");
    const bob = await makeActor("bob");
    await claim(alice);
    await patch(alice, { status: "correcting" });
    await complete(alice);

    const retryReady = await retryPost(
      userRequest("POST", `/api/v1/lectures/${alice.lectureId}/retry`, {
        cookie: alice.cookie,
        body: {},
      }),
      { params: Promise.resolve({ id: alice.lectureId }) },
    );
    expect(retryReady.status).toBe(409);
    expect(await errorCode(retryReady)).toBe("JOB_NOT_RETRYABLE");

    const crossCancel = await cancelPost(
      userRequest("POST", `/api/v1/lectures/${alice.lectureId}/cancel`, {
        cookie: bob.cookie,
        body: {},
      }),
      { params: Promise.resolve({ id: alice.lectureId }) },
    );
    expect(crossCancel.status).toBe(401);

    const crossRetry = await retryPost(
      userRequest("POST", `/api/v1/lectures/${alice.lectureId}/retry`, {
        cookie: bob.cookie,
        body: {},
      }),
      { params: Promise.resolve({ id: alice.lectureId }) },
    );
    expect(crossRetry.status).toBe(401);
  });
});

describe("transcript editing and glossary ownership", () => {
  it("lets only the owner edit a segment and keeps full text in sync", async () => {
    const alice = await makeActor("alice");
    const bob = await makeActor("bob");
    await claim(alice);
    await patch(alice, { status: "transcribing" });
    await putTranscript(alice, "corrected");
    const [firstSegment] = await db
      .select({ id: transcriptSegments.id })
      .from(transcriptSegments)
      .where(eq(transcriptSegments.text, SEGMENTS[0]?.text ?? ""))
      .limit(1);
    if (!firstSegment) throw new Error("segment missing");

    const edit = await segmentPatch(
      userRequest(
        "PATCH",
        `/api/v1/lectures/${alice.lectureId}/transcript/segments/${firstSegment.id}`,
        {
          cookie: alice.cookie,
          body: { text: "پشته یک ساختمان دادهٔ منظم است." },
        },
      ),
      {
        params: Promise.resolve({
          id: alice.lectureId,
          segmentId: firstSegment.id,
        }),
      },
    );
    expect(edit.status).toBe(200);
    expect((await json(edit)).segment).toMatchObject({
      text: "پشته یک ساختمان دادهٔ منظم است.",
      edited: true,
    });

    const transcript = await db.query.transcripts.findFirst({
      where: (table, { eq: eqOp, and: andOp }) =>
        andOp(
          eqOp(table.lectureSessionId, alice.lectureId),
          eqOp(table.version, "corrected"),
        ),
    });
    expect(transcript?.fullText).toContain("منظم است");
    expect(transcript?.fullText).not.toContain("LIFO");

    const crossEdit = await segmentPatch(
      userRequest(
        "PATCH",
        `/api/v1/lectures/${alice.lectureId}/transcript/segments/${firstSegment.id}`,
        { cookie: bob.cookie, body: { text: "دستکاری" } },
      ),
      {
        params: Promise.resolve({
          id: alice.lectureId,
          segmentId: firstSegment.id,
        }),
      },
    );
    expect(crossEdit.status).toBe(401);

    const emptyEdit = await segmentPatch(
      userRequest(
        "PATCH",
        `/api/v1/lectures/${alice.lectureId}/transcript/segments/${firstSegment.id}`,
        { cookie: alice.cookie, body: { text: "   " } },
      ),
      {
        params: Promise.resolve({
          id: alice.lectureId,
          segmentId: firstSegment.id,
        }),
      },
    );
    expect(emptyEdit.status).toBe(400);
  });

  it("rejects edits to raw transcript segments", async () => {
    const alice = await makeActor("alice");
    await claim(alice);
    await patch(alice, { status: "transcribing" });
    const raw = await putTranscript(alice, "raw");
    expect(raw.status).toBe(200);
    const rawRow = await db.query.transcripts.findFirst({
      where: (table, { eq: eqOp, and: andOp }) =>
        andOp(
          eqOp(table.lectureSessionId, alice.lectureId),
          eqOp(table.version, "raw"),
        ),
    });
    if (!rawRow) throw new Error("raw transcript missing");
    const [rawSegment] = await db
      .select()
      .from(transcriptSegments)
      .where(eq(transcriptSegments.transcriptId, rawRow.id))
      .limit(1);
    if (!rawSegment) throw new Error("raw segment missing");

    const edit = await segmentPatch(
      userRequest(
        "PATCH",
        `/api/v1/lectures/${alice.lectureId}/transcript/segments/${rawSegment.id}`,
        { cookie: alice.cookie, body: { text: "دستکاری متن خام" } },
      ),
      {
        params: Promise.resolve({
          id: alice.lectureId,
          segmentId: rawSegment.id,
        }),
      },
    );
    expect(edit.status).toBe(404);
    const [after] = await db
      .select()
      .from(transcriptSegments)
      .where(eq(transcriptSegments.id, rawSegment.id))
      .limit(1);
    expect(after?.text).toBe(rawSegment.text);
    expect(after?.edited).toBe(false);
  });

  it("supports scoped glossary CRUD with duplicate and cross-user protection", async () => {
    const alice = await makeActor("alice");
    const bob = await makeActor("bob");

    const list = await glossaryGet(
      userRequest("GET", `/api/v1/glossary?courseId=${alice.courseId}`, {
        cookie: alice.cookie,
      }),
    );
    expect(list.status).toBe(200);
    expect((await json(list)).terms).toHaveLength(1);

    const crossList = await glossaryGet(
      userRequest("GET", `/api/v1/glossary?courseId=${alice.courseId}`, {
        cookie: bob.cookie,
      }),
    );
    expect(crossList.status).toBe(401);

    const created = await glossaryPost(
      userRequest("POST", "/api/v1/glossary", {
        cookie: alice.cookie,
        body: {
          courseId: alice.courseId,
          canonical: "صفت",
          misTranscriptions: ["سیفت", "صفت "],
        },
      }),
    );
    expect(created.status).toBe(201);
    const term = (await json(created)).term as { id: string };
    expect(term.id).toBeTruthy();

    const duplicate = await glossaryPost(
      userRequest("POST", "/api/v1/glossary", {
        cookie: alice.cookie,
        body: { courseId: alice.courseId, canonical: "صفت" },
      }),
    );
    expect(duplicate.status).toBe(409);
    expect(await errorCode(duplicate)).toBe("GLOSSARY_TERM_EXISTS");

    const updated = await glossaryPatch(
      userRequest("PATCH", `/api/v1/glossary/${term.id}`, {
        cookie: alice.cookie,
        body: { canonical: "آرایه", misTranscriptions: ["آرایه"] },
      }),
      { params: Promise.resolve({ id: term.id }) },
    );
    expect(updated.status).toBe(200);
    expect((await json(updated)).term).toMatchObject({
      canonical: "آرایه",
      misTranscriptions: ["آرایه"],
    });

    const crossUpdate = await glossaryPatch(
      userRequest("PATCH", `/api/v1/glossary/${term.id}`, {
        cookie: bob.cookie,
        body: { canonical: "دستکاری", misTranscriptions: [] },
      }),
      { params: Promise.resolve({ id: term.id }) },
    );
    expect(crossUpdate.status).toBe(401);

    const crossDelete = await glossaryDelete(
      userRequest("DELETE", `/api/v1/glossary/${term.id}`, {
        cookie: bob.cookie,
      }),
      { params: Promise.resolve({ id: term.id }) },
    );
    expect(crossDelete.status).toBe(401);

    const deleted = await glossaryDelete(
      userRequest("DELETE", `/api/v1/glossary/${term.id}`, {
        cookie: alice.cookie,
      }),
      { params: Promise.resolve({ id: term.id }) },
    );
    expect(deleted.status).toBe(200);
    const remaining = await db
      .select()
      .from(glossaryTerms)
      .where(eq(glossaryTerms.id, term.id));
    expect(remaining).toHaveLength(0);
  });
});

describe("audio retention cleanup", () => {
  it("deletes expired audio objects once and stamps the lecture", async () => {
    const actor = await makeActor("alice");
    await db
      .update(lectureSessions)
      .set({ audioDeleteAfter: new Date(Date.now() - 60_000) })
      .where(eq(lectureSessions.id, actor.lectureId));
    const first = await retentionCleanup(
      internalRequest("POST", "/api/v1/internal/retention/cleanup"),
    );
    expect(first.status).toBe(200);
    expect(await json(first)).toEqual({
      cleanedLectures: 1,
      deletedObjects: 1,
    });
    expect(s3mocks.deleteObject).toHaveBeenCalledWith(
      `lectures/${actor.lectureId}/audio.m4a`,
    );
    const lecture = await db.query.lectureSessions.findFirst({
      where: (table, { eq: eqOp }) => eqOp(table.id, actor.lectureId),
    });
    expect(lecture?.audioDeletedAt).not.toBeNull();

    s3mocks.deleteObject.mockClear();
    const second = await retentionCleanup(
      internalRequest("POST", "/api/v1/internal/retention/cleanup"),
    );
    expect(await json(second)).toEqual({
      cleanedLectures: 0,
      deletedObjects: 0,
    });
    expect(s3mocks.deleteObject).not.toHaveBeenCalled();
  });
});
