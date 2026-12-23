export interface StoredRecording {
  lectureId: string;
  mimeType: string;
  chunks: Blob[];
  startedAt: number;
  updatedAt: number;
}

const DB_NAME = "classor-recordings";
const STORE_NAME = "recordings";
const DB_VERSION = 1;

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "lectureId" });
      }
    };
    request.onsuccess = () => {
      resolve(request.result);
    };
    request.onerror = () => {
      reject(request.error ?? new Error("IndexedDB open failed"));
    };
  });
}

async function withStore<T>(
  mode: IDBTransactionMode,
  operation: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await openDatabase();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(STORE_NAME, mode);
      const request = operation(transaction.objectStore(STORE_NAME));
      request.onsuccess = () => {
        resolve(request.result);
      };
      request.onerror = () => {
        reject(request.error ?? new Error("IndexedDB request failed"));
      };
    });
  } finally {
    db.close();
  }
}

export async function readStoredRecording(
  lectureId: string,
): Promise<StoredRecording | null> {
  try {
    const record = await withStore<StoredRecording | undefined>(
      "readonly",
      (store) =>
        store.get(lectureId) as IDBRequest<StoredRecording | undefined>,
    );
    if (!record || !Array.isArray(record.chunks)) return null;
    return record;
  } catch {
    return null;
  }
}

export async function saveRecordingChunk(
  lectureId: string,
  mimeType: string,
  chunk: Blob,
  startedAt: number,
): Promise<void> {
  try {
    const existing = await readStoredRecording(lectureId);
    const next: StoredRecording = existing
      ? {
          ...existing,
          mimeType,
          chunks: [...existing.chunks, chunk],
          updatedAt: Date.now(),
        }
      : {
          lectureId,
          mimeType,
          chunks: [chunk],
          startedAt,
          updatedAt: Date.now(),
        };
    await withStore("readwrite", (store) => store.put(next));
  } catch {
    // IndexedDB can be unavailable (private mode / quota); recording still
    // continues in memory for the current session.
  }
}

export async function deleteStoredRecording(lectureId: string): Promise<void> {
  try {
    await withStore("readwrite", (store) => store.delete(lectureId));
  } catch {
    // Nothing to clean up if IndexedDB is unavailable.
  }
}

export async function clearAllRecordings(): Promise<void> {
  try {
    await withStore("readwrite", (store) => store.clear());
  } catch {
    // Ignore storage failures.
  }
}
