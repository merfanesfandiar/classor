import { readFileSync } from "node:fs";
import { join } from "node:path";
import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { hashPassword } from "../auth/password.ts";
import { createSession } from "../data/sessions.ts";
import { generateOpaqueToken, hashToken } from "../auth/tokens.ts";
import { createUser } from "../data/users.ts";
import { createCourse } from "../data/courses.ts";
import { createLecture } from "../data/lectures.ts";
import { applyTestDatabaseUrl, testDb } from "../../test/db.ts";
import {
  lectureSessions,
  noteGenerationRuns,
  notes,
  noteVersions,
  transcriptSegments,
  transcripts,
  usageRecords,
} from "../db/schema.ts";
import { getRedis } from "../auth/rate-limit.ts";
import { SESSION_COOKIE } from "../auth/session.ts";
import { noteDocument, type NoteDocument } from "@/lib/note-schema";
import {
  GET as notesGet,
  POST as notesPost,
} from "../../app/api/v1/lectures/[id]/notes/route.ts";
import {
  GET as noteGet,
  DELETE as noteDelete,
} from "../../app/api/v1/notes/[id]/route.ts";
import { GET as versionsGet } from "../../app/api/v1/notes/[id]/versions/route.ts";
import {
  GET as versionGet,
  POST as versionRestore,
} from "../../app/api/v1/notes/[id]/versions/[versionId]/route.ts";
import { PATCH as blockPatch } from "../../app/api/v1/notes/[id]/blocks/[blockId]/route.ts";
import { POST as sectionPost } from "../../app/api/v1/notes/[id]/sections/[sectionId]/route.ts";
import { GET as runGet } from "../../app/api/v1/notes/[id]/runs/[runId]/route.ts";
import { GET as transcriptGet } from "../../app/api/v1/lectures/[id]/transcript/route.ts";
import { AppError } from "../api/errors.ts";

const mocks = vi.hoisted(() => ({
  generate: vi.fn(),
  regenerate: vi.fn(),
}));

vi.mock("@/server/processing/client", () => ({
  generateNoteViaProcessing: mocks.generate,
  regenerateSectionViaProcessing: mocks.regenerate,
}));

applyTestDatabaseUrl();
const db = testDb();
const ORIGIN = "http://localhost:3000";

const VALID_FIXTURE = JSON.parse(
  readFileSync(
    join(
      process.cwd(),
      "..",
      "..",
      "tests",
      "fixtures",
      "notes",
      "valid",
      "01-data-structures.json",
    ),
    "utf8",
  ),
) as unknown;

function fixtureDocument(): NoteDocument {
  return noteDocument.parse(VALID_FIXTURE);
}

function generated(doc: NoteDocument) {
  return {
    document: doc,
    tokenUsage: { input: 100, output: 50 },
    estimatedCostUsd: 0.001,
    model: "fixture/fixture",
    gateway: "fixture",
    promptTemplateVersion: "notes/v1",
    timingsMs: { outline: 10, total: 20 },
    warnings: [],
    coverageRatio: 1,
    addedRatio: 0.25,
    freshCalls: 2,
    cachedCalls: 0,
  };
}

interface Actor {
  userId: string;
  cookie: string;
  courseId: string;
  lectureId: string;
  transcriptId: string;
}

