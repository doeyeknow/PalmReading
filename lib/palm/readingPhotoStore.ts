/* On-device palm-photo store for the report's photo view
 * (Adam, 2026-11-30).
 *
 * The report can flip between the drawn illustration and the
 * reader's actual palm photograph with the traced lines over it.
 * The photograph itself is NEVER uploaded: it stays in this
 * device's IndexedDB, keyed by reading id, and only the
 * chart-to-photo geometry travels with the analysis. A reading
 * opened on another device (or made before this store existed)
 * simply has no photo here and keeps the illustration.
 * Every function is fail-silent — storage trouble must never
 * break a scan or a report. */

const DB_NAME = "palm-reading-photos";
const STORE_NAME = "photos";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB open failed"));
  });
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB request failed"));
  });
}

function txComplete(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new Error("IndexedDB transaction aborted"));
    tx.onerror = () => reject(tx.error ?? new Error("IndexedDB transaction failed"));
  });
}

/** Keep this device's copy of the palm photo for a reading.
 *  Never throws. */
export async function saveReadingPhoto(readingId: string, photo: string): Promise<void> {
  try {
    if (!readingId || !photo.startsWith("data:")) return;
    const db = await openDb();
    try {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put({ photo, savedAt: Date.now() }, readingId);
      await txComplete(tx);
    } finally {
      db.close();
    }
  } catch {
    /* Silent: the report falls back to the illustration. */
  }
}

/** This device's palm photo for a reading, or null. Never throws. */
export async function loadReadingPhoto(readingId: string): Promise<string | null> {
  try {
    if (!readingId) return null;
    const db = await openDb();
    try {
      const tx = db.transaction(STORE_NAME, "readonly");
      const raw = await request(tx.objectStore(STORE_NAME).get(readingId));
      if (raw && typeof raw === "object") {
        const photo = (raw as Record<string, unknown>).photo;
        if (typeof photo === "string" && photo.startsWith("data:")) return photo;
      }
      return null;
    } finally {
      db.close();
    }
  } catch {
    return null;
  }
}
