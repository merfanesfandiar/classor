import { handleInternalApi } from "@/server/api/internal-handler";
import {
  listExpiredAudioRows,
  markLectureAudioDeleted,
} from "@/server/data/audio";
import { deleteObject } from "@/server/storage/s3";

export async function POST(request: Request): Promise<Response> {
  return handleInternalApi(request, async () => {
    const now = new Date();
    const rows = await listExpiredAudioRows(now);
    const lectureIds = new Set<string>();
    for (const row of rows) {
      await deleteObject(row.storageKey);
      lectureIds.add(row.lectureId);
    }
    for (const lectureId of lectureIds) {
      await markLectureAudioDeleted(lectureId, now);
    }
    return Response.json({
      cleanedLectures: lectureIds.size,
      deletedObjects: rows.length,
    });
  });
}
