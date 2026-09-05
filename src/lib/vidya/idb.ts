// ─── Minimal promise-based IndexedDB wrapper (offline-first storage) ──────────
// Stores:
//   chapters  : cached chapter packages (keyPath "id")
//   attempts  : local attempt log, serves as the offline sync queue
//   progress  : per-student per-concept mastery (keyPath [studentId, conceptId])
//   meta      : small key/value store (lastSync, activeStudent, ...)

const DB_NAME = "vidyamitra";
const DB_VERSION = 1;

export type StoreName = "chapters" | "attempts" | "progress" | "meta";

let dbPromise: Promise<IDBDatabase> | null = null;

function openDB(): Promise<IDBDatabase> {
  if (typeof indexedDB === "undefined") {
    return Promise.reject(new Error("IndexedDB unavailable"));
  }
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("chapters")) {
        db.createObjectStore("chapters", { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains("attempts")) {
        const s = db.createObjectStore("attempts", { keyPath: "id", autoIncrement: true });
        s.createIndex("synced", "synced");
        s.createIndex("studentId", "studentId");
      }
      if (!db.objectStoreNames.contains("progress")) {
        const s = db.createObjectStore("progress", { keyPath: ["studentId", "conceptId"] });
        s.createIndex("studentId", "studentId");
      }
      if (!db.objectStoreNames.contains("meta")) {
        db.createObjectStore("meta", { keyPath: "key" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      dbPromise = null;
      reject(req.error);
    };
  });
  return dbPromise;
}

function tx<T>(
  store: StoreName,
  mode: IDBTransactionMode,
  fn: (s: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  return openDB().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(store, mode);
        const req = fn(t.objectStore(store));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      })
  );
}

export function idbPut<T>(store: StoreName, value: T): Promise<unknown> {
  return tx(store, "readwrite", (s) => s.put(value as object) as IDBRequest<unknown>);
}

export function idbGet<T>(store: StoreName, key: IDBValidKey): Promise<T | undefined> {
  return tx(store, "readonly", (s) => s.get(key) as IDBRequest<T | undefined>);
}

export function idbGetAll<T>(store: StoreName): Promise<T[]> {
  return tx(store, "readonly", (s) => s.getAll() as IDBRequest<T[]>);
}

export function idbDelete(store: StoreName, key: IDBValidKey): Promise<unknown> {
  return tx(store, "readwrite", (s) => s.delete(key) as IDBRequest<unknown>);
}

export function idbClear(store: StoreName): Promise<unknown> {
  return tx(store, "readwrite", (s) => s.clear() as IDBRequest<unknown>);
}

/** Read a key/value from the meta store. */
export async function getMeta<T>(key: string): Promise<T | undefined> {
  const row = await idbGet<{ key: string; value: T }>("meta", key);
  return row?.value;
}

export async function setMeta<T>(key: string, value: T): Promise<void> {
  await idbPut("meta", { key, value });
}
