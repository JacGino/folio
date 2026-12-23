// Folio v2 — Projects (the main working database) and Project Details.
// Customers and tasks have no pages of their own: they are linked records managed from here.
import * as D from './data.js';
import * as DB from './db.js';
import * as E from './entities.js';
import { richNode } from './richtext.js';
import { h, icon, menu, sheet, toast, confirmBox, promptBox, textbox, closeMenus } from './ui.js';
import { formatDate, toISODate, parseDate, dateAdd, startOfDay } from './dates.js';
import { state, now as NOW, render, go, moreMenu, hasNewAlerts, elabel, longPress, rowActions, browserUrl, exportList, toggleSide, pageActs } from './app.js';
import { popEdit, editInline } from './popedit.js';
import { propEditor, colourSheet as colourSheetP } from './page.js';
import { projectsExportMenu, projectExportMenu } from './pdfx.js';
import { ccTab, appliedOf, setApplied, unitsOf, setUnits } from './cc.js';
import { applicantsOf, NTK_TYPES } from './longtext.js';
import * as C from './cols.js';
import { viewTabs, head as coverHead } from './views.js';
import { heroNav } from './home.js';
import { resetPage as resetCardLayout, hasLayout as hasCardLayout } from './cardlayout.js';
import { checklistsFor, guessSide } from './checklists.js';

const { g } = E;
const P = n => { const d = DB.kpiDb(); return d && DB.propByName(d, n); };
const dmy = v => { const d = parseDate(v); return d ? formatDate(d, 'DD/MM/YYYY') : ''; };
const today = () => toISODate(new Date(NOW()));

// ---------- small pieces ----------
const TONES = { gray: ['#EFEEEC', '#6F6E69'], blue: ['#E3EEF7', '#2F6FA3'], green: ['#E4F1E6', '#3B7A4B'], red: ['#FBE6E3', '#C2443A'], orange: ['#FBEBDD', '#B4610F'], yellow: ['#FAF1D7', '#9A7414'], purple: ['#EEE6F6', '#7650B0'] };
const STATE_TONE = { 'Not Started': 'gray', Pending: 'gray', 'In Progress': 'blue', Completed: 'green', 'On Hold': 'orange', High: 'red', Medium: 'orange', Low: 'blue',
  Draft: 'gray', Submitted: 'blue', 'In Revision': 'purple', Rejected: 'red', Resubmitted: 'purple', Approved: 'green', 'Pending Revision': 'red', 'Ready to Resubmit': 'green', 'Pending Action': 'blue', 'In Review': 'yellow', Closed: 'gray',
  'To Schedule': 'blue', Scheduled: 'green', Overdue: 'red', 'Not categorised': 'gray' };
