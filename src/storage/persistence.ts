import type { WorldState } from '../sim/types';

const DB_NAME = 'ShatteredSkyIslesDB';
const DB_VERSION = 1;
const STORE_NAME = 'worlds';
const ACTIVE_KEY = 'active_world';

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveWorldToIndexedDB(world: WorldState): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const snapshot = structuredClone(world);
    store.put(snapshot, ACTIVE_KEY);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}

export async function loadWorldFromIndexedDB(): Promise<WorldState | null> {
  try {
    const db = await openDB();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(ACTIVE_KEY);
      req.onsuccess = () => {
        db.close();
        const data = req.result as WorldState | undefined;
        if (data && Array.isArray(data.islands) && Array.isArray(data.chains)) {
          resolve(data);
        } else {
          resolve(null);
        }
      };
      req.onerror = () => {
        db.close();
        reject(req.error);
      };
    });
  } catch {
    return null;
  }
}

export async function clearIndexedDB(): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(ACTIVE_KEY);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}

export function serializeWorldJSON(world: WorldState): string {
  return JSON.stringify(world, null, 2);
}

export function parseWorldJSON(raw: string): WorldState {
  const parsed = JSON.parse(raw) as WorldState;
  if (
    !parsed ||
    typeof parsed !== 'object' ||
    !Array.isArray(parsed.islands) ||
    !Array.isArray(parsed.chains) ||
    !Array.isArray(parsed.chronicle)
  ) {
    throw new Error('Invalid Shattered Sky-Isles save file format.');
  }
  return parsed;
}
