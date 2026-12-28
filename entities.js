// Folio v2 — linked records around each project (a row of the Planning KPI Tracker):
//   Customer → many Projects → many ECX applications; each Project also has Tasks, one ECPAR (with history),
//   one Work record (site survey, findings, loading, documents check, report, connection charge bill ref),
//   Document links and an Activity Log. Every field is stored as 'p:<key>' so the edit card works on all of them.
// Records made by the migration get the same id on every device, so two devices never make two copies.
import * as D from './data.js';
import * as M from './model.js';
import * as DB from './db.js';
import { parseDate, dateAdd, dateBetween, startOfDay, toISODate, formatDate } from './dates.js';

export const TASK_STATUS = ['Not Started', 'Pending', 'In Progress', 'Completed', 'On Hold'];
export const PRIORITY = ['High', 'Medium', 'Low'];
export const ECPAR_STATUS = ['Submitted', 'Pending Revision', 'Resubmitted'];
export const ECPAR_ACTIVE = ['Pending Revision']; // rejected, waiting for the resubmission
/** older ECPAR statuses, mapped onto the three kept ones (In Revision / Ready to Resubmit were steps of Pending Revision) */
const ECPAR_OLD = { 'In Revision': 'Pending Revision', 'Ready to Resubmit': 'Pending Revision' };
export const ECX_STATUS = ['Submitted', 'Rejected', 'Resubmitted', 'Closed'];
export const ECX_ACTIVE = ['Rejected']; // on the Rejected ECX page until resubmitted
// rejection reason categories are picked when a rejection is recorded (never guessed from the text)
export const ECPAR_REASONS = ['Technical data issues', 'Drawing / layout issues', 'Load summary issues', 'Other'];
export const ECX_REASONS = ['Incomplete documents', 'Drawing not compliant', 'Additional information required', 'Revised documents required', 'Other'];
// customer supply details (Customer Information)
export const TARIFFS = ['Domestic', 'Commercial'];
// Type of Supply (shown in Metering Scheme); 'Underground' from before is a Service Cable
export const APP_TYPES = ['Service Line', 'Service Cable'];
export const METER_TYPES = ['1-Phase', '3-Phase', 'LVCT'];
/** Metering Scheme of a development (Load Summary): one type, or a mix */
export const METER_SCHEMES = [...METER_TYPES, '1-Phase & 3-Phase', '1-Phase & LVCT', '3-Phase & LVCT', '1-Phase, 3-Phase & LVCT'];
export const NEM_METER_TYPES = ['1-Phase', '3-Phase', 'PV Meter'];
// SAL100KW sub-type (shown with the category in Project Information); Government Subsidy is the customer's subsidy (Long Text uses it)
export const SAL_TYPES = ['Normal Project', 'Government Subsidy (70%)', 'Government Subsidy (100%)'];
// SAL100KW / UOS / TOS and Non Turnkey: Technical findings is a set of fields keyed in by hand (not linked to the Long Text)
export const FINDINGS = [['tfHtLt', 'HT / LT', 'e.g. LT'], ['tfSub', 'Substation', 'e.g. DS1234 TAMAN KEMENA'], ['tfFeeder', 'Feeder', 'e.g. FEEDER 2'], ['tfTx', 'Transformer Size (kVA)', 'e.g. 500'], ['tfSpan', 'HT / LT (p/span)', 'e.g. 4 p/span LT'],
  ['tfUg', 'HV / LV Underground Cable (m)', 'e.g. 25'], ['tfSlSc', 'SL (span) / SC (m)', 'e.g. 1 span SL'], ['tfPl', 'Public Light (ea)', 'e.g. 2'],
  ['tfBox', 'St. light Control Box (ea)', 'e.g. 1'], ['tfHdd', 'HDD / Road Reinstatement (m)', 'e.g. 12']];
export const structuredFindings = cats => [].concat(cats || []).some(c => ['SAL100KW', 'Upgrading of Supply', 'Temporary Supply', 'Non Turnkey', 'Substation Site Enquiry'].includes(c));
// Turnkey Stage 1 / 2 have no site survey: only the task checklist (document review)
export const needsSurvey = cats => !([].concat(cats || []).some(c => ['Turnkey Stage 1', 'Turnkey Stage 2'].includes(c)));
// Sub-categories: SAL100KW → Subsidy 70% / 100%, NP, UOS, TOS (UOS and TOS are kept as their own category underneath);
// Non Turnkey → BDA, JKR (Sarawak or Federal is picked in the Long Text), Commercial, Commercial & Residential, Residential
export const SAL_SUBS = ['Subsidy (70%)', 'Subsidy (100%)', 'Normal Project (NP)', 'Upgrading of Supply (UOS)', 'Temporary Supply (TOS)'];
export const NTK_SUBS = ['BDA', 'JKR', 'Commercial', 'Commercial & Residential', 'Residential'];
const NTK_KEY = { BDA: 'bda', JKR: 'jkrs', Commercial: 'commercial', 'Commercial & Residential': 'mixed', Residential: 'residential' };
/** the project's sub-category: '' when it still has to be chosen, null when its category has none */
export function subOf(row, cats = categories(row)) {
  cats = [].concat(cats || []);
  if (cats.includes('Upgrading of Supply')) return 'Upgrading of Supply (UOS)';
  if (cats.includes('Temporary Supply')) return 'Temporary Supply (TOS)';
  const auto = typeof window !== 'undefined' && (window.FOLIO_AUTOSUB ?? (typeof sessionStorage !== 'undefined' && sessionStorage.getItem('folio-autosub') === '1')); // older automated tests only: skip the choose-first step
  if (cats.includes('SAL100KW')) return D.val(row, 'salSub') || (auto ? 'Normal Project (NP)' : '');
  if (cats.includes('Non Turnkey')) return D.val(row, 'ntkSub') || (auto ? 'Commercial' : '');
  return null;
}
export const subOptions = cats => { cats = [].concat(cats || []); return cats.some(c => ['SAL100KW', 'Upgrading of Supply', 'Temporary Supply'].includes(c)) ? SAL_SUBS : cats.includes('Non Turnkey') ? NTK_SUBS : null; };
export function setSub(row, v) {
  const d = DB.kpiDb(), cp = DB.propByName(d, 'Project Category'), cats = categories(row);
  if (NTK_SUBS.includes(v)) { const k = NTK_KEY[v], cur = D.val(row, 'ntkType'); D.update(row.id, { ntkSub: v, ntkType: v === 'JKR' && /^jkr/.test(cur || '') ? cur : k }); return; }
  const cat = v === 'Upgrading of Supply (UOS)' ? 'Upgrading of Supply' : v === 'Temporary Supply (TOS)' ? 'Temporary Supply' : 'SAL100KW';
  D.update(row.id, { ['p:' + cp.id]: [cat], salSub: cat === 'SAL100KW' ? v : null });
  const c = customerOf(row), pct = (/\((\d+%)\)/.exec(v) || [])[1];
  if (c && cat === 'SAL100KW') { if (/^Subsidy/.test(v)) { setCustomer(c, 'tariff', 'Domestic'); setCustomer(c, 'subsidy', 'Yes'); setCustomer(c, 'subsidyPct', pct); } else setCustomer(c, 'subsidy', 'No'); }
}
// standard tasks, added once to every open project; deleting one does not bring it back
//   with an ECPAR: ECPAR Estimation, Draft Locality Plan, RPC Report · SSE & Turnkey Stage 1: RPC Report · NEM: NEM Report
export const STD_TASKS = ['ECPAR Estimation', 'Draft Locality Plan', 'RPC Report'];
export function stdTasksFor(cats) {
  cats = [].concat(cats || []); if (!cats.length) return [];
  if (!reportOnly(cats)) return STD_TASKS;
  return [...new Set(cats.flatMap(c => c === 'NEM Solar' ? ['NEM Report'] : ['Substation Site Enquiry', 'Turnkey Stage 1'].includes(c) ? ['RPC Report'] : []))];
}
// Project Category is one choice: a project with several keeps one (a work category first, e.g. SAL100KW over 'New Application')
function singleCategory() {
  const d = DB.kpiDb(), p = d && DB.propByName(d, 'Project Category'); if (!p) return;
  for (const r of DB.rows(d.id)) { const v = D.val(r, 'p:' + p.id); if (Array.isArray(v) && v.length > 1) D.update(r.id, { ['p:' + p.id]: [v.find(x => DB.CATEGORIES.includes(x)) || v[0]] }); }
}
// 'Transformer & feeder loading' was removed from the Site Survey: text typed there moves once into 2) Substation (edit it there)
function moveLoading() {
  for (const w of D.all('work')) { const t = String(g(w, 'loading', '') || '').trim(); if (!t) continue;
    D.update(w.id, g(w, 'tfSub') || g(w, 'tfFeeder') ? { 'p:loading': null, 'p:remark': [g(w, 'remark', ''), 'Transformer & feeder loading: ' + t].filter(Boolean).join('\n') } : { 'p:tfSub': t, 'p:loading': null }); }
}
function ensureStdTasks() {
  const d = DB.kpiDb(); if (!d) return; const n = Date.now();
  for (const r of DB.rows(d.id)) {
    const i = DB.kpiInfo(r, d, n), key = [].concat(i.category || []).join('|'), was = D.val(r, 'stdTasks');
    if (was === key) continue;
    if (was === 1) { D.update(r.id, { stdTasks: key }); continue; } // added before (old marker): leave as is
    const want = stdTasksFor(i.category);
    if (i.archived || i.finished || i.status === 'Done') continue;
    // category changed: a standard task of the old category that was never touched (Not Started, no due date) goes to Trash
    if (was) { const all = ['ECPAR Estimation', 'Draft Locality Plan', 'RPC Report', 'NEM Report'];
      for (const t of tasksOf(r.id)) { const nm = String(g(t, 'name', '')).trim(); if (all.includes(nm) && !want.includes(nm) && g(t, 'status', 'Not Started') === 'Not Started' && !g(t, 'due')) D.trash(t.id); } }
    if (!want.length) { D.update(r.id, { stdTasks: key }); continue; }
    const have = new Set(tasksOf(r.id).map(t => String(g(t, 'name', '')).trim().toLowerCase()));
    for (const name of want) if (!have.has(name.toLowerCase())) D.create('task', r.sh, { project: r.id, created: n, 'p:name': name, 'p:status': 'Not Started', 'p:priority': 'Medium' });
    D.update(r.id, { stdTasks: key });
  }
}
function migrateSupplyType() { for (const c of D.all('cust')) if (g(c, 'apptype') === 'Underground') D.update(c.id, { 'p:apptype': 'Service Cable' }); }
export { PREMISE_TYPES } from './ccrates.js';
export const TASK_TYPES = ['ECX', 'ECPAR', 'Site Survey', 'Report', 'Other'];
const OLD_STATUS = { ecpar: { Rejected: 'Pending Revision' }, ecx: { 'Pending Action': 'Rejected', 'In Review': 'Rejected', 'In Revision': 'Rejected', 'Ready to Resubmit': 'Rejected' } }; // older ECX statuses → Rejected
export const ACT_TYPES = ['Note', 'Site survey', 'Document check', 'ECPAR', 'ECX', 'Customer follow-up', 'Report'];