/** Undo / Redo (beside the bell): put back the last change — a field, a deleted card, an ECX, a task, a tab — or do it again */
export function doUndo() { const n = D.undo(); toast(n ? 'Undone' : 'Nothing to undo'); if (n) render(); }
export function doRedo() { const n = D.redo(); toast(n ? 'Redone' : 'Nothing to redo'); if (n) render(); }
function undoButtons() {
  const u = h('button', { class: 'hbtn glass hundo', type: 'button', 'aria-label': 'Undo', title: 'Undo (Ctrl / ⌘ Z)', disabled: !D.canUndo() || null, onclick: doUndo }, icon('undo', 19));
  const r = h('button', { class: 'hbtn glass hundo', type: 'button', 'aria-label': 'Redo', title: 'Redo (Ctrl / ⌘ Shift Z)', disabled: !D.canRedo() || null, onclick: doRedo }, icon('redo', 19));
  const off = D.onHistory(() => { if (!u.isConnected && !r.isConnected) { if (u._seen) off(); return; } u._seen = true; u.disabled = !D.canUndo(); r.disabled = !D.canRedo(); });
  return [u, r];
}
export function badge(text, tone = STATE_TONE[text] || 'gray', dot = true) {
  const [bg, fg] = TONES[tone] || TONES.gray;
  return h('span', { class: 'hp' + (dot ? ' dot' : ''), style: { background: bg, color: fg } }, dot ? h('i', { style: { background: fg } }) : null, text);
}
const shade = hex => { const m = /^#?([0-9a-f]{6})$/i.exec(hex || ''); if (!m) return 'inherit'; const v = parseInt(m[1], 16), f = x => Math.round(x * 0.62); return `rgb(${f(v >> 16 & 255)},${f(v >> 8 & 255)},${f(v & 255)})`; };
export function optPill(propName, name, dot = false) {
  if (propName === 'Project Category') name = DB.shownCat(name); // UOS / TOS show as SAL100KW
  const p = P(propName), c = p ? DB.optColor(p, name) : ['#E3E2E0', '#9B9A97'], pastel = p && DB.isPastel(DB.optColorName(p, name));
  return h('span', { class: 'hp' + (dot ? ' dot' : ''), style: { background: c[0], color: pastel ? c[1] : shade(c[1]) } }, dot ? h('i', { style: { background: c[1] } }) : null, name);
}
const SHORT = { 'Turnkey Stage 1': 'Turnkey S1', 'Turnkey Stage 2': 'Turnkey S2', 'Substation Site Enquiry': 'Substation', 'Upgrading of Supply': 'Upgrading', 'Temporary Supply': 'Temporary' };
const catPills = (cats, short = true) => cats.length ? cats.map(c => optPill('Project Category', short ? (SHORT[c] || c) : c)).map((el, i) => (el.title = cats[i], el)) : h('span', { class: 'muted' }, '—');
const daysText = (t, days, n) => { const l = DB.daysLeftLabel(t, days, n); return l ? h('span', { class: 'dlt ' + l.tone }, l.text) : h('span', { class: 'muted' }, '\u2014'); };
const pick = (anchor, options, cur, set, { clear = false, colours = null } = {}) => menu(anchor, [...options.map(o => ({ label: o, checked: o === cur, run: () => set(o) })), ...(clear && cur ? ['-', { label: 'Clear', icon: 'close', run: () => set(null) }] : []),
  ...(colours ? ['-', { label: 'Choose colours…', icon: 'paint', run: () => colourSheet(colours.key, colours.label, options) }] : [])]);
// ---------- option colours: each choice (e.g. Service Line, 3-Phase, Commercial) can have its own pastel colour, the same on every project ----------
// kept with the workspace (synced to every device); a choice with no colour stays soft grey
export const PASTELS = DB.PASTEL;
const pillColours = () => { const r = D.live('home'); return (r && D.val(r, 'pillColors')) || {}; };
export function pillFor(key, value) {
  const c = PASTELS[pillColours()[key + '|' + value]];
  if (!c) return badge(value, undefined, false); // no dot in front
  return h('span', { class: 'hp', style: { background: c[0], color: c[1] } }, value);
}
function colourSheet(key, label, options) {
  colourSheetP(label, options, o => pillColours()[key + '|' + o] || 'gray', (o, name) => { const r = D.live('home'); if (!r) return; const m = { ...pillColours() }; if (name === 'gray') delete m[key + '|' + o]; else m[key + '|' + o] = name; D.update(r.id, { pillColors: m }); },
    o => pillFor(key, o), () => render());
}
/** one editable value of a linked record (customer, task, ECPAR, ECX, work): tap to change it */
function field(rec, f) {
  // rec may be missing when f.make is given: the record is only made once something is entered (opening a page never adds an undo step)
  const real = () => rec || (rec = f.make());
  const v = rec ? g(D.getRec(rec.id), f.key) : undefined;
  const set = val => { if (f.onSet) f.onSet(val); else D.update(real().id, { ['p:' + f.key]: val }); render(); };
  const empty = v == null || v === '';
  const shown = empty ? (f.ph || 'Empty') : f.type === 'date' ? dmy(v) : f.type === 'money' ? 'RM ' + Number(v).toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : f.type === 'select' ? pillFor(f.key, v) : String(v);
  const btn = h('button', { class: 'val fv' + (empty ? (f.ph && f.key === 'address' && f.ph !== 'Empty' ? ' fallback' : ' empty') : '') + (f.mono ? ' mono' : ''), type: 'button', 'aria-label': f.label + ': ' + (empty ? 'Empty' : (f.type === 'date' ? dmy(v) : v)) });
  const rn = rec && !empty && (!f.type || f.type === 'text') ? richNode(D.getRec(rec.id), f.key, v) : null; // formatting typed in the edit box
  btn.append(rn || (typeof shown === 'string' ? h('span', {}, shown) : shown));
  btn.addEventListener('click', e => {
    e.stopPropagation();
    if (f.type === 'select') return pick(btn, f.options, v, set, { clear: true, colours: { key: f.key, label: f.label } });
    if (f.type === 'date') return dateSheet(f.label, v, set);
    popEdit(btn, D.getRec(real().id), { id: f.key, name: f.label, type: f.type === 'money' ? 'number' : f.type === 'url' ? 'url' : 'text' }, () => { if (f.onSet) f.onSet(g(D.getRec(rec.id), f.key)); render(); });
  });
  // a link: the blue text opens it; tapping anywhere else on the row edits it (no globe button)
  if (f.type === 'url' && v) { btn.replaceChildren(); btn.classList.add('uedit'); btn.setAttribute('aria-label', 'Edit ' + f.label + ': ' + v);
    return h('span', { class: 'urlrow ulinkrow' }, btn, h('span', { class: 'ulwrap' }, h('a', { class: 'ulink', href: browserUrl(/^[a-z][a-z0-9+.-]*:/i.test(v) ? v : 'https://' + v), target: '_blank', rel: 'noopener', 'aria-label': 'Open ' + f.label + ': ' + v }, String(v)))); }
  // no call / email icon beside the box (the number or address is in the box itself)
  return btn;
}
/** Distribution Planning card (every project category): Scope of Work (LT / HT) and the Planning Engineer's remark */
function distPlanCard(row) {
  const wk = E.workOf(row) || null, make = () => E.work(row);
  return h('section', { class: 'hcard pcard dplan' },
    h('h3', { class: 'ph' }, icon('layers', 17), 'Distribution Planning'),
    h('div', { class: 'kvs' },
      kv('layers', 'Scope of Work', field(wk, { key: 'dpScope', label: 'Scope of Work', type: 'select', options: ['LT', 'HT'], make })),
      h('div', { class: 'kv kvwide' }, h('span', { class: 'kl' }, icon('text', 16), 'Remark by Planning Engineer'), h('div', { class: 'kvv' }, field(wk, { key: 'dpRemark', label: 'Remark by Planning Engineer', make })))));
}
/** on / off switch for a customer field (the same switch as in the calculator): on = true, off = false */
function ynSwitch(rec, key, label) {
  const on = g(D.getRec(rec.id), key) === true;
  return h('button', { type: 'button', class: 'cctog pswitch' + (on ? ' on' : ''), role: 'switch', 'aria-checked': on ? 'true' : 'false', 'aria-label': label,
    onclick: e => { e.stopPropagation(); D.update(rec.id, { ['p:' + key]: !on }); render(); } }, h('i'));
}
/** an editable field of a linked record (task, ECPAR, ECX), used by the Focus tables */
export const linkedField = (rec, f) => field(rec, f);
function dateSheet(title, v, set) {
  const inp = h('input', { type: 'date', class: 'field', value: toISODate(v) || '', 'aria-label': title });
  let cleared = false;
  const s = sheet(title, h('div', {}, inp, h('button', { class: 'btn block', onclick: () => { inp.value = today(); } }, 'Today'),
    h('button', { class: 'btn block danger', onclick: () => { cleared = true; inp.value = ''; s.close(); } }, 'Clear')), { float: true, onDone: () => set(cleared ? null : inp.value || (v ?? null)) });
}
// a label can wrap after '/' (e.g. 'Wayleave (Private/Utilities)') so it never runs into the value on narrow screens
const kv = (ic, label, value) => h('div', { class: 'kv' }, h('span', { class: 'kl' }, icon(ic, 16), typeof label === 'string' ? label.replace(/\//g, '/\u200b') : label), h('div', { class: 'kvv' }, value));
const propVal = (row, name) => { const p = P(name); return h('div', { class: 'props pv' }, p ? propEditor(row, p, DB.kpiDb(), { dfmt: 'DD/MM/YYYY' }) : h('span', { class: 'muted' }, '—')); };

/** Liquid Glass modal (only shown after a button is pressed): date + remarks, then Cancel / confirm */
export function glassModal({ title, dateLabel = 'Date', textLabel = 'Remarks', ok = 'Confirm', danger = false, needText = false }) {
  return new Promise(res => {
    const date = h('input', { type: 'date', class: 'field', value: today(), 'aria-label': dateLabel });
    const txt = textbox({ multiline: true, cls: 'field gtext', label: textLabel, placeholder: textLabel });
    const back = h('div', { class: 'gmodal-back', onclick: e => { if (e.target === back) done(null); } });
    const done = v => { back.classList.remove('open'); setTimeout(() => back.remove(), 180); document.removeEventListener('keydown', key); res(v); };
    const key = e => { if (e.key === 'Escape') done(null); };
    const okBtn = h('button', { class: 'gbtn ' + (danger ? 'danger' : 'primary'), onclick: () => {
      if (!date.value) { date.focus(); return; } if (needText && !txt.value.trim()) { txt.focus(); toast('Please write the reason.'); return; }
      done({ date: date.value, text: txt.value.trim() }); } }, ok);
    back.append(h('section', { class: 'gmodal glass', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
      h('h2', {}, title),
      h('label', { class: 'glabel' }, dateLabel), date,
      h('label', { class: 'glabel' }, textLabel), txt,
      h('div', { class: 'gacts' }, h('button', { class: 'gbtn', onclick: () => done(null) }, 'Cancel'), okBtn)));
    document.body.append(back); document.addEventListener('keydown', key);
    requestAnimationFrame(() => back.classList.add('open'));
  });
}

/** Liquid Glass form: a few fields (date, text, long text, choice); Cancel / confirm. Shown only after a button is pressed. */
export function formModal({ title, fields, ok = 'Save', danger = false }) {
  return new Promise(res => {
    const els = {};
    const back = h('div', { class: 'gmodal-back', onclick: e => { if (e.target === back) done(null); } });
    const done = v => { back.classList.remove('open'); setTimeout(() => back.remove(), 180); document.removeEventListener('keydown', key); res(v); };
    const key = e => { if (e.key === 'Escape') done(null); };
    const body = fields.map(f => {
      let el;
      if (f.type === 'date') { el = h('input', { type: 'date', class: 'field', value: f.value ?? today(), 'aria-label': f.label }); }
      else if (f.type === 'select') el = h('select', { class: 'field', 'aria-label': f.label }, h('option', { value: '' }, f.placeholder || 'Choose…'), f.options.map(o => h('option', { value: o, selected: o === f.value ? true : null }, o)));
      else { el = textbox({ multiline: f.type === 'long', cls: 'field' + (f.type === 'long' ? ' gtext' : ''), label: f.label, placeholder: f.placeholder || '' }); el.value = f.value || ''; }
      els[f.key] = el; return [h('label', { class: 'glabel' }, f.label + (f.required ? '' : f.type === 'date' ? '' : ' (optional)')), f.type === 'date' ? h('div', { class: 'gdate' }, el) : el];
    });
    const okBtn = h('button', { class: 'gbtn ' + (danger ? 'danger' : 'primary'), onclick: () => {
      const out = {}; for (const f of fields) { const v = String(els[f.key].value || '').trim(); if (f.required && !v) { els[f.key].focus(); toast('Please fill in ' + f.label.toLowerCase() + '.'); return; } out[f.key] = v; }
      done(out); } }, ok);
    back.append(h('section', { class: 'gmodal glass', role: 'dialog', 'aria-modal': 'true', 'aria-label': title }, h('h2', {}, title), ...body.flat(),
      h('div', { class: 'gacts' }, h('button', { class: 'gbtn', onclick: () => done(null) }, 'Cancel'), okBtn)));
    document.body.append(back); document.addEventListener('keydown', key);
    requestAnimationFrame(() => back.classList.add('open'));
  });
}
// ---------- ECPAR / ECX workflow steps (used by Project Details and the Focus pages) ----------
const rejectFields = (reasons, rec) => [
  { key: 'date', type: 'date', label: 'Rejection date', value: today(), required: true },
  { key: 'cat', type: 'select', label: 'Reason category', options: reasons, value: rec ? g(rec, 'rcat') : '', placeholder: 'Choose a category' },
  { key: 'reason', type: 'long', label: 'Rejection reason / remarks', required: true },
  { key: 'correction', type: 'long', label: 'Required correction' }];
export async function rejectEcparFlow(row) {
  const r = await formModal({ title: 'Reject ECPAR', fields: [{ key: 'date', type: 'date', label: 'Rejection date', value: today(), required: true }, { key: 'correction', type: 'long', label: 'Required correction' }], ok: 'Confirm Reject', danger: true }); if (!r) return false;
  E.rejectEcpar(row, r.date, '', { correction: r.correction }); toast('ECPAR rejected. It is now in Rejected ECPAR.'); return true;
}
export async function resubmitEcparFlow(row) {
  const r = await formModal({ title: 'Resubmit revised ECPAR', fields: [{ key: 'date', type: 'date', label: 'Resubmission date', value: today(), required: true }], ok: 'Resubmit' }); if (!r) return false;
  E.resubmitEcpar(row, r.date, r.note); toast('ECPAR resubmitted. Its rejection history is kept.'); return true;
}
export async function approveEcparFlow(row) {
  const r = await formModal({ title: 'Mark ECPAR approved', fields: [{ key: 'date', type: 'date', label: 'Approval date', required: true }], ok: 'Mark Approved' }); if (!r) return false;
  E.approveEcpar(row, r.date); return true;
}
export async function rejectEcxFlow(row, x) {
  // a new rejection starts blank (today's date, no category, no remarks); earlier ones stay in the Rejection history
  const r = await formModal({ title: 'Reject ' + (g(x, 'number') || 'ECX application'), fields: [
    { key: 'date', type: 'date', label: 'Rejection date', value: today(), required: true },
    { key: 'cat', type: 'select', label: 'Reason category', options: E.ECX_REASONS, value: '', placeholder: 'Choose a category' },
    { key: 'reason', type: 'long', label: 'Rejection reason / remarks', value: '' }], ok: 'Confirm Reject', danger: true }); if (!r) return false;
  E.rejectEcx(row, x, r.date, r.reason, { cat: r.cat }); toast('ECX rejected. It is now in Rejected ECX.'); return true;
}
export async function resubmitEcxFlow(row, x) {
  const r = await formModal({ title: 'Resubmit ' + (g(x, 'number') || 'ECX application'), fields: [{ key: 'date', type: 'date', label: 'Resubmission date', required: true }, { key: 'note', type: 'long', label: 'What changed' }], ok: 'Resubmit' }); if (!r) return false;
  E.resubmitEcx(row, x, r.date, r.note); toast('ECX resubmitted. Its rejection history is kept.'); return true;
}
export async function approveEcxFlow(row, x) {
  const r = await formModal({ title: 'Mark ECX approved', fields: [{ key: 'date', type: 'date', label: 'Approval date', required: true }], ok: 'Mark Approved' }); if (!r) return false;
  E.approveEcx(row, x, r.date); return true;
}
/** edit the details of the current rejection (category, reason, correction, remarks) without making a new one */
export async function editRejectionFlow(rec, reasons) {
  const r = await formModal({ title: 'Rejection details', fields: [
    { key: 'cat', type: 'select', label: 'Reason category', options: reasons, value: g(rec, 'rcat') || '' },
    { key: 'reason', type: 'long', label: 'Rejection reason', value: g(rec, 'reason', ''), required: true },
    { key: 'correction', type: 'long', label: 'Required correction', value: g(rec, 'correction', '') },
    { key: 'remarks', type: 'long', label: 'Remarks', value: g(rec, 'remarks', '') }], ok: 'Save' }); if (!r) return false;
  D.update(rec.id, { 'p:rcat': r.cat || null, 'p:reason': r.reason, 'p:correction': r.correction, 'p:remarks': r.remarks }); return true;
}

// =====================================================================================
// Projects page
// =====================================================================================
/** search the projects table by customer, reference or address (the 🔍 button) */
export function setProjectQuery(q) { pq = q; pshow = 50; }
export const projectQuery = () => pq;
export function setProjectFilter({ cat = '' } = {}) { pcat = cat; ptab = 'all'; pq = ''; pstat = ''; pdue = ''; pfil = []; pcard = ''; }
let pq = '', ptab = 'all', pcat = '', pstat = '', pdue = '', psort = 'due', pshow = 50, pcol = null, pfil = [], pyear = 'all';
// the chosen sort (menu or column header) is kept on this device, so it stays after closing and reopening the app
try { const v = JSON.parse(localStorage.getItem('folio-psort') || 'null'); if (v) { if (['due', 'name', 'assigned'].includes(v.psort)) psort = v.psort; if (v.pcol && v.pcol.id) pcol = v.pcol; if (v.pyear) pyear = v.pyear; } } catch (e) {}
const keepSort = () => { try { localStorage.setItem('folio-psort', JSON.stringify({ psort, pcol, pyear })); } catch (e) {} };
let pcard = ''; // summary card filter on All Projects: '', 'progress', 'overdue' or 'week'
const sel = new Set();
const PTABS = [['all', 'All Projects'], ['overdue', 'Overdue'], ['archived', 'Archived']]; // completed and rejected projects move to Archived on their own, so In Progress / Completed would only repeat All
// Rejected projects go straight to the archive (their rejected ECX still shows on the Rejected ECX page)
/** ⋯ menu: close a past year (its finished projects move to "Planning KPI Archive <year>"), open or bring back an archive */
export function yearMenuItems(n) {
  const k = DB.kpiDb(); if (!k) return [];
  const now = new Date(n), cy = now.getFullYear(), ys = [...new Set(DB.rows(k.id).map(DB.projectYear))].filter(y => y < cy || (y === cy && now.getMonth() === 11)).sort((a, b) => b - a);
  const out = [];
  for (const y of ys) out.push({ label: `Close year ${y}…`, icon: 'archive', run: async () => {
    const k2 = DB.kpiDb(), c = DB.rows(k2.id).filter(r => DB.projectYear(r) === y && DB.yearClosable(DB.kpiInfo(r, k2))).length;
    if (!c) return toast(`No Done or archived ${y} projects to move.`);
    if (!await confirmBox(`Move ${c} ${y} projects (Done, Rejected, or with the Archive box ticked) to "Planning KPI Archive ${y}"? Open ${y} projects stay here. You can bring them back from this menu.`, `Close ${y}`)) return;
    const moved = DB.closeYear(y); toast(`${moved} projects moved to Planning KPI Archive ${y}.`); render(); } });
  for (const a of DB.yearArchives()) { const y = D.val(a, 'year');
    out.push({ label: `Open Archive ${y}`, icon: 'table', run: () => go('#/p/' + D.val(a, 'page')) });
    out.push({ label: `Bring ${y} back to the tracker…`, icon: 'undo', run: async () => { if (!await confirmBox(`Move the ${DB.rows(a.id).length} projects in Archive ${y} back to the tracker?`, 'Bring back')) return; const n2 = DB.reopenYear(y); toast(`${n2} projects back in the tracker.`); render(); } }); }
  return out;
}
const bucket = t => t.archived ? 'archived' : (t.finished || /^rejected$/i.test(String(t.status || '').trim())) ? 'completed' : 'progress';
function searchText(t) {
  return [t.title, t.ecx, DB.projectRef(t.row), E.custAddress(t.row), ...E.ecxOf(t.id).map(x => [g(x, 'number'), g(x, 'appid')].join(' '))].join(' ').toLowerCase();
}
function projectList(n) {
  const dbr = DB.kpiDb(); if (!dbr) return [];
  return DB.rows(dbr.id).map(r => { const t = DB.kpiInfo(r, dbr, n); t.dueDate = t.amend && t.due ? t.due : t.kpiDue || DB.value(r, P('Due Date')); t.dueDays = t.dueDate ? Math.round((startOfDay(t.dueDate) - startOfDay(new Date(n))) / 864e5) : null; return t; });
}
export function projectsScreen() {
  E.ensureAll();
  const n = NOW(), dbr = DB.kpiDb();
  const wrap = h('div', { class: 'wrap home projects' });
  let pjRows = [], pjTitle = 'Total Projects';
  state.ctx = { export: a => projectsExportMenu(a, pjRows, pyear === 'all' ? 'All years' : 'Year ' + pyear, pjTitle), more: a => moreMenu(a, { extra: [{ label: 'Properties', icon: 'sliders', run: () => C.visibilitySheet(dbr, { scope: 'projects:' + ptab, scopeName: 'Projects · ' + ((PTABS.find(t => t[0] === ptab) || [, 'All'])[1]) }) }, { label: 'Open full tracker table', icon: 'table', run: () => go('#/tracker') }, ...yearMenuItems(n)] }) };
  if (!dbr) { wrap.append(h('section', { class: 'hcard soon' }, h('p', {}, 'There is no Planning KPI Tracker yet. Import it from Notion in Settings, or make a new one.'), h('button', { class: 'hnew', onclick: () => { DB.createKpiTracker(); render(); } }, icon('plus', 16), h('span', {}, 'Make the tracker')))); return wrap; }
  const every = projectList(n);
  for (const t of every) t.year = DB.projectYear(t.row);
  const years = [...new Set(every.map(t => t.year))].sort((a, b) => b - a);
  if (pyear !== 'all' && !years.includes(+pyear)) pyear = 'all';
  const all = pyear === 'all' ? every : every.filter(t => t.year === +pyear); // the year picker: by Date Assigned
  const counts = { all: all.filter(t => !t.archived).length, progress: 0, completed: 0, overdue: 0, archived: 0 };
  // overdue: still open, past the due date, and the ECX has no Completed / Rejection Date yet
  const isOver = t => bucket(t) === 'progress' && !t.ecxEnd && t.dueDays != null && t.dueDays < 0;
  for (const t of all) { counts[bucket(t)]++; if (isOver(t)) counts.overdue++; }

  // Archived tab cards: Overdue = went over the 7-day ECX KPI; Rejected / Completed = the project's Status (Rejected / Done)
  const today0 = startOfDay(new Date(n)), stOf = t => String(t.status || '').trim().toLowerCase();
  const ARCH_F = { aover: t => { const end = t.ecxEnd || DB.value(t.row, P('Date Completed')); return !!end && (DB.ecxLate({ ...t, ecxEnd: end }, today0) ?? 0) > 0; }, arej: t => stOf(t) === 'rejected', adone: t => stOf(t) === 'done' };
  if (ptab === 'overdue') { ptab = 'all'; pcard = 'overdue'; } // no tabs any more: the Overdue card does this
  const list = h('div', { class: 'hlist plist', role: 'table' }), foot = h('div', { class: 'pfoot' }), bulk = h('div');
  const draw = () => {
    let rows = all.filter(t => ptab === 'all' ? !t.archived : ptab === 'overdue' ? isOver(t) : bucket(t) === ptab);
    if (ptab === 'archived' && ARCH_F[pcard]) rows = rows.filter(ARCH_F[pcard]);
    if (ptab === 'all' && pcard) rows = rows.filter(pcard === 'progress' ? t => bucket(t) === 'progress' : pcard === 'overdue' ? isOver : t => t.dueDays != null && t.dueDays >= 0 && t.dueDays <= 7);
    if (pq) { const q = pq.toLowerCase(); rows = rows.filter(t => searchText(t).includes(q)); }
    if (pcat) rows = rows.filter(t => t.category.includes(pcat));
    if (pstat) rows = rows.filter(t => t.status === pstat);
    if (pdue) rows = rows.filter(t => pdue === 'none' ? t.dueDays == null : t.dueDays != null && (pdue === 'overdue' ? t.dueDays < 0 : pdue === 'week' ? t.dueDays >= 0 && t.dueDays <= 7 : t.dueDays >= 0 && t.dueDays <= 31));
    rows = C.applyFilters(dbr, rows, pfil, t => t.row, n);
    const by = (pcol && (pcol.id === 'x:days' ? (a, b) => ((a.dueDays ?? 99999) - (b.dueDays ?? 99999)) * (pcol.dir === 'desc' ? -1 : 1) : C.comparer(dbr, pcol, t => t.row, n)))
      || { due: (a, b) => (a.dueDays ?? 99999) - (b.dueDays ?? 99999), name: (a, b) => a.title.localeCompare(b.title), assigned: (a, b) => (b.assigned || 0) - (a.assigned || 0) }[psort];
    rows.sort((a, b) => by(a, b) || a.title.localeCompare(b.title));
    pjRows = rows.map(t => t.row); // Export: exactly what the table shows (the selected card and search apply)
    pjTitle = (ptab === 'archived' ? 'Archived Projects' : 'Total Projects') + ({ aover: ' · Overdue', arej: ' · Rejected', adone: ' · Completed', progress: ' · In Progress', overdue: ' · Overdue', week: ' · Due in 7 days' }[pcard] || '');
    cols = C.columns(dbr, { scope: 'projects:' + ptab }); C.gridOf(list, [30], cols, [32]); // each tab keeps its own shown / hidden columns
    const shown = rows.slice(0, pshow);
    list.replaceChildren(...[head(), ...shown.map(t => projectRow(t, n)), rows.length ? null : h('p', { class: 'hempty' }, pq || pcat || pstat || pdue || pfil.length ? 'No project matches. Clear the search or filters.' : ptab === 'archived' ? 'No archived projects.' : 'No projects here.')].filter(Boolean));
    C.attachResizers(list, dbr, 'projects:' + ptab);
    foot.replaceChildren(...[h('span', {}, rows.length ? `Showing 1–${shown.length} of ${rows.length} project${rows.length === 1 ? '' : 's'}` : ''),
      rows.length > shown.length ? h('button', { class: 'btn', onclick: () => { pshow += 100; draw(); } }, 'Show more') : null].filter(Boolean));
    bulk.replaceChildren(...[].concat(sel.size ? h('div', { class: 'hbulk' }, h('b', {}, sel.size + ' selected'),
      h('button', { class: 'btn', onclick: () => { for (const id of sel) setStatus(D.live(id), 'Done'); toast(sel.size + ' marked Done'); sel.clear(); render(); } }, icon('check', 15), 'Mark Done'),
      h('button', { class: 'btn', onclick: () => { for (const id of sel) archive(D.live(id), true); toast(sel.size + ' archived'); sel.clear(); render(); } }, icon('archive', 15), 'Archive'),
      h('button', { class: 'btn', onclick: () => { sel.clear(); draw(); } }, 'Clear')) : []));
  };
  let cols = [];
  const addFilter = pid => C.addFilterSheet(dbr, f => { pfil = [...pfil, f]; pshow = 50; render(); }, pid);
  const head = () => h('div', { class: 'hrow hhd prow', role: 'row' }, h('span', { class: 'c-chk' }),
    cols.map(c => h('span', { class: 'cc', role: 'columnheader' }, C.headCell(dbr, c, { scope: 'projects:' + ptab, sort: pcol, onSort: c.p || c.id === 'x:days' ? v => { pcol = v; keepSort(); render(); } : null, onFilter: addFilter }))), h('span', { class: 'c-act' }));
  function projectRow(t, n) {
    const row = t.row, rep = E.reportOnly(t.category), ss = E.surveyState(row, t), ep = rep ? '' : E.ecparStatus(row, t), xs = E.ecxOf(t.id); // ECX for every category (applications come in through ECX)
    const chk = h('input', { type: 'checkbox', class: 'hchk', 'aria-label': 'Select ' + t.title, checked: sel.has(t.id) ? true : null, onclick: e => e.stopPropagation(), onchange: e => { e.target.checked ? sel.add(t.id) : sel.delete(t.id); draw(); } });
    const computed = {
      'x:survey': () => ss === 'done' ? icon('check', 18, 'ok') : ss === 'pending' ? h('span', { class: 'muted sm' }, 'Pending') : h('span', { class: 'muted' }, '—'),
      'x:ecpar': () => ep ? badge(E.ecparShown(E.ecparOf(row)), E.ecparShown(E.ecparOf(row)) === 'Closed' ? 'green' : 'blue', false) : h('span', { class: 'muted' }, '—'),
      'x:ecx': () => xs.length ? String(xs.length) : h('span', { class: 'muted' }, '—'),
      'x:days': () => daysText(t, t.dueDays, n) };
    const cellOf = c => {
      if (!c.p) return h('span', { class: 'cc cx', 'data-col': c.id, title: c.label }, computed[c.id]());
      const el = C.cell(dbr, c, row);
      // OPEN sits in the Reference No column (the customer name when that column is not shown)
      if (C.isRefCol(c.p) || (c.p.type === 'title' && !cols.some(k => C.isRefCol(k.p)))) el.append(h('button', { class: 'copen', type: 'button', 'aria-label': 'Open ' + t.title, title: 'Open', onclick: e => { e.stopPropagation(); go('#/project/' + t.id); } }, 'Open'));
      return el;
    };
    const r = h('div', { class: 'hrow prow' + (sel.has(t.id) ? ' sel' : '') + (t.archived ? ' arch' : ''), role: 'row', 'data-rid': t.id, onclick: () => go('#/project/' + t.id) },
      h('span', { class: 'c-chk' }, chk), ...cols.map(cellOf),
      h('button', { class: 'c-act ebtn', 'aria-label': 'Actions for ' + t.title, onclick: e => { e.stopPropagation(); projectMenu(e.currentTarget, row); } }, icon('more', 18)));
    longPress(r, () => rowActions(t.id));
    return r;
  }

  const search = textbox({ value: pq, placeholder: 'Search customer, address, reference or ECX…', cls: 'hsearch-in', label: 'Search projects', oninput: () => { pq = search.value; pshow = 50; clearTimeout(search._t); search._t = setTimeout(draw, 160); } }); // redraw once typing pauses, not on every key
  const cats = (P('Project Category')?.options || []).map(o => o.name), stats = (P('Status')?.options || []).map(o => o.name);
  const filterMenu = a => menu(a, [
    { el: h('div', { class: 'mhead' }, 'Category') }, { label: 'All categories', checked: !pcat, run: () => { pcat = ''; render(); } }, ...cats.map(c => ({ label: c, checked: pcat === c, run: () => { pcat = c; render(); } })), '-',
    { el: h('div', { class: 'mhead' }, 'Status') }, { label: 'Any status', checked: !pstat, run: () => { pstat = ''; render(); } }, ...stats.map(c => ({ label: c, checked: pstat === c, run: () => { pstat = c; render(); } })), '-',
    { el: h('div', { class: 'mhead' }, 'Due date') }, ...[['', 'Any time'], ['overdue', 'Overdue'], ['week', 'Due in 7 days'], ['month', 'Due in 31 days'], ['none', 'No due date']].map(([k, l]) => ({ label: l, checked: pdue === k, run: () => { pdue = k; render(); } })), '-',
    { label: 'Filter by any property…', icon: 'plus', run: () => addFilter() }], { width: 260 });
  const chips = [pyear !== 'all' && ['Year: ' + pyear, () => { pyear = 'all'; keepSort(); }], pcat && ['Category: ' + pcat, () => pcat = ''], pstat && ['Status: ' + pstat, () => pstat = ''], pdue && ['Due: ' + { overdue: 'Overdue', week: 'In 7 days', month: 'In 31 days', none: 'No date' }[pdue], () => pdue = ''],
    ...pfil.map(f => [C.filterText(dbr, f), () => pfil = pfil.filter(x => x !== f)]), pcol && ['Sorted by ' + C.label(dbr, pcol.id) + (pcol.dir === 'desc' ? ' ↓' : ' ↑'), () => { pcol = null; keepSort(); }]].filter(Boolean)
    .map(([l, clear]) => h('button', { class: 'hchip', onclick: () => { clear(); render(); } }, l, icon('close', 13)));
  // summary cards (All Projects only): the three counts filter the list; the Archive card opens the Archived tab
  const pctOf = v => counts.all ? Math.round(v / counts.all * 100) + '%' : null;
  const due7 = all.filter(t => !t.archived && t.dueDays != null && t.dueDays >= 0 && t.dueDays <= 7).length;
  const CARD_VAL = { progress: counts.progress, overdue: counts.overdue, week: due7 };
  const cardBtn = (key, tone, ic, label, short, v) => { const on = pcard === key; return h('button', { type: 'button', class: 'kb kbbtn k-' + tone + (on ? ' on' : ''), 'aria-pressed': String(on), title: on ? 'Show all' : 'Show ' + label.toLowerCase(),
    onclick: () => { pcard = on ? '' : key; render(); } }, h('span', { class: 'kbi' }, icon(ic, 20)),
    h('span', { class: 'kbt' }, h('small', {}, label),
      h('span', { class: 'kbv' }, h('b', {}, String(v)), pctOf(v) ? h('em', { class: 'kch ' + (tone === 'red' ? 'red' : tone === 'orange' ? 'orange' : 'gray') }, pctOf(v)) : null))); };
  const cardRow = [h('div', { class: 'dash' }, h('section', { class: 'kbar5 pcards', 'aria-label': 'Summary' }, // the same cards and sizes as Home
    // Total Projects: selected while every project is shown (no other card chosen); tap it to show them all again
    h('button', { type: 'button', class: 'kb kbbtn k-gray' + (!pcard ? ' on' : ''), 'aria-pressed': String(!pcard), title: 'Show all projects', onclick: () => { pcard = ''; pshow = 50; render(); } }, h('span', { class: 'kbi' }, icon('folder', 20)), h('span', { class: 'kbt' }, h('small', {}, 'Total Projects'), h('span', { class: 'kbv' }, h('b', {}, String(counts.all))))),
    cardBtn('progress', 'blue', 'hourglass', 'In Progress', 'In prog.', counts.progress),
    cardBtn('overdue', 'red', 'info', 'Overdue', 'Overdue', counts.overdue),
    cardBtn('week', 'orange', 'date', 'Due in 7 days', 'Due 7d', due7),
    h('button', { type: 'button', class: 'kb kbbtn kbarch k-violet', title: 'Open the archive', onclick: () => { ptab = 'archived'; pshow = 50; pcard = ''; sel.clear(); render(); } }, h('span', { class: 'kbi' }, icon('archive', 20)),
      h('span', { class: 'kbt' }, h('small', {}, 'Archived'), h('span', { class: 'kbv' }, h('b', {}, String(counts.archived)))))))];
  const archAll = all.filter(t => t.archived), archN = k => archAll.filter(ARCH_F[k]).length, archPct = v => archAll.length ? Math.round(v / archAll.length * 100) + '%' : null;
  const archBtn = (key, tone, ic, label) => { const on = pcard === key, v = archN(key); return h('button', { type: 'button', class: 'kb kbbtn k-' + tone + (on ? ' on' : ''), 'aria-pressed': String(on), title: on ? 'Show all archived' : 'Show ' + label.toLowerCase(),
    onclick: () => { pcard = on ? '' : key; pshow = 50; render(); } }, h('span', { class: 'kbi' }, icon(ic, 20)),
    h('span', { class: 'kbt' }, h('small', {}, label), h('span', { class: 'kbv' }, h('b', {}, String(v)), archPct(v) ? h('em', { class: 'kch ' + (tone === 'red' ? 'red' : tone === 'green' ? 'green' : 'orange') }, archPct(v)) : null))); };
  const archRow = [h('div', { class: 'dash' }, h('section', { class: 'kbar5 pcards pc4', 'aria-label': 'Archive summary' },
    // Total Projects: the same card as on All Projects; tap it to go back there
    h('button', { type: 'button', class: 'kb kbbtn k-gray', title: 'Back to all projects', onclick: () => { ptab = 'all'; pcard = ''; pshow = 50; sel.clear(); render(); } }, h('span', { class: 'kbi' }, icon('folder', 20)),
      h('span', { class: 'kbt' }, h('small', {}, 'Total Projects'), h('span', { class: 'kbv' }, h('b', {}, String(counts.all))))),
    archBtn('aover', 'red', 'info', 'Overdue'), archBtn('arej', 'orange', 'close', 'Rejected'), archBtn('adone', 'green', 'okcircle', 'Completed')))]; // no Archived card inside the archive (removed per request)
  if (ptab === 'archived' && ARCH_F[pcard]) archRow.push(h('p', { class: 'muted dmnote' }, `Showing ${archN(pcard)} ${archN(pcard) === 1 ? 'project' : 'projects'} for this card. Tap the card again to show all.`));
  if (ptab === 'all' && pcard) cardRow.push(h('p', { class: 'muted dmnote' }, `Showing ${CARD_VAL[pcard]} ${CARD_VAL[pcard] === 1 ? 'project' : 'projects'} for this card. Tap the card again to show all.`));
  wrap.append(
    // same cover header as Board / Timeline / Reports (cover photo, menu ← →, bell, ⋯); tools in the row under it
    coverHead({ group: 'projects', cur: 'projects', crumb: 'Table', title: elabel('projects.title', 'Projects', 'span'), desc: elabel('projects.sub', 'Customers, projects, applications and tasks in one place.', 'span'), ic: 'folder', more: a => state.ctx.more(a),
      tools: [
        h('label', { class: 'hsearch glass' }, icon('search', 17), search),
        h('button', { class: 'hbtn glass yearbtn' + (pyear !== 'all' ? ' on' : ''), 'aria-label': 'Year', 'data-year': pyear === 'all' ? 'All years' : String(pyear), title: 'Show one year (by Date Assigned)', onclick: e => menu(e.currentTarget, [{ label: 'All years', checked: pyear === 'all', run: () => { pyear = 'all'; keepSort(); render(); } },
          ...years.map(y => ({ label: `${y}  (${every.filter(t => t.year === y).length})`, checked: String(pyear) === String(y), run: () => { pyear = String(y); keepSort(); render(); } }))]) }, pyear !== 'all' ? h('span', { class: 'ybadge' }, String(pyear)) : icon('cal', 18)),
        h('button', { class: 'hbtn glass', 'aria-label': 'Sort projects', onclick: e => menu(e.currentTarget, [['due', 'Due date'], ['name', 'Customer name'], ['assigned', 'Date assigned (newest)']].map(([k, l]) => ({ label: 'Sort by ' + l, checked: psort === k, run: () => { psort = k; pcol = null; keepSort(); render(); } }))) }, icon('sort', 18)),
        h('button', { class: 'hnew', onclick: () => newProjectSheet() }, icon('plus', 17), h('span', {}, 'New Project'))] }),
    ...(ptab === 'all' ? cardRow : ptab === 'archived' ? archRow : []),
    h('section', { class: 'hcard htable ptable' },
      chips.length ? h('div', { class: 'hchips' }, chips) : null, bulk, list, foot));
  draw();
  return wrap;
}

/** the project's steps in the header, as arrow steps in the theme colour: done (darker) → now (medium) → next (light) → later (white).
 *  Always Documents → Site survey → ECPAR → ECX → Completed; Documents or Site survey this project does not need counts as done */
/* the tracker never reaches further left than the Date Assigned column of the card below it (when both share the header row) */
function alignTracker() {
  const t = document.querySelector('#main .pdhead .ptrack'), c = document.querySelectorAll('#main .pstrip > .kcell')[1], nm = document.querySelector('#main .pdhead .pdname');
  if (!t) return; t.style.removeProperty('max-width');
  if (!c || !nm) return;
  const tr = t.getBoundingClientRect(), nr = nm.getBoundingClientRect(), cr = c.getBoundingClientRect();
  if (tr.top >= nr.bottom - 4 || cr.top < tr.bottom - 4) return; // the tracker is on its own line (phones), or the card's cells are stacked
  const room = Math.floor(tr.right - Math.max(cr.left, nr.right + 24)); // at least 24px clear of the reference cards / Archived badge
  if (room > 0) t.style.setProperty('max-width', room + 'px');
}
let alignOn = false;
function stepTracker(ms, archived = false) {
  if (!alignOn) { alignOn = true; addEventListener('resize', () => requestAnimationFrame(alignTracker)); }
  requestAnimationFrame(() => requestAnimationFrame(alignTracker));
  const by = k => ms.find(m => m.key === k);
  const STEPS = [['docs', 'Documents', 'Docs'], ['survey', 'Site survey', 'Survey'], [by('report') && !by('ecpar') ? 'report' : 'ecpar', by('report') && !by('ecpar') ? 'Report' : 'ECPAR', by('report') && !by('ecpar') ? 'Report' : 'ECPAR'], ['ecx', 'ECX', 'ECX'], ['done', 'Completed', 'Done']];
  const fin = !!(by('done') && by('done').done); // a completed project: every step counts as finished (also a step it never needed, e.g. no ECPAR)
  const st = STEPS.map(([k, label, short]) => { const m = by(k); return { label, short, done: fin || (m ? m.done : k === 'docs' || k === 'survey'), need: !!m || !['docs', 'survey'].includes(k) }; });
  const now = st.findIndex(x => !x.done), nxt = now < 0 ? -1 : st.findIndex((x, i) => i > now && !x.done); // the next step that is not done yet
  return h('ol', { class: 'ptrack', 'aria-label': 'Project steps' }, st.map((x, i) => h('li', { class: 'pts ' + (x.done ? 'done' : i === now ? 'now' : i === nxt ? 'next' : 'later'), title: x.label + (!x.need ? ': not needed for this project' : x.done ? ': done' : i === now ? ': current step' : '') },
    h('span', { class: 'ptl' }, x.done ? icon('check', 11) : null, h('span', { class: 'ptn' }, x.label), h('span', { class: 'pts-s' }, x.short)))),
    // the last step: Archived (black in light mode, white in dark mode once the project is archived)
    h('li', { class: 'pts parch' + (archived ? ' on' : ' later'), title: archived ? 'Archived' : 'Not archived' }, h('span', { class: 'ptl' }, archived ? icon('archive', 11) : null, h('span', { class: 'ptn' }, 'Archived'), h('span', { class: 'pts-s' }, 'Archive'))));
}
// ---------- project actions ----------
function setStatus(row, s) { const p = P('Status'); if (!row || !p) return; D.update(row.id, { ['p:' + p.id]: s }); if (s === 'Done' && P('Date Completed') && !DB.value(row, P('Date Completed'))) D.update(row.id, { ['p:' + P('Date Completed').id]: today() }); }
export function archive(row, on) { const p = P('Archive'); if (!row || !p) return; D.update(row.id, { ['p:' + p.id]: on }); E.log(row, 'Project', on ? 'Project archived.' : 'Project restored from archive.'); }
function projectMenu(anchor, row) {
  const info = DB.kpiInfo(row, DB.kpiDb());
  menu(anchor, [
    ...(state.route[0] === 'project' && document.body.dataset.layout === 'rail' ? [ // Duo screens: Undo and Redo live here
      { el: h('button', { role: 'menuitem', disabled: D.canUndo() ? null : true, onclick: () => { closeMenus(); doUndo(); } }, icon('undo', 16), h('span', {}, 'Undo')) }, // always listed; greyed out when there is nothing to undo / redo
      { el: h('button', { role: 'menuitem', disabled: D.canRedo() ? null : true, onclick: () => { closeMenus(); doRedo(); } }, icon('redo', 16), h('span', {}, 'Redo')) }, '-'] : []),
    ...(state.route[0] === 'project' ? (pa => (pa = pa.filter(a => a.label.toLowerCase() !== 'edit project')).length ? [...pa.map(a => ({ el: h('button', { role: 'menuitem', class: a.danger ? 'danger' : '', disabled: a.off ? true : null, title: a.off ? 'Choose the Category, Method and Scope first' : null, onclick: () => { closeMenus(); setTimeout(a.run, 60); } }, (a.svg.setAttribute('width', 16), a.svg.setAttribute('height', 16), a.svg), h('span', {}, a.label)) })), '-'] : [])(pageActs()) : []), // Duo: this tab's own buttons
    ...(state.route[0] === 'project' && document.body.dataset.layout === 'rail' && !(state.route[2] && state.route[2] !== 'overview') ? [{ label: 'Open site survey', icon: 'target', run: () => go(`#/project/${row.id}/survey`) }] : []), // Duo: moved here from the Overview's Project Progress
    ...(state.route[0] === 'project' ? [{ label: 'Edit project', icon: 'pencil', run: () => editProjectSheet(row) }, '-'] : []), // the pencil button was here before: now in ⋯ on every tab
    ...(hasCardLayout() ? [{ label: 'Reset card layout', icon: 'undo', run: () => resetCardLayout() }, '-'] : []), // cards moved or resized on this page: put them all back
    ...(state.route[0] === 'project' && state.route[2] && state.route[2] !== 'overview' ? [] : [ // inside a project: only on the Overview tab
    ...(state.route[0] === 'project' ? [] : [{ label: 'Open project', icon: 'expand', run: () => go('#/project/' + row.id) }]),
    state.route[0] === 'project' ? null : { label: 'Edit project', icon: 'pencil', run: () => editProjectSheet(row) }, // inside a project it is the first item (below)
    { label: info.archived ? 'Restore from archive' : 'Archive', icon: 'archive', run: () => { archive(row, !info.archived); toast(info.archived ? 'Restored' : 'Archived. Its history is kept.'); render(); } }, ]),
    ...(state.route[0] === 'project' ? [{ label: 'Export', icon: 'export', run: () => state.ctx.export ? state.ctx.export(anchor) : window.print() }] : []), // the only Export on a project page
    '-',
    { label: 'Move to Trash', icon: 'trash', danger: true, run: async () => { if (await confirmBox('Move ' + DB.title(row) + ' to Trash? You can restore it from Trash.', 'Move to Trash')) { D.trash(row.id); render(); } } }]);
}

/** New Project: customer (pick an existing one or type a new name), category and dates */
export function newProjectSheet({ cat: preCat = '' } = {}) {
  const dbr = DB.kpiDb(); if (!dbr) { go('#/projects'); return; }
  const names = [...new Set(E.customers().map(c => g(c, 'name')).filter(Boolean))].sort();
  const dl = h('datalist', { id: 'custlist' }, names.map(n => h('option', { value: n })));
  const cust = h('input', { class: 'field', list: 'custlist', placeholder: 'Customer name', 'aria-label': 'Customer name', autocomplete: 'off' });
  const cat = h('select', { class: 'field', 'aria-label': 'Category' }, h('option', { value: '' }, 'Category'), (P('Project Category')?.options || []).filter(o => DB.CATEGORIES.includes(o.name) && !['Upgrading of Supply', 'Temporary Supply'].includes(o.name) /* UOS / TOS are SAL100KW sub-categories */).map(o => h('option', { value: o.name, selected: o.name === preCat ? true : null }, o.name)));
  // SAL100KW / NTK: the sub-category is chosen here too (otherwise the project asks for it when opened)
  const sub = h('select', { class: 'field', 'aria-label': 'Sub-category' }), subLab = h('label', { class: 'flabel', hidden: true }, h('span', {}, 'Sub-category'), sub);
  const subFill = () => { const o = E.subOptions(cat.value ? [cat.value] : []); subLab.hidden = !o; sub.replaceChildren(h('option', { value: '' }, 'Choose…'), ...(o || []).map(x => h('option', { value: x }, x))); };
  cat.addEventListener('change', subFill); subFill();
  const da = h('input', { type: 'date', class: 'field', value: today(), 'aria-label': 'Date assigned' });
  const dd = h('input', { type: 'date', class: 'field', value: toISODate(dateAdd(new Date(NOW()), 7, 'days')), 'aria-label': 'Due date' });
  da.addEventListener('change', () => { const d0 = parseDate(da.value); if (d0) dd.value = toISODate(dateAdd(d0, 7, 'days')); }); // Due Date = Date Assigned + 7 days
  const ref = h('input', { class: 'field mono', placeholder: 'e.g. ECX_202607_2457 (optional)', 'aria-label': DB.REF_ECX });
  const pref = h('input', { class: 'field mono', placeholder: 'e.g. BTU-260476 (optional)', 'aria-label': DB.REF_ECPAR });
  const lab = (t, el) => h('label', { class: 'flabel' }, h('span', {}, t), el);
  const s = sheet('New project', h('form', { class: 'npform', onsubmit: e => {
    e.preventDefault(); const name = cust.value.trim(); if (!name) { cust.focus(); return; }
    const vals = { [DB.titleProp(dbr).name]: name, 'Date Assigned': da.value || null, 'Due Date': dd.value || null, Status: 'Site Survey', [DB.REF_ECX]: ref.value.trim() || null, [DB.REF_ECPAR]: pref.value.trim() || null };
    if (cat.value) vals['Project Category'] = [cat.value];
    const r = DB.newRow(dbr, vals); if (sub.value && !subLab.hidden) E.setSub(r, sub.value); E.ensureAll(); s.close(); go('#/project/' + r.id);
  } }, dl, lab('Customer', cust), h('p', { class: 'muted small' }, names.length ? 'Pick an existing customer to link this project to them, or type a new name.' : 'Type the customer name.'),
    lab('Category', cat), subLab, h('div', { class: 'f2' }, lab('Date assigned', da), lab('Due date', dd)), lab(DB.REF_ECX, ref), lab(DB.REF_ECPAR, pref),
    h('button', { class: 'btn primary block', type: 'submit' }, 'Create project')), { done: 'Cancel', float: 'lg' });
  setTimeout(() => cust.focus(), 80);
}
/** Edit Project: every project field in one sheet; changes save straight away */
const fit = t => { t.style.height = 'auto'; t.style.height = t.scrollHeight + 2 + 'px'; };
export function editProjectSheet(row) {
  const dbr = DB.kpiDb();
  const names = [DB.titleProp(dbr)?.name, 'Project Category', DB.REF_ECX, DB.REF_ECPAR, 'Station', 'Date Assigned', 'Due Date', 'Date Completed', 'Status', DB.WAYLEAVE, 'Archive'];
  const rows = names.map(n => n && DB.propByName(dbr, n)).filter(Boolean).map(p => {
    let ed;
    if (['text', 'title'].includes(p.type)) { // a box that grows onto more lines, so a long name or number shows in full
      ed = h('textarea', { class: 'field epwrap', rows: 1, 'aria-label': p.name, onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } },
        oninput: e => { e.target.value = e.target.value.replace(/\n/g, ' '); fit(e.target); }, onchange: e => { D.update(row.id, { ['p:' + p.id]: e.target.value.trim() }); if (p.type === 'title') E.ensureAll(); } });
      ed.value = DB.raw(D.getRec(row.id), p) ?? ''; requestAnimationFrame(() => fit(ed));
    } else if (['number', 'url'].includes(p.type)) ed = h('input', { class: 'field', value: DB.raw(D.getRec(row.id), p) ?? '', 'aria-label': p.name, onchange: e => { D.update(row.id, { ['p:' + p.id]: e.target.value }); if (p.type === 'title') E.ensureAll(); } });
    else ed = propEditor(D.getRec(row.id), p, dbr);
    return h('div', { class: 'eprow' }, h('span', { class: 'epname' }, icon(DB.TYPE_ICON[p.type] || 'text', 16), p.type === 'title' ? 'Customer' : p.name), h('div', { class: 'epval props' }, ed));
  });
  sheet('Edit project', h('div', {}, h('p', { class: 'muted small pad' }, 'Typing the name of an existing customer links this project to that customer.'), h('div', { class: 'agrp eplist' }, rows)), { done: 'Done', float: 'lg', onDone: () => render() }); // Done (a ✓ icon, like Actions); changes save as you type
}

// =====================================================================================
// Project Details
// =====================================================================================
let logOrder = 'new';
export function projectScreen(id, tab = 'overview') {
  E.ensureAll();
  const row = D.live(id), dbr = DB.kpiDb();
  if (!row || !dbr || !DB.isKpiRow(row)) return h('div', { class: 'wrap home' }, h('section', { class: 'hcard soon' }, h('p', {}, 'This project is not here. It may be in Trash.'), h('button', { class: 'btn', onclick: () => go('#/projects') }, 'Back to Projects')));
  const n = NOW(), info = DB.kpiInfo(row, dbr, n), rep = E.reportOnly(info.category);
  // To Amend counts down to the ECPAR resubmission (Rejection Date + 1 day)
  const dueDate = info.amend && info.due ? info.due : info.kpiDue || DB.value(row, P('Due Date')), dueDays = dueDate ? Math.round((startOfDay(dueDate) - startOfDay(new Date(n))) / 864e5) : null;
  const tasks = E.tasksOf(row.id), xs = E.ecxOf(row.id), pct = E.progress(row, info), kd = E.kpiDays(info, n);
  const TABS = [['overview', 'Overview', 'home'], ['tasks', 'Tasks', 'listcheck', tasks.filter(E.taskOpen).length], ...(E.needsSurvey(info.category) ? [['survey', 'Site Survey', 'target']] : []),
    ...(rep ? [] : [['ecpar', 'ECPAR', 'ecpar']]), ['cc', 'Connection Charge', 'table'], /* always shown, whatever the Project Category (or none yet) */ ['ecx', 'ECX', 'filex', xs.length], ['docs', 'Documents', 'clip'], ['log', 'Activity Log', 'history']];
  if (!TABS.some(t => t[0] === tab)) tab = 'overview';
  state.ctx = { export: a => projectExportMenu(a, row), more: a => projectMenu(a, row) };
  const ref = DB.projectRef(row);
  const created = D.val(row, 'created', 0);
  const n0 = NOW(), alerts = DB.kpiDb() ? DB.kpiTasks(n0).filter(t => t.days != null && t.days <= 0).length + E.dueTasks(n0).length : 0;
  const wrap = h('div', { class: 'wrap home pdetail' },
    // same round buttons as every other page (menu ← → left, bell ⋯ right), without a cover photo
    // Duo outer screen: ☰ on its own under the Wi-Fi, then one pill with ↶ ↷ ⋯ (like the Claude app); elsewhere the usual row of round buttons
    h('div', { class: 'pdnav' }, heroNav(), h('div', { class: 'pdnav-a' },
      h('button', { class: 'hbtn glass pdmenu', 'aria-label': 'Menu', onclick: () => toggleSide(true) }, icon('menu', 19)),
      h('div', { class: 'pdpill' },
        /* Edit Project moved into ⋯ (Project actions), on every device */
        ...undoButtons(),
        h('button', { class: 'hbtn glass', 'aria-label': 'Project actions', onclick: e => projectMenu(e.currentTarget, row) }, icon('more', 19), hasNewAlerts() ? h('i', { class: 'hdot' }) : null)))),
    h('nav', { class: 'crumbs', 'aria-label': 'Breadcrumb' }, h('a', { href: '#/projects' }, icon('folder', 16), 'Projects'), icon('chevr', 14), h('span', {}, 'Project Details')),
    h('header', { class: 'pdhead' },
      h('span', { class: 'pdic' }, icon('building', 26)),
      // the header: two cards — Reference No (ECX No) on top, Project Reference (ECPAR No) below — then the customer (shortened when there are several applicants)
      h('div', { class: 'pdname' }, h('div', { class: 'pdt' }, C.refCards(row, { big: true })), // archived: shown as the last step of the tracker, not as a badge here
        created ? h('p', { class: 'hsub' }, 'Created ' + formatDate(new Date(created), 'DD/MM/YYYY')) : null),
      stepTracker(E.milestones(row, info), info.archived),
      ),
    h('section', { class: 'kstrip pstrip' },
      h('div', { class: 'kcell' }, h('div', {}, h('small', {}, 'Status'), propVal(row, 'Status'))),
      h('div', { class: 'kcell' }, h('div', {}, h('small', {}, 'Date Assigned'), propVal(row, 'Date Assigned'))),
      h('div', { class: 'kcell' }, h('div', {}, h('small', {}, info.amend && info.due ? 'Resubmit by' : 'Due Date'),
        // Resubmit by = ECPAR Rejection Date + 1 day: tapping it edits the Rejection Date (the 1-day KPI stays)
        info.amend && info.due ? h('button', { class: 'val fv', type: 'button', title: 'Change the ECPAR Rejection Date', 'aria-label': 'Resubmit by ' + formatDate(dueDate, 'DD/MM/YYYY') + ': change the ECPAR Rejection Date',
            onclick: e => { e.stopPropagation(); const ep = E.ecpar(row); dateSheet('ECPAR Rejection Date (Resubmit by = +1 day)', g(D.getRec(ep.id), 'rejected') || toISODate(info.amendStart), v => { D.update(ep.id, { 'p:rejected': v }); render(); }); } }, h('span', {}, formatDate(dueDate, 'DD/MM/YYYY')))
          : info.kpiDue ? h('span', { class: 'val' }, formatDate(dueDate, 'DD/MM/YYYY')) : propVal(row, 'Due Date'))),
      h('div', { class: 'kcell' }, h('div', {}, h('small', {}, info.amend && info.amendEnd ? 'Resubmitted' : 'Days Left'),
        info.amend && info.amendEnd ? h('span', { class: 'dl amdone' + (info.amendDays <= 1 ? ' ok' : ' late'), title: 'Rejection Date to Resubmission Date (1 day allowed). Waiting for ECPAR approval.' }, `in ${info.amendDays} ${info.amendDays === 1 ? 'day' : 'days'}`)
        : daysText(info, dueDays, n))),
      h('div', { class: 'kcell kprog' }, h('div', {}, h('small', {}, 'KPI Progress'), h('div', { class: 'pbar' }, h('b', {}, pct + '%'), h('span', { class: 'bar' }, h('i', { style: { width: pct + '%' } }))),
        h('small', { class: 'kd' + (kd != null && kd > 7 ? ' late' : '') }, kd == null ? 'Set Date Assigned for KPI' : (info.completed ? 'Done in ' : 'Day ') + kd + (info.completed ? ' days' : ' of 7') + (kd > 7 ? ' · over KPI' : ' · within KPI'))))),
    keepTabScroll(id, h('div', { class: 'ptabs htabs', role: 'tablist' }, TABS.map(([k, l, ic, c]) => h('a', { class: 'htab' + (tab === k ? ' on' : ''), role: 'tab', 'aria-selected': tab === k ? 'true' : 'false', href: `#/project/${id}/${k}`, onclick: e => { e.preventDefault(); go(`#/project/${id}/${k}`, { replace: true }); } },
      icon(ic, 16), h('span', {}, l), c ? h('span', { class: 'hcount' }, c) : null)))),
    h('div', { class: 'pbody' }, E.subOf(row, info.category) === '' && ['overview', 'tasks', 'survey', 'cc'].includes(tab) ? subGate(row, info) : ({ overview, tasks: tasksTab, survey: surveyTab, ecpar: ecparTab, cc: (r, i) => ccTab(r, i), ecx: ecxTab, docs: docsTab, log: logTab })[tab](row, info, n)));
  return wrap;
}

// ---------- Overview ----------
/** the tab strip keeps its sideways scroll when a tab is picked (the page redraws), and the picked tab stays in view */
const tabScroll = { id: null, x: 0 };
function keepTabScroll(id, strip) {
  if (tabScroll.id !== id) { tabScroll.id = id; tabScroll.x = 0; }
  strip.addEventListener('scroll', () => { tabScroll.x = strip.scrollLeft; }, { passive: true });
  requestAnimationFrame(() => {
    strip.scrollLeft = tabScroll.x;
    const on = strip.querySelector('.htab.on'); if (!on) return;
    const l = on.offsetLeft - strip.offsetLeft, r = l + on.offsetWidth;
    if (l < strip.scrollLeft) strip.scrollLeft = Math.max(0, l - 16);
    else if (r > strip.scrollLeft + strip.clientWidth) strip.scrollLeft = r - strip.clientWidth + 16;
    tabScroll.x = strip.scrollLeft;
  });
  return strip;
}
/** one ECX application, several applicants (e.g. a longhouse): each name with its Applicant ID (IC No) beside it, + to add another.
 *  Saved back into the customer name as '1) NAME (IC)\n2) …', so the table and the Long Text stay in sync. */
const joinApplicants = list => list.length === 1 ? list[0].name : list.map((a, i) => `${i + 1}) ${a.name}${a.ic ? ' (' + a.ic + ')' : ''}`).join('\n');
function applicantSheet(title, a = { name: '', ic: '' }) {
  return new Promise(res => {
    let form, done = false;
    const enter = next => e => { if (e.key === 'Enter') { e.preventDefault(); next ? next.focus() : form.requestSubmit(); } };
    const ic = textbox({ value: a.ic, cls: 'field mono', label: 'Applicant ID (IC No)', placeholder: 'e.g. 720308-13-5434', attrs: { enterkeyhint: 'done' }, onkeydown: enter(null) });
    const nm = textbox({ value: a.name, cls: 'field', label: 'Customer name', placeholder: 'Customer name', attrs: { enterkeyhint: 'next' }, onkeydown: enter(ic) });
    const s = sheet(title, form = h('form', { class: 'aplform', onsubmit: e => { e.preventDefault(); if (!nm.value.trim()) return toast('Enter the customer name'); done = true; res({ name: nm.value.trim().toUpperCase(), ic: ic.value.trim() }); s.close(); } },
      h('label', {}, h('span', {}, 'Customer name'), nm), h('label', {}, h('span', {}, 'Applicant ID (IC No)'), ic), h('button', { class: 'btn primary block', type: 'submit' }, 'Save')),
      { done: 'Cancel', float: true, onDone: () => { if (!done) res(null); } });
  });
}
// one customer: the name stays plain and its Applicant ID (IC No) is a field of its own (also the Long Text's IC / company no.)
function saveApplicants(c, list) { E.setCustomer(c, 'name', joinApplicants(list)); D.update(c.id, { 'p:ic': list.length === 1 ? (list[0].ic || null) : null }); E.ensureAll(); render(); }
function applicantList(c, info) {
  const t = c ? g(c, 'name') : info.title, ap = applicantsOf(t);
  if (ap.length) return ap;
  const one = E.splitNameIc(t);
  return [{ name: one.name, ic: (c && E.custIc(c)) || one.ic }];
}
const addApplicantBtn = (c, info) => c ? h('button', { class: 'iconbtn sm apladd', type: 'button', 'aria-label': 'Add applicant', onclick: async e => { e.stopPropagation();
  const list = applicantList(c, info), a = await applicantSheet('Add applicant ' + (list.length + 1)); if (!a) return; saveApplicants(c, [...list, a]); toast('Applicant added'); } }, icon('plus', 16)) : null;
function applicantsBlock(row, info, c, L = { name: 'Customer', id: 'Applicant ID' }) {
  if (!c) return null;
  const ap = applicantList(c, info); // one customer too: its Applicant ID (IC No) is keyed in beside the name
  const edit = i => async e => { e.stopPropagation(); const a = await applicantSheet(ap.length > 1 ? 'Applicant ' + (i + 1) : 'Customer', ap[i]); if (!a) return; const list = ap.slice(); list[i] = a; saveApplicants(c, list); };
  return h('div', { class: 'kv kvwide aplwrap' },
    h('div', { class: 'aplhead' }, h('span', { class: 'kl' }, icon('building', 16), L.name), h('span', { class: 'kl aplid' }, L.id), addApplicantBtn(c, info)),
    h('div', { class: 'apl' }, ap.map((a, i) => h('div', { class: 'aplr' }, h('span', { class: 'apln' }, ap.length > 1 ? (i + 1) + ')' : ''),
      h('button', { class: 'val fv aplname', type: 'button', 'aria-label': `Customer ${i + 1}: ${a.name}`, onclick: edit(i) }, h('span', {}, a.name)),
      h('button', { class: 'val fv mono icv' + (a.ic ? '' : ' empty'), type: 'button', 'aria-label': `Applicant ID ${i + 1}: ${a.ic || 'Empty'}`, onclick: edit(i) }, h('span', {}, a.ic || 'Empty')),
      ap.length > 1 ? h('button', { class: 'iconbtn sm', type: 'button', 'aria-label': `Remove applicant ${i + 1}`, onclick: async e => { e.stopPropagation();
        if (!await confirmBox('Remove ' + a.name + ' from the customer list?', 'Remove')) return; saveApplicants(c, ap.filter((_, k) => k !== i)); } }, icon('close', 15)) : h('span')))));
}
// SAL100KW / Non Turnkey without a sub-category: choose it first (it decides the Overview, Tasks, Site Survey, Connection Charge and Long Text)
function subGate(row, info) {
  const cats = [].concat(info.category || []), opts = E.subOptions(cats), name = cats.includes('Non Turnkey') ? 'Non Turnkey' : 'SAL100KW';
  return h('section', { class: 'hcard pcard subgate' },
    h('h3', { class: 'ph' }, icon('layers', 17), `Choose the ${name} sub-category`),
    h('p', { class: 'muted' }, 'It sets up the Overview, Tasks, Site Survey, Connection Charge and Long Text for this project.'),
    h('div', { class: 'subopts' }, opts.map(o => h('button', { class: 'btn', type: 'button', onclick: () => { E.setSub(row, o); E.ensureAll(); render(); } }, o))));
}
function overview(row, info, n) {
  const c = E.customerOf(row);
  const cf = (ic, label, key, extra = {}) => kv(ic, label, c ? field(c, { key, label, onSet: v => E.setCustomer(c, key, v), ...extra }) : h('span', { class: 'muted' }, '—'));
  const custName = c ? field(c, { key: 'name', label: 'Customer name', onSet: v => { if (v && v.trim()) { E.setCustomer(c, 'name', v.trim()); E.ensureAll(); } } }) : h('span', {}, info.title);
  // other projects of this customer: a different ECX No is a separate application (rare — usually the first is cancelled);
  // the same ECX No is another record of this same application (a likely duplicate), shown apart so it can be removed
  const ecxNo = r => String(DB.refParts(r).ecx || (E.ecxOf(r.id)[0] && g(E.ecxOf(r.id)[0], 'number')) || '').trim().toUpperCase();
  const mine = ecxNo(row), all = E.projectsNamed(info.title).filter(r => r.id !== row.id); // same customer name (each project keeps its own details)
  const dups = mine ? all.filter(r => ecxNo(r) === mine) : [], others = all.filter(r => !dups.includes(r));
  const year = r => { const i = DB.kpiInfo(r, DB.kpiDb(), n); return (i.assigned || new Date(D.val(r, 'created', n))).getFullYear(); };
  const ms = E.milestones(row, info), kd = E.kpiDays(info, n);
  const cats = [].concat(info.category || []);
  // Sub-category picker (SAL100KW: Subsidy 70% / 100%, NP, UOS, TOS · NTK: BDA, JKR, Commercial, Commercial & Residential, Residential)
  const subPick = (label, opts, cur, set) => h('button', { class: 'val fv' + (cur ? '' : ' empty'), type: 'button', 'aria-label': label + ': ' + (cur || 'Empty'), onclick: e => pick(e.currentTarget, opts, cur, v => { set(v); render(); }, { colours: { key: 'subcat', label } }) }, cur ? pillFor('subcat', cur) : h('span', {}, 'Empty'));
  const subs = E.subOptions(cats);
  const subType = [subs ? kv('layers', 'Sub-category', subPick('Sub-category', subs, E.subOf(row, cats), v => { E.setSub(row, v); E.ensureAll(); })) : null];
  const relatedCards = () => [
      dups.length ? h('section', { class: 'hcard pcard dupcard' },
        h('h3', { class: 'ph' }, icon('info', 17), 'Same ECX No', h('span', { class: 'hcount' }, dups.length)),
        h('p', { class: 'muted small' }, `${dups.length > 1 ? 'These records have' : 'This record has'} the same ECX No (${mine}) — an earlier or later round of this application (e.g. before a RETRIGGER), or a copy. Keep it if it is a real round: it counts in your KPI.`),
        h('ul', { class: 'rel' }, dups.map(r => { const i = DB.kpiInfo(r, DB.kpiDb(), n);
          return h('li', { class: 'dupli' }, h('button', { onclick: () => go('#/project/' + r.id) }, h('span', { class: 'relc' }, catPills(i.category)), h('span', { class: 'rely' }, year(r)), i.archived ? badge('Archived', 'gray') : i.status ? optPill('Status', i.status, true) : h('span'), icon('chevr', 14, 'kgo')),
            h('button', { class: 'btn danger sm', onclick: async () => { if (await confirmBox('Move this duplicate record of ' + mine + ' to Trash? You can restore it from Trash.', 'Move to Trash')) { D.trash(r.id); toast('Moved to Trash. Restore it from Trash.'); render(); } } }, icon('trash', 14), 'Move to Trash')); }))) : null,
      others.length ? h('section', { class: 'hcard pcard' },
        h('h3', { class: 'ph' }, icon('folder', 17), 'Related Projects', others.length ? h('span', { class: 'hcount' }, others.length) : null),
        others.length ? h('ul', { class: 'rel' }, others.map(r => { const i = DB.kpiInfo(r, DB.kpiDb(), n);
          return h('li', {}, h('button', { onclick: () => go('#/project/' + r.id) }, h('span', { class: 'relc' }, catPills(i.category)), h('span', { class: 'rely' }, year(r)), i.archived ? badge('Archived', 'gray') : i.status ? optPill('Status', i.status, true) : h('span'), icon('chevr', 14, 'kgo'))); }))
          : null) : null];
  // a progress bar at the right of each step, the same as the KPI Progress bar (the KPI row turns red past 7 days)
  const mbar = (v, late = false) => h('span', { class: 'pbar mbar' + (late ? ' late' : '') }, h('span', { class: 'bar' }, h('i', { style: { width: v + '%' } })), h('b', {}, v + '%')); // the percentage at the end of the bar
  const progress = () => h('div', { class: 'pside' },
      h('section', { class: 'hcard pcard' },
        h('h3', { class: 'ph' }, icon('target', 17), 'Project Progress'),
        h('ul', { class: 'mlist' }, ms.map(m => h('li', { class: m.done ? 'done' : '' },
          m.toggle ? h('button', { class: 'mchk', 'aria-pressed': m.done ? 'true' : 'false', 'aria-label': m.label, onclick: () => { if (m.key === 'report' && m.done && E.reportBy(row) !== 'tick') { toast(E.reportBy(row) === 'task' ? `Done by the task “${E.g(E.reportTask(row), 'name', '')}”. Untick that task to undo.` : 'The project is completed.'); return; } const wk = E.work(row); D.update(wk.id, { ['p:' + m.key]: !m.done }); if (!m.done) E.log(row, m.key === 'docs' ? 'Document check' : 'Report', m.label + '.'); render(); } }, icon(m.done ? 'okcircle' : 'today', 18))
            : h('span', { class: 'mchk' }, icon(m.done ? 'okcircle' : 'today', 18)), h('span', {}, m.label),
          /* no Open button on Site survey (every category): the Site Survey tab is above */
          mbar(m.pct)))),
        /* the KPI (within 7 days) row was removed from this card: the KPI Progress at the top shows it */),
      ...relatedCards());
  const projInfo = () => h('section', { class: 'hcard pcard' },
    h('h3', { class: 'ph' }, icon('info', 17), 'Project Information'),
    h('div', { class: 'kvs' }, kv('layers', 'Project Category', propVal(row, 'Project Category')), ...subType,
      kv('text', 'Reference No (ECX)', propVal(row, DB.REF_ECX)), kv('text', 'Project Reference No (ECPAR)', E.noEcparRef(info.category) ? h('span', { class: 'muted' }, 'Not applicable') : propVal(row, DB.REF_ECPAR)), kv('pin', 'Station', propVal(row, 'Station')),
      kv('date', 'Date Assigned', propVal(row, 'Date Assigned')), kv('date', 'Due Date', propVal(row, 'Due Date'))));
  // NEM Solar: Applications Detail, Metering Scheme (panels, inverters, kWac / kWp), Project Information, Project Progress
  if (cats.includes('NEM Solar')) {
    const multi = c && applicantList(c, info).length > 1;
    const icBtn = c ? h('button', { class: 'val fv mono icv' + (E.custIc(c) ? '' : ' empty'), type: 'button', 'aria-label': 'IC No / Company No: ' + (E.custIc(c) || 'Empty'), onclick: e => { e.stopPropagation();
      editInline(e.currentTarget, 'IC No / Company No', E.custIc(c) || '', v => { E.setCustomerIc(c, v); render(); }); } }, h('span', {}, E.custIc(c) || 'Empty')) : '—';
    const cnum = (key, label) => c ? h('button', { class: 'val fv' + (g(c, key, '') === '' ? ' empty' : ''), type: 'button', 'aria-label': label + ': ' + (g(c, key, '') === '' ? 'Empty' : g(c, key)), onclick: e => { e.stopPropagation();
      editInline(e.currentTarget, label, g(c, key, ''), x => { const t = x.trim(); if (t !== '' && !(+t >= 0)) { toast('Type a number, e.g. 20'); return render(); }
      D.update(c.id, { ['p:' + key]: t === '' ? null : +t }); render(); }, { num: true }); } }, h('span', {}, g(c, key, '') === '' ? 'Empty' : String(g(c, key)))) : '—';
    return h('div', { class: 'pdgrid' },
      h('div', { class: 'tabstack' },
        h('section', { class: 'hcard pcard' },
          h('h3', { class: 'ph' }, icon('users', 17), 'Registered Customer Details'),
          h('div', { class: 'kvs' }, multi ? applicantsBlock(row, info, c, { name: 'Customer / Client Name', id: 'IC No / Company No' }) : kv('building', 'Customer / Client Name', custName),
            multi ? null : kv('text', 'IC No / Company No', icBtn),
            kv('pin', 'Address', c ? field(c, { key: 'address', label: 'Address', onSet: v => E.setCustomer(c, 'address', v), ph: E.custAddress(row, c) || 'Empty' }) : '—'),
            kv('globe', 'Pin Location', c ? field(c, { key: 'map', label: 'Pin Location', type: 'url', onSet: v => E.setCustomer(c, 'map', v) }) : '—'),
            cf('home', 'Premise Type', 'use', { ph: 'e.g. DWELLING' }))),
        h('section', { class: 'hcard pcard' }, // NEM only: the solar installer, kept on the customer like the other fields
          h('h3', { class: 'ph' }, icon('users', 17), 'Installer Details'),
          h('div', { class: 'kvs' }, cf('person', 'Installer Name', 'installerName'), cf('building', 'Company Name', 'installerCompany'), cf('phone', 'Contact No', 'installerContact', { tel: 'tel' }),
            h('h4', { class: 'ph' }, 'The PV system shall possess one of the certifications:'),
            kv('star', 'EIU Certified Chargeman L4 (General)', c ? ynSwitch(c, 'eiuGeneral', 'EIU Certified Chargeman L4 (General)') : '—'),
            kv('star', 'EIU Certified Chargeman L4 (Grid-Connected)', c ? ynSwitch(c, 'eiuGrid', 'EIU Certified Chargeman L4 (Grid-Connected)') : '—'),
            kv('star', 'EIU Certified Chargeman L4 (Off-Grid) with Chargeman L1', c ? ynSwitch(c, 'eiuOffGrid', 'EIU Certified Chargeman L4 (Off-Grid) with Chargeman L1') : '—'))),
        distPlanCard(row),
        h('section', { class: 'hcard pcard' },
          h('h3', { class: 'ph' }, icon('barchart', 17), 'Installation Detail'),
          h('div', { class: 'kvs' }, cf('status', 'Voltage at Point of Common Coupling', 'pccVoltage', { ph: 'e.g. 400 V' }),
            cf('home', 'Installation Type (Rooftop)', 'instType', { type: 'select', options: E.TARIFFS }),
            kv('layers', 'Installed Solar GCPV Capacity (kWac)', cnum('gcpvKwac', 'Installed Solar GCPV Capacity (kWac)')))),
        h('section', { class: 'hcard pcard' }, // NEM only: panel and inverter counts (same keys as before, so the numbers already typed still show)
          h('h3', { class: 'ph wrapph' }, icon('layers', 17), 'GCPV Installation Technical Information'),
          h('div', { class: 'kvs' }, h('h4', { class: 'ph' }, 'A. GCPV Solar Panel'), kv('layers', 'Number of Unit', cnum('panels', 'Number of Unit (Solar Panel)')),
            kv('formula', 'Total Power Rating (kWp)', cnum('panelKwp', 'Total Power Rating (kWp)')),
            h('h4', { class: 'ph' }, 'B. GCPV Inverter'), cf('status', 'Inverter Type', 'inverterType', { type: 'select', options: ['1-Phase', '3-Phase', 'LVCT'] }),
            kv('layers', 'Number of Unit', cnum('inverters', 'Number of Unit (Inverter)')))),
        projInfo()),
      progress());
  }
  // SAL100KW (Normal Project / CCGFA), Upgrading of Supply and Temporary Supply: Applications Detail, Metering Scheme, Project Information
  if (['SAL100KW', 'Upgrading of Supply', 'Temporary Supply'].some(k => cats.includes(k))) {
    const uos = cats.includes('Upgrading of Supply') || E.subOf(row, cats) === 'Upgrading of Supply (UOS)';
    const load = appliedOf(row);
    const loadBtn = h('button', { class: 'val fv' + (load === '' || load == null ? ' empty' : ''), type: 'button', 'aria-label': 'Applied Load (kVA): ' + (load || 'Empty'), onclick: e => { e.stopPropagation();
      editInline(e.currentTarget, 'Applied Load (kVA)', load, v => { const t = v.trim().replace(/kva$/i, '').trim();
      if (t !== '' && !(+t >= 0)) { toast('Type the load as a number of kVA, e.g. 15'); return render(); } setApplied(row, t === '' ? '' : +t); render(); }, { num: true }); } }, h('span', {}, load === '' || load == null ? 'Empty' : load + ' kVA'));
    return h('div', { class: 'pdgrid' },
      h('div', { class: 'tabstack' },
        h('section', { class: 'hcard pcard' },
          h('h3', { class: 'ph' }, icon('users', 17), 'Registered Customer Details'),
          h('div', { class: 'kvs' }, applicantsBlock(row, info, c, { name: 'Customer / Client Name', id: 'IC No / Company No' }) || kv('building', 'Customer / Client Name', custName),
            kv('pin', 'Address', c ? field(c, { key: 'address', label: 'Address', onSet: v => E.setCustomer(c, 'address', v), ph: E.custAddress(row, c) || 'Empty' }) : '—'),
            cf('phone', 'Contact No', 'phone', { tel: 'tel' }), cf('mail', 'Email', 'email', { tel: 'mail' }), // no Contractor / Consultant here: Application Detail has the Submitting Contractor
            uos ? kv('users', 'Is there change of ownership?', c ? ynSwitch(c, 'ownerChange', 'Is there change of ownership?') : '—') // UOS: change of ownership
              : cats.includes('SAL100KW') ? kv('check', 'Subsidy Eligibility', c ? ynSwitch(c, 'subsidyElig', 'Subsidy Eligibility') : '—') : null, // SAL100KW (not UOS)
            kv('globe', 'Pin Location', c ? field(c, { key: 'map', label: 'Pin Location', type: 'url', onSet: v => E.setCustomer(c, 'map', v) }) : '—'))),
        h('section', { class: 'hcard pcard appdet' }, // every SAL100KW project (NP, subsidy, UOS, TOS): the application itself
          h('h3', { class: 'ph' }, icon('page', 17), 'Application Detail'),
          h('div', { class: 'kvs' }, cf('person', 'Submitting Contractor', 'subContractor'), cf('phone', 'Contact No', 'subContact'),
            kv('home', 'Is this application for Longhouse?', c ? ynSwitch(c, 'longhouse', 'Is this application for Longhouse?') : '—'),
            ...(c && !uos ? [ // SAL100KW except UOS: the same eligibility switches as NTK / TK2
              kv('page', 'Is Eligible for B2B Exemption?', ynSwitch(c, 'b2bExempt', 'Is Eligible for B2B Exemption?')),
              kv('home', 'Is Eligible for Mixed Development (Residential)?', ynSwitch(c, 'mixedRes', 'Is Eligible for Mixed Development (Residential)?')),
              kv('star', 'Is Eligible for Place of Worship?', ynSwitch(c, 'worship', 'Is Eligible for Place of Worship?'))] : []),
            c ? h('div', { class: 'kv kvwide' }, h('span', { class: 'kl' }, icon('text', 16), 'Remarks'), h('div', { class: 'kvv' }, field(c, { key: 'appRemarks', label: 'Remarks', onSet: v => E.setCustomer(c, 'appRemarks', v) }))) : null)),
        distPlanCard(row),
        h('section', { class: 'hcard pcard' },
          h('h3', { class: 'ph' }, icon('barchart', 17), 'Metering Scheme'),
          h('div', { class: 'kvs' }, cf('home', 'Premise Type', 'use', { ph: 'e.g. DWELLING' }), // the Long Text's Type of use (linked both ways); Table 5.1 premise stays in Connection Charge
            cf('layers', 'Type of Supply', 'apptype', { type: 'select', options: E.APP_TYPES }),
            cf('today', 'Meter Type', 'meter', { type: 'select', options: E.METER_TYPES }),
            cf('status', 'Proposed Tariff', 'tariff', { type: 'select', options: E.TARIFFS }),
            kv('number', 'Applied Load (kVA)', c ? loadBtn : '—'))),
        h('section', { class: 'hcard pcard' },
          h('h3', { class: 'ph' }, icon('info', 17), 'Project Information'),
          h('div', { class: 'kvs' }, kv('layers', 'Project Category', propVal(row, 'Project Category')), ...subType,
            kv('text', 'Reference No (ECX)', propVal(row, DB.REF_ECX)), kv('text', 'Project Reference No (ECPAR)', propVal(row, DB.REF_ECPAR)), kv('pin', 'Station', propVal(row, 'Station')),
            kv('date', 'Date Assigned', propVal(row, 'Date Assigned')), kv('date', 'Due Date', propVal(row, 'Due Date'))))),
      progress());
  }
  // Substation Site Enquiry, Turnkey Stage 1 / 2 and Non Turnkey: Applications Detail, Application Agent, Load Summary, Developer / Owner
  if (['Substation Site Enquiry', 'Turnkey Stage 1', 'Turnkey Stage 2', 'Non Turnkey'].some(k => cats.includes(k))) {
    const num = (label, get, set, unit = '') => { const v = get(); return h('button', { class: 'val fv' + (v === '' || v == null ? ' empty' : ''), type: 'button', 'aria-label': label + ': ' + (v === '' || v == null ? 'Empty' : v), onclick: e => { e.stopPropagation();
      editInline(e.currentTarget, label, v, x => { const t = x.trim().replace(/kva$/i, '').trim();
      if (t !== '' && !(+t >= 0)) { toast('Type a number, e.g. 20'); return render(); } set(t === '' ? '' : +t); render(); }, { num: true }); } }, h('span', {}, v === '' || v == null ? 'Empty' : v + unit)); };
    const cnum = (key, label, unit) => c ? num(label, () => g(c, key, ''), v => D.update(c.id, { ['p:' + key]: v === '' ? null : v }), unit) : '—';
    return h('div', { class: 'pdgrid' },
      h('div', { class: 'tabstack' },
        h('section', { class: 'hcard pcard' },
          h('h3', { class: 'ph' }, icon('page', 17), 'Applications Detail'),
          h('div', { class: 'kvs' }, cf('text', 'Application Title', 'appTitle', { ph: 'e.g. PROPOSED 20 UNITS DOUBLE STOREY TERRACE' }),
            kv('pin', 'Address', c ? field(c, { key: 'address', label: 'Address', onSet: v => E.setCustomer(c, 'address', v), ph: E.custAddress(row, c) || 'Empty' }) : '—'),
            kv('globe', 'Pin Location', c ? field(c, { key: 'map', label: 'Pin Location', type: 'url', onSet: v => E.setCustomer(c, 'map', v) }) : '—'),
            h('div', { class: 'kv kvwide' }, h('span', { class: 'kl' }, icon('text', 16), 'Remark'), h('div', { class: 'kvv' }, field(E.workOf(row) || null, { key: 'remark', label: 'Remark', make: () => E.work(row) }))))), // the same Remark as Site Survey
        distPlanCard(row),
        h('section', { class: 'hcard pcard' },
          h('h3', { class: 'ph' }, icon('person', 17), 'Application Agent'),
          h('div', { class: 'kvs' }, cf('building', 'Company Name', 'pic'), cf('person', 'Agent Name', 'agent'), cf('phone', 'Contact No', 'agentPhone', { tel: 'tel' }))),
        h('section', { class: 'hcard pcard' },
          h('h3', { class: 'ph' }, icon('barchart', 17), 'Load Summary'),
          h('div', { class: 'kvs' }, cf('text', 'Description', 'loadDesc', { ph: 'e.g. 20 units double storey terrace house' }),
            cf('today', 'Metering Scheme', 'meter', { type: 'select', options: E.METER_SCHEMES }),
            kv('layers', 'No of Unit', c ? num('No of Unit', () => unitsOf(row), v => setUnits(row, v)) : '—'),
            kv('formula', 'Max Demand After Diversity Factor (kVA)', cnum('maxDemand', 'Max Demand After Diversity Factor (kVA)', ' kVA')),
            kv('formula', 'Total Development Loading (kVA)', cnum('devLoad', 'Total Development Loading (kVA)', ' kVA')))),
        h('section', { class: 'hcard pcard' },
          h('h3', { class: 'ph' }, icon('users', 17), 'Developer / Owner'),
          h('div', { class: 'kvs' }, kv('building', 'Developer / Owner Name', custName),
            c ? kv('building', 'Is Government Customer?', ynSwitch(c, 'govCust', 'Is Government Customer?')) : null, // every category with this card (Substation, Turnkey 1 / 2, Non Turnkey)
            ...((cats.includes('Non Turnkey') || cats.includes('Turnkey Stage 2')) && c ? [ // NTK and TK2: Yes / No for each, an icon in front
              kv('page', 'Is Eligible for B2B Exemption?', ynSwitch(c, 'b2bExempt', 'Is Eligible for B2B Exemption?')),
              kv('home', 'Is Eligible for Mixed Development (Residential)?', ynSwitch(c, 'mixedRes', 'Is Eligible for Mixed Development (Residential)?')),
              kv('star', 'Is Eligible for Place of Worship?', ynSwitch(c, 'worship', 'Is Eligible for Place of Worship?'))] : []))),
        h('section', { class: 'hcard pcard' },
          h('h3', { class: 'ph' }, icon('info', 17), 'Project Information'),
          h('div', { class: 'kvs' }, kv('layers', 'Project Category', propVal(row, 'Project Category')), ...subType,
            kv('text', 'Reference No (ECX)', propVal(row, DB.REF_ECX)), kv('text', 'Project Reference No (ECPAR)', E.noEcparRef(info.category) ? h('span', { class: 'muted' }, 'Not applicable') : propVal(row, DB.REF_ECPAR)), kv('pin', 'Station', propVal(row, 'Station')),
            kv('date', 'Date Assigned', propVal(row, 'Date Assigned')), kv('date', 'Due Date', propVal(row, 'Due Date'))))),
      progress());
  }
  return h('div', { class: 'pdgrid' },
    h('section', { class: 'hcard pcard' },
      h('h3', { class: 'ph' }, icon('users', 17), 'Customer Information'),
      h('div', { class: 'kvs' }, applicantsBlock(row, info, c) || kv('building', 'Customer', c ? h('span', { class: 'fvwrap' }, custName, addApplicantBtn(c, info)) : custName), cf('person', 'Contractor / Consultant', 'pic'), cf('phone', 'Contact Number', 'phone', { tel: 'tel' }), cf('mail', 'Email', 'email', { tel: 'mail' }),
        kv('pin', 'Address', c ? field(c, { key: 'address', label: 'Address', onSet: v => E.setCustomer(c, 'address', v), ph: E.custAddress(row, c) || 'Empty' }) : '—'),
        kv('globe', 'Pin Location', c ? field(c, { key: 'map', label: 'Pin Location', type: 'url', onSet: v => E.setCustomer(c, 'map', v) }) : '—'),
        // supply details of the customer
        cf('status', 'Tariff', 'tariff', { type: 'select', options: E.TARIFFS, onSet: v => { E.setCustomer(c, 'tariff', v); if (v !== 'Domestic' && g(c, 'subsidy')) toast('Subsidy applies to Domestic tariff only, so it is not used for Commercial.'); } }),
        c && g(c, 'tariff') === 'Domestic' ? cf('okcircle', 'Subsidy', 'subsidy', { type: 'select', options: ['Yes', 'No'] }) : null,
        c && g(c, 'tariff') === 'Domestic' && g(c, 'subsidy') === 'Yes' ? cf('number', 'Subsidy %', 'subsidyPct', { type: 'select', options: ['70%', '100%'] }) : null,
        cf('layers', 'Type of Application', 'apptype', { type: 'select', options: E.APP_TYPES }),
        cf('today', 'Meter Type', 'meter', { type: 'select', options: E.METER_TYPES }),
        cf('building', 'Premise Type', 'premise', { type: 'select', options: E.PREMISE_TYPES }),
        cf('home', 'Type of Use', 'use', { ph: 'e.g. DWELLING' })), // the Long Text's Type of use (linked both ways)
      h('h3', { class: 'ph' }, icon('info', 17), 'Project Information'),
      h('div', { class: 'kvs' }, kv('layers', 'Category', propVal(row, 'Project Category')), ...subType, kv('text', 'Reference No (ECX No)', propVal(row, DB.REF_ECX)), kv('text', 'Project Reference (ECPAR No)', E.noEcparRef(info.category) ? h('span', { class: 'muted' }, 'Not applicable') : propVal(row, DB.REF_ECPAR)), kv('pin', 'Station', propVal(row, 'Station')),
        kv('date', 'Date Assigned', propVal(row, 'Date Assigned')), kv('date', 'Due Date', propVal(row, 'Due Date')))),
    distPlanCard(row),
    progress());
}

// ---------- Tasks ----------
/** planning checklist for the project's category (SAL100KW, SSE, TK1, TK2, NEM, TOS): ticks saved on the project, synced */
function checklistCard(row, info) {
  const cats = [].concat(info.category || []);
  const c = E.customerOf(row);
  const side = D.val(row, 'cklSide') || guessSide(c ? g(c, 'premise', '') : '', c ? g(c, 'tariff', '') : '');
  const lists = checklistsFor(cats, side); if (!lists.length) return null;
  const ticks = D.val(row, 'checklist') || {};
  const all = lists.flatMap(l => l.items), done = all.filter(i => ticks[i.id]).length;
  const toggle = (id, on) => { const cur = { ...(D.val(D.getRec(row.id), 'checklist') || {}) }; if (on) cur[id] = toISODate(new Date(NOW())); else delete cur[id]; D.update(row.id, { checklist: cur }); render(); };
  const item = (it, i) => {
    const on = !!ticks[it.id];
    return h('li', { class: 'ckl-i' + (on ? ' on' : '') + (it.tone ? ' tone-' + it.tone : '') },
      h('label', {}, h('input', { type: 'checkbox', class: 'hchk', checked: on ? true : null, 'aria-label': (it.title || it.text), onchange: e => toggle(it.id, e.target.checked) }),
        h('span', { class: 'ckl-n' }, String(i + 1)),
        h('span', { class: 'ckl-t' }, it.title ? h('b', {}, it.title) : null, it.text ? h('span', {}, it.text) : null,
          it.notes ? h('ul', { class: 'ckl-notes' }, it.notes.map(x => h('li', {}, x))) : null,
          on && typeof ticks[it.id] === 'string' ? h('small', { class: 'muted' }, 'Checked ' + dmy(ticks[it.id])) : null)));
  };
  return h('section', { class: 'hcard pcard ckl' },
    h('div', { class: 'phbar' }, h('h3', { class: 'ph' }, icon('listcheck', 17), 'Checklist', h('span', { class: 'hcount' + (done === all.length ? ' ok' : '') }, done + ' / ' + all.length)),
      done ? h('button', { class: 'c-act ebtn', 'aria-label': 'More for checklist', onclick: e => menu(e.currentTarget, [{ label: 'Untick all', icon: 'undo', run: async () => { if (await confirmBox('Untick every item in this checklist?', 'Untick all')) { D.update(row.id, { checklist: {} }); render(); } } }]) }, icon('more', 18)) : null),
    h('div', { class: 'ckl-bar', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': all.length, 'aria-valuenow': done }, h('i', { style: { width: (all.length ? done / all.length * 100 : 0) + '%' } })),
    lists.map(l => h('div', { class: 'ckl-sec' },
      h('div', { class: 'ckl-h' }, h('h4', {}, l.label),
        l.sides ? h('div', { class: 'seg', role: 'group', 'aria-label': 'Premise' }, Object.entries(l.sides).map(([k, s]) => h('button', { class: k === l.side ? 'on' : '', 'aria-pressed': k === l.side ? 'true' : 'false', onclick: () => { D.update(row.id, { cklSide: k }); render(); } }, s.label))) : null),
      h('ol', { class: 'ckl-list' }, l.items.map(item)))));
}
function tasksTab(row, info, n) {
  const list = E.tasksOf(row.id);
  const add = async () => { const name = (await promptBox('New task', '', 'Task name'))?.trim(); if (!name) return; E.addTask(row, name); render(); };
  return h('div', { class: 'tabstack' }, checklistCard(row, info), h('section', { class: 'hcard pcard' },
    h('div', { class: 'phbar' }, h('h3', { class: 'ph' }, icon('listcheck', 17), 'Tasks', h('span', { class: 'hcount' }, list.length)), h('button', { class: 'hnew sm', onclick: add }, icon('plus', 15), h('span', {}, 'Add Task'))),
    list.length ? h('div', { class: 'tlist' }, h('div', { class: 'trow thd' }, h('span'), h('span', {}, 'Task'), h('span', {}, 'Priority'), h('span', {}, 'Status'), h('span')), list.map(t => taskRow(t, row, n)))
      : h('p', { class: 'hempty' }, 'No tasks yet. Add the first one, for example "Check documents".')));
}
function taskRow(t, row, n) {
  const done = g(t, 'status') === 'Completed';
  const name = field(t, { key: 'name', label: 'Task name' });
  return h('div', { class: 'trow' + (done ? ' done' : '') },
    h('span', {}, h('input', { type: 'checkbox', class: 'hchk', checked: done ? true : null, 'aria-label': 'Mark ' + g(t, 'name', '') + ' completed', onchange: e => { E.completeTask(t, e.target.checked, n); render(); } })),
    h('div', { class: 'tname' }, name, g(t, 'remarks') ? h('small', { class: 'muted' }, g(t, 'remarks')) : null, done && g(t, 'done') ? h('small', { class: 'muted' }, 'Completed ' + dmy(g(t, 'done'))) : null),
    h('span', {}, field(t, { key: 'priority', label: 'Priority', type: 'select', options: E.PRIORITY })),
    h('span', {}, h('button', { class: 'val fv', 'aria-label': 'Status: ' + g(t, 'status', ''), onclick: e => pick(e.currentTarget, E.TASK_STATUS, g(t, 'status'), s => { if (s === 'Completed') E.completeTask(t, true, n); else D.update(t.id, { 'p:status': s, 'p:done': null }); render(); }, { colours: { key: 'taskstatus', label: 'Task status' } }) }, pillFor('taskstatus', g(t, 'status') || 'Not Started'))),
    h('button', { class: 'c-act ebtn', 'aria-label': 'More for ' + g(t, 'name', 'task'), onclick: e => menu(e.currentTarget, [
      { label: 'Edit task name', icon: 'pencil', run: () => name.click() },
      { label: g(t, 'remarks') ? 'Edit remarks' : 'Add remarks', icon: 'text', run: () => { const at = e.target.closest('li, .trow, .ctask') || e.target; editInline(at, 'Remarks', g(t, 'remarks', ''), v => { D.update(t.id, { 'p:remarks': v.trim() }); render(); }, { single: false, ph: 'Remarks' }); } },
      '-',
      { label: 'Delete task', icon: 'trash', danger: true, run: async () => { if (await confirmBox('Delete the task "' + g(t, 'name', '') + '"?', 'Delete task')) { D.trash(t.id); E.log(row, 'Task', 'Task deleted: ' + g(t, 'name', '')); render(); } } }]) }, icon('more', 18)));
}

// ---------- Site Survey ----------
/** Pin Location as the link itself (editable; 🌐 opens it) — kept on the customer, same as Overview; tracker column when there is no customer */
function pinField(row) {
  const c = E.customerOf(row);
  return c ? field(c, { key: 'map', label: 'Pin Location', type: 'url', onSet: v => E.setCustomer(c, 'map', v) }) : propVal(row, 'Pin Location');
}
function surveyTab(row, info, n) {
  const rep = E.reportOnly(info.category), st = E.surveyState(row, info), w = E.workOf(row) || { id: 'wk' + row.id, f: {} };
  const wf = (key, label, extra = {}) => field(E.workOf(row) || E.work(row), { key, label, ...extra });
  const tfs = E.structuredFindings(info.category);
  const toggle = (key, label) => h('button', { class: 'tgl', 'aria-pressed': (key === 'report' ? E.reportBy(row) : g(w, key)) ? 'true' : 'false', onclick: () => { if (key === 'report' && E.reportBy(row) === 'task') { toast(`Done by the task “${E.g(E.reportTask(row), 'name', '')}”. Untick that task to undo.`); return; } const wk = E.work(row); D.update(wk.id, { ['p:' + key]: !g(wk, key) }); if (!g(w, key)) E.log(row, key === 'docs' ? 'Document check' : 'Report', label + '.'); render(); } },
    icon(g(w, key) ? 'okcircle' : 'today', 18), g(w, key) ? 'Yes' : 'Not yet');
  // two cards: Site Survey (date, documents / report, address, pin…) and Technical findings
  return h('div', { class: 'tabstack' }, h('section', { class: 'hcard pcard' },
    h('div', { class: 'phbar' }, h('h3', { class: 'ph' }, icon('target', 17), 'Site Survey', st === 'done' ? badge('Completed') : st === 'pending' ? badge('Pending') : null),
      st !== 'done' ? h('button', { class: 'hnew sm ssdone', onclick: async () => { const r = await glassModal({ title: 'Site survey completed', dateLabel: 'Survey date', textLabel: 'Findings (optional)', ok: 'Mark completed' }); if (!r) return;
        E.completeSurvey(row, r.date, n); if (r.text) { const wk = E.work(row); D.update(wk.id, { 'p:findings': [g(wk, 'findings'), r.text].filter(Boolean).join('\n') }); } render(); } }, icon('check', 15), h('span', {}, 'Mark completed')) : null),
    h('div', { class: 'kvs two' },
      kv('date', 'Survey date', wf('survey', 'Survey date', { type: 'date' })),
      rep ? kv('page', 'Report prepared', toggle('report', 'Report prepared')) : kv('listcheck', 'Documents checked', toggle('docs', 'Documents checked')),

      kv('pin', 'Site address', h('span', {}, E.custAddress(row) || h('span', { class: 'muted' }, '—'))),
      kv('globe', 'Pin Location', pinField(row)),
      tfs ? null : [].concat(info.category || []).includes('NEM Solar')
        ? h('div', { class: 'kv kvwide' }, h('span', { class: 'kl' }, icon('text', 16), 'Remark'), h('div', { class: 'kvv' }, wf('remark', 'Remark'))) // NEM: Remark in place of Wayleave
        : kv('text', 'Wayleave (Private/Utilities)', propVal(row, DB.WAYLEAVE)),
      // SAL100KW / UOS / TOS and NTK: Technical findings 1–10, keyed in by hand (not linked to the Long Text's Scheme of supply)
    )),
    h('section', { class: 'hcard pcard' }, h('h3', { class: 'ph' }, icon('text', 17), 'Technical findings'), h('div', { class: 'kvs two' },
      ...(tfs ? [
        ...E.FINDINGS.map(([k, label, ph]) => kv('text', label, wf(k, label, { ph }))),
        kv('text', 'Wayleave (Private / Utility)', propVal(row, DB.WAYLEAVE)),
        h('div', { class: 'kv kvwide' }, h('span', { class: 'kl' }, icon('text', 16), 'Remark'), h('div', { class: 'kvv' }, wf('remark', 'Remark'))),
        // Scheme of Supply: the same text as the Long Text's Scheme of supply (linked both ways); only for categories with an ECPAR (not SSE)
        rep ? null : h('div', { class: 'kv kvwide' }, h('span', { class: 'kl' }, icon('text', 16), 'Scheme of Supply'), h('div', { class: 'kvv' }, wf('findings', 'Scheme of Supply')))]
      // other categories: one Technical findings box (it also fills the Long Text's Scheme of supply), then Remark
      // NEM: Technical findings = Date & Time, Substation, Feeder (earlier free text / remark still shown if they have any)
      : [
        kv('date', 'Date & Time', wf('tfWhen', 'Date & Time', { ph: 'e.g. 21/11/2026 11:30 AM' })),
        kv('text', 'Substation', wf('tfSub', 'Substation', { ph: 'e.g. DS1234 TAMAN KEMENA' })),
        kv('text', 'Feeder', wf('tfFeeder', 'Feeder', { ph: 'e.g. FEEDER 2' })),
        g(E.workOf(row) || {}, 'findings', '') ? h('div', { class: 'kv kvwide' }, h('span', { class: 'kl' }, icon('text', 16), 'Earlier notes'), h('div', { class: 'kvv' }, wf('findings', 'Earlier notes'))) : null,
        !([].concat(info.category || []).includes('NEM Solar')) && g(E.workOf(row) || {}, 'remark', '') ? h('div', { class: 'kv kvwide' }, h('span', { class: 'kl' }, icon('text', 16), 'Remark'), h('div', { class: 'kvv' }, wf('remark', 'Remark'))) : null]))));
}

// ---------- ECPAR ----------
function ecparTab(row, info, n) {
  const e = E.ecparOf(row);
  if (!e) return h('section', { class: 'hcard pcard' }, h('div', { class: 'phbar' }, h('h3', { class: 'ph' }, icon('ecpar', 17), 'ECPAR'), h('button', { class: 'hnew sm', onclick: () => { E.ecpar(row); E.log(row, 'ECPAR', 'ECPAR record added.', { ecpar: true }); render(); } }, icon('plus', 15), h('span', {}, 'Add ECPAR'))),
    h('p', { class: 'hempty' }, 'No ECPAR for this project yet. Each project has one ECPAR reference; its revisions are kept in its history.'));
  const s = g(e, 'status') || '', w = E.workOf(row);
  const ef = (key, label, extra = {}) => field(e, { key, label, ...extra });
  const hist = E.revisions(row);
  return h('section', { class: 'hcard pcard' },
    h('div', { class: 'phbar' }, h('h3', { class: 'ph' }, icon('ecpar', 17), 'ECPAR',
      // ECPAR status: Open / Closed. A Submission or Resubmission Date closes it; a rejection opens it (Open runs Reject, Closed runs Resubmit or marks it submitted)
      h('button', { class: 'val fv', 'aria-label': 'ECPAR status: ' + E.ecparShown(e), onclick: ev => pick(ev.currentTarget, ['Open', 'Closed'], E.ecparShown(e), v => { if (v === E.ecparShown(e)) return;
        if (v === 'Open') rejectBtn.click(); else if (E.ECPAR_ACTIVE.includes(s)) resubBtn.click(); else { E.setEcparStatus(row, 'Submitted'); render(); } }) }, badge(E.ecparShown(e), E.ecparShown(e) === 'Closed' ? 'green' : 'blue'), icon('chevd', 14))),
      h('div', { class: 'wfacts' }, ...ecparButtons())),
    h('div', { class: 'kvs two' },
      kv('text', 'Project Reference', ef('ref', 'Project Reference (ECPAR No)', { mono: true })), kv('date', 'Submission Date', ef('submitted', 'Submission date', { type: 'date' })),
      kv('number', 'Budget Amount', ef('budget', 'Budget amount (RM)', { type: 'money' })), kv('layers', 'Version', h('span', { class: 'val fv mono vro', 'aria-label': 'Version: ' + E.ecparVersion(e) }, h('span', {}, E.ecparVersion(e)))), // a read-only box like the others
      kv('date', 'Rejection Date', ef('rejected', 'Rejection date', { type: 'date' })), kv('date', 'Resubmission Date', ef('resubmitted', 'Resubmission date', { type: 'date' })),
      kv('pencil', 'Required Correction', ef('correction', 'Required correction')),
    ),
    h('p', { class: 'ccref hintnote' }, icon('info', 14), 'Budget Amount follows CDP to seek in the Long Text (once (b) Total cost of project is filled in there). Connection charges are estimated separately in the Connection Charge tab.'),
    historyBlock('Revision history', hist));
  var rejectBtn, resubBtn;
  // one button: Resubmit while it is rejected; Reject otherwise (ready for the next rejection)
  function ecparButtons() {
    rejectBtn = h('button', { class: 'rbtn', onclick: async () => { if (await rejectEcparFlow(row)) render(); } }, icon('close', 13), 'Reject');
    resubBtn = h('button', { class: 'sbtn', onclick: async () => { if (await resubmitEcparFlow(row)) render(); } }, icon('redo', 13), 'Resubmit');
    return [E.ECPAR_ACTIVE.includes(s) ? resubBtn : rejectBtn];
  }
}
/** edit a saved history / log entry: its date and its text (new lines allowed), or delete it. Saves on Done. */
function editEntry(x, { textKey = 'text', title = 'Edit entry', dateKey = null } = {}) {
  const rec = D.getRec(x.id); if (!rec || !D.live(x.id)) return toast('This entry can’t be changed.');
  const isCmt = rec.k === 'cmt';
  const tKey = isCmt ? 'created' : 't';
  const when = new Date(D.val(rec, tKey, Date.now()));
  const dIso = dateKey && D.val(rec, dateKey) ? toISODate(parseDate(D.val(rec, dateKey))) : toISODate(when);
  const dt = h('input', { type: 'date', class: 'field', value: dIso, 'aria-label': 'Date' });
  const ta = h('textarea', { class: 'field entry-ta', rows: 5, 'aria-label': 'Text', enterkeyhint: 'enter' }); ta.value = D.val(rec, textKey, '') || '';
  let deleted = false;
  const del = h('button', { class: 'btn block danger', onclick: async () => { if (await confirmBox('Delete this entry?', 'Delete')) { deleted = true; D.trash(rec.id); s.close(); render(); } } }, 'Delete entry');
  const s = sheet(title, h('div', { class: 'entry-ed' }, h('label', { class: 'small muted' }, 'Date'), dt, h('label', { class: 'small muted' }, 'Text'), ta, del), { float: true,
    onDone: () => {
      if (deleted || !D.live(rec.id)) return;
      const patch = {}, txt = ta.value.replace(/\s+$/, '');
      if (txt !== (D.val(rec, textKey, '') || '')) patch[textKey] = txt;
      if (dt.value && dt.value !== dIso) {
        const nd = parseDate(dt.value);
        if (nd) { if (dateKey) patch[dateKey] = dt.value; const keep = new Date(nd); keep.setHours(when.getHours(), when.getMinutes(), when.getSeconds(), 0); patch[tKey] = keep.getTime(); }
      }
      if (Object.keys(patch).length) { D.update(rec.id, patch); toast('Entry updated'); render(); }
    } });
  setTimeout(() => ta.focus({ preventScroll: true }), 300);
}
function historyBlock(title, hist) {
  return h('details', { class: 'rhist', open: hist.length ? true : null },
    h('summary', {}, icon('chevd', 14), title + ' (' + hist.filter(x => x.ev === 'rejected').length + ' rejected)'),
    hist.length ? h('div', { class: 'rtable' }, h('div', { class: 'rr rhd' }, h('span', {}, '#'), h('span', {}, 'Date'), h('span', {}, 'Event'), h('span', {}, 'Reason / Remarks')),
      hist.map((x, i) => h('div', { class: 'rr editable', role: 'button', tabindex: '0', 'aria-label': 'Edit history entry ' + (i + 1), onclick: () => editEntry(x, { textKey: x.ev === 'rejected' ? 'reason' : (x.reason ? 'reason' : 'text'), title: 'Edit history entry', dateKey: 'date' }), onkeydown: e => { if (e.key === 'Enter') e.currentTarget.click(); } }, h('span', {}, i + 1), h('span', {}, dmy(x.date) || formatDate(new Date(x.t), 'DD/MM/YYYY')), h('span', {}, badge(x.ev === 'rejected' ? 'Rejected' : x.ev === 'approved' ? 'Approved' : 'Resubmitted', undefined, false)), h('span', { class: 'rtext' }, x.reason || x.text || h('span', { class: 'muted' }, '—'), h('span', { class: 'ehint', 'aria-hidden': 'true' }, icon('pencil', 13))))))
      : h('p', { class: 'muted small pad' }, 'No rejection record yet.'));
}

// ---------- ECX ----------
function ecxTab(row, info, n) {
  const xs = E.ecxOf(row.id);
  const add = async () => { const no = await promptBox('New ECX application', '', 'ECX number (you can add it later)'); if (no == null) return; E.addEcx(row, no.trim()); render(); };
  return h('div', { class: 'xlist' },
    // one application: its title and status sit together like the ECPAR card; several: a list heading over one card each
    xs.length === 1 ? null : h('div', { class: 'phbar out' }, h('h3', { class: 'ph' }, icon('filex', 17), 'ECX Applications', h('span', { class: 'hcount' }, xs.length)), h('button', { class: 'hnew sm', onclick: add }, icon('plus', 15), h('span', {}, 'Add ECX Application'))),
    xs.length ? xs.map(x => ecxCard(row, x, xs.length === 1 ? add : null)) : h('section', { class: 'hcard pcard' }, h('p', { class: 'hempty' }, 'No ECX application yet. A project can have several; each keeps its own rejection history.')),
    // the project's ECX Link (moved here from Documents), at the bottom of the ECX tab
    h('section', { class: 'hcard pcard' }, h('div', { class: 'kvs' }, kv('link', 'ECX Link', propVal(row, 'ECX Link')))));
}
function ecxCard(row, x, single = null) {
  const s = g(x, 'status') || '', xf = (key, label, extra = {}) => field(x, { key, label, ...extra });
  const reject = async () => { if (await rejectEcxFlow(row, x)) render(); };
  const resub = async () => { if (await resubmitEcxFlow(row, x)) render(); };
  const act = E.ECX_ACTIVE.includes(s);
  return h('section', { class: 'hcard pcard xcard' },
    h('div', { class: 'phbar' }, h(single ? 'h3' : 'div', { class: 'ph' }, icon('filex', 17), single ? 'ECX Applications' : xf('number', 'ECX number', { mono: true, ph: 'ECX number' }),
      // ECX status: Open / Rejected / Closed (Submitted and Resubmitted are both "Open"); Rejected and Open-after-rejection go through the Reject / Resubmit steps, so the dates and KPIs stay right
      h('button', { class: 'val fv', 'aria-label': 'ECX status: ' + E.ecxShown(s), onclick: ev => pick(ev.currentTarget, ['Open', 'Rejected', 'Closed'], E.ecxShown(s), v => {
        const cur = E.ecxShown(s); if (v === cur) return;
        if (v === 'Rejected') reject(); // Reject asks for the date and reason; a closed ECX can be rejected too
        else if (v === 'Closed') { E.closeEcx(row, x); render(); }
        else if (cur === 'Rejected') resub();
        else { E.reopenEcx(row, x); render(); } }) }, badge(E.ecxShown(s), { Open: 'blue', Rejected: 'red', Closed: 'green' }[E.ecxShown(s)]), icon('chevd', 14))),
      h('div', { class: 'wfacts' },
        single ? h('button', { class: 'hnew sm', onclick: single }, icon('plus', 15), h('span', {}, 'Add ECX Application')) : null,
        act ? h('button', { class: 'sbtn', onclick: resub }, icon('redo', 13), 'Resubmit') : null,
        !act ? h('button', { class: 'rbtn', onclick: reject }, icon('close', 13), 'Reject') : null,
        h('button', { class: 'c-act ebtn', 'aria-label': 'More for this ECX application', onclick: e => menu(e.currentTarget, [{ label: 'Delete application', icon: 'trash', danger: true, run: async () => { if (await confirmBox('Delete this ECX application? Its log entries stay in the Activity Log.', 'Delete')) { D.trash(x.id); E.log(row, 'ECX', (g(x, 'number') || 'ECX application') + ' deleted.'); render(); } } }]) }, icon('more', 18)))),
    h('div', { class: 'kvs two' },
      single ? kv('filex', 'ECX Number', xf('number', 'ECX number', { mono: true })) : null,
      kv('date', 'Completed Date', xf('submitted', 'Completed date', { type: 'date' })),
      // no Reassigned Date: a reassignment gives the project a new Date Assigned / Due Date (a new KPI count)
      kv('date', 'Rejection Date', xf('rejected', 'Rejection date', { type: 'date' })),
      kv('date', 'Resubmission Date', xf('resubmitted', 'Resubmission date (= Date Assigned)', { type: 'date' })),
      kv('list', 'Reason Category', xf('rcat', 'Reason category', { type: 'select', options: E.ECX_REASONS })),
      kv('text', 'Rejection Reason', xf('reason', 'Rejection reason'))),
    historyBlock('Rejection history', E.revisions(row, x.id)));
}

// ---------- Documents ----------
function docsTab(row, info) {
  const docs = E.docsOf(row.id);
  const add = async () => { const url = (await promptBox('Paste the link', '', 'https://…'))?.trim(); if (!url) return; const name = (await promptBox('Name of the document', '', 'e.g. Site photos'))?.trim(); E.addDoc(row, name || url, url); render(); };
  const hostOf = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
  return h('section', { class: 'hcard pcard' },
    h('div', { class: 'phbar' }, h('h3', { class: 'ph' }, icon('clip', 17), 'Documents', h('span', { class: 'hcount' }, docs.length)), h('button', { class: 'hnew sm', onclick: add }, icon('plus', 15), h('span', {}, 'Add link'))),
    docs.length ? h('ul', { class: 'dlist' }, docs.map(d => h('li', {}, h('a', { href: browserUrl(g(d, 'url', '')), target: '_blank', rel: 'noopener' }, icon('link', 16), h('span', {}, g(d, 'name', 'Link')), h('small', { class: 'muted' }, hostOf(g(d, 'url', '')))),
      h('button', { class: 'c-act ebtn', 'aria-label': 'More for ' + g(d, 'name', 'link'), onclick: e => menu(e.currentTarget, [{ label: 'Rename', icon: 'pencil', run: () => { const at = e.target.closest('li') || e.target; editInline(at, 'Name', g(d, 'name', ''), v => { if (v.trim()) { D.update(d.id, { 'p:name': v.trim() }); render(); } }, { ph: 'Name of the document' }); } },
        { label: 'Remove', icon: 'trash', danger: true, run: async () => { if (await confirmBox('Remove this link?', 'Remove')) { D.trash(d.id); render(); } } }]) }, icon('more', 18)))))
      : h('p', { class: 'hempty' }, 'No documents yet. Add links to files in iCloud Drive, Google Drive or the company system.'),
    h('div', { class: 'kvs' }, kv('clip', 'Files', propEditor(row, { id: 'docs', name: 'Files', type: 'files' }, DB.kpiDb())),
      /* ECX Link lives at the bottom of the ECX tab (every category has one) */ null));
}

// ---------- Activity Log ----------
function logTab(row) {
  const ev = E.history(row); if (logOrder === 'new') ev.reverse();
  const xs = Object.fromEntries(E.ecxOf(row.id).map(x => [x.id, g(x, 'number') || 'ECX']));
  const add = e => menu(e.currentTarget, E.ACT_TYPES.map(t => ({ label: t, run: async () => { const v = (await promptBox(t, '', 'What happened?'))?.trim(); if (v) { E.log(row, t, v, t === 'ECPAR' ? { ecpar: true } : {}); render(); } } })));
  const tone = t => ({ ECPAR: 'purple', ECX: 'blue', 'Site survey': 'green', Task: 'gray', Comment: 'gray', Project: 'gray', 'Customer follow-up': 'orange', 'Document check': 'yellow', Report: 'yellow' }[t] || 'gray');
  return h('section', { class: 'hcard pcard' },
    h('div', { class: 'phbar' }, h('h3', { class: 'ph' }, icon('history', 17), 'Activity Log', h('span', { class: 'hcount' }, ev.length)),
      h('div', { class: 'wfacts' }, h('button', { class: 'sbtn', onclick: () => { logOrder = logOrder === 'new' ? 'old' : 'new'; render(); } }, icon('sort', 13), logOrder === 'new' ? 'Newest first' : 'Oldest first'),
        h('button', { class: 'hnew sm', onclick: add }, icon('plus', 15), h('span', {}, 'Add entry')))),
    h('ol', { class: 'alog' }, ev.map(x => h('li', String(x.id).startsWith('new') ? {} : { class: 'editable', role: 'button', tabindex: '0', 'aria-label': 'Edit log entry: ' + (x.text || '').slice(0, 40), onclick: () => editEntry(x, { title: 'Edit log entry', textKey: x.ev === 'rejected' && !x.text ? 'reason' : 'text' }), onkeydown: e => { if (e.key === 'Enter') e.currentTarget.click(); } }, h('time', {}, formatDate(new Date(x.t), 'DD/MM/YYYY'), h('small', {}, new Date(x.t).toTimeString().slice(0, 5))),
      h('div', {}, h('div', { class: 'atags' }, badge(x.type, tone(x.type), false), x.ecx && xs[x.ecx] ? h('span', { class: 'mono small muted' }, xs[x.ecx]) : null, x.ecpar ? h('span', { class: 'small muted' }, 'ECPAR') : null),
        h('p', {}, x.text))))));
}

/** Due Today (Focus): open tasks due today or earlier from every project, with the project and customer */
export function dueTaskList(list) {
  const n = NOW();
  return h('section', { class: 'duetasks' }, h('div', { class: 'barrow' }, h('h2', { class: 'bar orange' }, 'Tasks due')),
    list.map(x => { const late = x.days < 0;
      return h('div', { class: 'dtrow', role: 'button', tabindex: '0', onclick: () => go('#/project/' + x.row.id + '/tasks') },
        h('input', { type: 'checkbox', class: 'hchk', 'aria-label': 'Mark ' + x.name + ' completed', onclick: e => e.stopPropagation(), onchange: e => { E.completeTask(x.task, e.target.checked, n); toast('Task completed'); render(); } }),
        h('div', { class: 'dtm' }, h('b', {}, x.name), h('small', {}, [x.customer, x.info.category[0]].filter(Boolean).join(' · '))),
        g(x.task, 'priority') ? badge(g(x.task, 'priority')) : null,
        h('span', { class: 'dtd' + (late ? ' late' : '') }, x.days === 0 ? 'Today' : late ? Math.abs(x.days) + (x.days === -1 ? ' day late' : ' days late') : dmy(g(x.task, 'due')))); }));
}
