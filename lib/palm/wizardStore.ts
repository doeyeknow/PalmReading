/* Scan-wizard resume store (raw IndexedDB, no dependencies).
 *
 * WHY: on the user's Android phone, the browser tab can be
 * discarded/reloaded while the native camera is in the foreground,
 * which wipes all in-memory React state — the 4-step wizard resets
 * to step 1 with every photo gone. Persisting the sitting here lets
 * the wizard survive a full page reload.
 *
 * WHY INDEXEDDB, NOT localStorage/sessionStorage: phone photos as
 * data URLs exceed the ~5MB web-storage quota; IndexedDB holds them
 * comfortably. Photos are still never uploaded — this store is
 * on-device only, and only the merged analysis JSON ever leaves the
 * device (via the readings API, as before).
 *
 * Record shape: one record under key "current":
 *   { photos: { front, back, fingersFront, fingersBack } (data URLs),
 *     stepIdx, side, gapAnswers, savedAt }
 * Saves older than 24 hours are treated as stale: ignored on load
 * and cleared. Every function here is fail-silent — storage failure
 * (private mode, quota, no IndexedDB) must never break the scan,
 * which keeps working in memory. */

import type { HandSide, PhotoGapAnswers } from "./types";

export interface WizardPhotos {
  front: string | null;
  palmClose: string | null;
  back: string | null;
  fingersFront: string | null;
  fingersBack: string | null;
}

export interface WizardRecord {
  photos: WizardPhotos;
  stepIdx: number;
  side: HandSide;
  gapAnswers: PhotoGapAnswers | null;
  savedAt: number;
}

const DB_NAME = "palm-scan-wizard";
const STORE_NAME = "wizard";
const KEY = "current";
const MAX_AGE_MS = 24 * 60 * 60 * 1000;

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

function asPhoto(v: unknown): string | null {
  return typeof v === "string" && v.startsWith("data:") ? v : null;
}

function asGapAnswers(v: unknown): PhotoGapAnswers | null {
  if (v === null || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const hand = o.dominantHand === "left" || o.dominantHand === "right" ? o.dominantHand : null;
  const flex =
    o.thumbFlexibility === "flexible" || o.thumbFlexibility === "some" || o.thumbFlexibility === "stiff"
      ? o.thumbFlexibility
      : null;
  const firm =
    o.palmFirmness === "firm" || o.palmFirmness === "medium" || o.palmFirmness === "soft"
      ? o.palmFirmness
      : null;
  return { dominantHand: hand, thumbFlexibility: flex, palmFirmness: firm };
}

/* Validate an unknown stored value into a record, or null when it
 * is absent or malformed. Malformed-but-present values are cleared
 * by the caller so garbage never lingers. */
function sanitize(raw: unknown): WizardRecord | null {
  if (raw === null || raw === undefined || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.savedAt !== "number") return null;
  if (typeof o.photos !== "object" || o.photos === null) return null;
  const p = o.photos as Record<string, unknown>;
  const stepIdx = typeof o.stepIdx === "number" && Number.isInteger(o.stepIdx) ? o.stepIdx : -1;
  if (stepIdx < 0 || stepIdx > 3) return null;
  const side = o.side === "left" || o.side === "right" ? o.side : "right";
  return {
    photos: {
      front: asPhoto(p.front),
      palmClose: asPhoto(p.palmClose),
      back: asPhoto(p.back),
      fingersFront: asPhoto(p.fingersFront),
      fingersBack: asPhoto(p.fingersBack),
    },
    stepIdx,
    side,
    gapAnswers: asGapAnswers(o.gapAnswers),
    savedAt: o.savedAt,
  };
}

/** Load the saved sitting, or null when none, stale (>24h), or
 * unreadable. Stale and malformed records are cleared. Never throws. */
export async function loadWizard(): Promise<WizardRecord | null> {
  try {
    const db = await openDb();
    try {
      const tx = db.transaction(STORE_NAME, "readonly");
      const raw = await request(tx.objectStore(STORE_NAME).get(KEY));
      if (raw === undefined) return null;
      const rec = sanitize(raw);
      if (!rec || Date.now() - rec.savedAt > MAX_AGE_MS) {
        // Stale or malformed: clear in the background, don't block.
        clearWizard().catch(() => {});
        return null;
      }
      return rec;
    } finally {
      db.close();
    }
  } catch {
    return null;
  }
}

/* Writes are serialized through one promise chain so a later state
 * can never be overwritten by an earlier save landing out of order. */
let writeQueue: Promise<void> = Promise.resolve();

/** Fire-and-forget persist: never throws, never blocks the UI.
 * Callers must not await it. */
export function saveWizard(rec: Omit<WizardRecord, "savedAt">): void {
  const full: WizardRecord = { ...rec, savedAt: Date.now() };
  writeQueue = writeQueue
    .then(async () => {
      try {
        const db = await openDb();
        try {
          const tx = db.transaction(STORE_NAME, "readwrite");
          tx.objectStore(STORE_NAME).put(full, KEY);
          await txComplete(tx);
        } finally {
          db.close();
        }
      } catch {
        /* Silent: the in-memory flow keeps working. */
      }
    })
    .catch(() => {});
}

/** Delete the saved sitting. Never throws; safe to call without
 * awaiting (the returned promise always resolves). */
export function clearWizard(): Promise<void> {
  return (async () => {
    try {
      const db = await openDb();
      try {
        const tx = db.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).delete(KEY);
        await txComplete(tx);
      } finally {
        db.close();
      }
    } catch {
      /* Silent. */
    }
  })();
}