export const g = (r, k, d = null) => D.val(r, 'p:' + k, d);
const tv = v => String(v ?? '').trim();
const P = n => { const d = DB.kpiDb(); return d && DB.propByName(d, n); };
const rowVal = (row, n) => { const p = P(n); return p ? DB.value(row, p) : null; };
const setRow = (row, n, v) => { const p = P(n); if (p) D.update(row.id, { ['p:' + p.id]: v }); };
const shard = () => 'db:' + DB.kpiDb().id;
const hash = s => { let a = 5381; for (const c of s) a = ((a << 5) + a + c.charCodeAt(0)) >>> 0; return a.toString(36); };
export const custKey = s => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase();
const today = now => toISODate(new Date(now));

/** make (or bring back) a record with a fixed id */
function ensure(k, id, fields) {
  const old = D.getRec(id);
  if (old) { if (!D.live(id)) D.restore(id); return old; }
  return D.create(k, shard(), { id, created: Date.now(), ...fields });
}

// ---------------- categories ----------------
export const reportOnly = cats => cats.length > 0 && cats.every(c => DB.REPORT_ONLY.includes(c));
/** Project Reference No (ECPAR) is 'Not applicable' for report-only categories, except Turnkey Stage 1, which has an ECPAR number */
export const noEcparRef = cats => reportOnly(cats) && !cats.includes('Turnkey Stage 1');
export const categories = row => [].concat(rowVal(row, 'Project Category') || []);

// ---------------- customers ----------------
export const customers = () => D.all('cust');
export const customerOf = row => D.live(D.val(row, 'cust'));
export const projects = () => { const d = DB.kpiDb(); return d ? DB.rows(d.id) : []; };
export const projectsOf = custId => projects().filter(r => D.val(r, 'cust') === custId);

/** projects with the same customer name (each has its own customer details) */
export const projectsNamed = name => { const k = custKey(name || ''); return k ? projects().filter(r => custKey(DB.title(r)) === k) : []; };
let custCount = null; // customer id → number of projects linked, built once per ensureModel
/** a project whose Reference No (ECX) / Project Reference No (ECPAR) is empty or N/A takes the number typed in its saved Long Text */
function refsFromLongText(dbr) {
  const PX = DB.propByName(dbr, DB.REF_ECX), PP = DB.propByName(dbr, DB.REF_ECPAR); if (!PX && !PP) return;
  const real = v => { v = String(v ?? '').trim(); return v && !/^n\.?\/?a\.?$/i.test(v) ? v : ''; };
  const latest = new Map(); for (const c of D.all('ccalc')) { const pid = D.val(c, 'project'), lt = ((D.val(c, 'snap') || {}).inputs || {}).lt; if (!pid || !lt) continue; const v = D.val(c, 'version', 0), cur = latest.get(pid); if (!cur || v >= cur.v) latest.set(pid, { v, lt }); }
  for (const [pid, { lt }] of latest) { const r = D.live(pid); if (!r) continue;
    for (const [P, k] of [[PX, 'ref'], [PP, 'projectRef']]) if (P && !real(D.val(r, 'p:' + P.id)) && real(lt[k])) D.update(r.id, { ['p:' + P.id]: real(lt[k]) }); }
}
/** Station names in capitals (Bintulu → BINTULU), like the other stations: the option list and every project that uses it */
function stationsUpper(dbr) {
  const P = DB.propByName(dbr, 'Station'); if (!P || !Array.isArray(P.options)) return;
  const low = P.options.filter(o => o && o.name && o.name !== o.name.toUpperCase()); if (!low.length) return;
  const map = new Map(low.map(o => [o.name, o.name.toUpperCase()]));
  const seen = new Set(), options = [];
  for (const o of P.options) { const n = map.get(o.name) || o.name; if (seen.has(n)) continue; seen.add(n); options.push({ ...o, name: n }); }
  DB.saveProps(dbr, DB.props(dbr).map(p => p.id === P.id ? { ...p, options } : p));
  for (const r of DB.rows(dbr.id)) { const v = D.val(r, 'p:' + P.id); if (typeof v === 'string' && map.has(v)) D.update(r.id, { ['p:' + P.id]: map.get(v) }); else if (Array.isArray(v) && v.some(x => map.has(x))) D.update(r.id, { ['p:' + P.id]: v.map(x => map.get(x) || x) }); }
}
/** each project has its OWN customer details (address, load, units, phone, tariff …), even when the customer name is the same
 *  as another project's — so changing one project never changes another. Older projects that shared one record are split once:
 *  the newest keeps it, each older one gets its own copy (load / units / premise from its own saved calculation when it has one). */
function linkCustomer(row) {
  const name = DB.title(row); if (!name || name === 'Untitled') return;
  let cur = customerOf(row);
  if (cur) {
    if ((custCount ? custCount.get(cur.id) || 0 : 2) > 1) { const sharers = projectsOf(cur.id); // only when shared (rare): no scan of every project for each project
    if (sharers.length > 1) {
      const keep = sharers.slice().sort((a, b) => (D.val(b, 'created') || 0) - (D.val(a, 'created') || 0))[0];
      if (keep.id !== row.id) { cur = ownCustomer(row, cur, D.val(keep, 'created') || 0); if (custCount) custCount.set(D.val(row, 'cust'), 1); }
    } }
    if (g(cur, 'name') !== name.trim() && custKey(g(cur, 'name')) !== custKey(name)) D.update(cur.id, { 'p:name': name.trim() }); // renamed
    return;
  }
  const c = ensure('cust', 'cp' + row.id, { 'p:name': name.trim() });
  if (!g(c, 'name')) D.update(c.id, { 'p:name': name.trim() });
  if (!g(c, 'address') && rowVal(row, 'Address')) D.update(c.id, { 'p:address': rowVal(row, 'Address') });
  if (!g(c, 'map') && rowVal(row, 'Pin Location')) D.update(c.id, { 'p:map': rowVal(row, 'Pin Location') });
  D.update(row.id, { cust: c.id });
}
/** a field's value as it was at time T (ms), from the record's edit history; null when it was not set yet */
const tsMs = ts => parseInt(String(ts || '').split(':')[0], 36) || 0;
export function valueAt(rec, n, T) {
  const cands = [].concat(rec && rec.f && rec.f[n] ? [rec.f[n]] : [], ((rec && rec.h) || []).filter(e => e.n === n));
  let best = null; for (const c of cands) { const t = tsMs(c.ts); if (t <= T && (!best || t > tsMs(best.ts))) best = c; }
  return best ? { v: best.v } : null;
}
/** this project's own copy of a shared customer record: its details as they were before the newer project took the record over
 *  (from the edit history), then load / units / premise from its own saved calculation */
