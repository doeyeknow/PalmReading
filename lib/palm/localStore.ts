import type { PalmScanInputs } from "./types";

/* On-device palm scan store (Adam, 2026-12-04): new scans
 * live in this device's IndexedDB as scan facts only. The
 * server keeps entitlement/payment records, never the scan
 * payload. Storage failures are surfaced to saveReading so
 * the scan flow can fall back to a locked preview instead of
 * pretending the scan was kept. */

export interface LocalReadingRecord {
  id: string;
  createdAt: number;
  inputs: PalmScanInputs;
}

const DB_NAME = "palm-local-readings";
const STORE_NAME = "readings";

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

function isRecord(v: unknown): v is LocalReadingRecord {
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  const r = v as Record<string, unknown>;
  return typeof r.id === "string" && typeof r.createdAt === "number" && !!r.inputs && typeof r.inputs === "object";
}

export async function saveLocalReading(record: LocalReadingRecord): Promise<void> {
  const db = await openDb();
  try {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).put(record, record.id);
    await txComplete(tx);
  } finally {
    db.close();
  }
}

export async function loadLocalReading(id: string): Promise<LocalReadingRecord | null> {
  try {
    if (!id) return null;
    const db = await openDb();
    try {
      const tx = db.transaction(STORE_NAME, "readonly");
      const raw = await request(tx.objectStore(STORE_NAME).get(id));
      return isRecord(raw) ? raw : null;
    } finally {
      db.close();
    }
  } catch {
    return null;
  }
}

export async function listLocalReadings(): Promise<LocalReadingRecord[]> {
  try {
    const db = await openDb();
    try {
      const tx = db.transaction(STORE_NAME, "readonly");
      const raw = await request(tx.objectStore(STORE_NAME).getAll());
      return (Array.isArray(raw) ? raw.filter(isRecord) : []).sort((a, b) => b.createdAt - a.createdAt);
    } finally {
      db.close();
    }
  } catch {
    return [];
  }
}

export async function updateLocalInputs(
  id: string,
  update: (inputs: PalmScanInputs) => PalmScanInputs,
): Promise<boolean> {
  const current = await loadLocalReading(id);
  if (!current) return false;
  await saveLocalReading({ ...current, inputs: update(structuredClone(current.inputs)) });
  return true;
}
