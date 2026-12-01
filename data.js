// Folio v2 — in-memory workspace backed by IndexedDB. All edits go through here.
import * as S from './store.js';
import * as M from './model.js';

const recs = new Map();          // id -> record
const listeners = new Set();
const dirty = new Set();         // shard names with local changes not yet pushed
let saveTimer = null; const pendingSave = new Map();

export const shardOf = r => r.sh;
export const shardPath = sh => sh === 'ws' ? 'workspace.json' : `db/${sh.slice(3)}.json`;

export async function load() {
  let dev = await S.meta.get('device'); if (!dev) { dev = M.uid(''); await S.meta.set('device', dev); }
  M.setDevice(dev);
  for (const r of await S.all('records')) { recs.set(r.id, r); for (const v of Object.values(r.f)) M.observe(v.ts); }
  shape++; ver++;
  for (const sh of (await S.meta.get('dirty')) || []) dirty.add(sh);
  return recs.size;
}
export function onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
// every change bumps the version; caches (memo) and the by-type index are rebuilt only when it moves
let ver = 0, shape = 0;
function emit(info) { ver++; if (info && (info.type === 'create' || info.type === 'sync' || info.type === 'wipe')) shape++; for (const fn of listeners) try { fn(info); } catch (e) { console.error(e); } }
export const version = () => ver;
const memos = new Map();
/** compute once per data version (cleared by any change) */
export function memo(key, fn) { const m = memos.get(key); if (m && m.v === ver) return m.r; const r = fn(); memos.set(key, { v: ver, r }); return r; }
let kinds = null, kindsShape = -1;
const ofKind = k => { if (kindsShape !== shape || !kinds) { kinds = new Map(); for (const r of recs.values()) { let a = kinds.get(r.k); if (!a) kinds.set(r.k, a = []); a.push(r); } kindsShape = shape; } return kinds.get(k) || []; };

function schedule(r) {
  pendingSave.set(r.id, r); dirty.add(r.sh);
  clearTimeout(saveTimer); saveTimer = setTimeout(flush, 250);
}
export async function flush() {
  clearTimeout(saveTimer); const batch = [...pendingSave.values()]; pendingSave.clear();
  if (batch.length) await S.putMany('records', batch);
  await S.meta.set('dirty', [...dirty]);
}

export const getRec = id => recs.get(id) || null;
export const live = id => { const r = recs.get(id); return r && M.alive(r) ? r : null; };
export const all = (k, pred) => ofKind(k).filter(pred ? r => M.alive(r) && pred(r) : r => M.alive(r));
export const val = M.get;
export const deleted = k => [...recs.values()].filter(r => r.k === k && !M.alive(r));

export function create(k, sh, fields) { const r = M.newRecord(k, sh, fields); recs.set(r.id, r); journal({ op: 'create', id: r.id }); schedule(r); emit({ type: 'create', id: r.id }); return r; }
export function update(id, fields) {
  const r = recs.get(id); if (!r) return false; const ts = M.now(); let ch = false; const before = {}, after = {};
  for (const [n, v] of Object.entries(fields)) { const old = M.get(r, n); if (M.set(r, n, v, ts)) { ch = true; before[n] = old === undefined ? null : old; after[n] = v; } }
  if (ch) { journal({ op: 'update', id, before, after }); schedule(r); emit({ type: 'update', id, fields: Object.keys(fields) }); }
  return ch;
}
export function trash(id) { const r = recs.get(id); if (!r) return; const was = M.alive(r); M.remove(r); if (was) journal({ op: 'trash', id }); schedule(r); emit({ type: 'delete', id }); }
export function restore(id) { const r = recs.get(id); if (!r) return; if (!M.alive(r)) journal({ op: 'restore', id }); r.del = null; M.set(r, '_restored', Date.now()); schedule(r); emit({ type: 'update', id }); }