function ownCustomer(row, from, since) {
  const raw = D.getRec(from.id), props = {};
  for (const k of Object.keys(from.f || {})) if (k.startsWith('p:')) {
    const old = since ? valueAt(raw, k, since) : { v: D.val(from, k) };
    if (old && old.v != null && old.v !== '') props[k] = old.v;
  }
  props['p:name'] = DB.title(row).trim();
  const snap = D.all('ccalc', c => D.val(c, 'project') === row.id).sort((a, b) => D.val(b, 'version', 0) - D.val(a, 'version', 0))[0];
  const inp = (snap && (D.val(snap, 'snap') || {}).inputs) || null;
  if (inp) { if (inp.applied != null && inp.applied !== '') props['p:load'] = inp.applied; if (inp.units != null && inp.units !== '') props['p:units'] = inp.units; if (inp.premise) props['p:premise'] = inp.premise; }
  // the project's own Address / Pin Location (copied over by the shared record): as they were before, when the history has it
  const dbr = DB.kpiDb(), rr = D.getRec(row.id);
  for (const [prop, key] of [['Address', 'address'], ['Pin Location', 'map']]) {
    const P = DB.propByName(dbr, prop); if (!P) continue;
    const old = since ? valueAt(rr, 'p:' + P.id, since) : null;
    const v = old && old.v ? old.v : rowVal(row, prop);
    if (v) { props['p:' + key] = v; if (old && old.v && old.v !== rowVal(row, prop)) setRow(row, prop, old.v); }
  }
  const id = 'cp' + row.id + '_' + from.id; // the same id on every device, so two devices splitting at once make one record
  let c = D.getRec(id);
  if (c) { if (!D.live(id)) D.restore(id); D.update(id, props); c = D.live(id); }
  else c = D.create('cust', shard(), { id, created: Date.now(), ...props });
  D.update(row.id, { cust: c.id });
  return c;
}
/** customer fields; name, address and pin are copied to every linked project so all lists stay the same */
export function setCustomer(c, key, v) {
  D.update(c.id, { ['p:' + key]: v });
  const prop = { name: DB.titleProp(DB.kpiDb())?.name, address: 'Address', map: 'Pin Location' }[key];
  if (prop) for (const r of projectsOf(c.id)) setRow(r, prop, v);
}
// ---- Applicant ID (IC / company no.) of a single customer: its own field, not inside the name ----
// an IC / company no. has a digit (so "(M) SDN BHD" stays part of a name); several applicants keep "1) NAME (IC) 2) …" in the name
const IC_RE = /^(?=.*\d)[0-9A-Z][0-9A-Z.\-\/ ]{3,}$/i;
const MULTI_RE = /(?:^|\s)\d{1,2}\s*[).]\s+/g;
export const isMultiApplicant = t => (String(t || '').match(MULTI_RE) || []).length >= 2;
/** 'NAME (920522-13-6055)' → { name: 'NAME', ic: '920522-13-6055' }; otherwise { name, ic: '' } */
export function splitNameIc(t) {
  const s = String(t || '').trim(), m = s.match(/^(.*?)\s*\(([^)]*)\)\s*$/);
  return m && m[1].trim() && IC_RE.test(m[2].trim()) ? { name: m[1].trim(), ic: m[2].trim() } : { name: s, ic: '' };
}
/** the single customer's Applicant ID (IC No): shared by the Overview and the Long Text */
export const custIc = c => !c || isMultiApplicant(g(c, 'name')) ? '' : (g(c, 'ic') || splitNameIc(g(c, 'name')).ic || '');
export function setCustomerIc(c, ic) { if (c && !isMultiApplicant(g(c, 'name'))) D.update(c.id, { 'p:ic': String(ic || '').trim() || null }); }
/** once: a single customer saved as 'NAME (IC)' becomes name 'NAME' + Applicant ID 'IC' (project titles follow) */
function splitCustomerIcs() {
  for (const c of D.all('cust')) {
    const n = g(c, 'name'); if (!n || isMultiApplicant(n)) continue;
    const s = splitNameIc(n); if (!s.ic) continue;
    if (!g(c, 'ic')) D.update(c.id, { 'p:ic': s.ic });
    setCustomer(c, 'name', s.name);
  }
}
export const custAddress = (row, c = customerOf(row)) => (c && g(c, 'address')) || rowVal(row, 'Address') || '';
DB.setExtraSearch(r => { try { return r && DB.kpiDb() && D.val(r, 'db') === DB.kpiDb().id ? custAddress(r) : ''; } catch { return ''; } });
export const custMap = (row, c = customerOf(row)) => (c && g(c, 'map')) || rowVal(row, 'Pin Location') || '';

// ---------------- tasks ----------------
// every project's tasks, found in one pass over the tasks (once per change of data), not one pass per project
const taskIndex = () => D.memo('taskIndex', () => { const m = new Map(); for (const t of D.all('task')) { const p = D.val(t, 'project'); if (!p) continue; let l = m.get(p); if (!l) m.set(p, l = []); l.push(t); } return m; });
export const tasksOf = rowId => [...(taskIndex().get(rowId) || [])]
  .sort((a, b) => (g(a, 'status') === 'Completed') - (g(b, 'status') === 'Completed') || (g(a, 'due') || '9').localeCompare(g(b, 'due') || '9') || D.val(a, 'created', 0) - D.val(b, 'created', 0));
export function addTask(row, name, fields = {}) {
  const t = D.create('task', row.sh, { project: row.id, created: Date.now(), 'p:name': name, 'p:status': 'Not Started', 'p:priority': 'Medium', ...fields });
  log(row, 'Task', 'Task added: ' + name); return t;
}
export function completeTask(t, done, now = Date.now()) {
  D.update(t.id, { 'p:status': done ? 'Completed' : 'In Progress', 'p:done': done ? today(now) : null });
  const row = D.live(D.val(t, 'project')); if (row && done) log(row, 'Task', 'Task completed: ' + g(t, 'name', ''));
}
export const taskOpen = t => g(t, 'status') !== 'Completed';
/** the project's report task: a completed task with "report" in its name (e.g. NEM Report) */
export const reportTask = row => tasksOf(row.id).find(t => /report/i.test(String(g(t, 'name', ''))) && g(t, 'status') === 'Completed') || null;
/** why the report counts as prepared: 'tick' (Report prepared ticked), 'task' (its task completed) or null */
export const reportBy = row => { const w = workOf(row); return w && g(w, 'report') ? 'tick' : reportTask(row) ? 'task' : null; };
export const taskDays = (t, now = Date.now()) => { const d = parseDate(g(t, 'due')); return d ? dateBetween(d, startOfDay(new Date(now)), 'days') : null; };
/** open tasks due today or earlier, from every open project, with their project and customer */
export function dueTasks(now = Date.now(), { within = 0 } = {}) {
  const out = [];
  for (const t of D.all('task', taskOpen)) {
    const row = D.live(D.val(t, 'project')); if (!row || D.val(row, 'db') !== DB.kpiDb()?.id) continue;
    const info = DB.kpiInfo(row, DB.kpiDb(), now); if (info.archived) continue;
    const days = taskDays(t, now); if (days == null || days > within) continue;
    out.push({ task: t, row, info, days, name: g(t, 'name', ''), customer: info.title });
  }
  return out.sort((a, b) => a.days - b.days);
}
/** the next open task of a project (earliest due date), for the Home "Task" column */
export const nextTask = rowId => tasksOf(rowId).find(taskOpen) || null;

// ---------------- work record (site survey and the other workflow steps) ----------------
export const workOf = row => D.live('wk' + row.id) || null;
export const work = row => ensure('work', 'wk' + row.id, { project: row.id });
export function surveyState(row, info = DB.kpiInfo(row, DB.kpiDb())) {
  if (!needsSurvey(info.category)) return 'none'; // Turnkey Stage 1 / 2: no site survey
  const w = workOf(row);
  if (w && g(w, 'survey')) return 'done';
  if (info.status === 'Site Survey') return 'pending';
  if (['Estimation', 'To Amend', 'Done'].includes(info.status)) return 'done';
  return 'none';
}
/** survey state for the Pending Site Survey queue: Completed, Overdue (past the project's Due Date or a missed planned date), Scheduled or To Schedule */
export function surveyInfo(row, info, now = Date.now()) {
  const w = workOf(row), done = w && g(w, 'survey'), plan = w && g(w, 'scheduled');
  const t0 = startOfDay(new Date(now)), due = info.due, planD = parseDate(plan);
  const state = done ? 'Completed' : (due && due < t0) || (planD && planD < t0) ? 'Overdue' : plan ? 'Scheduled' : 'To Schedule';
  return { state, scheduled: plan || null, done: done || null, due, findings: w ? g(w, 'findings', '') : '' };
}
export function scheduleSurvey(row, date, note = '') {
  const w = work(row), was = g(w, 'scheduled');
  D.update(w.id, { 'p:scheduled': date });
  log(row, 'Site survey', (was ? 'Site survey rescheduled to ' : 'Site survey scheduled for ') + date.split('-').reverse().map(Number).join('/') + '.' + (note ? ' ' + note : ''), { ev: was ? 'rescheduled' : 'scheduled', date });
}
export function surveyFindings(row, text) {
  if (!text) return; const w = work(row); D.update(w.id, { 'p:findings': [g(w, 'findings'), text].filter(Boolean).join('\n') });
  log(row, 'Site survey', 'Site survey findings recorded. ' + text);
}
export function completeSurvey(row, date, now = Date.now()) {
  const w = work(row); D.update(w.id, { 'p:survey': date || today(now) });
  if (rowVal(row, 'Status') === 'Site Survey') setRow(row, 'Status', 'Estimation');
  log(row, 'Site survey', 'Site survey completed.', { t: parseDate(date)?.getTime() });
}