async function makeActor(label: string, withTranscript = true): Promise<Actor> {
  const user = await createUser(
    `${label}@example.test`,
    await hashPassword("correct horse battery staple"),
  );
  const token = generateOpaqueToken();
  await createSession(user.id, hashToken(token), new Date(Date.now() + 60_000));
  const course = await createCourse(user.id, "ساختمان داده");
  const lecture = await createLecture(user.id, course.id, "جلسهٔ پشته");
  let transcriptId = "";
  if (withTranscript) {
    const [transcript] = await db
      .insert(transcripts)
      .values({
        lectureSessionId: lecture.id,
        version: "corrected",
        fullText: "متن تصحیح‌شده",
      })
      .returning();
    if (!transcript) throw new Error("transcript not inserted");
    transcriptId = transcript.id;
    await db.insert(transcriptSegments).values(
      [
        "پشته یک ساختمان دادهٔ LIFO است.",
        "عملیات push و pop داریم.",
        "پیچیدگی زمانی O(1) است.",
        "push در پشتهٔ پر overflow می‌دهد.",
      ].map((text, index) => ({
        transcriptId: transcript.id,
        segmentIndex: index,
        startMs: index * 3000,
        endMs: (index + 1) * 3000,
        text,
        confidence: 0.9,
      })),
    );
  }
  return {
    userId: user.id,
    cookie: `${SESSION_COOKIE}=${token}`,
    courseId: course.id,
    lectureId: lecture.id,
    transcriptId,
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

async function body(response: Response): Promise<Record<string, unknown>> {
  return (await response.json()) as Record<string, unknown>;
}

function generate(actor: Actor, body: unknown): Promise<Response> {
  return notesPost(
    request("POST", `/api/v1/lectures/${actor.lectureId}/notes`, {
      cookie: actor.cookie,
      body,
    }),
    { params: Promise.resolve({ id: actor.lectureId }) },
  );
}

function generatedFixture(): NoteDocument {
  return fixtureDocument();
}

beforeEach(async () => {
  await db.execute(sql`TRUNCATE app.users CASCADE`);
  await getRedis().flushdb();
  mocks.generate.mockReset();
  mocks.regenerate.mockReset();
  mocks.generate.mockImplementation(() =>
    Promise.resolve(generated(generatedFixture())),
  );
});

describe("note generation API", () => {
  it("requires auth, valid ids, and ownership", async () => {
    const alice = await makeActor("alice");
    const bob = await makeActor("bob");

    const unauth = await notesGet(
      request("GET", `/api/v1/lectures/${alice.lectureId}/notes`),
      { params: Promise.resolve({ id: alice.lectureId }) },
    );
    expect(unauth.status).toBe(401);

    const badId = await notesGet(
      request("GET", `/api/v1/lectures/not-a-uuid/notes`, {
        cookie: alice.cookie,
      }),
      { params: Promise.resolve({ id: "not-a-uuid" }) },
    );
    expect(badId.status).toBe(400);

    const crossGet = await notesGet(
      request("GET", `/api/v1/lectures/${alice.lectureId}/notes`, {
        cookie: bob.cookie,
      }),
      { params: Promise.resolve({ id: alice.lectureId }) },
    );
    expect(crossGet.status).toBe(401);

    const crossPost = await postAs(bob, alice, {
      privacyConsent: true,
    });
    expect(crossPost.status).toBe(401);
    expect(mocks.generate).not.toHaveBeenCalled();
  });

  it("refuses to generate when the corrected transcript is missing", async () => {
    const actor = await makeActor("notranscript", false);
    const result = await generate(actor, { privacyConsent: true });
    expect(result.status).toBe(409);
    expect((await body(result)).error).toMatchObject({
      code: "TRANSCRIPT_NOT_READY",
    });
    expect(mocks.generate).not.toHaveBeenCalled();
  });

  it("requires durable privacy consent once, then remembers it", async () => {
    const actor = await makeActor("consent");

    const denied = await generate(actor, {});
    expect(denied.status).toBe(400);
    expect((await body(denied)).error).toMatchObject({
      code: "CONSENT_REQUIRED",
    });
    expect(mocks.generate).not.toHaveBeenCalled();

    const allowed = await generate(actor, {
      privacyConsent: true,
      detailLevel: "detailed",
    });
    expect(allowed.status).toBe(201);
    const payload = await body(allowed);
    expect(payload.document).toBeTruthy();
    expect((payload.version as { versionNumber: number }).versionNumber).toBe(
      1,
    );
    expect(mocks.generate).toHaveBeenCalledTimes(1);
    const callArg = mocks.generate.mock.calls[0]?.[0] as {
      detailLevel: string;
      segments: { text: string; index: number }[];
      transcriptId: string;
    };
    expect(callArg.detailLevel).toBe("detailed");
    expect(callArg.transcriptId).toBe(actor.transcriptId);
    expect(callArg.segments).toHaveLength(4);
    expect(callArg.segments[0]?.index).toBe(0);

    const [userRow] = await db
      .select()
      .from((await import("../db/schema.ts")).users)
      .where(eq((await import("../db/schema.ts")).users.id, actor.userId));
    expect(userRow?.notesConsentAt).not.toBeNull();

    // Second generation works without resending consent.
    mocks.generate.mockClear();
    const again = await generate(actor, {});
    expect(again.status).toBe(201);
    expect(mocks.generate).toHaveBeenCalledTimes(1);
    const againPayload = await body(again);
    expect(
      (againPayload.version as { versionNumber: number }).versionNumber,
    ).toBe(2);
  });

  it("records run status, usage, and a failed run on provider error", async () => {
    const actor = await makeActor("runok");
    const result = await generate(actor, { privacyConsent: true });
    expect(result.status).toBe(201);
    const payload = await body(result);
    const run = payload.run as { id: string; status: string };
    expect(run.status).toBe("succeeded");

    const runResponse = await runGet(
      request(
        "GET",
        `/api/v1/notes/${String(payload.note && (payload.note as { id: string }).id)}/runs/${run.id}`,
        {
          cookie: actor.cookie,
        },
      ),
      {
        params: Promise.resolve({
          id: (payload.note as { id: string }).id,
          runId: run.id,
        }),
      },
    );
    expect(runResponse.status).toBe(200);

    const usage = await db.select().from(usageRecords);
    expect(usage).toHaveLength(1);
    expect(usage[0]?.purpose).toBe("note_generation");

    const actor2 = await makeActor("runfail");
    mocks.generate.mockRejectedValueOnce(new AppError("LLM_UNAVAILABLE"));
    const failed = await generate(actor2, { privacyConsent: true });
    expect(failed.status).toBe(503);
    expect((await body(failed)).error).toMatchObject({
      code: "LLM_UNAVAILABLE",
    });
    const failedRuns = await db
      .select()
      .from(noteGenerationRuns)
      .where(eq(noteGenerationRuns.status, "failed"));
    expect(failedRuns).toHaveLength(1);
    expect(failedRuns[0]?.failureReason).toBe("LLM_UNAVAILABLE");
    const versions = await db.select().from(noteVersions);
    expect(versions).toHaveLength(1);
  });

  it("rejects concurrent runs on the same note", async () => {
    const actor = await makeActor("concurrent");
    const gate = deferred<ReturnType<typeof generated>>();
    mocks.generate.mockImplementationOnce(() => gate.promise);

    const first = generate(actor, { privacyConsent: true });
    await vi.waitFor(() => {
      expect(mocks.generate).toHaveBeenCalledTimes(1);
    });
    const second = await generate(actor, {});
    expect(second.status).toBe(409);
    expect((await body(second)).error).toMatchObject({
      code: "RUN_IN_PROGRESS",
    });

    gate.resolve(generated(fixtureDocument()));
    const firstResult = await first;
    expect(firstResult.status).toBe(201);
  });

  it("requires confirmation before regenerating over user edits", async () => {
    const actor = await makeActor("edits-confirm");
    const created = await generate(actor, { privacyConsent: true });
    const payload = await body(created);
    const noteId = (payload.note as { id: string }).id;
    const doc = payload.document as NoteDocument;
    const block = doc.blocks.find((item) => item.id === "b2");
    if (!block) throw new Error("fixture missing b2");

    const edit = await blockPatch(
      request("PATCH", `/api/v1/notes/${noteId}/blocks/b2`, {
        cookie: actor.cookie,
        body: { block: { ...block, editedByUser: false } },
      }),
      { params: Promise.resolve({ id: noteId, blockId: "b2" }) },
    );
    expect(edit.status).toBe(200);

    const unconfirmed = await generate(actor, {});
    expect(unconfirmed.status).toBe(409);
    expect((await body(unconfirmed)).error).toMatchObject({
      code: "CONFIRM_OVERWRITE_EDITS",
    });

    const confirmed = await generate(actor, { confirmOverwriteEdits: true });
    expect(confirmed.status).toBe(201);
  });
});

async function postAs(actor: Actor, target: Actor, body: unknown) {
  return notesPost(
    request("POST", `/api/v1/lectures/${target.lectureId}/notes`, {
      cookie: actor.cookie,
      body,
    }),
    { params: Promise.resolve({ id: target.lectureId }) },
  );
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("note versions, edits, and restore", () => {
  it("edits a block into a new version and restores an old version immutably", async () => {
    const actor = await makeActor("versions");
    const created = await generate(actor, { privacyConsent: true });
    const payload = await body(created);
    const noteId = (payload.note as { id: string }).id;
    const v1 = payload.version as { id: string };
    const doc = payload.document as NoteDocument;
    const target = doc.blocks.find((item) => item.id === "b2");
    if (!target || target.type !== "paragraph") throw new Error("no b2");

    const updatedBlock = {
      ...target,
      editedByUser: false, // server must force this to true
      inlines: [{ type: "text" as const, text: "متن ویرایش‌شدهٔ من" }],
    };
    const edited = await blockPatch(
      request("PATCH", `/api/v1/notes/${noteId}/blocks/b2`, {
        cookie: actor.cookie,
        body: { block: updatedBlock },
      }),
      { params: Promise.resolve({ id: noteId, blockId: "b2" }) },
    );
    expect(edited.status).toBe(200);
    const editPayload = await body(edited);
    const v2 = editPayload.version as { id: string; versionNumber: number };
    expect(v2.versionNumber).toBe(2);
    const nextDoc = editPayload.document as NoteDocument;
    const nextBlock = nextDoc.blocks.find((item) => item.id === "b2");
    expect(nextBlock?.editedByUser).toBe(true);

    // The old version row is untouched.
    const oldVersion = await db
      .select()
      .from(noteVersions)
      .where(eq(noteVersions.id, v1.id));
    const oldDoc = noteDocument.parse(oldVersion[0]?.document);
    expect(oldDoc.blocks.find((item) => item.id === "b2")?.editedByUser).toBe(
      false,
    );

    const listed = await versionsGet(
      request("GET", `/api/v1/notes/${noteId}/versions`, {
        cookie: actor.cookie,
      }),
      { params: Promise.resolve({ id: noteId }) },
    );
    expect(listed.status).toBe(200);
    const listBody = await body(listed);
    const versions = listBody.versions as {
      id: string;
      versionNumber: number;
    }[];
    expect(versions.map((version) => version.versionNumber)).toEqual([2, 1]);

    const fetched = await versionGet(
      request("GET", `/api/v1/notes/${noteId}/versions/${v1.id}`, {
        cookie: actor.cookie,
      }),
      { params: Promise.resolve({ id: noteId, versionId: v1.id }) },
    );
    expect(fetched.status).toBe(200);

    const restored = await versionRestore(
      request("POST", `/api/v1/notes/${noteId}/versions/${v1.id}`, {
        cookie: actor.cookie,
        body: {},
      }),
      { params: Promise.resolve({ id: noteId, versionId: v1.id }) },
    );
    expect(restored.status).toBe(200);
    const restoredPayload = await body(restored);
    expect(
      (restoredPayload.version as { versionNumber: number }).versionNumber,
    ).toBe(3);
    const restoredDoc = restoredPayload.document as NoteDocument;
    expect(
      restoredDoc.blocks.find((item) => item.id === "b2")?.editedByUser,
    ).toBe(false);
    const all = await db.select().from(noteVersions);
    expect(all).toHaveLength(3);

    const editMissing = await blockPatch(
      request("PATCH", `/api/v1/notes/${noteId}/blocks/missing`, {
        cookie: actor.cookie,
        body: { block: { ...target, id: "missing" } },
      }),
      { params: Promise.resolve({ id: noteId, blockId: "missing" }) },
    );
    expect(editMissing.status).toBe(404);
    expect((await body(editMissing)).error).toMatchObject({
      code: "BLOCK_NOT_FOUND",
    });

    const invalidBlock = await blockPatch(
      request("PATCH", `/api/v1/notes/${noteId}/blocks/b2`, {
        cookie: actor.cookie,
        body: { block: { id: "b2", type: "paragraph" } },
      }),
      { params: Promise.resolve({ id: noteId, blockId: "b2" }) },
    );
    expect(invalidBlock.status).toBe(400);
  });

  it("never lets another user read, edit, restore, or delete the note", async () => {
    const alice = await makeActor("alice-own");
    const bob = await makeActor("bob-own");
    const created = await generate(alice, { privacyConsent: true });
    const payload = await body(created);
    const noteId = (payload.note as { id: string }).id;
    const versionId = (payload.version as { id: string }).id;
    const doc = payload.document as NoteDocument;
    const block = doc.blocks.find((item) => item.id === "b2");
    if (!block) throw new Error("no b2");

    const attempts = [
      noteGet(
        request("GET", `/api/v1/notes/${noteId}`, { cookie: bob.cookie }),
        { params: Promise.resolve({ id: noteId }) },
      ),
      noteDelete(
        request("DELETE", `/api/v1/notes/${noteId}`, { cookie: bob.cookie }),
        { params: Promise.resolve({ id: noteId }) },
      ),
      versionsGet(
        request("GET", `/api/v1/notes/${noteId}/versions`, {
          cookie: bob.cookie,
        }),
        { params: Promise.resolve({ id: noteId }) },
      ),
      versionGet(
        request("GET", `/api/v1/notes/${noteId}/versions/${versionId}`, {
          cookie: bob.cookie,
        }),
        { params: Promise.resolve({ id: noteId, versionId }) },
      ),
      versionRestore(
        request("POST", `/api/v1/notes/${noteId}/versions/${versionId}`, {
          cookie: bob.cookie,
          body: {},
        }),
        { params: Promise.resolve({ id: noteId, versionId }) },
      ),
      blockPatch(
        request("PATCH", `/api/v1/notes/${noteId}/blocks/b2`, {
          cookie: bob.cookie,
          body: { block },
        }),
        { params: Promise.resolve({ id: noteId, blockId: "b2" }) },
      ),
      sectionPost(
        request("POST", `/api/v1/notes/${noteId}/sections/b1`, {
          cookie: bob.cookie,
          body: { confirmOverwriteEdits: true },
        }),
        { params: Promise.resolve({ id: noteId, sectionId: "b1" }) },
      ),
    ];
    const responses = await Promise.all(attempts);
    expect(responses.map((response) => response.status)).toEqual([
      401, 401, 401, 401, 401, 401, 401,
    ]);

    const stillThere = await db
      .select()
      .from(notes)
      .where(eq(notes.id, noteId));
    expect(stillThere).toHaveLength(1);
    const versions = await db
      .select()
      .from(noteVersions)
      .where(eq(noteVersions.noteId, noteId));
    expect(versions).toHaveLength(1);

    const ownerRead = await noteGet(
      request("GET", `/api/v1/notes/${noteId}`, { cookie: alice.cookie }),
      { params: Promise.resolve({ id: noteId }) },
    );
    expect(ownerRead.status).toBe(200);

    const removed = await noteDelete(
      request("DELETE", `/api/v1/notes/${noteId}`, { cookie: alice.cookie }),
      { params: Promise.resolve({ id: noteId }) },
    );
    expect(removed.status).toBe(200);
    const after = await db.select().from(notes).where(eq(notes.id, noteId));
    expect(after).toHaveLength(0);
  });
});

describe("section regeneration", () => {
  it("regenerates a heading section, keeps transcript positions, and gates edits", async () => {
    const actor = await makeActor("section");
    const created = await generate(actor, { privacyConsent: true });
    const payload = await body(created);
    const noteId = (payload.note as { id: string }).id;

    const generatedBlocks = [
      {
        id: "new-heading",
        type: "heading",
        origin: "lecture",
        sourceRefs: [
          {
            transcriptId: actor.transcriptId,
            segmentIndexes: [0],
            startMs: 0,
            endMs: 3000,
          },
        ],
        uncertain: false,
        editedByUser: false,
        level: 1,
        text: "پشته (بازتولید)",
      },
      {
        id: "new-paragraph",
        type: "paragraph",
        origin: "lecture",
        sourceRefs: [
          {
            transcriptId: actor.transcriptId,
            segmentIndexes: [0],
            startMs: 0,
            endMs: 3000,
          },
        ],
        uncertain: false,
        editedByUser: false,
        inlines: [{ type: "text", text: "توضیح تازه" }],
      },
    ];
    mocks.regenerate.mockResolvedValue({
      blocks: generatedBlocks,
      tokenUsage: { input: 20, output: 10 },
      estimatedCostUsd: 0.0002,
      warnings: [],
      freshCalls: 1,
      cachedCalls: 0,
    });

    const regenerated = await sectionPost(
      request("POST", `/api/v1/notes/${noteId}/sections/b1`, {
        cookie: actor.cookie,
        body: {},
      }),
      { params: Promise.resolve({ id: noteId, sectionId: "b1" }) },
    );
    expect(regenerated.status).toBe(200);
    const regenPayload = await body(regenerated);
    const doc = regenPayload.document as NoteDocument;
    expect(doc.blocks.map((item) => item.id)).toEqual([
      "new-heading",
      "new-paragraph",
    ]);
    const callArg = mocks.regenerate.mock.calls[0]?.[0] as {
      topicTitle: string;
      segments: { index: number; text: string }[];
    };
    expect(callArg.topicTitle).toBe("پشته (Stack)");
    expect(callArg.segments.length).toBeGreaterThan(0);
    expect(callArg.segments[0]?.index).toBe(0);

    // Non-heading section id is not a section.
    const notSection = await sectionPost(
      request("POST", `/api/v1/notes/${noteId}/sections/b2`, {
        cookie: actor.cookie,
        body: {},
      }),
      { params: Promise.resolve({ id: noteId, sectionId: "b2" }) },
    );
    expect(notSection.status).toBe(404);
    expect((await body(notSection)).error).toMatchObject({
      code: "SECTION_NOT_FOUND",
    });

    // Edit a block in the section, then try to regenerate without confirmation.
    const editedBlock = {
      ...doc.blocks[1],
      editedByUser: false,
      inlines: [{ type: "text", text: "ویرایش من" }],
    };
    const edited = await blockPatch(
      request("PATCH", `/api/v1/notes/${noteId}/blocks/new-paragraph`, {
        cookie: actor.cookie,
        body: { block: editedBlock },
      }),
      { params: Promise.resolve({ id: noteId, blockId: "new-paragraph" }) },
    );
    expect(edited.status).toBe(200);

    mocks.regenerate.mockClear();
    const blocked = await sectionPost(
      request("POST", `/api/v1/notes/${noteId}/sections/new-heading`, {
        cookie: actor.cookie,
        body: {},
      }),
      { params: Promise.resolve({ id: noteId, sectionId: "new-heading" }) },
    );
    expect(blocked.status).toBe(409);
    expect((await body(blocked)).error).toMatchObject({
      code: "CONFIRM_OVERWRITE_EDITS",
    });
    expect(mocks.regenerate).not.toHaveBeenCalled();

    const confirmed = await sectionPost(
      request("POST", `/api/v1/notes/${noteId}/sections/new-heading`, {
        cookie: actor.cookie,
        body: { confirmOverwriteEdits: true },
      }),
      { params: Promise.resolve({ id: noteId, sectionId: "new-heading" }) },
    );
    expect(confirmed.status).toBe(200);
    expect(mocks.regenerate).toHaveBeenCalledTimes(1);
    const finalVersions = await db
      .select()
      .from(noteVersions)
      .where(eq(noteVersions.noteId, noteId));
    expect(finalVersions.length).toBe(4);
  });
});

describe("lecture transcript GET", () => {
  it("returns the scoped corrected transcript with ordered segments", async () => {
    const actor = await makeActor("transcript-reader");
    const response = await transcriptGet(
      request(
        "GET",
        `/api/v1/lectures/${actor.lectureId}/transcript?version=corrected`,
        { cookie: actor.cookie },
      ),
      { params: Promise.resolve({ id: actor.lectureId }) },
    );
    expect(response.status).toBe(200);
    const payload = (await body(response)) as {
      transcript: {
        version: string;
        segments: Array<{ segmentIndex: number; text: string }>;
      };
    };
    expect(payload.transcript.version).toBe("corrected");
    expect(payload.transcript.segments.map((s) => s.segmentIndex)).toEqual([
      0, 1, 2, 3,
    ]);
    expect(payload.transcript.segments[0]?.text).toBe(
      "پشته یک ساختمان دادهٔ LIFO است.",
    );
  });

  it("does not expose another user's transcript and rejects unknown versions", async () => {
    const owner = await makeActor("transcript-owner");
    const other = await makeActor("transcript-other");
    const foreign = await transcriptGet(
      request(
        "GET",
        `/api/v1/lectures/${owner.lectureId}/transcript?version=corrected`,
        { cookie: other.cookie },
      ),
      { params: Promise.resolve({ id: owner.lectureId }) },
    );
    expect(foreign.status).toBe(401);
    expect((await body(foreign)).error).toMatchObject({
      code: "UNAUTHORIZED",
    });

    const badVersion = await transcriptGet(
      request(
        "GET",
        `/api/v1/lectures/${owner.lectureId}/transcript?version=draft`,
        { cookie: owner.cookie },
      ),
      { params: Promise.resolve({ id: owner.lectureId }) },
    );
    expect(badVersion.status).toBe(400);
    expect((await body(badVersion)).error).toMatchObject({
      code: "VALIDATION_FAILED",
    });
  });
});

describe("lecture notes GET", () => {
  it("reports transcript readiness and empty note state", async () => {
    const actor = await makeActor("readiness");
    const response = await notesGet(
      request("GET", `/api/v1/lectures/${actor.lectureId}/notes`, {
        cookie: actor.cookie,
      }),
      { params: Promise.resolve({ id: actor.lectureId }) },
    );
    expect(response.status).toBe(200);
    const payload = await body(response);
    expect(payload.note).toBeNull();
    expect(payload.transcriptReady).toBe(true);
    expect(payload.consentGiven).toBe(false);

    const [row] = await db
      .select()
      .from(lectureSessions)
      .where(eq(lectureSessions.id, actor.lectureId));
    expect(row?.title).toBe("جلسهٔ پشته");
  });
});
