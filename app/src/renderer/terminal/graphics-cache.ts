import type { VirtualPlacement } from './kitty-virtual';

export interface StoredVirtualImage {
  imageId: number;
  version: number;
  width: number;
  height: number;
  blob: Blob;
}

export interface StoredVirtualGraphics {
  images: StoredVirtualImage[];
  placements: VirtualPlacement[];
}

interface StoredTerminalRecord {
  address: string;
  updatedAt: number;
  placements: VirtualPlacement[];
}

interface StoredImageRecord extends StoredVirtualImage {
  key: string;
  address: string;
}

// The address key includes core, peer, terminal address and creation time.
// Legacy bare addresses age out through the same bounded record limit.
const DB_NAME = 'plug-terminal-graphics';
const DB_VERSION = 1;
const RECORDS = 'records';
const IMAGES = 'images';
const MAX_STORED_TERMINALS = 8;

let databasePromise: Promise<IDBDatabase> | null = null;

function database(): Promise<IDBDatabase> {
  if (databasePromise) return databasePromise;
  databasePromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(RECORDS)) {
        db.createObjectStore(RECORDS, { keyPath: 'address' });
      }
      if (!db.objectStoreNames.contains(IMAGES)) {
        const images = db.createObjectStore(IMAGES, { keyPath: 'key' });
        images.createIndex('address', 'address', { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('cannot open terminal graphics cache'));
  });
  databasePromise.catch(() => {
    databasePromise = null;
  });
  return databasePromise;
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('terminal graphics cache request failed'));
  });
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error ?? new Error('terminal graphics cache aborted'));
    transaction.onerror = () => reject(transaction.error ?? new Error('terminal graphics cache failed'));
  });
}

function imageKey(address: string, imageId: number, version: number): string {
  return `${address}\u0000${imageId}:${version}`;
}

export async function loadTerminalGraphics(
  address: string,
): Promise<StoredVirtualGraphics | null> {
  const db = await database();
  const transaction = db.transaction([RECORDS, IMAGES], 'readonly');
  const [record, images] = await Promise.all([
    requestResult(transaction.objectStore(RECORDS).get(address)) as Promise<StoredTerminalRecord | undefined>,
    requestResult(transaction.objectStore(IMAGES).index('address').getAll(address)) as Promise<
      StoredImageRecord[]
    >,
  ]);
  if (!record) return null;
  return {
    images: images.map(({ imageId, version, width, height, blob }) => ({
      imageId,
      version,
      width,
      height,
      blob,
    })),
    placements: record.placements,
  };
}

export async function saveTerminalGraphics(
  address: string,
  snapshot: StoredVirtualGraphics,
): Promise<void> {
  const db = await database();
  const existing = db.transaction(IMAGES, 'readonly');
  const existingKeys = (await requestResult(
    existing.objectStore(IMAGES).index('address').getAllKeys(address),
  )) as IDBValidKey[];
  const transaction = db.transaction([RECORDS, IMAGES], 'readwrite');
  const records = transaction.objectStore(RECORDS);
  const images = transaction.objectStore(IMAGES);
  const wanted = new Set<string>();
  for (const image of snapshot.images) {
    const key = imageKey(address, image.imageId, image.version);
    wanted.add(key);
    images.put({ ...image, key, address } satisfies StoredImageRecord);
  }
  for (const key of existingKeys) {
    if (!wanted.has(String(key))) images.delete(key);
  }
  records.put({
    address,
    updatedAt: Date.now(),
    placements: snapshot.placements,
  } satisfies StoredTerminalRecord);
  await transactionDone(transaction);
  await pruneOldRecords(db);
}

async function pruneOldRecords(db: IDBDatabase): Promise<void> {
  const read = db.transaction(RECORDS, 'readonly');
  const all = (await requestResult(read.objectStore(RECORDS).getAll())) as StoredTerminalRecord[];
  if (all.length <= MAX_STORED_TERMINALS) return;
  for (const record of all
    .sort((a, b) => a.updatedAt - b.updatedAt)
    .slice(0, all.length - MAX_STORED_TERMINALS)) {
    await deleteTerminalGraphics(record.address);
  }
}

export async function deleteTerminalGraphics(address: string): Promise<void> {
  const db = await database();
  const read = db.transaction(IMAGES, 'readonly');
  const keys = (await requestResult(
    read.objectStore(IMAGES).index('address').getAllKeys(address),
  )) as IDBValidKey[];
  const transaction = db.transaction([RECORDS, IMAGES], 'readwrite');
  transaction.objectStore(RECORDS).delete(address);
  const images = transaction.objectStore(IMAGES);
  for (const key of keys) images.delete(key);
  await transactionDone(transaction);
}