// ---------------- ECPAR: one per project ----------------
export const ecparOf = row => D.live('ep' + row.id) || null;
/** ECPAR version as shown: Z00 first, then Z01, Z02… after each resubmission (stored as 1, 2, 3…) */
export const ecparVersion = e => 'Z' + String(Math.max(0, (+g(e, 'version', 1) || 1) - 1)).padStart(2, '0');
export const ecpar = row => ensure('ecpar', 'ep' + row.id, { project: row.id, 'p:version': 1, ...(v => v ? { 'p:ref': v } : {})(tv(rowVal(row, DB.REF_ECPAR))) });
/** what to show for ECPAR on a project (also understands rows rejected before ECPAR records existed) */
export function ecparStatus(row, info) {
  const e = ecparOf(row); if (e && g(e, 'status')) return g(e, 'status');
  return info && info.amend ? 'Pending Revision' : '';
}
/** reject: reason, its category (picked by you), the correction needed and remarks; earlier rejections stay in the history */
let ecparOp = false; // set while a button flow writes the ECPAR record, so the field links below don't act twice
const ecparLogs = (row, ev) => DB.actsOf(row.id).filter(a => D.val(a, 'ecpar') && D.val(a, 'ev') === ev).sort((a, b) => D.val(a, 't', 0) - D.val(b, 't', 0));
const sameDay = (a, b) => { const x = parseDate(a), y = parseDate(b); return !!x && !!y && +startOfDay(x) === +startOfDay(y); };
/** the rejection / resubmission currently on the ECPAR tab is kept in the Activity Log before it is replaced (dates typed in by hand included) */
function keepCycle(row, e) {
  const rj = g(e, 'rejected'), rs = g(e, 'resubmitted');
  if (rj && rs && parseDate(rj) <= parseDate(rs) && !ecparLogs(row, 'rejected').some(a => sameDay(D.val(a, 'date'), rj))) log(row, 'ECPAR', 'ECPAR rejected.', { ecpar: true, ev: 'rejected', date: rj, reason: g(e, 'correction', '') || g(e, 'reason', ''), t: (parseDate(rj) || new Date()).getTime() });
  if (rs && !ecparLogs(row, 'resubmitted').some(a => sameDay(D.val(a, 'date'), rs))) log(row, 'ECPAR', 'Revised ECPAR resubmitted.', { ecpar: true, ev: 'resubmitted', date: rs, t: (parseDate(rs) || new Date()).getTime() });
}
export function rejectEcpar(row, date, reason, { cat = '', correction = '', remarks = '' } = {}) {
  const e = ecpar(row); const text = correction || reason || '';
  ecparOp = true;
  try {
    if (g(e, 'resubmitted')) keepCycle(row, e); // a new rejection after a resubmission: the last round stays in the history
    D.update(e.id, { 'p:status': 'Pending Revision', 'p:rejected': date, 'p:resubmitted': null, 'p:correction': text, ...(reason ? { 'p:reason': reason } : {}), ...(cat ? { 'p:rcat': cat } : {}), ...(remarks ? { 'p:remarks': remarks } : {}) });
    setRow(row, 'ECPAR Rejected', date); setRow(row, 'Status', 'To Amend'); // Rejected ECPAR focus, alerts and the widget follow this
    log(row, 'ECPAR', 'ECPAR rejected.' + (text ? ' ' + text : ''), { ecpar: true, ev: 'rejected', date, reason: text, cat, correction: text });
  } finally { ecparOp = false; }
}
export function resubmitEcpar(row, date, note) {
  const e = ecpar(row);
  ecparOp = true;
  try {
    D.update(e.id, { 'p:status': 'Resubmitted', 'p:resubmitted': date, 'p:version': (+g(e, 'version', 1) || 1) + 1 });
    if (rowVal(row, 'Status') === 'To Amend') setRow(row, 'Status', 'Estimation');
    log(row, 'ECPAR', 'Revised ECPAR resubmitted.' + (note ? ' ' + note : ''), { ecpar: true, ev: 'resubmitted', date, reason: note });
  } finally { ecparOp = false; }
}
// ECPAR tab fields and its status are linked:
//   Rejection Date typed in   → Pending Revision, and the project goes To Amend (a new rejection, like the Reject button)
//   Resubmission Date typed in → Resubmitted, and the project leaves To Amend (like the Resubmit button)
//   Submission Date typed in   → Submitted (when nothing later has happened); cleared → no status
D.onChange(info => {
  if (ecparOp || info.type !== 'update' || !info.fields) return;
  const e = D.getRec(info.id); if (!e || e.k !== 'ecpar') return;
  const row = D.live(D.val(e, 'project')); if (!row) return;
  const has = k => info.fields.includes('p:' + k), st = g(e, 'status') || '';
  const lastLog = ev => { const l = ecparLogs(row, ev); return l[l.length - 1]; };
  ecparOp = true;
  try {
    if (has('rejected')) {
      const rj = g(e, 'rejected');
      const rs0 = g(e, 'resubmitted');
      if (rj && st !== 'Pending Revision' && rs0 && parseDate(rj) <= parseDate(rs0)) { // a whole round typed in (rejected, then resubmitted)
        keepCycle(row, e); D.update(e.id, { 'p:status': 'Resubmitted' }); setRow(row, 'ECPAR Rejected', rj);
      } else if (rj && st !== 'Pending Revision') { // a new rejection
        ecparOp = false; rejectEcpar(row, rj, '', { correction: g(e, 'correction', '') }); ecparOp = true;
      } else if (rj) { // the date of the open rejection corrected
        setRow(row, 'ECPAR Rejected', rj); const l = lastLog('rejected'); if (l) D.update(l.id, { date: rj });
      } else if (st === 'Pending Revision') { // rejection date cleared: not rejected after all
        const l = lastLog('rejected'), r = lastLog('resubmitted'); if (l && (!r || D.val(r, 't', 0) < D.val(l, 't', 0))) D.trash(l.id);
        D.update(e.id, { 'p:status': g(e, 'submitted') ? 'Submitted' : null }); setRow(row, 'ECPAR Rejected', null);
        if (rowVal(row, 'Status') === 'To Amend') setRow(row, 'Status', 'Estimation');
      }
    }
    if (has('resubmitted')) {
      const rs = g(e, 'resubmitted'), rj = g(e, 'rejected');
      if (rs && g(e, 'status') === 'Pending Revision') { ecparOp = false; resubmitEcpar(row, rs); ecparOp = true; }
      else if (rs && g(e, 'status') === 'Resubmitted') { const l = lastLog('resubmitted'); if (l) D.update(l.id, { date: rs }); }
      else if (!rs && g(e, 'status') === 'Resubmitted' && rj) { // resubmission cleared: back to waiting
        const l = lastLog('resubmitted'); if (l) D.trash(l.id);
        D.update(e.id, { 'p:status': 'Pending Revision', 'p:version': Math.max(1, (+g(e, 'version', 1) || 1) - 1) }); setRow(row, 'Status', 'To Amend');
      }
    }
    if (has('submitted')) {
      const sd = g(e, 'submitted'), now = g(e, 'status') || '';
      const rjd = parseDate(g(e, 'rejected')), sdd = parseDate(sd);
      if (sd && now === 'Pending Revision' && rjd && sdd && +startOfDay(sdd) > +startOfDay(rjd)) { ecparOp = false; resubmitEcpar(row, sd); ecparOp = true; } // a Submission Date after the rejection: the latest date closes it (as a resubmission)
      else if (sd && !now) D.update(e.id, { 'p:status': 'Submitted' });
      else if (!sd && now === 'Submitted') D.update(e.id, { 'p:status': null });
    }
  } catch (err) { console.error(err); } finally { ecparOp = false; }
});
/** once: old ECPAR statuses onto Submitted / Pending Revision / Resubmitted (Draft → none, or Submitted when there is a Submission Date) */
export function migrateEcparStatus() {
  ecparOp = true;
  try {
    for (const e of D.all('ecpar')) {
      const st = g(e, 'status') || ''; let to = st;
      if (ECPAR_OLD[st]) to = ECPAR_OLD[st];
      else if (st === 'Draft' || st === 'Approved' || (!st && g(e, 'submitted'))) to = g(e, 'resubmitted') && st === 'Approved' ? 'Resubmitted' : g(e, 'submitted') ? 'Submitted' : '';
      if (to !== st) D.update(e.id, { 'p:status': to || null });
    }
  } finally { ecparOp = false; }
}
/** every ECPAR rejection of a project, oldest first: { rejected, resubmitted, reason, cat, days } — from the Activity Log,
 *  plus the ECPAR tab's current dates when they were typed in directly. days = Resubmission Date − Rejection Date (null while waiting). */