// --- used by sync ---
export const shards = () => { const s = new Set(['ws']); for (const r of recs.values()) s.add(r.sh); return [...s]; };
export function shardRecords(sh) { const o = {}; for (const r of recs.values()) if (r.sh === sh) o[r.id] = r; return o; }
export async function replaceShard(sh, merged) {
  const changed = [];
  for (const r of Object.values(merged)) { const old = recs.get(r.id); if (!old || JSON.stringify(old) !== JSON.stringify(r)) { recs.set(r.id, r); changed.push(r); } }
  if (changed.length) { await S.putMany('records', changed); emit({ type: 'sync', ids: changed.map(r => r.id) }); }
}
export const isDirty = sh => dirty.has(sh);
export async function markClean(sh) { dirty.delete(sh); await S.meta.set('dirty', [...dirty]); }
export const dirtyShards = () => [...dirty];
export const count = () => recs.size;
/** Start over: every record and attachment on this device is removed; settings, GitHub connection and keys stay */
export async function resetRecords() {
  clearTimeout(saveTimer); pendingSave.clear(); recs.clear(); dirty.clear();
  await S.clearStores(['records', 'blobs']); await S.meta.set('dirty', []); await S.meta.set('upq', []);
  emit({ type: 'wipe' });
}
export async function wipe() { recs.clear(); dirty.clear(); await S.clearAll(); emit({ type: 'wipe' }); }

// ---------- undo / redo ----------
// Every change you make (a field, a new card, a deleted card or tab…) is written down; changes made together (within a moment,
// including what Folio does on its own as a result) form one step. Undo puts the step back, Redo does it again.
// Changes that come from another device (sync) and Folio's own housekeeping (quiet) are not steps.
const undoStack = [], redoStack = []; let group = null, groupT = 0, quietN = 0, replaying = false;
const histListeners = new Set();
const histEmit = () => { for (const fn of histListeners) try { fn(); } catch {} };
function journal(e) {
  if (quietN || replaying) return;
  if (!group) { group = { at: Date.now(), ops: [] }; undoStack.push(group); if (undoStack.length > 60) undoStack.shift(); redoStack.length = 0; }
  group.ops.push(e); clearTimeout(groupT); groupT = setTimeout(() => { group = null; histEmit(); }, 250); histEmit();
}
/** run fn without recording its changes (sync, start-up housekeeping) */
export function quiet(fn) { quietN++; try { return fn(); } finally { quietN--; } }
export async function quietAsync(fn) { quietN++; try { return await fn(); } finally { quietN--; } }
/** forget the steps (after start-up / loading) */
export function clearHistory() { undoStack.length = 0; redoStack.length = 0; group = null; histEmit(); }
export const historyOps = () => undoStack.map(g => g.ops.map(o => o.op + ':' + o.id + (o.after ? ':' + Object.keys(o.after).join(',') : '')));
export const canUndo = () => undoStack.some(g => g.ops.length);
export const canRedo = () => redoStack.length > 0;
export const onHistory = fn => { histListeners.add(fn); return () => histListeners.delete(fn); };
function applyOps(ops, back) {
  replaying = true;
  try {
    for (const e of back ? [...ops].reverse() : ops) {
      const r = recs.get(e.id); if (!r) continue;
      if (e.op === 'update') update(e.id, back ? e.before : e.after);
      else if (e.op === 'create') back ? trash(e.id) : restore(e.id);
      else if (e.op === 'trash') back ? restore(e.id) : trash(e.id);
      else if (e.op === 'restore') back ? trash(e.id) : restore(e.id);
    }
  } finally { replaying = false; }
}
/** undo the last step; returns the number of changes put back (0 when there is nothing to undo) */
export function undo() {
  clearTimeout(groupT); group = null;
  while (undoStack.length && !undoStack[undoStack.length - 1].ops.length) undoStack.pop();
  const g = undoStack.pop(); if (!g) return 0;
  applyOps(g.ops, true); redoStack.push(g); histEmit(); return g.ops.length;
}
export function redo() {
  clearTimeout(groupT); group = null;
  const g = redoStack.pop(); if (!g) return 0;
  applyOps(g.ops, false); undoStack.push(g); histEmit(); return g.ops.length;
}
