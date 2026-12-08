// Ideas live in IndexedDB. One record per idea; its brief draft rides along on it.
import { ALL_EXAMPLES, dealExamples } from './ideas.js';

const DB_NAME = 'shook';
const EXAMPLE_TEXTS = new Set(ALL_EXAMPLES.map((e) => e.text));
const STORE = 'ideas';

let dbPromise;
function db() {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(STORE, { keyPath: 'id' });
    };
    req.onsuccess = () => {
      const d = req.result;
      // Another tab wants to upgrade or delete the database: step aside, or
      // its request (and every open after it) waits forever. Reopen on next use.
      d.onversionchange = () => {
        d.close();
        dbPromise = null;
      };
      resolve(d);
    };
    req.onerror = () => {
      dbPromise = null;
      reject(req.error);
    };
  });
  return dbPromise;
}

async function run(mode, fn) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const tx = d.transaction(STORE, mode);
    const req = fn(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = () => reject(tx.error);
  });
}

const newId = () =>
  globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

export const emptyBrief = () => ({ hook: '', points: ['', '', ''], cta: '' });

export async function allIdeas() {
  return (await run('readonly', (s) => s.getAll())) ?? [];
}

// Where an idea is: in the jar, pinned on the wall as a planned post, or done.
export async function openIdeas() {
  return (await allIdeas()).filter((i) => !i.done && !i.onWall);
}

// Newest first, the way a wall fills up.
export async function wallIdeas() {
  return (await allIdeas()).filter((i) => i.onWall && !i.done).sort((a, b) => (b.wallAt ?? 0) - (a.wallAt ?? 0));
}

// Finished ideas (copied or posted), newest first.
export async function doneIdeas() {
  return (await allIdeas()).filter((i) => i.done).sort((a, b) => (b.doneAt ?? 0) - (a.doneAt ?? 0));
}

export async function addIdea({ text, platform, from, brief, pillar, note }) {
  const idea = { id: newId(), text, platform, createdAt: Date.now(), done: false, brief: { ...emptyBrief(), ...brief } };
  if (pillar) idea.pillar = pillar;
  if (note) idea.note = note;
  if (from) Object.assign(idea, { from, sample: false }); // made again from a posted idea: yours
  await run('readwrite', (s) => s.put(idea));
  return idea;
}

export async function getIdea(id) {
  return run('readonly', (s) => s.get(id));
}

export async function updateIdea(id, patch) {
  const idea = await getIdea(id);
  if (!idea) return null;
  const next = { ...idea, ...patch, updatedAt: Date.now() };
  await run('readwrite', (s) => s.put(next));
  return next;
}

// Writes a whole record back, as it was (undo after a delete).
export async function putIdea(idea) {
  await run('readwrite', (s) => s.put(idea));
  return idea;
}

// Renames a theme on every idea that has it, in one transaction.
// A null name takes the theme off them. Returns how many changed.
export async function renamePillar(from, to) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const tx = d.transaction(STORE, 'readwrite');
    let n = 0;
    tx.objectStore(STORE).openCursor().onsuccess = (e) => {
      const c = e.target.result;
      if (!c) return;
      if (c.value.pillar === from) {
        const next = { ...c.value };
        if (to) next.pillar = to;
        else delete next.pillar;
        c.update(next);
        n++;
      }
      c.continue();
    };
    tx.oncomplete = () => resolve(n);
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteIdea(id) {
  await run('readwrite', (s) => s.delete(id));
}

// Backup: everything that's yours. Untouched examples are left out; a fresh
// handful comes with every visit anyway.
export async function exportIdeas() {
  return (await allIdeas()).filter((i) => !(isExample(i) && !i.done && !i.onWall && isBlank(i.brief)));
}

// Restore merges by id: a backed-up idea replaces the same one here.
export async function importIdeas(list) {
  await run('readwrite', (s) => {
    for (const i of list) s.put(i);
  });
}

// Examples: every visit swaps the untouched ones for a fresh random handful.
// An example you start a brief on, pin or finish is yours and stays.
const isBlank = (b) => !b || [b.hook, ...(b.points ?? []), b.cta].every((v) => !v);
// sample: false marks an idea as yours even when its text matches an example.
export const isExample = (i) => i.sample || (i.sample !== false && EXAMPLE_TEXTS.has(i.text));

// Read, clear and refill in one transaction, so two tabs opening at once
// can't both add a handful.
export async function dealFreshExamples(n) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const tx = d.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    const req = store.getAll();
    req.onsuccess = () => {
      const all = req.result;
      const stale = all.filter((i) => isExample(i) && !i.done && !i.onWall && isBlank(i.brief));
      const keep = new Set(all.filter((i) => !stale.includes(i)).map((i) => i.text));
      for (const i of stale) store.delete(i.id);
      dealExamples(n, keep).forEach(({ platform, text }, k) =>
        store.put({ id: newId(), text, platform, createdAt: Date.now() + k, done: false, brief: emptyBrief(), sample: true })
      );
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

// Dust: an idea nobody has touched for a month. Any save (edit, a brief
// draft, Keep) counts as a touch; examples are dealt fresh, so never dusty.
export const DUST_DAYS = 30;
export const ageDays = (i) => Math.floor((Date.now() - (i.updatedAt ?? i.createdAt ?? Date.now())) / 864e5);
export const isDusty = (i) => !i.done && !i.onWall && ageDays(i) >= DUST_DAYS;