export function ecparCycles(row) {
  const evs = DB.actsOf(row.id).filter(a => D.val(a, 'ecpar') && ['rejected', 'resubmitted', 'approved'].includes(D.val(a, 'ev')) && D.val(a, 'date'))
    .map(a => ({ ev: D.val(a, 'ev'), d: parseDate(D.val(a, 'date')), reason: D.val(a, 'reason') || '', cat: D.val(a, 'cat') || '', t: D.val(a, 't', 0) }))
    .filter(e => e.d).sort((a, b) => a.d - b.d || a.t - b.t);
  const out = [];
  for (const e of evs) {
    if (e.ev === 'rejected') out.push({ rejected: startOfDay(e.d), resubmitted: null, reason: e.reason, cat: e.cat });
    else if (e.ev === 'resubmitted') { const c = [...out].reverse().find(c => !c.resubmitted && c.rejected <= startOfDay(e.d)); if (c) c.resubmitted = startOfDay(e.d); }
  }
  const ep = D.live('ep' + row.id);
  if (ep) { const rj = parseDate(g(ep, 'rejected')), rs = parseDate(g(ep, 'resubmitted'));
    if (rj) { let c = out.find(c => +c.rejected === +startOfDay(rj)); if (!c) { c = { rejected: startOfDay(rj), resubmitted: null, reason: g(ep, 'correction', '') || g(ep, 'reason', ''), cat: g(ep, 'rcat', '') || '' }; out.push(c); out.sort((a, b) => a.rejected - b.rejected); }
      if (rs && !c.resubmitted && startOfDay(rs) >= c.rejected) c.resubmitted = startOfDay(rs); } }
  // KPI: the latest rejection is paired with the latest resubmission date on or after it
  const last = out[out.length - 1];
  if (last) { const ds = evs.filter(e => e.ev === 'resubmitted').map(e => startOfDay(e.d));
    if (ep && parseDate(g(ep, 'resubmitted'))) ds.push(startOfDay(parseDate(g(ep, 'resubmitted'))));
    const lr = ds.filter(d => d >= last.rejected).sort((a, b) => b - a)[0]; if (lr) last.resubmitted = lr; }
  for (const c of out) c.days = c.resubmitted ? dateBetween(c.resubmitted, c.rejected, 'days') : null;
  return out;
}
/** ECPAR status for reports, Open or Closed: Closed once the ECPAR is Approved, the project is completed or archived, or its ECX is Closed */
export function ecparClosed(row) {
  const e = ecparOf(row), info = DB.kpiInfo(row, DB.kpiDb());
  return !!((e && (ecparShown(e) === 'Closed' || !!g(e, 'approved'))) || (info && (info.closed || info.archived)) || ecxOf(row.id).some(x => g(x, 'status') === 'Closed'));
}
export function approveEcpar(row, date) {
  const e = ecpar(row); D.update(e.id, { 'p:status': 'Approved', 'p:approved': date });
  if (rowVal(row, 'Status') === 'To Amend') setRow(row, 'Status', 'Estimation');
  log(row, 'ECPAR', 'ECPAR approved.', { ecpar: true, ev: 'approved', date });
}
export function setEcparStatus(row, s) {
  const e = ecpar(row); const was = g(e, 'status'); if (was === s) return;
  ecparOp = true;
  try {
    D.update(e.id, { 'p:status': s }); if (s === 'Submitted' && !g(e, 'submitted')) D.update(e.id, { 'p:submitted': today(Date.now()) }); // Submitted ⇄ Submission Date
    // keep the project in (or out of) the Rejected ECPAR queue to match
    if (ECPAR_ACTIVE.includes(s) && rowVal(row, 'Status') !== 'To Amend') { setRow(row, 'Status', 'To Amend'); if (!rowVal(row, 'ECPAR Rejected') && g(e, 'rejected')) setRow(row, 'ECPAR Rejected', g(e, 'rejected')); }
    if (!ECPAR_ACTIVE.includes(s) && rowVal(row, 'Status') === 'To Amend') setRow(row, 'Status', 'Estimation');
    log(row, 'ECPAR', 'ECPAR status: ' + s + '.', { ecpar: true, ev: 'status' });
  } finally { ecparOp = false; }
}

// ---------------- ECX: many per project ----------------
export const ecxOf = rowId => (D.memo('ecxByProject', () => { const m = new Map(); for (const x of D.all('ecx')) { const k = D.val(x, 'project'); if (!m.has(k)) m.set(k, []); m.get(k).push(x); } for (const a of m.values()) a.sort((a, b) => D.val(a, 'created', 0) - D.val(b, 'created', 0)); return m; }).get(rowId) || []).slice();
export function addEcx(row, number = '') {
  const x = D.create('ecx', row.sh, { project: row.id, created: Date.now(), 'p:number': number });
  log(row, 'ECX', 'ECX application added' + (number ? ': ' + number : '') + '.', { ecx: x.id }); return x;
}
const ecxName = x => g(x, 'number') || 'ECX application';
let ecxOp = false; // set while the Reject button writes the card, so the field link below does not act twice
export function rejectEcx(row, x, date, reason, { cat = '', correction = '', remarks = '' } = {}) {
  ecxOp = true;
  try {
    D.update(x.id, { 'p:status': 'Rejected', 'p:rejected': date, 'p:submitted': null, 'p:reason': reason || '', 'p:rcat': cat || null, 'p:correction': correction || '', ...(remarks ? { 'p:remarks': remarks } : {}) }); // the Completed Date is emptied: key it in again when this round is done
    log(row, 'ECX', ecxName(x) + ' rejected.' + (reason ? ' ' + reason : ''), { ecx: x.id, ev: 'rejected', date, reason, cat, correction });
  } finally { ecxOp = false; }
}
// project table ⇄ the latest ECX application, both ways, on every project:
//   Date Completed ⇄ ECX Completed Date (from the table: Archive only, so marking a live project Done never closes its ECX)
//   ECX Rejected   ⇄ ECX Rejection Date (from the table it works like typing it on the ECX card: the application is marked Rejected)
let dcOp = false;
const ECX_LINKS = [{ prop: 'Date Completed', key: 'submitted', archiveOnly: true }, { prop: 'ECX Rejected', key: 'rejected' }];
const linkProp = l => { const d = DB.kpiDb(); return d && DB.propByName(d, l.prop); };
const iso0 = v => (v ? toISODate(v) : '') || '';
D.onChange(info => {
  if (dcOp || info.type !== 'update' || !info.fields) return;
  const x = D.getRec(info.id); if (!x || x.k !== 'ecx') return;
  const row = D.live(D.val(x, 'project')); if (!row) return;
  const xs = ecxOf(row.id); if (xs[xs.length - 1]?.id !== x.id) return; // only the latest application
  for (const l of ECX_LINKS) {
    const p = linkProp(l); if (!p || !info.fields.includes('p:' + l.key)) continue;
    const v = iso0(g(x, l.key)); if (iso0(D.val(row, 'p:' + p.id)) === v) continue;
    dcOp = true; try { D.update(row.id, { ['p:' + p.id]: v || null }); } finally { dcOp = false; }
  }
});
D.onChange(info => {
  if (dcOp || info.type !== 'update' || !info.fields) return;
  const row = D.getRec(info.id), d = DB.kpiDb(); if (!row || row.k !== 'row' || !d || D.val(row, 'db') !== d.id) return;
  for (const l of ECX_LINKS) {
    const p = linkProp(l); if (!p || !info.fields.includes('p:' + p.id)) continue;
    if (l.archiveOnly) { const ap = DB.propByName(d, 'Archive'); if (!ap || D.val(row, 'p:' + ap.id) !== true) continue; }
    const xs = ecxOf(row.id), x = xs[xs.length - 1]; if (!x) continue;
    const v = iso0(D.val(row, 'p:' + p.id)); if (iso0(g(x, l.key)) === v) continue;
    const id = x.id, key = l.key; queueMicrotask(() => { const y = D.live(id); if (!y || iso0(g(y, key)) === v) return; dcOp = true; try { D.update(id, { ['p:' + key]: v || null }); } finally { dcOp = false; } }); // after, so the ECX card's own rules run on it
  }
});
/** Tasks follow the ECPAR and ECX sections:
 *  ECPAR Estimation: ECPAR rejected (Pending Revision) → Pending; ECX rejected → On Hold when the ECPAR is done (Submitted / Resubmitted) or rejected too, else Pending
 *  Draft Locality Plan: ECPAR rejected → Pending
 *  RPC Report: ECX rejected → Pending (On Hold when it was already Completed)
 *  When the rejection is cleared, the task goes back to the status it had before. */
