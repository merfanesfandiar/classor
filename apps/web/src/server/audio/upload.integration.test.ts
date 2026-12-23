import { sql } from "drizzle-orm";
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
  GET as audioGet,
  POST as audioPost,
} from "../../app/api/v1/lectures/[id]/audio/route.ts";
import {
  GET as partsGet,
  POST as partsPost,
} from "../../app/api/v1/lectures/[id]/audio/[audioFileId]/parts/route.ts";
import { POST as completePost } from "../../app/api/v1/lectures/[id]/audio/[audioFileId]/complete/route.ts";
import { DELETE as pendingDelete } from "../../app/api/v1/lectures/[id]/audio/[audioFileId]/route.ts";
import { GET as playbackGet } from "../../app/api/v1/lectures/[id]/audio/playback/route.ts";
import { GET as lectureGet } from "../../app/api/v1/lectures/[id]/route.ts";
import { DELETE as lectureDelete } from "../../app/api/v1/lectures/[id]/route.ts";

const storage = vi.hoisted(() => ({
  uploads: new Map<
    string,
    {
      key: string;
      parts: Map<
        number,
        { partNumber: number; etag: string; sizeBytes: number }
      >;
      completed: boolean;
    }
  >(),
  counter: 0,
  deleted: [] as string[],
  aborted: [] as string[],
}));

const probe = vi.hoisted(() => ({
  result: {
    durationMs: 600_000,
    mimeType: "audio/mp4",
    codec: "aac",
    formatName: "mov",
  },
  error: null as Error | null,
}));

const enqueue = vi.hoisted(() =>
  vi.fn(() => Promise.resolve({ queued: true })),
);

vi.mock("@/server/storage/s3", () => ({
  createMultipartUpload: vi.fn((storageKey: string) => {
    storage.counter += 1;
    const uploadId = `upload-${String(storage.counter)}`;
    storage.uploads.set(uploadId, {
      key: storageKey,
      parts: new Map(),
      completed: false,
    });
    return Promise.resolve(uploadId);
  }),
  signUploadPart: vi.fn((_key: string, uploadId: string, partNumber: number) =>
    Promise.resolve(
      `https://storage.test/${uploadId}/${String(partNumber)}?sig=dev`,
    ),
  ),
  listUploadedParts: vi.fn((_key: string, uploadId: string) => {
    const upload = storage.uploads.get(uploadId);
    if (!upload) return Promise.resolve([]);
    return Promise.resolve([...upload.parts.values()]);
  }),
  completeMultipartUpload: vi.fn((_key: string, uploadId: string) => {
    const upload = storage.uploads.get(uploadId);
    if (!upload) return Promise.reject(new Error("no upload"));
    upload.completed = true;
    return Promise.resolve();
  }),
  abortMultipartUpload: vi.fn((_key: string, uploadId: string) => {
    storage.aborted.push(uploadId);
    storage.uploads.delete(uploadId);
    return Promise.resolve();
  }),
  deleteObject: vi.fn((key: string) => {
    storage.deleted.push(key);
    return Promise.resolve();
  }),
  downloadObjectToFile: vi.fn(() => Promise.resolve(undefined)),
  getSignedAudioUrl: vi.fn(() =>
    Promise.resolve("https://storage.test/play?token=1"),
  ),
  getSignedInternalAudioUrl: vi.fn(() =>
    Promise.resolve("https://storage.test/internal?token=1"),
  ),
  randomStorageKey: vi.fn(
    (lectureId: string, ext: string) => `lectures/${lectureId}/random.${ext}`,
  ),
}));

vi.mock("@/server/audio/probe", () => ({
  probeAudioFile: vi.fn(() => {
    if (probe.error) return Promise.reject(probe.error);
    return Promise.resolve(probe.result);
  }),
}));

vi.mock("@/server/processing/client", () => ({
  enqueueLectureJob: enqueue,
}));

applyTestDatabaseUrl();
const db = testDb();
const ORIGIN = "http://localhost:3000";
const PART_SIZE = 16_777_216;

interface Actor {
  userId: string;
  cookie: string;
  courseId: string;
  lectureId: string;
}

async function makeActor(label: string): Promise<Actor> {
  const user = await createUser(
    `${label}@example.test`,
    await hashPassword("correct horse battery staple"),
  );
  const token = generateOpaqueToken();
  await createSession(user.id, hashToken(token), new Date(Date.now() + 60_000));
  const course = await createCourse(user.id, "ساختمان داده");
  const lecture = await createLecture(user.id, course.id, "جلسهٔ اول");
  return {
    userId: user.id,
    cookie: `${SESSION_COOKIE}=${token}`,
    courseId: course.id,
    lectureId: lecture.id,
  };
}

