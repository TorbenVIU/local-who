import { selectExpiredPreviews } from '@localwho/shared';

/**
 * Screenshot cache in the extension's IndexedDB. Exactly one entry per app (key: repo root +
 * package), overwritten on every capture, so there is never a history to clean up.
 *
 * Metadata and image blobs live in separate stores: polling, cleanup and statistics only touch
 * the small metadata records and never load the images.
 */

export interface PreviewMeta {
  appKey: string;
  repoName: string;
  packageName: string | null;
  title: string;
  urlPath: string;
  port: number;
  capturedAt: number;
  lastSeen: number;
  size: number;
}

interface PreviewImages {
  appKey: string;
  image: Blob;
  favicon: Blob | null;
}

export type PreviewRecord = PreviewMeta & Omit<PreviewImages, 'appKey'>;

export const MAX_PREVIEWS = 50;

const DB_NAME = 'localwho';
const DB_VERSION = 2;
const META = 'previewMeta';
const IMAGES = 'previewImages';
const TOUCH_THROTTLE_MS = 60 * 60_000;

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  dbPromise ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = (event) => {
      if (event.oldVersion < 1) {
        request.result.createObjectStore(META, { keyPath: 'appKey' });
        request.result.createObjectStore(IMAGES, { keyPath: 'appKey' });
        return;
      }
      // Version 2 added the service to the app key; version 1 entries can never match again.
      const upgrade = request.transaction;
      upgrade?.objectStore(META).clear();
      upgrade?.objectStore(IMAGES).clear();
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      dbPromise = null;
      reject(request.error ?? new Error('IndexedDB konnte nicht geöffnet werden.'));
    };
  });
  return dbPromise;
}

/**
 * Runs requests in one transaction. `body` registers the requests and returns a getter that
 * is evaluated once the transaction has completed.
 */
async function transact<T>(
  mode: IDBTransactionMode,
  body: (stores: { meta: IDBObjectStore; images: IDBObjectStore }) => () => T,
): Promise<T> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction([META, IMAGES], mode);
    const result = body({
      meta: transaction.objectStore(META),
      images: transaction.objectStore(IMAGES),
    });
    transaction.oncomplete = () => resolve(result());
    transaction.onerror = () => reject(transaction.error ?? new Error('IndexedDB-Fehler'));
    transaction.onabort = () => reject(transaction.error ?? new Error('IndexedDB abgebrochen'));
  });
}

async function getAllMeta(): Promise<PreviewMeta[]> {
  return transact('readonly', ({ meta }) => {
    const request = meta.getAll() as IDBRequest<PreviewMeta[]>;
    return () => request.result;
  });
}

export async function getPreviewMeta(appKey: string): Promise<PreviewMeta | undefined> {
  return transact('readonly', ({ meta }) => {
    const request = meta.get(appKey) as IDBRequest<PreviewMeta | undefined>;
    return () => request.result;
  });
}

export async function getPreviews(appKeys: readonly string[]): Promise<Map<string, PreviewRecord>> {
  return transact('readonly', ({ meta, images }) => {
    const requests = appKeys.map((key) => ({
      meta: meta.get(key) as IDBRequest<PreviewMeta | undefined>,
      images: images.get(key) as IDBRequest<PreviewImages | undefined>,
    }));
    return () => {
      const records = new Map<string, PreviewRecord>();
      for (const request of requests) {
        const metadata = request.meta.result;
        const blobs = request.images.result;
        if (metadata && blobs) {
          records.set(metadata.appKey, { ...metadata, image: blobs.image, favicon: blobs.favicon });
        }
      }
      return records;
    };
  });
}

export async function putPreview(record: PreviewRecord): Promise<void> {
  const { image, favicon, ...metadata } = record;
  await transact('readwrite', ({ meta, images }) => {
    meta.put(metadata);
    images.put({ appKey: record.appKey, image, favicon } satisfies PreviewImages);
    return () => undefined;
  });
}

/** Marks apps as seen by a scan; writes at most once per hour and app. */
export async function touchPreviews(appKeys: readonly string[], now = Date.now()): Promise<void> {
  if (appKeys.length === 0) return;
  await transact('readwrite', ({ meta }) => {
    for (const key of appKeys) {
      const request = meta.get(key) as IDBRequest<PreviewMeta | undefined>;
      request.onsuccess = () => {
        const record = request.result;
        if (record && now - record.lastSeen > TOUCH_THROTTLE_MS) {
          meta.put({ ...record, lastSeen: now });
        }
      };
    }
    return () => undefined;
  });
}

export async function cleanupPreviews(retentionDays: number, now = Date.now()): Promise<number> {
  const keys = selectExpiredPreviews(await getAllMeta(), retentionDays, MAX_PREVIEWS, now);
  if (keys.length === 0) return 0;
  await transact('readwrite', ({ meta, images }) => {
    for (const key of keys) {
      meta.delete(key);
      images.delete(key);
    }
    return () => undefined;
  });
  return keys.length;
}

export async function clearPreviews(): Promise<void> {
  await transact('readwrite', ({ meta, images }) => {
    meta.clear();
    images.clear();
    return () => undefined;
  });
}

export async function previewStats(): Promise<{ count: number; bytes: number }> {
  const records = await getAllMeta();
  return { count: records.length, bytes: records.reduce((sum, r) => sum + r.size, 0) };
}
