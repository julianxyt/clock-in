// Keeps everything in this phone's own database (IndexedDB).
import { emptyState } from './store.js';

let opening;
const open = () => opening ??= new Promise((resolve, reject) => {
  const r = indexedDB.open('clock', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('state');
  r.onsuccess = () => {
    r.result.onclose = () => { opening = null; }; // phones may close it in the background
    resolve(r.result);
  };
  r.onerror = () => { opening = null; reject(r.error); };
});
const BLOCKED = 'This phone won’t let the app save. Free up some space, or leave private browsing, then try again.';

export async function read() {
  try {
    const db = await open();
    return await new Promise((resolve, reject) => {
      const r = db.transaction('state').objectStore('state').get('state');
      r.onsuccess = () => resolve(r.result ?? emptyState());
      r.onerror = () => reject(r.error);
    });
  } catch { throw new Error(BLOCKED); }
}

// Reads, changes and saves in one transaction, so two open tabs can't overwrite each other.
// Resolves only once the phone has written it to disk.
export async function change(fn) {
  let db;
  try { db = await open(); } catch { throw new Error(BLOCKED); }
  return new Promise((resolve, reject) => {
    let state, problem;
    const tx = db.transaction('state', 'readwrite', { durability: 'strict' }), store = tx.objectStore('state');
    const r = store.get('state');
    r.onsuccess = () => {
      state = r.result ?? emptyState();
      try { fn(state); store.put(state, 'state'); } catch (e) { problem = e; tx.abort(); }
    };
    tx.oncomplete = () => resolve(state);
    tx.onabort = () => reject(problem ?? new Error(BLOCKED));
  });
}