function request(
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

async function json(response: Response): Promise<Record<string, unknown>> {
  return (await response.json()) as Record<string, unknown>;
}

async function errorCode(response: Response): Promise<string> {
  const body = await json(response);
  return (body.error as { code: string }).code;
}

function createIntent(
  actor: Actor,
  body: unknown = { filename: "lecture.m4a", sizeBytes: PART_SIZE + 1_000_000 },
  lectureId = actor.lectureId,
): Promise<Response> {
  return audioPost(
    request("POST", `/api/v1/lectures/${lectureId}/audio`, {
      cookie: actor.cookie,
      body,
    }),
    { params: Promise.resolve({ id: lectureId }) },
  );
}

async function startUpload(actor: Actor): Promise<{
  audioFileId: string;
  uploadId: string;
  storageKey: string;
}> {
  const response = await createIntent(actor);
  expect(response.status).toBe(201);
  const body = await json(response);
  const upload = body.upload as {
    audioFileId: string;
    partsCount: number;
  };
  const entry = [...storage.uploads.entries()].at(-1);
  if (!entry) throw new Error("no upload recorded");
  return {
    audioFileId: upload.audioFileId,
    uploadId: entry[0],
    storageKey: entry[1].key,
  };
}

function putPart(
  uploadId: string,
  partNumber: number,
  sizeBytes: number,
): void {
  const upload = storage.uploads.get(uploadId);
  if (!upload) throw new Error("missing upload");
  upload.parts.set(partNumber, {
    partNumber,
    etag: `"etag-${String(partNumber)}"`,
    sizeBytes,
  });
}

function params(id: string): { params: Promise<{ id: string }> } {
  return { params: Promise.resolve({ id }) };
}

function audioParams(
  id: string,
  audioFileId: string,
): { params: Promise<{ id: string; audioFileId: string }> } {
  return { params: Promise.resolve({ id, audioFileId }) };
}

beforeEach(async () => {
  await db.execute(sql`TRUNCATE app.users CASCADE`);
  await getRedis().flushdb();
  storage.uploads.clear();
  storage.counter = 0;
  storage.deleted = [];
  storage.aborted = [];
  probe.result = {
    durationMs: 600_000,
    mimeType: "audio/mp4",
    codec: "aac",
    formatName: "mov",
  };
  probe.error = null;
  enqueue.mockReset();
  enqueue.mockResolvedValue({ queued: true });
});

describe("multipart upload API", () => {
  it("creates, resumes, completes an upload and enqueues a job", async () => {
    const actor = await makeActor("alice");
    const { audioFileId, uploadId, storageKey } = await startUpload(actor);
    const expectedSize = PART_SIZE + 1_000_000;

    // Resume status lists missing parts before any upload.
    const initialStatus = await audioGet(
      request("GET", `/api/v1/lectures/${actor.lectureId}/audio`, {
        cookie: actor.cookie,
      }),
      params(actor.lectureId),
    );
    const statusBefore = await json(initialStatus);
    expect(statusBefore.audio).toBeNull();
    expect(statusBefore.pending).toMatchObject({
      audioFileId,
      partsCount: 2,
      uploadedParts: [],
    });

    // Sign only the missing parts.
    const signResponse = await partsPost(
      request(
        "POST",
        `/api/v1/lectures/${actor.lectureId}/audio/${audioFileId}/parts`,
        { cookie: actor.cookie, body: { partNumbers: [1, 2] } },
      ),
      audioParams(actor.lectureId, audioFileId),
    );
    expect(signResponse.status).toBe(200);
    const signed = await json(signResponse);
    expect(signed.parts).toEqual([
      {
        partNumber: 1,
        url: `https://storage.test/${uploadId}/1?sig=dev`,
      },
      {
        partNumber: 2,
        url: `https://storage.test/${uploadId}/2?sig=dev`,
      },
    ]);

    // Part 1 uploaded, part 2 still missing (simulates interrupted upload).
    putPart(uploadId, 1, PART_SIZE);
    const statusResponse = await partsGet(
      request(
        "GET",
        `/api/v1/lectures/${actor.lectureId}/audio/${audioFileId}/parts`,
        { cookie: actor.cookie },
      ),
      audioParams(actor.lectureId, audioFileId),
    );
    const status = await json(statusResponse);
    expect(status.uploadedPartNumbers).toEqual([1]);
    expect(status.missingPartNumbers).toEqual([2]);

    // Completing early fails without losing the pending upload.
    const incomplete = await completePost(
      request(
        "POST",
        `/api/v1/lectures/${actor.lectureId}/audio/${audioFileId}/complete`,
        { cookie: actor.cookie, body: {} },
      ),
      audioParams(actor.lectureId, audioFileId),
    );
    expect(incomplete.status).toBe(400);
    expect(await errorCode(incomplete)).toBe("VALIDATION_FAILED");
    expect(storage.uploads.get(uploadId)?.completed).toBe(false);

    // Resume by uploading the remaining part, then complete.
    putPart(uploadId, 2, expectedSize - PART_SIZE);
    const completed = await completePost(
      request(
        "POST",
        `/api/v1/lectures/${actor.lectureId}/audio/${audioFileId}/complete`,
        { cookie: actor.cookie, body: {} },
      ),
      audioParams(actor.lectureId, audioFileId),
    );
    expect(completed.status).toBe(201);
    const completeBody = await json(completed);
    expect(completeBody).toMatchObject({
      audioFileId,
      durationMs: 600_000,
      job: { status: "uploaded", stage: "uploaded" },
    });
    expect(storage.uploads.get(uploadId)?.completed).toBe(true);
    expect(storageKey).toContain(`lectures/${actor.lectureId}/`);
    expect(enqueue).toHaveBeenCalledTimes(1);
    expect(enqueue).toHaveBeenCalledWith({
      jobId: (completeBody.job as { id: string }).id,
      lectureSessionId: actor.lectureId,
      audioStorageKey: storageKey,
    });

    // Lecture endpoint returns audio + job; playback returns a signed URL.
    const lectureResponse = await lectureGet(
      request("GET", `/api/v1/lectures/${actor.lectureId}`, {
        cookie: actor.cookie,
      }),
      params(actor.lectureId),
    );
    const lectureBody = await json(lectureResponse);
    expect(lectureBody.audio).toMatchObject({
      id: audioFileId,
      status: "uploaded",
    });
    expect(lectureBody.job).toMatchObject({ status: "uploaded" });

    const playback = await playbackGet(
      request("GET", `/api/v1/lectures/${actor.lectureId}/audio/playback`, {
        cookie: actor.cookie,
      }),
      params(actor.lectureId),
    );
    expect(playback.status).toBe(200);
    expect(await json(playback)).toMatchObject({
      url: "https://storage.test/play?token=1",
    });
  });

  it("rejects a second audio for a lecture that already has one", async () => {
    const actor = await makeActor("alice");
    const { audioFileId, uploadId } = await startUpload(actor);
    putPart(uploadId, 1, PART_SIZE);
    putPart(uploadId, 2, 1_000_000);
    await completePost(
      request(
        "POST",
        `/api/v1/lectures/${actor.lectureId}/audio/${audioFileId}/complete`,
        { cookie: actor.cookie, body: {} },
      ),
      audioParams(actor.lectureId, audioFileId),
    );
    const second = await createIntent(actor);
    expect(second.status).toBe(409);
    expect(await errorCode(second)).toBe("AUDIO_ALREADY_UPLOADED");
  });

  it("rejects disallowed extensions, oversize files, and spoofed content", async () => {
    const actor = await makeActor("alice");

    const disallowed = await createIntent(actor, {
      filename: "notes.pdf",
      sizeBytes: 1000,
    });
    expect(disallowed.status).toBe(422);
    expect(await errorCode(disallowed)).toBe("INVALID_AUDIO");

    const oversize = await createIntent(actor, {
      filename: "huge.m4a",
      sizeBytes: 3_000_000_000,
    });
    expect(oversize.status).toBe(413);
    expect(await errorCode(oversize)).toBe("AUDIO_TOO_LARGE");

    // Correct extension, but content is not audio: probe rejects it on complete.
    const spoof = await startUpload(actor);
    putPart(spoof.uploadId, 1, PART_SIZE);
    putPart(spoof.uploadId, 2, 1_000_000);
    probe.error = new Error("corrupt_or_not_audio");
    const spoofResponse = await completePost(
      request(
        "POST",
        `/api/v1/lectures/${actor.lectureId}/audio/${spoof.audioFileId}/complete`,
        { cookie: actor.cookie, body: {} },
      ),
      audioParams(actor.lectureId, spoof.audioFileId),
    );
    expect(spoofResponse.status).toBe(422);
    expect(await errorCode(spoofResponse)).toBe("INVALID_AUDIO");
    expect(storage.deleted).toContain(spoof.storageKey);

    // The cleaned-up pending row is gone and no job was enqueued.
    const after = await audioGet(
      request("GET", `/api/v1/lectures/${actor.lectureId}/audio`, {
        cookie: actor.cookie,
      }),
      params(actor.lectureId),
    );
    expect((await json(after)).pending).toBeNull();
    expect(enqueue).not.toHaveBeenCalled();
  });

  it("rejects audio longer than the configured duration limit", async () => {
    const actor = await makeActor("alice");
    const { audioFileId, uploadId, storageKey } = await startUpload(actor);
    putPart(uploadId, 1, PART_SIZE);
    putPart(uploadId, 2, 1_000_000);
    probe.error = new Error("too_long");
    const response = await completePost(
      request(
        "POST",
        `/api/v1/lectures/${actor.lectureId}/audio/${audioFileId}/complete`,
        { cookie: actor.cookie, body: {} },
      ),
      audioParams(actor.lectureId, audioFileId),
    );
    expect(response.status).toBe(422);
    expect(await errorCode(response)).toBe("AUDIO_TOO_LONG");
    expect(storage.deleted).toContain(storageKey);
  });

  it("enforces per-user concurrent pending upload limit", async () => {
    const actor = await makeActor("alice");
    await startUpload(actor);
    const secondLecture = await createLecture(
      actor.userId,
      actor.courseId,
      "جلسهٔ دوم",
    );
    const second = await createIntent(actor, undefined, secondLecture.id);
    expect(second.status).toBe(201);
    const thirdLecture = await createLecture(
      actor.userId,
      actor.courseId,
      "جلسهٔ سوم",
    );
    const third = await createIntent(actor, undefined, thirdLecture.id);
    expect(third.status).toBe(429);
    expect(await errorCode(third)).toBe("UPLOAD_LIMIT_REACHED");
  });

  it("rate limits upload intent creation per user per hour", async () => {
    const actor = await makeActor("alice");
    for (let index = 0; index < 20; index += 1) {
      const started = await startUpload(actor);
      const aborted = await pendingDelete(
        request(
          "DELETE",
          `/api/v1/lectures/${actor.lectureId}/audio/${started.audioFileId}`,
          { cookie: actor.cookie },
        ),
        audioParams(actor.lectureId, started.audioFileId),
      );
      expect(aborted.status).toBe(200);
    }
    const limited = await createIntent(actor);
    expect(limited.status).toBe(429);
    expect(await errorCode(limited)).toBe("RATE_LIMITED");
  });

  it("prevents cross-user upload, status, playback, and delete access", async () => {
    const alice = await makeActor("alice");
    const bob = await makeActor("bob");
    const { audioFileId } = await startUpload(alice);

    const crossIntent = await createIntent(bob, undefined, alice.lectureId);
    expect(crossIntent.status).toBe(401);
    expect(await errorCode(crossIntent)).toBe("UNAUTHORIZED");

    const crossParts = await partsPost(
      request(
        "POST",
        `/api/v1/lectures/${alice.lectureId}/audio/${audioFileId}/parts`,
        { cookie: bob.cookie, body: { partNumbers: [1] } },
      ),
      audioParams(alice.lectureId, audioFileId),
    );
    expect(crossParts.status).toBe(401);

    const crossComplete = await completePost(
      request(
        "POST",
        `/api/v1/lectures/${alice.lectureId}/audio/${audioFileId}/complete`,
        { cookie: bob.cookie, body: {} },
      ),
      audioParams(alice.lectureId, audioFileId),
    );
    expect(crossComplete.status).toBe(401);

    const crossStatus = await audioGet(
      request("GET", `/api/v1/lectures/${alice.lectureId}/audio`, {
        cookie: bob.cookie,
      }),
      params(alice.lectureId),
    );
    expect(crossStatus.status).toBe(401);

    const crossPlayback = await playbackGet(
      request("GET", `/api/v1/lectures/${alice.lectureId}/audio/playback`, {
        cookie: bob.cookie,
      }),
      params(alice.lectureId),
    );
    expect(crossPlayback.status).toBe(401);

    const crossDelete = await lectureDelete(
      request("DELETE", `/api/v1/lectures/${alice.lectureId}`, {
        cookie: bob.cookie,
      }),
      params(alice.lectureId),
    );
    expect(crossDelete.status).toBe(401);
  });

  it("aborts and removes a pending upload", async () => {
    const actor = await makeActor("alice");
    const { audioFileId, uploadId } = await startUpload(actor);
    const response = await pendingDelete(
      request(
        "DELETE",
        `/api/v1/lectures/${actor.lectureId}/audio/${audioFileId}`,
        { cookie: actor.cookie },
      ),
      audioParams(actor.lectureId, audioFileId),
    );
    expect(response.status).toBe(200);
    expect(storage.aborted).toContain(uploadId);
    expect(storage.uploads.has(uploadId)).toBe(false);

    const status = await audioGet(
      request("GET", `/api/v1/lectures/${actor.lectureId}/audio`, {
        cookie: actor.cookie,
      }),
      params(actor.lectureId),
    );
    expect((await json(status)).pending).toBeNull();
  });
});