let taskOp = false;
const taskKind = n => /RPC/i.test(n) ? 'rpc' : /LOCALITY/i.test(n) ? 'loc' : /ECPAR/i.test(n) && /ESTIMAT/i.test(n) ? 'est' : '';
export function syncTaskStatus(row) {
  if (!row || taskOp) return;
  const ts = tasksOf(row.id).filter(t => taskKind(g(t, 'name', ''))); if (!ts.length) return;
  const ep = ecparOf(row), xs = ecxOf(row.id), lx = xs[xs.length - 1];
  const epRej = !!ep && g(ep, 'status') === 'Pending Revision', epDone = !!ep && ['Submitted', 'Resubmitted'].includes(g(ep, 'status')), xRej = !!lx && g(lx, 'status') === 'Rejected';
  taskOp = true;
  try {
    for (const t of ts) {
      const k = taskKind(g(t, 'name', '')), cur = g(t, 'status') || 'Not Started', prev = D.val(t, 'autoPrev'), base = prev ?? cur;
      const want = k === 'est' ? (xRej && (epRej || epDone) ? 'On Hold' : epRej || xRej ? 'Pending' : null) // ECX rejected after the ECPAR was done (or rejected too): On Hold
        : k === 'loc' ? (epRej ? 'Pending' : null)
        : (xRej ? (base === 'Completed' ? 'On Hold' : 'Pending') : null);
      if (want) { if (cur !== want || prev == null) D.update(t.id, { 'p:status': want, autoPrev: base }); }
      else if (prev != null) D.update(t.id, { ...(cur === 'Pending' || cur === 'On Hold' ? { 'p:status': prev } : {}), autoPrev: null }); // rejection cleared: back to how it was (unless you changed it yourself)
    }
  } finally { taskOp = false; }
}
D.onChange(info => {
  if (taskOp || !info.id) return;
  const r = D.getRec(info.id); if (!r || !['ecpar', 'ecx', 'task'].includes(r.k)) return;
  if (r.k === 'task' && !(info.type === 'create' || (info.fields || []).includes('p:name'))) return;
  const row = D.live(D.val(r, 'project')); if (row) queueMicrotask(() => syncTaskStatus(D.live(row.id)));
});
/** start-up: fill the table's Date Completed / ECX Rejected from the latest ECX where it has the date */
function dateCompletedFromEcx() {
  const d = DB.kpiDb(); if (!d) return;
  for (const l of ECX_LINKS) { const p = linkProp(l); if (!p) continue;
    for (const row of DB.rows(d.id)) { const xs = ecxOf(row.id), x = xs[xs.length - 1]; const v = x && iso0(g(x, l.key)); if (v && iso0(D.val(row, 'p:' + p.id)) !== v) { dcOp = true; try { D.update(row.id, { ['p:' + p.id]: v }); } finally { dcOp = false; } } } }
}
// ECX card ⇄ rejection: typing a Rejection Date marks the application Rejected and records it in its Rejection history
// (like the Reject button); editing the reason or category afterwards updates that history entry
D.onChange(info => {
  if (ecxOp || info.type !== 'update' || !info.fields) return;
  const x = D.getRec(info.id); if (!x || x.k !== 'ecx') return;
  const row = D.live(D.val(x, 'project')); if (!row) return;
  const has = k => info.fields.includes('p:' + k), rj = g(x, 'rejected'), st = g(x, 'status') || '';
  const last = () => D.all('act', a => D.val(a, 'ecx') === x.id && D.val(a, 'ev') === 'rejected').sort((a, b) => D.val(b, 't', 0) - D.val(a, 't', 0))[0];
  ecxOp = true;
  try {
    if (has('rejected') && rj && !ECX_ACTIVE.includes(st) && st !== 'Closed') { ecxOp = false; rejectEcx(row, x, rj, g(x, 'reason', ''), { cat: g(x, 'rcat') || '' }); ecxOp = true; }
    else if (ECX_ACTIVE.includes(st) && (has('reason') || has('rcat') || has('rejected'))) { const l = last(); if (l) D.update(l.id, { reason: g(x, 'reason', ''), cat: g(x, 'rcat') || '', ...(rj ? { date: rj } : {}) }); }
    else if (has('resubmitted') && g(x, 'resubmitted') && st === 'Resubmitted' && latestEcx(row) === x.id) assignFromResubmission(row, g(x, 'resubmitted'));
    // a Completed Date typed in on the latest application closes it, and the project becomes Done (and is archived)
    else if (has('submitted') && g(x, 'submitted') && st !== 'Closed') {
      const xs = ecxOf(row.id), latest = xs[xs.length - 1], cd = parseDate(g(x, 'submitted')), rd = parseDate(rj);
      const stillRejected = st === 'Rejected' && rd && cd && +startOfDay(cd) <= +startOfDay(rd); // a completed date from before the rejection
      if (latest && latest.id === x.id && !stillRejected) { ecxOp = false; closeEcx(row, x, 'Completed ' + formatDate(cd, 'DD/MM/YYYY') + '.'); ecxOp = true; }
    }
  } catch (e) { console.error(e); } finally { ecxOp = false; }
});
D.onChange(info => {
  if (ecxOp || info.type !== 'update' || !info.fields) return;
  const row = D.getRec(info.id), d = DB.kpiDb(); if (!row || row.k !== 'row' || !d || D.val(row, 'db') !== d.id) return;
  const ap = DB.propByName(d, 'Date Assigned'); if (!ap || !info.fields.includes('p:' + ap.id)) return;
  const iso = toISODate(D.val(row, 'p:' + ap.id));
  // Due Date = Date Assigned (or the ECX Resubmission Date, which sets it) + 7 days, whenever Date Assigned is keyed in or changed
  const dp = DB.propByName(d, 'Due Date');
  if (dp && iso && !info.fields.includes('p:' + dp.id)) { const due = toISODate(dateAdd(parseDate(iso), 7, 'days')), id = row.id; queueMicrotask(() => { const r = D.live(id); if (r && toISODate(D.val(r, 'p:' + dp.id)) !== due) D.update(id, { ['p:' + dp.id]: due }); }); } // just after, so the other Date Assigned links (archive) see this change first
  const xs = ecxOf(row.id), x = xs[xs.length - 1];
  if (!x || g(x, 'status') !== 'Resubmitted' || !iso || toISODate(g(x, 'resubmitted')) === iso) return;
  ecxOp = true;
  try { D.update(x.id, { 'p:resubmitted': iso }); const l = D.all('act', a => D.val(a, 'ecx') === x.id && D.val(a, 'ev') === 'resubmitted').sort((a, b) => D.val(b, 't', 0) - D.val(a, 't', 0))[0]; if (l) D.update(l.id, { date: iso }); }
  finally { ecxOp = false; }
});
const latestEcx = row => { const xs = ecxOf(row.id); return xs.length ? xs[xs.length - 1].id : null; };
/** the ECPAR status as shown: Closed once submitted or resubmitted (or approved), Open while rejected (Pending Revision) or not submitted yet */
export function ecparShown(e) {
  // by the latest date: Closed when the Submission / Resubmission Date is the latest, Open when the Rejection Date is (or nothing is submitted yet)
  if (!e || typeof e === 'string') return ['Submitted', 'Resubmitted', 'Approved'].includes(e) ? 'Closed' : 'Open';
  const day = k => { const d = parseDate(g(e, k)); return d ? +startOfDay(d) : 0; };
  const done = Math.max(day('submitted'), day('resubmitted')), rj = day('rejected');
  if (!done) return 'Open';
  if (done > rj) return 'Closed';
  return done === rj && !ECPAR_ACTIVE.includes(g(e, 'status')) ? 'Closed' : 'Open'; // the same day: the status decides
}
/** the ECX status as shown: Open (submitted / resubmitted / none yet), Rejected or Closed */
export const ecxShown = s => s === 'Closed' ? 'Closed' : ECX_ACTIVE.includes(s) ? 'Rejected' : 'Open';
/** a rejection still waiting for its resubmission (used when a closed ECX is opened again) */
export function ecxRejectOpen(x) { const rj = parseDate(g(x, 'rejected')), rs = parseDate(g(x, 'resubmitted')); return !!rj && (!rs || +startOfDay(rs) < +startOfDay(rj)); }
/** a closed ECX opened again: its Completed Date is cleared (a Completed Date means Closed), back to Open, or Rejected if a rejection is still waiting */
export function reopenEcx(row, x) {
  ecxOp = true; try { D.update(x.id, { 'p:status': ecxRejectOpen(x) ? 'Rejected' : 'Submitted', 'p:submitted': null }); } finally { ecxOp = false; }
  log(row, 'ECX', ecxName(x) + ' opened again.', { ecx: x.id, ev: 'status' });
}
export function closeEcx(row, x, note) {
  D.update(x.id, { 'p:status': 'Closed' });
  log(row, 'ECX', ecxName(x) + ' closed.' + (note ? ' ' + note : ''), { ecx: x.id, ev: 'closed' });
}
/** an ECX resubmitted to you is a new assignment: Date Assigned = the resubmission date, Due Date 7 days later (a new KPI round) */
function assignFromResubmission(row, date) {
  const iso = toISODate(date); if (!iso) return;
  const ap = P('Date Assigned'), dp = P('Due Date');
  if (ap && toISODate(D.val(row, 'p:' + ap.id)) !== iso) D.update(row.id, { ['p:' + ap.id]: iso, ...(dp ? { ['p:' + dp.id]: toISODate(dateAdd(parseDate(iso), 7, 'days')) } : {}) });
}
export function resubmitEcx(row, x, date, note) {
  D.update(x.id, { 'p:status': 'Resubmitted', 'p:resubmitted': date });
  if (latestEcx(row) === x.id) assignFromResubmission(row, date);
  log(row, 'ECX', ecxName(x) + ' resubmitted.' + (note ? ' ' + note : ''), { ecx: x.id, ev: 'resubmitted', date, reason: note });
}
export function approveEcx(row, x, date) {
  D.update(x.id, { 'p:status': 'Approved', 'p:approved': date });
  log(row, 'ECX', ecxName(x) + ' approved.', { ecx: x.id, ev: 'approved', date });
}
export function setEcxStatus(row, x, s) {
  if (g(x, 'status') === s) return; D.update(x.id, { 'p:status': s });
  if (s === 'Submitted' && !g(x, 'submitted')) D.update(x.id, { 'p:submitted': today(Date.now()) });
  log(row, 'ECX', ecxName(x) + ' status: ' + s + '.', { ecx: x.id, ev: 'status' });
}
/** rejected ECX applications of open projects; due the day after the rejection (same rule as ECPAR) */
export function rejectedEcx(now = Date.now()) {
  const dbr = DB.kpiDb(); if (!dbr) return [];
  const t0 = startOfDay(new Date(now)), out = [];
  for (const x of D.all('ecx', x => ECX_ACTIVE.includes(g(x, 'status')))) {
    const row = D.live(D.val(x, 'project')); if (!row || D.val(row, 'db') !== dbr.id) continue;
    const info = DB.kpiInfo(row, dbr, now); if (info.status === 'Done') continue; // a rejected project is archived, but its rejected ECX stays on this page
    // no due date: an ECX rejection ends the ECX KPI (Rejection Date − Date Assigned), so a rejected ECX is never due or overdue
    out.push({ ...info, due: null, days: null, ecxDue: true, ecxId: x.id, ecx: g(x, 'number') || info.ecx, ecxReason: g(x, 'reason', '') });
  }
  return out;
}

// ---------------- documents ----------------
export const docsOf = rowId => D.all('doc', x => D.val(x, 'project') === rowId).sort((a, b) => D.val(a, 'created', 0) - D.val(b, 'created', 0));
export function addDoc(row, name, url) { const d = D.create('doc', row.sh, { project: row.id, created: Date.now(), 'p:name': name, 'p:url': url }); log(row, 'Document', 'Document added: ' + name); return d; }

// ---------------- activity log (entries are never changed by later status changes) ----------------
export function log(row, type, text, extra = {}) {
  const { t, ...rest } = extra;
  return D.create('act', row.sh, { project: row.id, created: Date.now(), t: t || Date.now(), type, text, ...rest });
}
/** project history: log entries, comments and the project's creation, oldest first */
export function history(row) {
  const ev = DB.actsOf(row.id).map(a => ({ id: a.id, t: D.val(a, 't', 0), type: D.val(a, 'type', 'Note'), text: D.val(a, 'text', ''),
    ecx: D.val(a, 'ecx'), ecpar: D.val(a, 'ecpar'), ev: D.val(a, 'ev'), date: D.val(a, 'date'), reason: D.val(a, 'reason'), cat: D.val(a, 'cat'), correction: D.val(a, 'correction') }));
  for (const c of D.all('cmt', c => D.val(c, 'parent') === row.id)) ev.push({ id: c.id, t: D.val(c, 'created', 0), type: 'Comment', text: D.val(c, 'text', '') });
  const created = D.val(row, 'created', 0); if (created) ev.push({ id: 'new' + row.id, t: created, type: 'Project', text: 'Project created.' });
  return ev.sort((a, b) => a.t - b.t);
}
/** rejection and resubmission events of the ECPAR (ecx = null) or of one ECX application */
export const revisions = (row, ecxId = null) => history(row).filter(e => (ecxId ? e.ecx === ecxId : e.ecpar) && ['rejected', 'resubmitted', 'approved'].includes(e.ev));

// ---------------- progress and KPI ----------------
export function milestones(row, info = DB.kpiInfo(row, DB.kpiDb())) {
  const cats = info.category, rep = reportOnly(cats), w = workOf(row), done = info.finished || info.archived;
  const list = [];
  if (!rep && cats.length) list.push({ key: 'docs', label: 'Documents checked', done: !!(w && g(w, 'docs')), toggle: true });
  if (needsSurvey(cats)) list.push({ key: 'survey', label: 'Site survey', done: surveyState(row, info) === 'done' });
  if (rep) list.push({ key: 'report', label: 'Report prepared', done: !!reportBy(row) || done, toggle: true });
  else {
    const e = ecparStatus(row, info); if (e) list.push({ key: 'ecpar', label: 'ECPAR submitted', done: !!g(ecparOf(row), 'submitted') || ['Submitted', 'Resubmitted', 'Approved'].includes(e) });
  }
  // ECX: every category (applications come in through ECX)
  // finished only when closed (its Completed Date filled) or the project is done; an Open or Rejected ECX is still in progress
  const xDone = x => done || ecxShown(g(x, 'status')) === 'Closed';
  const xs = ecxOf(row.id); if (xs.length) list.push({ key: 'ecx', label: 'ECX completed', done: xs.every(xDone) });
  list.push({ key: 'done', label: 'Completed', done });
  // how far each step is (Project Progress bars): done 100%; a step half-way (survey scheduled, ECPAR rejected and waiting to resubmit) 50%; ECX: the share submitted; Completed: the whole project
  for (const m of list) m.pct = m.done ? 100 : 0;
  const sv = list.find(m => m.key === 'survey'); if (sv && !sv.done && w && g(w, 'scheduled')) sv.pct = 50;
  const ep = list.find(m => m.key === 'ecpar'); if (ep && !ep.done && ecparStatus(row, info) === 'Pending Revision') ep.pct = 50;
  const ex = list.find(m => m.key === 'ecx'); if (ex && !ex.done) ex.pct = Math.round(xs.filter(xDone).length / xs.length * 100);
  const cp = list.find(m => m.key === 'done'); if (cp && !cp.done) { const rest = list.filter(m => m !== cp); cp.pct = Math.round(rest.filter(m => m.done).length / list.length * 100); }
  return list;
}
export const progress = (row, info) => { const m = milestones(row, info); return Math.round(m.filter(x => x.done).length / m.length * 100); };
/** KPI: days from Date Assigned (or the ECX Reassigned Date) to the ECX Completed / Rejection Date (or Date Completed, or today); within KPI when 7 or fewer */
export function kpiDays(info, now = Date.now()) {
  const start = info.kpiStart || info.assigned; if (!start) return null;
  const end = info.completed || startOfDay(new Date(now));
  return dateBetween(end, start, 'days');
}

// ---------------- migration: runs at start-up and after every sync; only writes what is missing ----------------
export function ensureModel() {
  const dbr = DB.kpiDb(); if (!dbr) return;
  stationsUpper(dbr);
  refsFromLongText(dbr);
  for (const k of ['ecpar', 'ecx']) for (const r of D.all(k)) { const s = g(r, 'status'), to = OLD_STATUS[k][s]; if (to) D.update(r.id, { 'p:status': to }); }
  // ECX Draft / Approved are gone: Draft → Submitted when it has a Completed Date (else no status); Approved → Resubmitted / Submitted (never Closed: that would close the project)
  for (const x of D.all('ecx', x => ['Draft', 'Approved'].includes(g(x, 'status')))) D.update(x.id, { 'p:status': g(x, 'status') === 'Approved' ? (g(x, 'resubmitted') ? 'Resubmitted' : 'Submitted') : g(x, 'submitted') ? 'Submitted' : null });
  custCount = new Map(); for (const r of DB.rows(dbr.id)) { const c = D.val(r, 'cust'); if (c) custCount.set(c, (custCount.get(c) || 0) + 1); }
  for (const row of DB.rows(dbr.id)) {
    linkCustomer(row);
    // one ECX application from the Reference No (ECX No), once per project
    const no = rowVal(row, DB.REF_ECX);
    if (no && !D.getRec('xm' + row.id) && !ecxOf(row.id).length) {
      const old = rowVal(row, 'ECX Rejected');
      D.create('ecx', row.sh, { id: 'xm' + row.id, project: row.id, created: D.val(row, 'created', Date.now()), 'p:number': String(no).split(/\n/)[0].trim(), 'p:status': old ? 'Rejected' : 'Submitted', 'p:rejected': old ? toISODate(old) : null });
    }
    // projects rejected before ECPAR records existed
    const info = DB.kpiInfo(row, dbr);
    if (info.amend && !D.getRec('ep' + row.id)) D.create('ecpar', row.sh, { id: 'ep' + row.id, project: row.id, created: Date.now(), 'p:status': 'Pending Revision', 'p:rejected': info.rejected ? toISODate(info.rejected) : null, 'p:version': 1 });
  }
}

DB.setEcxSource(rejectedEcx);
/** everything the app needs in the data before showing it: new fields, categories, links */
/** Reference No (ECX No) ↔ the ECX application's number (when the project has one application);
 *  Project Reference (ECPAR No) ↔ the ECPAR record's reference. Whichever is changed, the other follows straight away. */
export const REF_ECX = DB.REF_ECX, REF_ECPAR = DB.REF_ECPAR;
const refProp = n => { const d = DB.kpiDb(); return d && DB.propByName(d, n); };
let syncing = false;
function linkRefs(info) {
  if (syncing || info.type !== 'update' || !info.fields) return;
  const rec = D.getRec(info.id); if (!rec) return;
  syncing = true;
  try {
    const k = rec.k, pe = refProp(REF_ECX), pp = refProp(REF_ECPAR);
    if (k === 'ecpar' && info.fields.includes('p:ref') && pp) { const row = D.getRec(D.val(rec, 'project')); if (row && tv(D.val(row, 'p:' + pp.id)) !== tv(g(rec, 'ref'))) D.update(row.id, { ['p:' + pp.id]: tv(g(rec, 'ref')) || null }); }
    else if (k === 'ecx' && info.fields.includes('p:number') && pe) { const row = D.getRec(D.val(rec, 'project')); if (row && ecxOf(row.id).length === 1 && tv(D.val(row, 'p:' + pe.id)) !== tv(g(rec, 'number'))) D.update(row.id, { ['p:' + pe.id]: tv(g(rec, 'number')) || null }); }
    else if (k === 'row') {
      if (pp && info.fields.includes('p:' + pp.id)) { const v = tv(D.val(rec, 'p:' + pp.id)), ep = ecparOf(rec); if (ep && tv(g(ep, 'ref')) !== v) D.update(ep.id, { 'p:ref': v || null }); }
      if (pe && info.fields.includes('p:' + pe.id)) { const v = tv(D.val(rec, 'p:' + pe.id)), xs = ecxOf(rec.id);
        if (xs.length === 1 && tv(g(xs[0], 'number')) !== v) D.update(xs[0].id, { 'p:number': v || null });
        else if (!xs.length && v && !D.getRec('xm' + rec.id)) D.create('ecx', rec.sh, { id: 'xm' + rec.id, project: rec.id, created: Date.now(), 'p:number': v.split(/\n/)[0].trim(), 'p:status': 'Submitted' }); } // quietly, like the start-up migration
    }
  } catch (e) { console.error(e); } finally { syncing = false; }
}
D.onChange(linkRefs);
/** the project's Status set to Rejected means its ECX was rejected: the latest ECX application becomes Rejected, so it shows on the Rejected ECX page */
export function ecxRejectedFromStatus(row) {
  const xs = ecxOf(row.id), x = xs[xs.length - 1]; if (!x) return false; // no ECX application yet: try again later
  const st = g(x, 'status');
  if (ECX_ACTIVE.includes(st) || st === 'Closed') return true;
  // the Rejection Date: the ECX's own, else the day the project's Status was set to Rejected
  const d = DB.kpiDb(), sp = d && DB.propByName(d, 'Status'), f = sp && row.f && row.f['p:' + sp.id];
  const ms = f && f.ts ? M.tsMs(f.ts) : 0, date = g(x, 'rejected') || today(ms > 0 ? ms : Date.now()); // field change times are encoded clock strings
  D.update(x.id, { 'p:status': 'Rejected', 'p:rejected': date });
  log(row, 'ECX', ecxName(x) + ' rejected (project status Rejected).', { ecx: x.id, ev: 'rejected', date });
  return true; // handled: true means the project's ECX now follows its status (done once)
}
/** project Done = its ECX is closed: the latest ECX application becomes Closed */
export function ecxClosedFromStatus(row) {
  const xs = ecxOf(row.id), x = xs[xs.length - 1]; if (!x) return false;
  if (g(x, 'status') === 'Closed') return true;
  D.update(x.id, { 'p:status': 'Closed' });
  log(row, 'ECX', ecxName(x) + ' closed (project status Done).', { ecx: x.id, ev: 'closed' });
  return true;
}
/** Done and Rejected projects go straight to the archive (the Archive box is ticked) */
function archiveRow(row) { const d = DB.kpiDb(), ap = d && DB.propByName(d, 'Archive'); if (ap && D.val(row, 'p:' + ap.id) !== true) D.update(row.id, { ['p:' + ap.id]: true }); }
/** the ECX rejection belongs to the project's current round: not one from before a newer Date Assigned (a reassigned project) */
function rejectedThisRound(row, x) { const d = DB.kpiDb(), ap = d && DB.propByName(d, 'Date Assigned'); const rj = String(g(x, 'rejected') || '').slice(0, 10), as = ap ? String(D.val(row, 'p:' + ap.id) || '').slice(0, 10) : '';
  return !rj || !as || rj >= as; }
function setRowStatus(row, st) { const d = DB.kpiDb(), sp = d && DB.propByName(d, 'Status'); if (sp && String(D.val(row, 'p:' + sp.id) || '').trim() !== st) { D.update(row.id, { ['p:' + sp.id]: st }); log(row, 'Status', 'Status: ' + st + ' (from the ECX).'); } }
// the project's Status and its ECX are linked both ways:
//   project Rejected → ECX Rejected
//   project Done     ⇄ ECX Closed — and a Done project is archived
let statusSync = false;
/** a rejected project that was archived comes back out when its ECX goes in again (resubmitted, or a new ECX application) */
function unarchiveResubmitted(row, x) {
  const d = DB.kpiDb(), ap = d && DB.propByName(d, 'Archive'); if (!ap || !D.val(row, 'rejarch') || D.val(row, 'p:' + ap.id) !== true) return;
  const st = g(x, 'status'); if (!st || st === 'Rejected' || st === 'Closed') return;
  D.update(row.id, { ['p:' + ap.id]: false, rejarch: null }); log(row, 'Project', 'Taken out of the archive (' + ecxName(x) + ' ' + st.toLowerCase() + ').');
}
D.onChange(info => {
  if (statusSync || info.type !== 'create') return;
  const rec = D.getRec(info.id); if (!rec || rec.k !== 'ecx') return;
  const row = D.live(D.val(rec, 'project')), d = DB.kpiDb(); if (!row || !d || D.val(row, 'db') !== d.id) return;
  statusSync = true; try { unarchiveResubmitted(row, rec); } catch (e) { console.error(e); } finally { statusSync = false; }
});
D.onChange(info => {
  if (statusSync || info.type !== 'update' || !info.fields) return;
  const rec = D.getRec(info.id), d = DB.kpiDb(); if (!rec || !d) return;
  const sp = DB.propByName(d, 'Status'); if (!sp) return;
  statusSync = true;
  try {
    if (rec.k === 'row' && D.val(rec, 'db') === d.id && info.fields.includes('p:' + sp.id)) {
      const st = String(D.val(rec, 'p:' + sp.id) || '').trim();
      if (st === 'Rejected') { if (ecxRejectedFromStatus(rec)) D.update(rec.id, { ecxrej: 1 }); archiveRow(rec); D.update(rec.id, { rejarch: 1 }); }
      else if (st === 'Done') { if (ecxClosedFromStatus(rec)) D.update(rec.id, { ecxdone: 1 }); archiveRow(rec); D.update(rec.id, { donearch: 1 }); }
    } else if (rec.k === 'ecx' && info.fields.includes('p:status')) {
      const row = D.live(D.val(rec, 'project')); if (!row || D.val(row, 'db') !== d.id) return;
      const xs = ecxOf(row.id); if (xs[xs.length - 1] !== rec && xs[xs.length - 1].id !== rec.id) return; // only the latest application drives the project
      const st = g(rec, 'status');
      if (st === 'Closed') { setRowStatus(row, 'Done'); archiveRow(row); D.update(row.id, { ecxdone: 1, donearch: 1 }); }
      else if (st === 'Rejected' && String(D.val(row, 'p:' + sp.id) || '').trim() !== 'Done' && rejectedThisRound(row, rec)) { archiveRow(row); D.update(row.id, { rejarch: 1 }); } // the project's Status is left as it is
      else unarchiveResubmitted(row, rec);
    }
  } catch (e) { console.error(e); } finally { statusSync = false; }
});
/** at start-up and after a sync: fill whichever side is empty; when both differ, the ECPAR record and the project's ECX No win */
export function syncRefs() {
  const d = DB.kpiDb(); if (!d) return;
  const pe = DB.propByName(d, REF_ECX), pp = DB.propByName(d, REF_ECPAR);
  syncing = true;
  try {
    for (const r of DB.rows(d.id)) {
      if (pp) { const ep = ecparOf(r), c = tv(ep && g(ep, 'ref')), m = tv(D.val(r, 'p:' + pp.id));
        if (c && c !== m) D.update(r.id, { ['p:' + pp.id]: c }); else if (ep && !c && m) D.update(ep.id, { 'p:ref': m }); }
      if (pe) { const xs = ecxOf(r.id), m = tv(D.val(r, 'p:' + pe.id));
        if (xs.length === 1) { const c = tv(g(xs[0], 'number')); if (m && c !== m) D.update(xs[0].id, { 'p:number': m }); else if (!m && c) D.update(r.id, { ['p:' + pe.id]: c }); } }
    }
  } finally { syncing = false; }
}
function syncRejectedStatus() {
  const d = DB.kpiDb(); if (!d) return; const sp = DB.propByName(d, 'Status'); if (!sp) return;
  statusSync = true;
  try { for (const r of DB.rows(d.id)) {
    const st = String(D.val(r, 'p:' + sp.id) || '').trim();
    if (!D.val(r, 'ecxrej') && st === 'Rejected') { if (ecxRejectedFromStatus(r)) D.update(r.id, { ecxrej: 1 }); }
    // once each: a rejected project goes to the archive (Status Rejected, or its latest ECX Rejected; the Status is not changed)
    if (!D.val(r, 'rejarch') && st !== 'Done') { const xs = ecxOf(r.id), lx = xs[xs.length - 1];
      if (st === 'Rejected' || (lx && g(lx, 'status') === 'Rejected' && rejectedThisRound(r, lx))) { archiveRow(r); D.update(r.id, { rejarch: 1 }); } }
    if (st === 'Done') { // once each: older Done projects get their ECX closed (when they have one) and are archived
      if (!D.val(r, 'ecxdone') && ecxClosedFromStatus(r)) D.update(r.id, { ecxdone: 1 });
      if (!D.val(r, 'donearch')) { archiveRow(r); D.update(r.id, { donearch: 1 }); } }
  } }
  finally { statusSync = false; }
}
/** Folio's own housekeeping: not something you did, so it is not an undo step */
let ensuredAt = -1;
export function ensureAll() { // pages call this on every draw: it only does its work when the data changed since it last ran
  if (D.version() === ensuredAt) return;
  const r = D.quiet(ensureAll0); ensuredAt = D.version(); return r;
}
function ensureAll0() {
  DB.upgradeAlert(); DB.mergeProjectRef(); try { DB.ensureHomeFields(); ensureModel(); } catch (e) { console.error(e); }
  try { syncRejectedStatus(); } catch (e) { console.error(e); }
  try { migrateEcparStatus(); } catch (e) { console.error(e); }
  try { splitCustomerIcs(); } catch (e) { console.error(e); }
  try { migrateSupplyType(); } catch (e) { console.error(e); }
  try { singleCategory(); } catch (e) { console.error(e); }
  try { dateCompletedFromEcx(); } catch (e) { console.error(e); }
  try { const d = DB.kpiDb(); if (d) for (const r of DB.rows(d.id)) syncTaskStatus(r); } catch (e) { console.error(e); }
  try { ensureStdTasks(); } catch (e) { console.error(e); }
  try { moveLoading(); } catch (e) { console.error(e); }
  try { syncRefs(); } catch (e) { console.error(e); }
  try { ecparHistoryFix(); } catch (e) { console.error(e); } }
/** an open ECPAR rejection (Pending Revision with a Rejection Date) is always in the revision history: added once if it is missing */
function ecparHistoryFix() {
  for (const e of D.all('ecpar', x => g(x, 'status') === 'Pending Revision' && g(x, 'rejected'))) {
    const rj = g(e, 'rejected'); if (g(e, 'histfix') === rj) continue;
    const row = D.live(D.val(e, 'project')); if (!row) continue;
    if (!ecparLogs(row, 'rejected').some(a => sameDay(D.val(a, 'date'), rj))) {
      const text = g(e, 'correction', '') || g(e, 'reason', ''), d = parseDate(rj);
      log(row, 'ECPAR', 'ECPAR rejected.' + (text ? ' ' + text : ''), { ecpar: true, ev: 'rejected', date: rj, reason: text, correction: text, cat: g(e, 'rcat', ''), t: d ? d.getTime() + 12 * 3600e3 : Date.now() });
    }
    D.update(e.id, { 'p:histfix': rj });
  }
}
