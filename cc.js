// Folio v2 — Connection Charge Calculator (Project Details → Connection Charge).
// Guideline-driven estimate of the customer's connection charges, saved as versions against the project.
// No bill tracking: no bill number, status, issuance, payment or invoice — the supervisor issues the bill.
import * as D from './data.js';
import * as DB from './db.js';
import * as E from './entities.js';
import { h, icon, menu, sheet, toast, confirmBox, promptBox, textbox } from './ui.js';
import { popEdit, editInline } from './popedit.js';
import { formatDate } from './dates.js';
import { render, now as NOW, download, L as LBL } from './app.js';
import { guessSide } from './checklists.js';
import { longText, needUtilWayleave, sourceOfFund, routeToCosting, layoutFor, NTK_TYPES, ntkTypeFor, extras as extrasOf, LAYOUTS, RM as RMS, applicantsOf, workCode, firstName, autoShortTitle, autoProjectTitle } from './longtext.js';
import { badge, optPill } from './project.js';
import { GUIDELINE, RATE, PREMISES, PREMISE, COMPONENTS, TABLE51_NOTES } from './ccrates.js';
const CAPC = new Set(['scc', 'lcc']); // the two capacity charges (Charge Item: Capacity Charge)
import { CATS, SCOPES, METHODS, ELIGIBLE_PROJECT_CATS, methodology, calculate, contributionEligible, itemsFor, upgradeMin, serviceCableSplit, perCircuit, snapshot, rm } from './ccengine.js';

export const ccEligible = cats => cats.some(c => ELIGIBLE_PROJECT_CATS.includes(c));
const COMP_ORDER = ['perhouse', 'lt', 'ltstreet', 'ht', 'htexcess', 'substation', 'scc', 'lcc', 'meter', 'admin', 'testing', 'controlled', 'engfee'];
// Charge Breakdown groups, with a line between them: LT / HT / Substation costs · Substation & Line Capacity Charge · Meter Fee (alone) · the rest
const COMP_GROUP = k => ['perhouse', 'lt', 'ltstreet', 'ht', 'htexcess', 'substation'].includes(k) ? 0 : ['scc', 'lcc'].includes(k) ? 1 : k === 'meter' ? 2 : 3;
const withGroupLines = (items, key, sep) => { const out = []; items.forEach((x, i) => { if (i && COMP_GROUP(key(x)) !== COMP_GROUP(key(items[i - 1]))) out.push(sep()); out.push(x); }); return out; };
const g = E.g;
const uid = () => 'l' + Math.random().toString(36).slice(2, 9);

// ---------- saved calculations (Project → Connection Charge Calculations → line items) ----------
export const calcsOf = rowId => D.all('ccalc', c => D.val(c, 'project') === rowId).sort((a, b) => D.val(b, 'version', 0) - D.val(a, 'version', 0));
const nextVersion = rowId => Math.max(0, ...D.all('ccalc', c => D.val(c, 'project') === rowId).map(c => D.val(c, 'version', 0))) + 1;

// ---------- the calculation being edited (per project, kept until you leave the app) ----------
const WORK = new Map();
const blank = () => ({ inputs: { basis: 'practice', cat: '', method: 'normal', scope: '', phase: 3, premise: '', applied: '', units: 1, contribution: false }, lines: [], notRequired: {}, loadedId: null, dirty: false });
// Load basis: Your rule (1-phase min 5 kVA, 3-phase min 10 kVA) unless Guideline 5.2 was picked for this calculation;
// calculations saved before Your rule existed carried the old default, so they open on Your rule too
function fromSaved(c) { const s = D.val(c, 'snap'); return { inputs: { ...s.inputs, basis: s.inputs && s.inputs.basisChosen ? s.inputs.basis : 'practice' }, lines: s.lines.filter(l => !l.auto).map(l => ({ id: l.id || uid(), comp: l.comp, code: l.code, qty: l.qty, override: l.override || null, note: l.note || '' })), notRequired: { ...(s.notRequired || {}) }, loadedId: c.id, dirty: false }; }
export function work(row) {
  let w = WORK.get(row.id);
  if (!w) { const last = calcsOf(row.id)[0]; w = last ? fromSaved(last) : fromCustomer(row); WORK.set(row.id, w);
    // the Applied Load on the Overview is the latest one (it follows every change in either place)
    const c = E.customerOf(row), L = c && g(c, 'load');
    if (last && L != null && L !== '' && String(w.inputs.applied) !== String(L)) { w.inputs.applied = L; if (w.inputs.upgrade) w.inputs.existing = L; touch(w); }
    const U = c && g(c, 'units'); if (last && U != null && U !== '' && String(w.inputs.units) !== String(U)) { w.inputs.units = U; w.inputs.unitsAuto = false; syncMeters(w, U); touch(w); } }
  // additional items (not in the Guidelines) belong to the calculation; older ones were kept with the Long Text
  if (!w.inputs.extras) w.inputs.extras = (w.inputs.lt && w.inputs.lt.extras) || [];
  return w;
}
/** Applied Load (kVA), shared by the Overview (Metering Scheme) and the Connection Charge calculator */
export function appliedOf(row) { const c = E.customerOf(row), v = c && g(c, 'load'); return v != null && v !== '' ? v : (calcsOf(row.id)[0] || WORK.get(row.id)) ? work(row).inputs.applied : ''; }
export function setApplied(row, v) {
  const c = E.customerOf(row); if (c) D.update(c.id, { 'p:load': v === '' || v == null ? null : v });
  const w = WORK.get(row.id) || ((calcsOf(row.id)[0]) ? work(row) : null);
  if (w) { w.inputs.applied = v; if (w.inputs.upgrade) w.inputs.existing = v; touch(w); }
}
/** Number of units, shared by the Overview (Load Summary) and the Connection Charge calculator */
export function unitsOf(row) { const c = E.customerOf(row), v = c && g(c, 'units'); return v != null && v !== '' ? v : (calcsOf(row.id)[0] || WORK.get(row.id)) ? work(row).inputs.units : ''; }
export function setUnits(row, v) {
  const c = E.customerOf(row); if (c) D.update(c.id, { 'p:units': v === '' || v == null ? null : v });
  const w = WORK.get(row.id) || ((calcsOf(row.id)[0]) ? work(row) : null);
  if (w) { w.inputs.units = v === '' ? 1 : v; w.inputs.unitsAuto = false; syncMeters(w, w.inputs.units); touch(w); }
}
/** the additional items, worked out (rate × mark-up × qty), and their sum: added to the Total Connection Charge */
const extrasRes = w => extrasOf({ extras: w.inputs.extras || [] });
const extrasSum = w => Math.round(extrasRes(w).reduce((a, x) => a + x.amount, 0) * 100) / 100;
/** a new calculation starts with the customer's Meter Type and Premise Type (you can still change them) */
function fromCustomer(row) {
  const w = blank(), c = E.customerOf(row); if (!c) return w;
  const meter = g(c, 'meter'), prem = PREMISES.find(p => p.label === g(c, 'premise'));
  if (meter) w.inputs.phase = meter === '1-Phase' ? 1 : 3; // LVCT is three-phase; a mix with 3-Phase or LVCT counts as three-phase
  if (prem) w.inputs.premise = prem.key;
  if (g(c, 'load') != null && g(c, 'load') !== '') w.inputs.applied = g(c, 'load'); // Applied Load keyed in on the Overview
  if (g(c, 'units') != null && g(c, 'units') !== '') { w.inputs.units = g(c, 'units'); w.inputs.unitsAuto = false; } // No of Unit keyed in on the Overview
  return w;
}
const touch = w => { w.dirty = true; };

// =====================================================================================
// The tab
// =====================================================================================
export function ccTab(row, info) {
  const w = work(row); autoUnits(w, info);
  w.inputs.tos = (info.category || []).includes('Temporary Supply'); // capacity charges waived for Temporary Supply
  const res = calculate(w);
  // Add Connection Charge: the calculator opens when you ask for it; a project that already has a charge opens with it shown
  const has = calcsOf(row.id).length > 0 || res.lines.length > 0 || (w.inputs.extras || []).length > 0;
  const pref = D.val(D.live(row.id) || row, 'ccOpen'), open = pref == null ? has : !!pref;
  const swap = (el, v) => { D.update(row.id, { ccOpen: v }); const n = ccTab(D.live(row.id) || row, info); el.replaceWith(n); };
  if (!open) {
    const box = h('div', { class: 'ccadd' },
      h('button', { type: 'button', class: 'ccbtn primary ccaddbtn', onclick: () => swap(box, true) }, icon('plus', 16), has ? 'Show Connection Charge' : 'Add Connection Charge'),
      has ? h('p', { class: 'muted' }, 'Total: ' + rm(res.total + extrasSum(w))) : h('p', { class: 'muted' }, 'No connection charge on this project yet.'));
    box.dataset.row = row.id; return box;
  }
  const hide = h('div', { class: 'cchide' }, h('button', { type: 'button', class: 'ccbtn', onclick: () => swap(outer, false) }, icon('chevup', 15), 'Hide Connection Charge'));
  const rt = right(row, info, w, res); for (const el of rt.children) el.dataset.ccr = el.classList.contains('ccextras') ? 'extras' : el.classList.contains('ccpanel') ? 'panel' : el.classList.contains('cctotal') ? 'total' : el.classList.contains('ccsave') ? 'save' : 'extras';
  const wrap = h('div', { class: 'ccgrid' }, left(row, info, w, res), rt);
  wrap.dataset.row = row.id;
  const outer = h('div', { class: 'ccopen' }, hide, wrap);
  return outer;
}
/** while typing a quantity: update that row's amount, the formulas and the total, but not the box you are typing in */
function refreshTotals(row, box, id) {
  const host = document.querySelector('.ccgrid'); if (!host) return;
  const w = work(row), res = calculate(w), l = res.lines.find(x => x.id === id);
  const r = box.closest('.ccr'); if (r && l) r.querySelector('.amt').textContent = money(l.amount);
  host.querySelector('.cctotal')?.replaceWith(totalBox(res, w));
}
/** redraw only the results column (used while typing, so the field you are in keeps its cursor) */
function refreshResults(row, info) {
  const host = document.querySelector('.ccgrid'); if (!host || host.dataset.row !== row.id) return;
  const w = work(row), res = calculate(w);
  // each card of the results is swapped where it is now: a card you moved into this column (e.g. 2. Load / Capacity) stays, and a results card you moved elsewhere is updated there
  const nr = right(row, info, w, res), oldR = host.querySelector('.ccright');
  if (!oldR) { host.append(nr); return; }
  const idOf = el => el.classList.contains('ccextras') ? 'extras' : el.classList.contains('ccpanel') ? 'panel' : el.classList.contains('cctotal') ? 'total' : el.classList.contains('ccsave') ? 'save' : 'extras';
  const fresh = [...nr.children], seen = new Set();
  for (const el of fresh) {
    const id = idOf(el), cur = [...host.querySelectorAll('[data-ccr]')].find(x => x.dataset.ccr === id && !seen.has(x));
    el.dataset.ccr = id;
    if (cur) { seen.add(cur); cur.replaceWith(el); } else { // not on screen yet: after the card that comes before it in the results, else at the end
      const prev = fresh.slice(0, fresh.indexOf(el)).reverse().find(x => x.isConnected && x !== el); if (prev) prev.after(el); else oldR.append(el); }
    seen.add(el);
  }
  for (const x of host.querySelectorAll('[data-ccr]')) if (!seen.has(x)) x.remove(); // results cards no longer shown (e.g. no charges yet)
  host.querySelector('.ccdyn')?.replaceWith(loadResult(w, res)); // only the result part: the field you are typing in stays
}

// ---------- left: configuration ----------
const segs = (opts, cur, set, label) => h('div', { class: 'ccseg', role: 'radiogroup', 'aria-label': label }, opts.map(([v, l]) => h('button', { class: cur === v ? 'on' : '', role: 'radio', 'aria-checked': cur === v ? 'true' : 'false', onclick: () => set(v) }, l)));
const pickBtn = (label, cur, opts, set, ph = 'Choose…') => {
  const b = h('button', { class: 'ccsel' + (cur ? '' : ' empty'), 'aria-label': label + ': ' + ((opts.find(o => o[0] === cur) || [])[1] || 'not chosen'), onclick: () => menu(b, opts.map(([v, l]) => ({ label: l, checked: v === cur, run: () => set(v) })), { width: Math.min(560, innerWidth - 16), long: true }) },
    h('span', {}, (opts.find(o => o[0] === cur) || [])[1] || ph), icon('chevd', 15));
  return b;
};
// Supply upgrading: Applied Load ⇄ Existing capacity (one value) — the other box follows while you type
const mirrorBox = (label, v) => { const b = document.querySelector(`.ccnum[aria-label="${label}"]`); if (b && b !== document.activeElement) b.textContent = v ?? ''; };
const numBox = (val, label, onval, unit) => {
  const t = textbox({ value: val ?? '', cls: 'ccnum', label, attrs: { inputmode: 'decimal' }, oninput: () => onval(t.value.replace(/[^0-9.]/g, '')), onkeydown: e => { if (e.key === 'Enter') t.blur(); } });
  return h('label', { class: 'ccinp' }, t, unit ? h('span', { class: 'ccu' }, unit) : null);
};
/** several applicants on the customer list: the number of units starts at that count (once, it can still be changed) */
function autoUnits(w, info) {
  const I = w.inputs, n = applicantsOf(info.title).length;
  if (n >= 2 && !I.unitsAuto && (+I.units || 1) === 1 && I.premise !== 'publight') { I.units = n; I.unitsAuto = true; }
}
/** one ECX application, several applicants (e.g. a longhouse): an applied load for each one; + adds an applicant (units follow) */
function applicantLoads(I, p, w, row, info) {
  const units = Math.max(1, Math.floor(+I.units || 1));
  if (I.premise === 'publight') { I.perApplicant = false; return []; }
  const ap = applicantsOf(info.title);
  if (!Array.isArray(I.loads)) I.loads = [];
  const add = h('button', { class: 'btn ccapl-add', type: 'button', 'aria-label': 'Add applicant load', onclick: () => { I.units = units + 1; I.perApplicant = true; touch(w); render(); } }, icon('plus', 15), units < 2 ? 'Different load per applicant' : 'Add applicant');
  if (units < 2) { I.perApplicant = false; return [h('div', { class: 'ccapl-solo' }, add)]; }
  I.perApplicant = true;
  const name = i => ap[i] ? ap[i].name : 'Applicant ' + (i + 1);
  return [h('div', { class: 'ccapl' }, h('p', { class: 'ccapl-h' }, h('b', {}, `Applied load of each applicant (${units})`)),
    ...Array.from({ length: units }, (_, i) =>
      h('div', { class: 'ccapl-r' }, h('span', { class: 'ccapl-n' }, (i + 1) + ')'), h('span', { class: 'ccapl-name' }, name(i)),
        numBox(I.loads[i] ?? '', `Applied Load, applicant ${i + 1}`, v => { I.loads[i] = v; touch(w); refreshResults(row, info); }, 'kVA'),
        h('button', { class: 'iconbtn sm', type: 'button', 'aria-label': `Remove applicant load ${i + 1}`, onclick: () => { I.loads.splice(i, 1); I.units = units - 1; touch(w); render(); } }, icon('close', 15)))),
    add)];
}
const tog = (on, set, label) => h('button', { class: 'cctog' + (on ? ' on' : ''), role: 'switch', 'aria-checked': on ? 'true' : 'false', 'aria-label': label, onclick: () => set(!on) }, h('i'));
const frow = (label, control, hint) => h('div', { class: 'ccrow' }, h('span', { class: 'ccl' }, label), h('div', { class: 'ccc' }, control));

function left(row, info, w, res) {
  const I = w.inputs, m = res.method;
  const set = (k, v) => { I[k] = v; touch(w); render(); };
  const has = k => m.comps.some(c => c.key === k);
  const eligibleCats = info.category.filter(c => ELIGIBLE_PROJECT_CATS.includes(c));
  const showDedicated = +I.cat === 1 && I.scope === 'ltnew' && I.method === 'normal';
  const showZone = (I.scope === 'ltnew' || I.scope === 'ht') && +I.cat !== 4 && !(+I.cat === 2 && I.method === 'normal' && false);
  const houseTypes = Object.values(RATE).filter(r => r.comp === 'perhouse' && (!r.phase || r.phase === I.phase)).map(r => [r.code, r.desc]);
  const config = h('section', { class: 'ccsec' },
    h('h3', { class: 'ccsh' }, h('span', { class: 'ccn' }, '1'), 'Charging Configuration'),
    frow('Project Category', h('div', { class: 'ccro' }, eligibleCats.map(c => optPill('Project Category', c)))),
    frow('Connection Charging Category', pickBtn('Connection Charging Category', I.cat ? String(I.cat) : '', Object.entries(CATS), v => set('cat', +v), 'Choose the category of this application')),
    frow('Charging Method', segs([['normal', 'Normal'], ['turnkey', 'Turnkey']], I.method, v => set('method', v), 'Charging Method')),
    frow('Scope of Work', pickBtn('Scope of Work', I.scope, Object.entries(SCOPES), v => set('scope', v))),
    frow('Supply Phase', segs([[1, 'Single Phase'], [3, 'Three Phase']], I.phase, v => set('phase', v), 'Supply Phase')),
    frow('Premise Type', pickBtn('Premise Type', I.premise, PREMISES.map(p => [p.key, p.label + (p.mal ? ` — ${p.mal}kVA` : '')]), v => set('premise', v))),
    frow(I.premise === 'publight' ? 'Number of LED 70W units' : +I.cat === 2 ? 'Number of houses / units' : 'Number of premises / units', numBox(I.units, 'Number of units', v => { I.units = v; { const c = E.customerOf(row); if (c) D.update(c.id, { 'p:units': v === '' ? null : v }); } syncMeters(w, v); touch(w); refreshResults(row, info); })),
    has('perhouse') ? frow('House type', pickBtn('House type (Per House Fee)', I.houseType || '', houseTypes, v => set('houseType', v)), 'Table 4.2') : null,
    showDedicated ? frow('Dedicated new substation', tog(!!I.dedicated, v => set('dedicated', v), 'Dedicated new substation'), 'Footnote [1] · Section 3.1.3') : null,
    showZone ? frow('New HT line from Zone Substation', tog(!!I.fromZone, v => set('fromZone', v), 'New HT line from Zone Substation'), 'Footnote [2]') : null,
    (+I.cat === 2 && I.scope === 'ltnew' && I.method === 'normal') ? frow('Extension of existing HV line', numBox(I.htLen, 'HT extension distance', v => { I.htLen = v; touch(w); }, 'm'), 'within / beyond 1000m') : null,
    I.method === 'turnkey' ? frow('Turnkey after Normal charges released', tog(!!I.engAfterRelease, v => set('engAfterRelease', v), 'Engineering Fee'), 'Engineering Fee RM3,000 · Section 3.1.14') : null);
  // commit numeric fields that change which fields show (HT distance) when you leave them
  config.addEventListener('focusout', () => setTimeout(() => { if (!document.activeElement?.closest?.('.ccgrid')) render(); }, 150));
  return h('div', { class: 'ccleft' },
    h('div', { class: 'cchwrap' }, h('header', { class: 'cchead' }, h('span', { class: 'ccic' }, icon('table', 22)), h('div', {}, h('h2', {}, 'Connection Charge Calculator'), h('p', {}, `Based on ${GUIDELINE.name} (${GUIDELINE.rev})`))),
    h('p', { class: 'ccref' }, icon('info', 14), 'Rates are reference values from this guideline version, exclusive of Service Tax and subject to review. Not verified as currently effective.')),
    config, loadSection(row, info, w, res));
}
function loadSection(row, info, w, res) {
  const I = w.inputs, L = res.load, m = res.method;
  const needs = m.comps.some(c => c.key === 'scc' || c.key === 'lcc');
  const p = PREMISE[I.premise];
  const elig = contributionEligible(I);
  return h('section', { class: 'ccsec ccload' },
    h('h3', { class: 'ccsh' }, h('span', { class: 'ccn' }, icon('play', 13)), '2. Load / Capacity'),
    I.premise === 'publight' ? null : frow('Applied Load', numBox(I.applied, 'Applied Load', v => { I.applied = v; if (I.upgrade) { I.existing = v; mirrorBox('Existing capacity', v); } { const c = E.customerOf(row); if (c) D.update(c.id, { 'p:load': v === '' ? null : v }); } touch(w); refreshResults(row, info); }, 'kVA'), p && p.listed ? 'Per unit. Charged at the Table 5.1 minimum, or the applied load if higher' : 'Maximum demand declared by the customer (per unit)'),
    frow('Load basis', segs([['practice', 'Your rule'], ['guideline', 'Guideline 5.2']], I.basis === 'guideline' ? 'guideline' : 'practice', v => { I.basis = v; I.basisChosen = true; touch(w); render(); }, 'Load basis'),
      I.basis === 'guideline' ? 'Table 5.1 / Section 5.2 as written' : '1-phase min 5 kVA · 3-phase min 10 kVA'),
    ...applicantLoads(I, p, w, row, info),
    frow('Supply upgrading (existing customer)', tog(!!I.upgrade, v => { I.upgrade = v; if (v) I.existing = I.applied ?? ''; touch(w); render(); }, 'Supply upgrading')), // on: Existing capacity starts as the Applied Load
    I.upgrade && upgradeMin(I, p) == null ? frow('Existing capacity', numBox(I.existing, 'Existing capacity', v => { I.existing = v; I.applied = v; mirrorBox('Applied Load', v); { const c = E.customerOf(row); if (c) D.update(c.id, { 'p:load': v === '' ? null : v }); } touch(w); refreshResults(row, info); }, 'kVA'), 'No Table 5.1 minimum for this premise: charged on the difference') : null,
    // special case (e.g. an upgrading customer): capacity charge RM 0.00 — not a waiver; only Temporary Supply is waived
    !I.tos && (needs || I.waiveCap) ? frow('Capacity charge RM 0.00', tog(!!I.waiveCap, v => { I.waiveCap = v; touch(w); render(); }, 'Capacity charge RM 0.00')) : null,
    !I.tos && I.waiveCap ? frow('Reason', h('input', { class: 'field', value: I.waiveReason || '', placeholder: 'Optional', 'aria-label': 'RM 0.00 reason', oninput: e => { I.waiveReason = e.target.value; touch(w); refreshResults(row, info); } }), 'Shown in the calculator notes and the PDF') : null,
    loadResult(w, res),
    elig && needs ? frow('Apply SESCO Contribution', tog(!!I.contribution, v => { I.contribution = v; touch(w); render(); }, 'SESCO Contribution'), 'Section 3.1.17(a): capacity charges borne by SESCO') : null);
}

function loadResult(w, res) {
  const waived = !!(w.inputs && w.inputs.tos) && +w.inputs.cat !== 4; // Temporary Supply: capacity charges waived, the box says so
  const L = res.load, needs = res.method.comps.some(c => c.key === 'scc' || c.key === 'lcc');
  return h('div', { class: 'ccdyn' },
    frow('Chargeable Load (for Capacity Charge)', h('div', { class: 'ccout' + (waived ? ' ccwaived' : L && L.total != null && !L.errors.length ? '' : ' muted') }, waived ? 'Waived' : L && L.total != null && !L.errors.length ? (w.inputs && w.inputs.upgrade ? Number(L.total).toFixed(1) : Number(L.total).toFixed(2)) + ' kVA' : '—'), needs ? null : 'Capacity charges are not part of this methodology'),
    L && L.basis && !L.errors.length ? h('p', { class: 'ccinfo' }, icon('info', 14), h('span', {}, L.basis + ' — ' + L.ref)) : null,
    ...(L ? L.errors.map(e => h('p', { class: 'ccwarn' }, icon('info', 14), e)) : []), ...(L ? L.warnings.map(e => h('p', { class: 'ccinfo amber' }, icon('info', 14), e)) : []));
}
// ---------- right: breakdown, formulas, total, actions ----------
function right(row, info, w, res) {
  const m = res.method;
  const head = h('header', { class: 'ccbh' }, h('span', { class: 'ccic sm' }, icon('layers', 18)), h('h2', {}, '3. Charge Breakdown'),
    h('div', { class: 'ccacts' }, // no '+ Add Item' here: every cost has its own + in the rows below (kept after its first item)
      h('button', { class: 'sbtn', onclick: () => resetUnsaved(row, info) }, icon('undo', 14), 'Reset')));
  if (m.missing) return h('div', { class: 'ccright' }, h('section', { class: 'hcard pcard ccpanel' }, head, h('p', { class: 'hempty' }, 'No charges yet.')), actions(row, info, w, res));
  if (res.na) return h('div', { class: 'ccright' }, h('section', { class: 'hcard pcard ccpanel' }, head, h('p', { class: 'ccna' }, icon('xcircle', 16), res.na)), actions(row, info, w, res));
  const lines = [...res.lines].sort((a, b) => COMP_ORDER.indexOf(a.comp) - COMP_ORDER.indexOf(b.comp));
  const sel = w.sel || (w.sel = new Set());
  const qtyCell = l => {
    if (l.auto && CAPC.has(l.comp)) { // a capacity charge's kVA can be typed over the calculated chargeable load; blank puts it back
      const t = textbox({ value: String(l.qty), cls: 'ccnum q', label: 'kVA for ' + COMPONENTS[l.comp], attrs: { inputmode: 'decimal' }, oninput: () => { const v = t.value.replace(/[^0-9.]/g, ''); w.inputs.capKva = { ...(w.inputs.capKva || {}), [l.comp]: v }; touch(w); clearTimeout(t._t); t._t = setTimeout(() => refreshTotals(row, t, l.id), 300); }, onkeydown: e => { if (e.key === 'Enter') t.blur(); } });
      return t;
    }
    if (l.auto) return h('span', { class: 'ccq' }, fmtQ(l.qty));
    const src = w.lines.find(x => x.id === l.id);
    const t = textbox({ value: String(src.qty), cls: 'ccnum q', label: 'Quantity for ' + l.desc, attrs: { inputmode: 'decimal' }, oninput: () => { src.qty = t.value.replace(/[^0-9.]/g, '');
      // Meter Fee: one meter per premise, so its quantity is the Number of premises / units (and the Overview's No of Unit)
      if (src.comp === 'meter' && +src.qty >= 1) { const u = String(Math.floor(+src.qty)); w.inputs.units = u; w.inputs.unitsAuto = false; const c = E.customerOf(row); if (c) D.update(c.id, { 'p:units': u }); syncMeters(w, u, src); t._meter = true; }
      touch(w); clearTimeout(t._t); t._t = setTimeout(() => refreshTotals(row, t, l.id), 300); }, onkeydown: e => { if (e.key === 'Enter') t.blur(); } });
    t.addEventListener('blur', () => { if (t._meter) { t._meter = false; setTimeout(render, 0); } });
    return t;
  };
  const table = h('div', { class: 'cctable', role: 'table', 'aria-label': 'Charge breakdown' },
    h('div', { class: 'ccr cchd', role: 'row' }, h('span', {}, h('input', { type: 'checkbox', class: 'hchk', 'aria-label': 'Select all items', checked: lines.length && lines.filter(l => !l.auto).every(l => sel.has(l.id)) ? true : null, onchange: e => { lines.filter(l => !l.auto).forEach(l => e.target.checked ? sel.add(l.id) : sel.delete(l.id)); render(); } })),
      h('span', {}, 'Charge Item'), h('span', {}, 'Specification / Description'), h('span', { class: 'r' }, 'Qty'), h('span', {}, 'Unit'), h('span', { class: 'r' }, 'Rate (RM)'), h('span', { class: 'r' }, 'Amount (RM)'), h('span')),
    ...withGroupLines(lines, l => CAPC.has(l.comp) ? 'cap' : l.comp, () => h('div', { class: 'ccgsep', role: 'separator', 'aria-hidden': 'true' })).map(l => l.nodeType ? l : h('div', { class: 'ccr' + (l.override ? ' ovr' : ''), role: 'row' },
      h('span', {}, l.auto ? h('span', { class: 'ccauto', title: 'Added by the methodology' }, icon('check', 13)) : h('input', { type: 'checkbox', class: 'hchk', 'aria-label': 'Select ' + l.desc, checked: sel.has(l.id) ? true : null, onchange: e => { e.target.checked ? sel.add(l.id) : sel.delete(l.id); render(); } })),
      h('b', { class: 'cci' }, CAPC.has(l.comp) ? 'Capacity Charge' : COMPONENTS[l.comp] || l.comp), // Substation / Line Capacity Charge: the item is Capacity Charge, the kind goes in Specification
      h('span', { class: 'ccd' }, CAPC.has(l.comp) ? COMPONENTS[l.comp] : l.spec || l.desc, l.override ? h('small', {}, 'Rate overridden: ' + l.override.reason) : null),
      // quantity, unit and rate: separate columns on a wide screen, one line under the item on a narrow one
      h('span', { class: 'ccqur' }, h('span', { class: 'r' }, qtyCell(l)), h('span', { class: 'ccunit' }, String(l.unit || '').replace(/^RM\s*\//i, '')), // the quantity is in kVA (the RM/kVA is the rate)
        h('span', { class: 'r num ccrate' + (l.override ? ' ovr' : '') }, money(l.rate))), h('span', { class: 'r num amt' }, money(l.amount)),
      l.auto ? h('span') : h('button', { class: 'c-act ebtn ccline', 'aria-label': 'Options for ' + l.desc, onclick: e => lineMenu(e.currentTarget, row, info, w, l) }, icon('more', 16)))),
    lines.length ? null : h('p', { class: 'hempty' }, 'No charge items yet. Use + on a cost below.'));
  // one row per cost, kept after its first item so its + adds the next one (red until it has an item or is marked not required)
  const pending = m.comps.filter(c => c.mode === 'items').sort((a, b) => COMP_GROUP(a.key) - COMP_GROUP(b.key)); // same order as before inside each group
  const comps = pending.length ? h('div', { class: 'ccpend' }, withGroupLines(pending, c => c.key, () => ({ sep: true })).map(c => { if (c.sep) return h('div', { class: 'ccgsep', role: 'separator', 'aria-hidden': 'true' });
    const n = res.lines.filter(l => l.comp === c.key).length;
    if (n) return h('div', { class: 'ccpi done' }, h('b', {}, c.label + (c.factor ? ' (50%)' : '')), h('span', {}, n + (n > 1 ? ' items' : ' item')),
      h('button', { class: 'link sm', onclick: () => addItemSheet(row, info, w, res, c.key) }, 'Add'));
    const nr = w.notRequired[c.key];
    return h('div', { class: 'ccpi' + (nr ? ' nr' : c.required ? ' need' : '') }, h('b', {}, c.label + (c.factor ? ' (50%)' : '')),
      h('span', {}, nr ? 'Not required — ' + nr : c.required ? (c.excess ? `${c.excess}m in excess of 1000m` : '') : 'Where applicable'), // no 'Required by the methodology' wording (the empty space keeps the buttons on the right)
      nr ? h('button', { class: 'link sm', onclick: () => { delete w.notRequired[c.key]; touch(w); render(); } }, 'Undo')
        : [h('button', { class: 'link sm', onclick: () => addItemSheet(row, info, w, res, c.key) }, 'Add'), c.required ? h('button', { class: 'link sm ccnr', onclick: e => { e.stopPropagation(); editInline(e.currentTarget, 'Why is ' + c.label + ' not required?', '', v => { const r = v.trim(); if (r) { w.notRequired[c.key] = r; touch(w); render(); } }, { ph: 'Why is ' + c.label + ' not required?' }); } }, 'Not required…') : null]);
  })) : null;
  const bulk = sel.size ? h('div', { class: 'hbulk' }, h('b', {}, sel.size + ' selected'), h('button', { class: 'btn', onclick: () => { w.lines = w.lines.filter(l => !sel.has(l.id)); sel.clear(); touch(w); render(); } }, icon('trash', 14), 'Remove'), h('button', { class: 'btn', onclick: () => { sel.clear(); render(); } }, 'Clear')) : null;
  const excluded = res.excluded.length ? h('div', { class: 'ccwarn' }, icon('info', 14), h('span', {}, `${res.excluded.length} item${res.excluded.length > 1 ? 's are' : ' is'} not counted: ` + res.excluded.map(x => `${x.desc} (${x.why})`).join('; '), ' ', h('button', { class: 'link sm', onclick: () => { const ids = new Set(res.excluded.map(x => x.id)); w.lines = w.lines.filter(l => !ids.has(l.id)); touch(w); render(); } }, 'Remove them'))) : null;
  return h('div', { class: 'ccright' },
    h('section', { class: 'hcard pcard ccpanel' }, head, bulk, table, comps, excluded,
      ...res.warnings.map(x => h('p', { class: 'ccinfo amber' }, icon('info', 14), x))),
    extrasCard(row, info, w), totalBox(res, w, (TOTCTX = { row, info })), // no wrapper box: the Total card moves like the others // the Calculation Formula card was merged into the breakdown (its rows show the same working)
    actions(row, info, w, res));
}
let TOTCTX = null; // the project shown in the calculator: the Total card's tools belong to it
const NF2 = new Intl.NumberFormat('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 }), NFQ0 = new Intl.NumberFormat('en-MY', { maximumFractionDigits: 2, minimumFractionDigits: 0 });
const money = n => NF2.format(Number(n));
const fmtQ = q => (Number.isInteger(+q) ? NFQ0 : NF2).format(Number(q));
function totalBox(res, w, ctx = TOTCTX) {
  const ok = res.complete && !res.na, ex = w ? extrasSum(w) : 0, nx = w ? extrasRes(w).length : 0;
  const tools = ctx && w ? cardTools(ctx.row, ctx.info, w) : null, state = w ? stateLine(w) : null;
  const box = h('section', { class: 'hcard cctotal' + (ok ? '' : ' inc'), 'data-ccr': 'total' }, h('div', { class: 'cchead2' }, h('h3', {}, icon('layers', 16), 'Total Connection Charge'), tools),
    h('div', { class: 'cctot' }, rm(res.total + ex)),
    h('dl', {}, h('dt', {}, 'Charge items'), h('dd', {}, String(res.lines.length)), h('dt', {}, 'Subtotal'), h('dd', {}, rm(res.subtotal)),
      ...res.adjustments.flatMap(a => [h('dt', {}, a.label), h('dd', {}, rm(a.amount))]),
      ...(nx ? [h('dt', {}, 'Additional items (' + nx + ')'), h('dd', {}, rm(ex))] : [])),
    ok ? h('p', { class: 'ccok' }, icon('okcircle', 14), 'Complete · ' + GUIDELINE.id) : h('div', { class: 'ccincomplete' }, h('b', {}, 'Calculation Incomplete'), h('span', {}, 'Not a final amount. Missing:'), h('ul', {}, res.incomplete.map(x => h('li', {}, x)))));
  if (state) box.append(h('div', { class: 'ccstate' }, state));
  return box;
}

// ---------- additional items (not in the Guidelines), below the Charge Breakdown ----------
const NTK_GROUPS = [['lt', 'LT'], ['ht', 'HT'], ['substation', 'Substation']];
function extrasCard(row, info, w) {
  const list = w.inputs.extras || (w.inputs.extras = []);
  // while typing: this row's amount and the total change; the box you are in keeps its cursor
  const refresh = (x, el) => { const a = el.closest('.ccxr')?.querySelector('.amt'), v = amountOf(x); if (a) a.textContent = v == null ? '—' : money(v);
    document.querySelector('.ccgrid .cctotal')?.replaceWith(totalBox(calculate(w), w)); };
  // each box has a small caption, shown on a phone where the column headings are hidden
  const cell = (x, k, ph, num, cls = '', cap = ph) => h('label', { class: 'ccxf ' + cls }, h('small', {}, cap),
    h('input', { class: 'field', value: x[k] ?? '', inputmode: num ? 'decimal' : null, 'aria-label': ph, oninput: e => { x[k] = e.target.value; touch(w); refresh(x, e.target); } }));
  const amountOf = x => { const r = +x.rate, q = +x.qty, m = x.markup === '' || x.markup == null ? 0 : +x.markup; if (!x.rate || !x.qty || isNaN(r) || isNaN(q)) return null; return Math.round((m ? r * m / 100 : r) * q * 100) / 100; };
  const rowEl = (x, i) => h('div', { class: 'ccxr' },
    cell(x, 'desc', 'Description', false, 'd'), cell(x, 'rate', 'Rate (RM)', true, 'c-r'), cell(x, 'markup', 'Mark-up % (e.g. 115)', true, 'c-m', 'Mark-up %'), cell(x, 'qty', 'Qty', true, 'c-q'), cell(x, 'unit', 'Unit (meter)', false, 'c-u', 'Unit'),
    h('label', { class: 'ccxf c-g' }, h('small', {}, 'Group'), h('select', { class: 'field', 'aria-label': 'Cost group (for the NTK Long Text)', onchange: e => { x.group = e.target.value; touch(w); } }, NTK_GROUPS.map(([v, l]) => h('option', { value: v, selected: (x.group || 'lt') === v ? true : null }, l)))),
    h('span', { class: 'r num amt' }, amountOf(x) == null ? '—' : money(amountOf(x))),
    h('button', { class: 'iconbtn', type: 'button', 'aria-label': 'Remove this item', onclick: () => { list.splice(i, 1); touch(w); render(); } }, icon('close', 16)));
  return h('section', { class: 'hcard pcard ccpanel ccextras' },
    h('div', { class: 'ccbh' }, h('span', { class: 'ccic sm' }, icon('plus', 18)), h('h2', {}, 'Additional Items'),
      h('div', { class: 'ccacts' }, h('button', { class: 'sbtn', 'aria-label': 'Add Additional Item', onclick: () => { list.push({ desc: '', rate: '', markup: '115', qty: '', unit: 'meter', group: 'lt' }) /* description and rate typed in each time */; touch(w); render(); } }, icon('plus', 14), 'Add Item'))),
    list.length ? h('div', { class: 'ccxlist' }, h('div', { class: 'ccxr cchd' }, ...['Description', 'Rate (RM)', 'Mark-up %', 'Qty', 'Unit', 'Group', 'Amount (RM)', ''].map(t => h('span', {}, t))), ...list.map(rowEl))
      : h('p', { class: 'hempty' }, 'No additional items.'));
}

// ---------- adding items ----------
function addItemSheet(row, info, w, res, onlyComp) {
  const m = res.method, comps = m.comps.filter(c => c.mode === 'items' && (!onlyComp || c.key === onlyComp));
  const q = h('input', { class: 'field', placeholder: 'Search items, codes or units', 'aria-label': 'Search items', oninput: () => draw() });
  const list = h('div', { class: 'ccpick' }); // own name: .ccadd is the dashed 'Add Connection Charge' box
  const draw = () => {
    const s = q.value.trim().toLowerCase();
    list.replaceChildren(...comps.map(c => {
      const items = itemsFor(c.key, w.inputs).filter(r => !s || (r.desc + ' ' + r.code + ' ' + r.unit).toLowerCase().includes(s));
      return items.length ? h('div', { class: 'ccag' }, h('h4', {}, c.label + (c.required ? '' : ' (where applicable)')), items.map(r => h('button', { class: 'ccai', onclick: () => { sh.close(); addItem(row, info, w, res, c, r); } },
        h('span', {}, r.desc), h('span', { class: 'ccar' }, 'RM ' + money(r.rate), h('small', {}, r.unit))))) : null;
    }).filter(Boolean));
    if (!list.childElementCount) list.append(h('p', { class: 'hempty' }, 'No applicable items match.'));
  };
  const sh = sheet('Add Item', h('div', {}, q, list), { done: 'Close', wide: true });
  draw();
}
async function addItem(row, info, w, res, c, r) {
  if (w.lines.some(l => l.code === r.code && l.comp === c.key)) {
    const why = (await promptBox('This item is already in the breakdown. Why add it again?', '', 'Reason (kept with the calculation)'))?.trim();
    if (!why) { toast('Not added'); return; }
    return push(w, c.key, r.code, 1, 'Added again: ' + why, row, info);
  }
  if (r.pair) { // service cable: first 30m + per m beyond 30m
    const len = await promptBox('Service cable length (m)', '', 'e.g. 45'); if (len == null) return;
    const parts = serviceCableSplit(r.code, len); if (!parts) { toast('Enter the length in metres'); return; }
    parts.forEach(p => w.lines.push({ id: uid(), comp: c.key, code: p.code, qty: p.qty, note: 'Length ' + len + 'm' })); touch(w); render(); return;
  }
  if (r.per) { // administration fee per 1km / per 500m circuit
    const len = await promptBox(`Circuit length (m) — charged ${r.unit.toLowerCase()}`, '', 'e.g. 1200'); if (len == null) return;
    const qn = perCircuit(r.code, len); if (qn == null) { toast('Enter the length in metres'); return; }
    return push(w, c.key, r.code, qn, `${len}m circuit ÷ ${r.per}m, rounded up to whole units`, row, info);
  }
  const def = c.excess && /meter/.test(r.unit) ? c.excess : 1;
  push(w, c.key, r.code, def, c.excess ? `${c.excess}m in excess of 1000m` : '', row, info);
}
function push(w, comp, code, qty, note, row, info) { if (comp === 'meter' && +w.inputs.units >= 1) qty = Math.floor(+w.inputs.units); w.lines.push({ id: uid(), comp, code, qty, note }); touch(w); render(); }
/** every Meter Fee line follows the Number of premises / units (one meter each) */
function syncMeters(w, units, except) { const u = Math.floor(+units); if (!(u >= 1)) return; for (const l of w.lines) if (l.comp === 'meter' && l !== except) l.qty = u; }
function lineMenu(anchor, row, info, w, l) {
  const src = w.lines.find(x => x.id === l.id);
  menu(anchor, [
    { label: src.override ? 'Change rate override' : 'Override rate…', icon: 'pencil', run: () => {
      // typed in place over the item's row: the rate first, then the reason (both needed)
      const rr = anchor.closest('.ccr'), at = (rr && rr.querySelector('.ccd')) || anchor;
      const cur = src.override ? String(src.override.rate) : '';
      popEdit(at, null, { id: 'rate', name: 'Rate for ' + l.code, type: 'number', single: true, value: cur, ph: `Rate for ${l.code} in RM (guideline ${money(RATE[l.code].rate)})`, save: rate => {
        rate = rate.trim().replace(/^rm\s*/i, ''); if (rate === '' && !cur) return; if (isNaN(+rate) || rate === '') { toast('Enter a number'); return; }
        setTimeout(() => { if (!at.isConnected) return; popEdit(at, null, { id: 'reason', name: 'Reason for the override', type: 'text', single: true, value: src.override?.reason || '', ph: 'Reason for the override (required)', save: r => {
          r = r.trim(); if (!r) { toast('An override needs a reason'); return; } src.override = { rate: +rate, reason: r }; touch(w); render(); } }); }, 60); } }); } },
    ...(src.override ? [{ label: 'Use guideline rate', icon: 'undo', run: () => { src.override = null; touch(w); render(); } }] : []),
    { label: 'Remove item', icon: 'trash', danger: true, run: () => { w.lines = w.lines.filter(x => x.id !== l.id); touch(w); render(); } }]);
}

// ---------- save, history, export ----------
/** the calculator's actions: Save Final, Export PDF, Long Text, Calculation History, Duplicate, Reset */
function actList(row, info, w) {
  const n = calcsOf(row.id).length;
  return [
    ['star', 'Save Final', () => save(row, info, w, 'Final')],
    ['export', 'Export PDF', () => exportPdf(row, info, w)],
    ['page', 'Long Text (.txt)', () => longTextSheet(row, info, w)],
    ['history', `Calculation History (${n})`, () => historySheet(row, info)],
    ['pages', 'Duplicate', () => { w.loadedId = null; touch(w); toast('Copied as a new unsaved calculation'); render(); }],
    // Reset: a clean calculator from the customer's details (charge items, quantities and additional items cleared); saved calculations and the Long Text you typed stay
    ['undo', 'Reset', async () => {
      if (!await confirmBox('Reset the calculator? The charge items, quantities and additional items are cleared. Saved calculations and the Long Text stay.', 'Reset')) return;
      const fresh = fromCustomer(row); if (w.inputs.lt) fresh.inputs.lt = w.inputs.lt;
      // what the Overview shows from here (Applied Load, No of Unit, existing capacity) stays as it is: Reset only touches the calculator
      for (const k of ['applied', 'existing', 'upgrade', 'units', 'unitsAuto']) if (w.inputs[k] !== undefined) fresh.inputs[k] = w.inputs[k]; fresh.inputs.extras = []; fresh.loadedId = null; touch(fresh);
      WORK.set(row.id, fresh); toast('Calculator reset'); render(); }]];
}
const stateLine = w => w.dirty ? h('span', { class: 'ccdirty' }, 'Unsaved changes') : w.loadedId ? h('span', { class: 'ccdirty saved' }, 'Showing ' + label(D.live(w.loadedId))) : null;
/** iPhone, Duo, iPad: the row of buttons under the total (as before) */
function actions(row, info, w, res) {
  const btn = (ic, l, run) => h('button', { class: 'ccbtn', onclick: run }, icon(ic, 17), h('span', {}, l));
  return h('div', { class: 'ccsave' }, stateLine(w), ...actList(row, info, w).map(([ic, l, run]) => btn(ic, l, run)));
}
/** laptop / Mac mini: the same actions as round icon buttons at the top right of the Total card, the "Showing v… · Draft" line at its bottom right;
 *  they are part of the card, so they move with it when the card is repositioned */
function cardTools(row, info, w) {
  return h('div', { class: 'cctools' }, ...actList(row, info, w).map(([ic, l, run]) => h('button', { class: 'cctool', type: 'button', 'aria-label': l, title: l, onclick: run }, icon(ic, 17))));
}

const label = c => c ? `v${D.val(c, 'version')} · ${D.val(c, 'status')}` : '';
function save(row, info, w, status) {
  const res = calculate(w);
  if (status === 'Final' && (!res.complete || res.na)) { status = 'Draft'; setTimeout(() => toast('Calculation incomplete — kept as a draft. Complete it, then Save Final again.', 4200), 50); } // one Save button: an unfinished calculation is kept as a draft
  const loaded = w.loadedId && D.live(w.loadedId);
  const meta = { projectId: row.id, projectCategory: info.category.join(', '), chargingCategory: CATS[w.inputs.cat] || '', method: METHODS[w.inputs.method] || '', scope: SCOPES[w.inputs.scope] || '', premise: PREMISE[w.inputs.premise]?.label || '', appliedLoad: w.inputs.applied, status };
  const snap = snapshot(w, res, meta), t = Date.now();
  let rec;
  const grand = res.total + extrasSum(w);
  if (loaded && D.val(loaded, 'status') === 'Draft') { rec = loaded; D.update(rec.id, { snap, status, updated: t, total: grand }); } // a draft is updated (or becomes Final); a Final is never changed
  else rec = D.create('ccalc', row.sh, { project: row.id, version: nextVersion(row.id), status, snap, total: grand, created: t, updated: t, guideline: GUIDELINE.id });
  w.loadedId = rec.id; w.dirty = false;
  E.log(row, 'Connection charge', `Connection charge calculation v${D.val(rec, 'version')} saved (${status}): ${rm(grand)}${res.complete ? '' : ' — incomplete'}.`);
  toast(`Saved v${D.val(rec, 'version')} (${status})`); render();
}
function resetUnsaved(row, info) {
  const w = work(row); const c = w.loadedId && D.live(w.loadedId);
  WORK.set(row.id, c ? fromSaved(c) : blank()); toast(c ? 'Back to ' + label(c) : 'Cleared'); render();
}
function historySheet(row, info) {
  const list = calcsOf(row.id);
  const body = h('div', { class: 'cchist' });
  if (!list.length) body.append(h('p', { class: 'hempty' }, 'No saved calculations yet. Save Final to keep a version.'));
  list.forEach((c, i) => {
    const s = D.val(c, 'snap'), prev = list[i + 1] && D.val(list[i + 1], 'snap');
    const delta = prev ? s.total - prev.total : null;
    body.append(h('div', { class: 'cchr' },
      h('div', {}, h('b', {}, 'v' + D.val(c, 'version')), badge(D.val(c, 'status'), D.val(c, 'status') === 'Final' ? 'green' : 'gray', false), s.complete ? null : badge('Incomplete', 'orange', false)),
      h('div', { class: 'cchm' }, h('b', {}, rm(s.total)), delta != null ? h('small', { class: delta > 0 ? 'up' : delta < 0 ? 'down' : '' }, (delta > 0 ? '+' : '') + rm(delta) + ' vs v' + D.val(list[i + 1], 'version')) : null,
        h('small', {}, [s.chargingCategory, s.method, s.scope].filter(Boolean).join(' · ')), h('small', {}, 'Saved ' + formatDate(new Date(D.val(c, 'updated', 0)), 'DD/MM/YYYY') + ' ' + new Date(D.val(c, 'updated', 0)).toTimeString().slice(0, 5) + ' · ' + s.guideline)),
      h('div', { class: 'cchb' },
        h('button', { class: 'sbtn', onclick: () => { WORK.set(row.id, fromSaved(c)); sh.close(); render(); } }, 'Open'),
        h('button', { class: 'sbtn', onclick: () => { const w = fromSaved(c); w.loadedId = null; w.dirty = true; WORK.set(row.id, w); sh.close(); toast('Duplicated as a new unsaved calculation'); render(); } }, 'Duplicate'),
        list.length > 1 ? h('button', { class: 'sbtn', onclick: e => menu(e.currentTarget, list.filter(x => x !== c).map(x => ({ label: 'Compare with ' + label(x) + ' · ' + rm(D.val(x, 'snap').total), run: () => compareSheet(c, x) }))) }, 'Compare') : null)));
  });
  const sh = sheet('Calculation History', body, { done: 'Close', wide: true });
}
function compareSheet(a, b) {
  const A = D.val(a, 'snap'), B = D.val(b, 'snap');
  const key = l => l.comp + '|' + l.code;
  const map = s => new Map(s.lines.map(l => [key(l) + '|' + (l.id || ''), l]));
  const byKey = s => { const m = new Map(); for (const l of s.lines) { const k = key(l); m.set(k, (m.get(k) || []).concat(l)); } return m; };
  const ma = byKey(A), mb = byKey(B), keys = [...new Set([...ma.keys(), ...mb.keys()])];
  const sum = (arr, f) => (arr || []).reduce((x, l) => x + f(l), 0);
  const rows = keys.map(k => { const la = ma.get(k), lb = mb.get(k), x = la?.[0] || lb[0];
    const qa = sum(la, l => +l.qty), qb = sum(lb, l => +l.qty), aa = sum(la, l => l.amount), ab = sum(lb, l => l.amount);
    if (aa === ab && qa === qb) return null;
    return h('div', { class: 'ccr cmp' }, h('span', {}, x.desc), h('span', { class: 'r' }, lb ? fmtQ(qb) + ' × ' + money(lb[0].rate) : '—'), h('span', { class: 'r' }, la ? fmtQ(qa) + ' × ' + money(la[0].rate) : '—'), h('b', { class: 'r' }, (aa - ab >= 0 ? '+' : '') + money(aa - ab))); }).filter(Boolean);
  const inp = ['chargingCategory', 'method', 'scope', 'premise', 'appliedLoad', 'chargeableLoad'].filter(k => String(A[k] ?? '') !== String(B[k] ?? '')).map(k => h('li', {}, `${k.replace(/([A-Z])/g, ' $1').toLowerCase()}: ${B[k] ?? '—'} → ${A[k] ?? '—'}`));
  sheet(`Compare ${label(b)} → ${label(a)}`, h('div', { class: 'cchist' },
    h('div', { class: 'cmpt' }, h('span', {}, label(b), h('b', {}, rm(B.total))), icon('chevr', 16), h('span', {}, label(a), h('b', {}, rm(A.total))), h('b', { class: A.total - B.total > 0 ? 'up' : 'down' }, (A.total - B.total >= 0 ? '+' : '') + rm(A.total - B.total))),
    inp.length ? h('ul', { class: 'ccnotes' }, inp) : null,
    rows.length ? h('div', { class: 'cctable' }, h('div', { class: 'ccr cmp cchd' }, h('span', {}, 'Item'), h('span', { class: 'r' }, label(b)), h('span', { class: 'r' }, label(a)), h('span', { class: 'r' }, 'Change')), rows) : h('p', { class: 'hempty' }, 'The charge items are the same.')), { done: 'Close', wide: true });
}

// ---------- PDF: Budgetary Estimate for the customer: a real PDF file made in Folio (no page address, date or page number on it) ----------
function budgetData(row, info, w) {
  const res = calculate(w), I = w.inputs;
  const extras = extrasRes(w), today = formatDate(new Date(NOW()), 'DD/MM/YYYY');
  const groups = {}; res.lines.forEach(l => { (groups[l.comp] = groups[l.comp] || []).push(l); });
  let n = 0; const rows = [];
  Object.entries(groups).forEach(([comp, ls]) => {
    rows.push({ group: COMPONENTS[comp] || comp });
    ls.forEach(l => { const calc = /×/.test(l.spec || '') || /\//.test(l.unit || ''); /* a per-kVA charge: say what it is, not the working */
      rows.push({ n: ++n, desc: calc ? (COMPONENTS[l.comp] || l.desc) : (l.spec || l.desc), qty: l.qty == null || l.qty === '' ? '' : fmtQ(l.qty), unit: calc ? 'kVA' : (l.unit || ''), rate: l.rate == null || l.rate === '' ? '' : money(l.rate), amount: money(l.amount) }); });
  });
  if (extras.length) { rows.push({ group: 'Additional works' }); extras.forEach(x => rows.push({ n: ++n, desc: x.desc, qty: x.qty == null ? '' : String(x.qty), unit: x.unit || '', rate: +x.qty ? money(Math.round(x.amount / +x.qty * 100) / 100) : '', amount: money(x.amount) })); }
  res.adjustments.forEach(a => rows.push({ n: '', desc: a.label, qty: '', unit: '', rate: '', amount: money(a.amount) }));
  /* the project, the customer and the charging category */
  const cu = E.customerOf(row), cv = k => { const v = cu ? g(cu, k, '') : ''; return v === '' || v == null ? '—' : String(v); };
  const kp = DB.kpiDb(), pv = name => { const P = kp && DB.propByName(kp, name); const v = P ? String(DB.value(row, P) ?? '').trim() : ''; return v && !/^n\.?\/?a\.?$/i.test(v) ? v : ''; };
  const refs = [pv(E.REF_ECX), pv(E.REF_ECPAR)].filter(Boolean).join(' / ') || '—';
  const yes = v => v ? 'Yes' : 'No';
  const wl = pv(DB.WAYLEAVE), privWl = !wl ? '—' : yes(/PRIVATE/i.test(wl) && !/\bNO\b[^.]*PRIVATE|PRIVATE[^.]*\bNOT? (NEEDED|REQUIRED)\b|\bNO NEED\b/i.test(wl));
  const name = (cu && g(cu, 'name', '')) || DB.title(row) || '—', addr = E.custAddress(row, cu) || '—';
  return {
    title: 'Budgetary Estimate', sub: 'Electricity supply connection charge', stamp: 'FOR REFERENCE ONLY', stampSub: 'Not a bill or invoice',
    info: [{ label: 'Date', value: today }, { label: 'ECX & ECPAR No', value: refs },
      { heading: 'Customer Detail' },
      { label: 'Name', value: name }, { label: 'Address', value: addr }, { label: 'Proposed Tariff', value: cv('tariff') },
      { label: 'Is Eligible for Subsidy?', value: cu ? yes(g(cu, 'subsidyElig') === true) : '—' },
      { label: 'Is Required Private Wayleave?', value: privWl },
      { gap: true }, { label: 'Category', value: I.cat ? (CATS[I.cat] || String(I.cat)) : '—' }],
    head: ['No.', 'Description', 'Qty', 'Unit', 'Unit Rate (RM)', 'Amount (RM)'], rows, totalLabel: 'Estimated connection charge', total: rm(res.total + extrasSum(w)),
    warn: res.complete ? '' : 'Estimate incomplete — some items are not yet known: ' + res.incomplete.join('; '),
    notesTitle: 'Please note',
    notes: ['This is a budgetary estimate for your reference only. It is not a bill, an invoice or an offer, and no payment should be made against it.',
      'Amounts exclude Service Tax and follow the ' + GUIDELINE.name + ' (' + GUIDELINE.rev + ').',
      'The final charge may differ after the site survey, the final design and the approved load.',
      ...(Object.keys(w.notRequired).length ? ['Not included: ' + Object.entries(w.notRequired).map(([k, v]) => COMPONENTS[k] + ' (' + v + ')').join('; ') + '.'] : [])],
  };
}
export { budgetData as _budgetData };
async function exportPdf(row, info, w) {
  const t = toast('Making the PDF…', 8000);
  try {
    const [{ budgetPdf }, { fileViewer }] = await Promise.all([import('./budgetpdf.js'), import('./page.js')]);
    const bytes = await budgetPdf(budgetData(row, info, w));
    const pref = String(DB.projectRef(row) || '').replace(/[\\/:*?"<>|]+/g, '-').trim();
    const name = 'Budgetary Estimate' + (pref ? ' ' + pref : '') + '.pdf';
    const blob = new Blob([bytes], { type: 'application/pdf' }), u = URL.createObjectURL(blob);
    fileViewer({ name, id: 'budget-' + row.id }, u, blob); toast('');
  } catch (e) { console.error(e); toast('Could not make the PDF: ' + (e && e.message || e), 5000); }
}

// ---------- ECX long text (.txt) ----------
const ltRemember = k => { try { return localStorage.getItem('folio-lt-' + k) || ''; } catch { return ''; } };
const ltKeep = (k, v) => { try { localStorage.setItem('folio-lt-' + k, v); } catch {} };
/** a residential customer: Domestic tariff, or no tariff and a residential premise type */
/** Proposed Tariff for a type of application: Domestic or Commercial (anything commercial, industrial or mixed); null when unknown */
function tariffOfType(t) { const x = sstForType(t); return x === '6' ? 'Commercial' : x === '0' ? 'Domestic' : null; }
/** SST % for a type of application: '0' for domestic / residential only, '6' for anything commercial or industrial; null when unknown */
function sstForType(t) { t = String(t || '').trim(); if (!t) return null; if (/commerc|industr|shop|office|factory|warehouse|government|business/i.test(t)) return '6'; if (/domestic|residen|housing|house/i.test(t)) return '0'; return null; }
function isResidential(row) {
  const c = E.customerOf(row), t = c ? String(g(c, 'tariff') || '') : '';
  if (t) return /domestic|residential/i.test(t);
  return guessSide(c ? g(c, 'premise', '') : '', '') === 'residential';
}
/** the front title of the Long Text, by Type of Development (Sarawak Energy WBS title table):
 *  Domestic BTU-D- (BTU-D-SF 100% subsidy, BTU-D-S7 70% subsidy) · Government agency (non-local, e.g. JKR Federal) BTU-G- ·
 *  Mix / Commercial / Industrial / Local Government (BDA, JKR Sarawak): Full (or B to B tax exemption) BTU-B-, Portion (CDP to seek, 6% SST) BTU-C- */
export function ltPrefix(f, row, totals) {
  let res;
  const a = String(f.appType || '');
  if (f.layout === 'ntk') res = (NTK_TYPES[f.ntkType] || {}) === NTK_TYPES.residential;
  else res = /commercial|industrial|\bc1\b/i.test(a) ? false : /domestic|residential/i.test(a) || f.layout === 'subsidy' ? true : isResidential(row);
  if (res) { const pct = f.layout === 'subsidy' ? +(totals && totals.pct) || 0 : 0; return pct === 100 ? 'BTU-D-SF' : pct === 70 ? 'BTU-D-S7' : 'BTU-D-'; }
  if ((f.layout === 'ntk' && f.ntkType === 'jkrf') || /PERSEKUTUAN|FEDERAL|KEMENTERIAN/i.test(String(f.client || ''))) return 'BTU-G-'; // government agency (not local government)
  // B = B2B tax exemption only (0% SST, "SST relief letter attached" ticked); every other commercial / council / mixed job is C (6% SST)
  return f.sstExempt ? 'BTU-B-' : 'BTU-C-';
}
const PREFIX_RE = /^\s*BTU-(?:D-(?:SF|S7)?|[BCG]-(?:TP)?)\s*/i; // only the front titles themselves, so a code typed right after (BTU-C-LTSC) is kept
/** put (or swap) the front title at the start of Short title and Project title; true when something changed */
function ltApplyPrefix(f, row, totals) {
  const pre = ltPrefix(f, row, totals); let changed = false;
  for (const k of ['shortTitle', 'title']) {
    const cur = String(f[k] ?? ''), rest = cur.replace(PREFIX_RE, ''), want = pre + (/-(S[7F]|TP)$/.test(pre) ? ' ' : '') + rest; // BTU-C- / BTU-D- run straight on; BTU-D-S7 / BTU-D-SF take one space
    if (cur !== want) { f[k] = want; changed = true; }
  }
  return changed;
}
/** the front of both titles: BTU-C- / BTU-D- / BTU-D-SF / BTU-D-S7 / BTU-C-TP, then the work code (UOS/SC, TOS/SL, LTSL, HTLT, ST LIGHT…) */
function ltHead(f, row, res, totals) { const pre = ltPrefix(f, row, totals), code = ltCode(f, res);
  if (f.layout === 'tk2') return pre + (code ? code + ' TP' : 'TP'); // Turnkey Stage 2: BTU-C-HTLT TP / BTU-C-LTSL TP / BTU-C-SC TP / BTU-C-ST LIGHT TP
  return pre + (code ? (/-$/.test(pre) ? '' : ' ') + code : ''); }
const CODE_RE = /^(?:(?:UOS|TOS|UPG|TEMP)(?:\/(?:ST LIGHT|HTLTSLSC|HTLTSL|HTLTSC|HTLT|HTSL|HTSC|HT|LTSLSC|LTSL|LTSC|LT|SLSC|SL|SC))?|ST LIGHT|HTLTSLSC|HTLTSL|HTLTSC|HTLT|HTSL|HTSC|HT|LTSLSC|LTSL|LTSC|LT|SLSC|SL|SC)(?:\s+TP)?(?=\s|$)|TP(?=\s|$)/i;
/** a title with Folio's front part and the rest exactly as typed */
function ltWithHead(text, head) { let s = String(text || '').replace(PREFIX_RE, ''); const hc = String(head || '').replace(PREFIX_RE, '').trim(), t = s.trimStart();
  // the head's own work code typed straight on (SL then h → 'SLh'): CODE_RE needs a space after it, so drop it here or Folio writes it twice
  for (let t = s.trimStart(); hc && t.startsWith(hc) && (t.length === hc.length || /\s/.test(t[hc.length]) || !CODE_RE.test(t)); t = s.trimStart()) s = t.slice(hc.length); // also a title already doubled by the old bug
  const tail = s.replace(CODE_RE, ''), rest = tail.replace(/^\s+/, '');
  if (!rest) return /\s$/.test(tail) && !/-$/.test(head) ? head + ' ' : head; // the space you just pressed after the code stays, so you can type the next word
  return head + (/-$/.test(head) ? '' : ' ') + rest; }
/** the Short title Folio writes: front title + work code + TO + first customer name + AT + short address (40 characters at most) */
function ltAutoShort(f, row, info, res, totals) {
  const P = n => DB.propByName(DB.kpiDb(), n), at = String(f.title || '').toUpperCase().match(/\sAT\s+(.+)$/s);
  const address = (at && at[1]) || (P('Address') ? String(DB.value(row, P('Address')) || '') : '');
  const code = ltCode(f, res);
  return autoShortTitle({ plain: /ST LIGHT/.test(code), prefix: ltPrefix(f, row, totals), code, name: E.splitNameIc(f.client || info.title).name || info.title, address, units: ltUnits(info, row), station: P('Station') ? String(DB.value(row, P('Station')) || '') : '' }); // a longhouse: '8 EA LONGHOUSE … BTU'
}
/** a Long Text box grows to show all of its text */
/* a text box grows again whenever its width changes (a scroll bar appearing on Windows, the window or the pop-up resized, the font
   loading late): the text wraps onto more lines, and the box must show all of them */
const ltRO = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(es => { for (const e of es) { const el = e.target, w = Math.round(e.contentRect.width); if (el._ltW !== w) { el._ltW = w; el._ltLen = Infinity; ltGrow(el); } } }) : null;
const ltGrow = el => { if (!el || !el.isConnected) return;
  if (ltRO && !el._ltRO) { el._ltRO = true; el._ltW = Math.round(el.getBoundingClientRect().width); ltRO.observe(el); }
  // typing more text that still fits: nothing to do (skips a full re-measure on every key)
  const len = el.value.length, grew = len >= (el._ltLen || 0); el._ltLen = len;
  if (grew && el.style.height && !el.closest('[data-k="client"]') && el.scrollHeight <= el.clientHeight + 1) return;
  el.style.height = 'auto'; const full = el.scrollHeight + 2;
  // several customers (Developer / client): show up to the 3rd, then it scrolls inside the box
  const m = el.closest('[data-k="client"]') && String(el.value).match(/(?:^|\s)4\s*[).]\s/);
  const cap = m ? ltMeasure(el, el.value.slice(0, m.index)) : 0;
  el.style.height = (cap && cap < full ? cap : full) + 'px'; el.style.overflowY = cap && cap < full ? 'auto' : 'hidden'; el.classList.toggle('ltcapped', !!(cap && cap < full)); };
/** the height a text box would need for `text` (same width and font) */
function ltMeasure(el, text) {
  const cs = getComputedStyle(el), d = document.createElement('div');
  for (const k of ['fontFamily', 'fontSize', 'fontWeight', 'letterSpacing', 'lineHeight', 'paddingTop', 'paddingBottom', 'paddingLeft', 'paddingRight', 'borderTopWidth', 'borderBottomWidth', 'borderLeftWidth', 'borderRightWidth', 'boxSizing', 'wordSpacing', 'textTransform']) d.style[k] = cs[k];
  Object.assign(d.style, { position: 'absolute', visibility: 'hidden', left: '-9999px', top: '0', width: el.getBoundingClientRect().width + 'px', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', borderStyle: 'solid' });
  d.textContent = text.replace(/\s+$/, '') + '\u200b'; document.body.appendChild(d); const hgt = d.getBoundingClientRect().height; d.remove(); return Math.ceil(hgt) + 2;
}
const ltGrowAll = root => requestAnimationFrame(() => root.querySelectorAll('textarea.ltgrow').forEach(ltGrow));
/** work code for the titles; Upgrading of Supply / Temporary Supply go in front: UPG/SL, TEMP/LTSC (UPG / TEMP alone when there are no items yet; older UOS / TOS titles are swapped) */
/** public lighting is known from the Type of use (PUBLIC LIGHTING / STREET LIGHTING), whatever Connection Charge items it has */
const isPubLight = f => /PUBLIC\s*LIGHT|STREET\s*LIGHT/i.test(String(f.use || ''));
/** work code from the Site Survey's Technical findings — only these boxes count:
 *  Transformer Size (kVA) → HT · HT / LT (p/span) → HT / LT · HV / LV Underground Cable → HV = HT, LV = LT ·
 *  SL (span) / SC (m) → SL / SC · Public Light (ea) → ST LIGHT */
const tfFilled = v => { const t = String(v ?? '').trim().toUpperCase(); return !!t && !/^(N\/?A|NIL|NONE|NO|-|—|0+(\.0+)?)$/.test(t); };
function findingsCode(row) {
  const wk = E.work(row), t = k => String(g(wk, k) || '').toUpperCase();
  if (tfFilled(t('tfPl'))) return 'ST LIGHT';
  const span = t('tfSpan'), ug = t('tfUg'), ss = t('tfSlSc');
  const ht = tfFilled(t('tfTx')) || /\bHT\b/.test(span) || /\bHV\b/.test(ug), lt = /\bLT\b/.test(span) || /\bLV\b/.test(ug);
  if (ht && lt) return 'HTLT';
  return [ht && 'HT', lt && 'LT', /\bSL\b|SERVICE LINE/.test(ss) && 'SL', /\bSC\b|SERVICE CABLE/.test(ss) && 'SC'].filter(Boolean).join('');
}
function ltCode(f, res) { const c = isPubLight(f) ? 'ST LIGHT' : String(f.tfCode || workCode(res.lines) || '').replace(/^HTLT(?:SL|SC)+$/, 'HTLT'), /* Technical findings first (LT + SL = LTSL), else the Connection Charge items */ k = { uos: 'UPG', tos: 'TEMP' }[f.layout]; return k ? k + (c ? '/' + c : '') : c; }
/** a longhouse (several customers on one ECX): the total units from the calculator, else the number of applicants; 0 for one customer */
function ltUnits(info, row) {
  if (!E.isMultiApplicant(info.title)) return 0;
  const u = Math.floor(+(work(row).inputs || {}).units || 0); // No of Unit (Overview / calculator)
  return u > 1 ? u : applicantsOf(info.title).length;
}
/** the Project title Folio writes: front title + work code + TO + full name + AT + the project's full Address */
/** Substation Site Enquiry, Turnkey Stage 1 / 2 and Non Turnkey have an Application Title on the Overview: the Long Text Project title follows it */
const APP_TITLE_CATS = ['Substation Site Enquiry', 'Turnkey Stage 1', 'Turnkey Stage 2', 'Non Turnkey'];
function hasAppTitle(row) { const P = DB.propByName(DB.kpiDb(), 'Project Category'), v = P ? DB.value(row, P) : null; const cats = Array.isArray(v) ? v : v ? [v] : []; return APP_TITLE_CATS.some(k => cats.includes(k)); }
function appTitleOf(row) { const c = E.customerOf(row); return hasAppTitle(row) && c ? String(g(c, 'appTitle') || '').trim() : ''; }
/** a Project title typed in Long Text goes back to the Overview's Application Title (without the front title and work code) */
function appTitleFromLt(f, row, res, text) {
  if (!hasAppTitle(row)) return; const c = E.customerOf(row); if (!c) return;
  let rest = String(text || '').replace(PREFIX_RE, '').trim(); const code = ltCode(f, res);
  if (code && rest.toUpperCase().startsWith(code.toUpperCase() + ' ')) rest = rest.slice(code.length + 1).trim();
  rest = rest.replace(/^TP(?:\s+|$)/i, '').trim(); // Turnkey Stage 2's TP
  if (rest && rest !== String(g(c, 'appTitle') || '')) E.setCustomer(c, 'appTitle', rest);
}
function ltAutoTitle(f, row, info, res, totals) {
  const at = appTitleOf(row);
  if (at && /ST LIGHT/.test(ltCode(f, res))) { const pre = ltPrefix(f, row, totals); return (pre + (/-$/.test(pre) ? '' : ' ') + at.toUpperCase()).trim(); } // public lighting: BTU-C-<APPLICATION TITLE>
  if (at) { const head = ltHead(f, row, res, totals); // BTU-C-LT BINA BARU DEWAN … · Turnkey Stage 2: BTU-C-LTSL TP BINA BARU …
    return (head + (/-$/.test(head) ? '' : ' ') + at.toUpperCase()).trim(); }
  const P = DB.propByName(DB.kpiDb(), 'Address'), address = P ? String(DB.value(row, P) || '') : '';
  const code0 = ltCode(f, res), code = f.layout === 'tk2' ? (code0 ? code0 + ' TP' : 'TP') : code0; // Turnkey Stage 2: TP after the code
  return autoProjectTitle({ prefix: ltPrefix(f, row, totals), code, name: E.isMultiApplicant(info.title) ? info.title : (E.splitNameIc(f.client || info.title).name || info.title), address, units: ltUnits(info, row) });
}
function ltDefaults(row, info, w, res) {
  const c = E.customerOf(row), P = n => DB.propByName(DB.kpiDb(), n), pv = n => P(n) ? DB.value(row, P(n)) : '';
  const ecx = E.ecxOf(row.id)[0], tariff = c && g(c, 'tariff'), sub = c && g(c, 'subsidy');
  const d = new Date(NOW());
  return { shortTitle: '', ref: DB.refParts(row).ecx || (ecx && g(ecx, 'number')) || '', projectRef: DB.refParts(row).wbs || (E.ecparOf(row) && g(E.ecparOf(row), 'ref')) || '', title: '', consultant: (c && (g(c, 'subContractor') || g(c, 'pic'))) || '', client: info.title, ic: '', contact: (c && g(c, 'phone')) || '',
    appType: tariff || 'Domestic', load: w.inputs.applied || '', target: String(d.getFullYear()), cat: w.inputs.cat || '', use: '', scheme: '', // typed in by hand (not drafted from the charge items)
    ntkType: D.val(row, 'ntkType') || ntkTypeFor(info.title, tariff), // the NTK type shown with the category on the Overview
    // SST: 6% for everyone except Residential (0%); an SST relief letter makes it 0% — same for NTK, SAL100KW, UOS and TOS
    costOH: '', costNoOH: '', sst: (info.category || []).includes('Non Turnkey') ? (NTK_TYPES[D.val(row, 'ntkType')] || NTK_TYPES[ntkTypeFor(info.title, tariff)]).sst : isResidential(row) ? '0' : '6', subsidy: tariff === 'Commercial' || sub === 'No' ? 'none' : sub === 'Yes' && g(c, 'subsidyPct') ? (g(c, 'subsidyPct') === '70%' ? '70' : '100') : 'auto',
    subsidyBV: ltRemember('subsidyBV') || 'PLS-260221', cdpBV: ltRemember('cdpBV') || 'PLS-260205', source: '', feeder: '', r: '', y: '', b: '',
    submittedBy: ltRemember('submittedBy') || LBL('profile.name', ''), date: d.toLocaleString('en-GB', { month: 'long', year: 'numeric' }).toUpperCase(), remarks: '', desc: {},
    // layout by project category (TK2 / TOS / UOS / SAL100KW / NTK), and the fields only some layouts use
    layout: layoutFor(info.category || [], tariff, sub), ...upgradeLT(w.inputs), extras: [],
    hvLen: '', ltOhLen: '', ltUgLen: '', trafoKva: '', bondRate: '50', bondTrafoYears: 'two (2)', bondOtherYears: 'one (1)', material: '' };
}
/** Long Text 'ACTUAL DECLARE LOAD − MINIMUM ASSIGNED LOAD (…)': the premise's Table 5.1 minimum, or the existing capacity typed in */
function upgradeLT(I) {
  const p = PREMISE[I.premise], mal = upgradeMin(I, p);
  if (mal != null) return { existing: String(mal), existingLabel: 'Minimum assigned load (' + p.label + ')' };
  return { existing: I.existing != null && I.existing !== '' ? String(I.existing) : '', existingLabel: 'Minimum assigned load' };
}
/** '1) SELIMAH AK JARAK (720308-…) 2) GLORIA …' → 'SELIMAH AK JARAK + 7 more' (one ECX application, many applicants — common for longhouses) */
export function shortApplicants(t = '') {
  const parts = String(t).split(/(?:^|\s)\d{1,2}\s*[).]\s+/).map(x => x.replace(/\s*\([^)]*\)\s*$/, '').trim()).filter(Boolean);
  if (parts.length > 1) return parts[0] + ' + ' + (parts.length - 1) + ' more';
  return String(t).length > 60 ? String(t).slice(0, 57).trimEnd() + '…' : String(t);
}
function longTextSheet(row, info, w) {
  let res = calculate(w);
  w.inputs.lt = { ...ltDefaults(row, info, w, res), ...(w.inputs.lt || {}) };
  const f = w.inputs.lt;
  if (f.cat !== w.inputs.cat && w.inputs.cat) f.cat = w.inputs.cat;
  { // Consultant / contractor is the Overview's Submitting Contractor (Application Detail): one value, shown and changed in both places
    const cu = E.customerOf(row), sc = cu ? String(g(cu, 'subContractor') || '').trim() : '';
    if (sc) f.consultant = sc; else if (cu && String(f.consultant || '').trim()) E.setCustomer(cu, 'subContractor', String(f.consultant).trim()); }
  if (w.inputs.applied && !f.load) f.load = w.inputs.applied;
  { const u = upgradeLT(w.inputs); if (u.existing !== '') { f.existing = u.existing; f.existingLabel = u.existingLabel; } }
  if (!f.layout) f.layout = layoutFor(info.category || []);
  { const rp = DB.refParts(row), src = rp.ecx + '|' + rp.wbs; if (f.refSrc !== src) { const na = v => /^n\.?\/?a\.?$/i.test(String(v || '').trim()); f.ref = (!na(rp.ecx) && rp.ecx) || f.ref || rp.ecx; f.projectRef = (!na(rp.wbs) && rp.wbs) || f.projectRef || rp.wbs; f.refSrc = src; } } // Reference No / Project Reference follow the project
  if (f.clientSrc !== info.title) { f.client = info.title; f.clientSrc = info.title; } // the customer list changed: Long Text follows it
  // one customer: Developer / client is the name alone, IC / company no. is the Overview's Applicant ID (linked both ways)
  const ltCust = E.customerOf(row), single = !E.isMultiApplicant(info.title);
  if (/^ryb$/i.test(String(f.feeder || '').trim())) f.feeder = ''; // no 'RYB' placeholder any more: the feeder is keyed in by hand
  // Type of use ⇄ the Overview's Type of Use: the Overview wins when it has one; otherwise what was typed here fills it
  if (ltCust) { const u = E.g(ltCust, 'use'); if (u) f.use = u; else if (f.use) E.setCustomer(ltCust, 'use', f.use); }
  // Existing substation / Feeder ⇄ Site Survey's Substation / Feeder: the survey wins when it has a value; otherwise what was typed here fills it
  { const wk = E.workOf(row);
    for (const [k, tk] of [['source', 'tfSub'], ['feeder', 'tfFeeder']]) { const sv = wk ? E.g(wk, tk, '') : ''; if (sv) f[k] = sv; else if (f[k] && !(k === 'feeder' && /^ryb$/i.test(String(f[k]).trim()))) D.update(E.work(row).id, { ['p:' + tk]: f[k] }); } }
  // Scheme of supply ⇄ Site Survey's Scheme of Supply (one text): the survey's text wins when it has some; otherwise what was typed here fills it
  { const wk = E.workOf(row), tf = wk ? E.g(wk, 'findings', '') : ''; if (tf) f.scheme = tf; else if (f.scheme) D.update(E.work(row).id, { 'p:findings': f.scheme }); }
  if (single) { const s1 = E.splitNameIc(f.client); f.client = s1.name; const ov = E.custIc(ltCust); if (ov) f.ic = ov; else if (f.ic && ltCust) E.setCustomerIc(ltCust, f.ic); else if (s1.ic) f.ic = s1.ic; }
  const pre = h('textarea', { class: 'field ltpre', rows: 18, spellcheck: 'false', 'aria-label': 'Long text preview' });
  // the preview grows to fit its text, so the page scrolls (not a small box inside it): easy to read, select and copy on a phone
    const fitPre = () => requestAnimationFrame(() => { if (!pre.isConnected) return; const sb = pre.closest('.sheet-body'); if (sb) sb.style.setProperty('--ltvis', sb.clientHeight + 'px');
 const y = pre.closest('.sheet-body')?.scrollTop, y2 = pre.closest('.ltout')?.scrollTop; pre.style.height = 'auto'; pre.style.height = (pre.scrollHeight + 4) + 'px'; const b = pre.closest('.sheet-body'); if (b && y != null) b.scrollTop = y; const o = pre.closest('.ltout'); if (o && y2 != null) o.scrollTop = y2; });
  pre.addEventListener('input', fitPre);
  // re-measure when the box gets narrower or wider (a scrollbar appears, the window is resized, fonts load): otherwise the last lines are cut off
  try { let lw = 0; const ro = new ResizeObserver(() => { if (!pre.isConnected) return ro.disconnect(); const w = pre.clientWidth; if (Math.abs(w - lw) > 1) { lw = w; fitPre(); } }); ro.observe(pre); } catch {}
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { fitPre(); ltGrowAll(body); });
  const warn = h('div', { class: 'ltwarn' }), sums = h('div', { class: 'ltsum' }), sof = h('div', { class: 'ltsof', role: 'status' }), route = h('div', { class: 'ltsof ltroute', role: 'status' });
  let edited = false;
  if (f.text) { edited = true; pre.value = f.text; } // the preview text as it was last saved (your own edits kept)
  pre.addEventListener('input', () => { edited = true; });
  const relNote = h('div', { class: 'ltsof ltrel', role: 'status' }); // 3) Approval / Release by, under Route to Regional Costing
  // typing: the preview and totals are worked out once you pause (not on every key), so the box keeps up with your fingers
  let drawT = 0; const drawSoon = () => { clearTimeout(drawT); drawT = setTimeout(() => { drawT = 0; draw(); }, 140); };
  const drawNow = () => { if (drawT) { clearTimeout(drawT); drawT = 0; draw(); } };
  const draw = () => {
    f.noRyb = w.inputs.scope === 'ltnew'; // new substation / HT extension: no R / Y / B readings
    f.tfCode = findingsCode(row); // Technical findings: HT / LT, SL / SC
    { const d = DB.kpiDb(), wp = d && DB.propByName(d, DB.WAYLEAVE); f.utilWayleave = needUtilWayleave(wp ? DB.value(row, wp) : ''); } // Site Survey's Wayleave names a utility → remark
    res = calculate(w); let out = longText(f, res);
    let ch = ltApplyPrefix(f, row, out.totals);
    // Folio keeps only the front of the titles up to date (BTU-D-SF SL, BTU-C-UOS/SC, BTU-C-TP HTLT…); the name and address after it are typed by hand.
    // Categories with an Application Title keep their Project title linked to it.
    const head = ltHead(f, row, res, out.totals);
    if (f.titleAuto) { const a = ltAutoTitle(f, row, info, res, out.totals); if (f.title !== a) { f.title = a; ch = true; } } // Project title: Folio writes it (full name AT full address, or the Application Title)
    else { const a = ltWithHead(f.title, head); if (f.title !== a) { f.title = a; ch = true; } }
    { const a = ltWithHead(f.shortTitle, head); if (f.shortTitle !== a) { f.shortTitle = a; ch = true; } }
    if (ch) { out = longText(f, res); syncPrefixInputs(); }
    if (!edited) pre.value = out.text;
    fitPre();
    const t = out.totals;
    const subs = f.layout === 'subsidy' || !f.layout;
    sums.replaceChildren(...[[f.layout === 'tk2' ? 'Material price' : 'Connection cost (c)', f.layout === 'tk2' ? t.mat : t.c], ...(f.layout === 'tk2' ? [['Administration fee', t.adm]] : []), ['Capacity charge', t.d], ['Meter fee', t.e], ['Total (without SST)', t.total], ['CDP to seek', t.cdpSeek],
      ...(subs ? [[t.pct ? `Government subsidy ${t.pct}%` : 'Government subsidy', t.gov], ['Customer', t.cust]] : [['Total with SST', t.h], [f.layout === 'ntk' && f.ntkType === 'bda' ? 'BDA Service Order' : f.layout === 'ntk' && /^jkr/.test(f.ntkType || '') ? 'JKR Service Order' : 'Customer', t.h]])] // the customer's contribution: the total cost when there is no subsidy
      .map(([k, v]) => h('span', {}, h('small', {}, k), h('b', {}, RMS(v)))));
    { const so = sourceOfFund(f, t); sof.replaceChildren(...[h('small', {}, '1) Source of Fund (SOF)'), h('b', {}, so.text), so.cdp ? h('span', {}, 'With CDP ' + RMS(t.cdpSeek)) : null].filter(Boolean)); /* nothing under the payer when there is no CDP (never the word null) */ /* no project group (UOS…) line */ }
    route.replaceChildren(h('small', {}, '2) Route to Regional Costing'), h('b', {}, routeToCosting(f, t)));
    warn.replaceChildren(...out.warnings.map(x => h('p', { class: 'ccinfo amber' }, icon('info', 14), x)));
    // who releases the CDP (partially customer funded): (b) up to RM25,000 → Manager (Theresa); above RM25,000 → Regional Manager (Hung)
    { const b = +String(f.costNoOH ?? '').replace(/rm|,|\s/gi, ''), has = String(f.costNoOH ?? '').trim() !== '' && isFinite(b) && b > 0 && t.cdpSeek > 0.004;
      relNote.replaceChildren(h('small', {}, '3) Approval / Release by'),
        h('b', {}, has ? (b <= 25000 ? 'Manager (Theresa)' : 'Regional Manager (Hung)') : !(String(f.costNoOH ?? '').trim() !== '' && isFinite(b) && b > 0) ? 'Enter (b) Cost of project without OH' : 'Manager (Theresa)'),
        ...(has ? [h('span', {}, `Cost of project without OH ${RMS(b)} ${b <= 25000 ? '≤' : '>'} RM25,000 with CDP ${RMS(t.cdpSeek)} (partially customer funded)`)]
          : String(f.costNoOH ?? '').trim() !== '' && isFinite(b) && b > 0 ? [h('span', {}, 'CDP to seek RM 0.00')] : [])); } // no CDP to seek: the Manager releases it
    // ECPAR Budget Amount follows CDP to seek (once (b) Total cost of project is filled in, so CDP is a real figure)
    if (String(f.costNoOH ?? '').trim() !== '' && isFinite(+String(f.costNoOH).replace(/,/g, ''))) {
      const ep = E.ecpar(row), cur = E.g(ep, 'budget');
      if (cur === '' || cur == null || Math.abs(+cur - t.cdpSeek) > 0.004) D.update(ep.id, { 'p:budget': t.cdpSeek });
    }
  };
  let atT = 0; // typing a Project title: written back to the Application Title once typing pauses
  const set = (k, v) => { f[k] = v; if (k === 'consultant') { clearTimeout(conT); conT = setTimeout(() => { const cu = E.customerOf(row), want = String(f.consultant ?? '').trim(); if (cu && String(g(cu, 'subContractor') || '').trim() !== want) E.setCustomer(cu, 'subContractor', want || null); }, 400); } if (k === 'appType') { clearTimeout(tarT); tarT = setTimeout(() => { const cu = E.customerOf(row), want = tariffOfType(f.appType); if (cu && want && String(g(cu, 'tariff') || '') !== want) E.setCustomer(cu, 'tariff', want); }, 400); } if (k === 'appType' && !f.sstExempt && f.layout !== 'ntk') { const want = sstForType(v); if (want != null && String(f.sst ?? '') !== want) { f.sst = want; setTimeout(syncPrefixInputs, 0); } } if (refProp[k]) { clearTimeout(refT); refT = setTimeout(() => { const P = refProp[k]; if (P && String(DB.value(D.live(row.id) || row, P) ?? '').trim() !== String(f[k] ?? '').trim()) D.update(row.id, { ['p:' + P.id]: String(f[k] ?? '').trim() || null }); }, 400); } if (k === 'shortTitle') f.shortAuto = !String(v).replace(PREFIX_RE, '').trim(); if (k === 'title') { f.titleAuto = !String(v).replace(PREFIX_RE, '').trim(); clearTimeout(atT); atT = setTimeout(() => { if (!f.titleAuto) appTitleFromLt(f, row, res, f.title); }, 500); } // empty it to let Folio write it again
    if (['subsidyBV', 'cdpBV', 'submittedBy'].includes(k)) ltKeep(k, v); if (k === 'ic' && single && ltCust) E.setCustomerIc(ltCust, v); if (k === 'use' && ltCust) E.setCustomer(ltCust, 'use', v); if (k === 'scheme') D.update(E.work(row).id, { 'p:findings': v }); if (k === 'source' || k === 'feeder') D.update(E.work(row).id, { ['p:' + (k === 'source' ? 'tfSub' : 'tfFeeder')]: v }); touch(w); edited = false; drawSoon(); };
  const inp = (k, label, o = {}) => h('label', { class: 'ltf' + (o.wide ? ' wide' : ''), 'data-k': k }, h('span', {}, label),
    o.area ? h('textarea', { class: 'field ltgrow ltarea', rows: o.rows || 3, value: f[k] ?? '', oninput: e => { set(k, e.target.value); ltGrow(e.target); } }, f[k] ?? '')
      : o.opts ? h('select', { class: 'field', onchange: e => set(k, e.target.value) }, o.opts.map(([v, l]) => h('option', { value: v, selected: String(f[k]) === v ? true : null }, l)))
      : o.money ? moneyInput(f[k], v => set(k, v), label)
      : o.num || o.list ? h('input', { class: 'field', value: f[k] ?? '', inputmode: o.num ? 'decimal' : null, placeholder: '', list: o.list ? 'ltl-' + k : null, oninput: e => set(k, e.target.value) })
      // text boxes wrap and grow, so the whole value shows (one line of data: Enter does nothing)
      : h('textarea', { class: 'field ltgrow', rows: 1, value: f[k] ?? '', spellcheck: 'false', onkeydown: e => { if (e.key === 'Enter') e.preventDefault(); }, oninput: e => { const v = e.target.value.replace(/\r?\n/g, ' '); if (v !== e.target.value) e.target.value = v; set(k, v); ltGrow(e.target); } }, f[k] ?? ''),
    o.list ? h('datalist', { id: 'ltl-' + k }, o.list.map(v => h('option', { value: v }))) : null);
  f.extras = w.inputs.extras || (w.inputs.extras = []); // the Additional Items of the Connection Charge tab
  // fields that only some layouts use
  const only = (layouts, ...els) => els.map(el => { el.dataset.only = layouts; return el; });
  const vis = () => { body.querySelectorAll('[data-only]').forEach(el => { el.hidden = !el.dataset.only.split(' ').includes(f.layout); }); ltGrowAll(body); };
  const txt = () => (drawNow(), pre.value).replace(/\r?\n/g, '\r\n');
  // the BTU-… front title was set from the project type / subsidy: show it in the Short title and Project title boxes
  const syncPrefixInputs = () => { for (const k of ['shortTitle', 'title', 'sst']) { let el = null; try { el = body.querySelector(`[data-k="${k}"] .field`); } catch { return; } if (!el || el.value === (f[k] ?? '')) continue;
    const focused = document.activeElement === el, pos = focused ? el.selectionStart : 0, delta = String(f[k] ?? '').length - el.value.length;
    el.value = f[k] ?? ''; ltGrow(el); if (focused) { const q = Math.max(0, pos + delta); try { el.setSelectionRange(q, q); } catch {} } } try { body.querySelector('[data-k="shortTitle"]')?._upd?.(); } catch {} };
  // REF. NO (ECX) and Project ref are the project's own Reference No (ECX) / Project Reference No (ECPAR): one value everywhere
  const refProp = { ref: DB.propByName(DB.kpiDb(), E.REF_ECX), projectRef: DB.propByName(DB.kpiDb(), E.REF_ECPAR) };
  const realRef = v => { v = String(v ?? '').trim(); return v && !/^n\.?\/?a\.?$/i.test(v) ? v : ''; }; // N/A counts as empty
  for (const [k, P] of Object.entries(refProp)) { if (!P) continue;
    const raw = String(DB.value(row, P) ?? '').trim(), rv = realRef(raw), fv = realRef(f[k]);
    if (rv) f[k] = rv; else if (fv) D.update(row.id, { ['p:' + P.id]: fv }); else if (raw) f[k] = raw; }
  let refT = 0;
  // Type of application ⇄ the Overview's Proposed Tariff (Domestic / Commercial), for every category
  { const cu = E.customerOf(row), t = cu ? String(g(cu, 'tariff') || '') : '', at = tariffOfType(f.appType);
    if (t && at !== t) f.appType = t; // the Overview wins when they disagree (Industrial stays as typed: it is Commercial already)
    else if (!t && at && cu) E.setCustomer(cu, 'tariff', at); }
  let tarT = 0, conT = 0;
  // SST follows the type of application: Commercial / Industrial = 6%, Domestic = 0% (unless an SST relief letter is ticked)
  if (!f.sstExempt && f.layout !== 'ntk') { const want = sstForType(f.appType); if (want != null && String(f.sst ?? '') !== want) f.sst = want; }
  if ((f.autoV || 0) < 3) { f.titleAuto = true; f.shortAuto = true; f.autoV = 3; } // Project title back to Folio's once (it was front-only for a while) // every project (titles typed before the auto titles too) gets Folio's titles once; a title you type after that stays yours
  if (f.titleAuto == null) f.titleAuto = !String(f.title || '').replace(PREFIX_RE, '').trim();
  const titleBox = () => { const el = inp('title', 'Project title', { wide: true, area: true, rows: 2 });
    el.querySelector('span').append(' ', h('button', { type: 'button', class: 'ltauto', title: 'Let Folio write the Project title again', onclick: () => { f.titleAuto = true; touch(w); draw(); syncPrefixInputs(); } }, 'Auto')); return el; }; // Project title is written for you; only the Short title is typed by hand
  if (f.shortAuto == null) f.shortAuto = !String(f.shortTitle || '').replace(PREFIX_RE, '').trim(); // an older Short title you typed stays yours
  const shortBox = () => { const el = inp('shortTitle', 'Short title (max 40)'), lab = el.querySelector('span'), fld = el.querySelector('.field');
    el.classList.add('wide'); fld.maxLength = 40;
    const cnt = h('em', { class: 'ltcount' }), upd = () => { cnt.textContent = (fld.value || '').length + '/40'; };
    lab.append(' ', cnt); // no Auto: Folio keeps the front (BTU-…, work code) and you type the name and address
    fld.addEventListener('input', upd); requestAnimationFrame(upd); el._upd = upd; return el; };
  const name = () => (String(f.shortTitle || f.ref || info.title).replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Connection charge') + ' Long Text.txt';
  const body = h('div', { class: 'ltwrap' },
    h('div', { class: 'ltform' },
      h('label', { class: 'ltf wide ltlayout' }, h('span', {}, 'Layout (from the project category)'), h('select', { class: 'field', 'aria-label': 'Layout', onchange: e => { f.layout = e.target.value; touch(w); edited = false; vis(); draw(); } },
        Object.entries(LAYOUTS).map(([k, l]) => h('option', { value: k, selected: f.layout === k ? true : null }, l)))),
      h('h4', {}, 'Project'), shortBox(), inp('ref', 'REF. NO (ECX)'), inp('projectRef', 'Project ref'),
      titleBox(), inp('consultant', 'Consultant / contractor'), inp('client', 'Developer / client'), single ? inp('ic', 'IC / company no.') : null, inp('contact', 'Contact number'),
      ...only('ntk', h('label', { class: 'ltf wide' }, h('span', {}, 'NTK application type (who pays)'), h('select', { class: 'field', 'aria-label': 'NTK application type', onchange: e => {
        const t = NTK_TYPES[e.target.value]; f.ntkType = e.target.value; D.update(row.id, { ntkType: e.target.value, ntkSub: { bda: 'BDA', jkrs: 'JKR', jkrf: 'JKR', commercial: 'Commercial', mixed: 'Commercial & Residential', residential: 'Residential' }[e.target.value] }); // the NTK sub-category follows f.appType = t.appType; f.sst = f.sstExempt && e.target.value !== 'residential' ? '0' : t.sst; touch(w); edited = false;
        body.querySelectorAll('.ltform input').forEach(i => { const k = i.closest('label')?.dataset.k; if (k && f[k] != null) i.value = i.dataset.money && f[k] !== '' && !isNaN(+f[k]) ? 'RM ' + (+f[k]).toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : f[k]; }); draw(); } },
        Object.entries(NTK_TYPES).map(([k, t]) => h('option', { value: k, selected: (f.ntkType || 'commercial') === k ? true : null }, t.label))))),
      // a client with an SST relief letter pays 0% (Section 34 note); without one every type except Residential pays 6%
      ...only('ntk standard tos uos', h('label', { class: 'ltf wide ltchk' }, h('input', { type: 'checkbox', class: 'hchk', 'aria-label': 'SST relief letter attached', checked: f.sstExempt ? true : null, onchange: e => {
        f.sstExempt = e.target.checked; f.sst = e.target.checked ? '0' : f.layout === 'ntk' ? (NTK_TYPES[f.ntkType] || NTK_TYPES.commercial).sst : isResidential(row) ? '0' : '6'; touch(w); edited = false;
        const b = body.querySelector('.ltform label[data-k="sst"] input'); if (b) b.value = f.sst; draw(); } }), h('span', {}, 'SST relief letter attached (0% SST, Section 34)'))),
      h('h4', {}, 'Application'), inp('appType', 'Type of application', { list: ['Domestic', 'Commercial', 'Commercial + Residential', 'Commercial 1 (C1)', 'Industrial'] }), inp('load', 'Estimated connected load (kVA)', { num: true }),
      inp('target', 'Target date of supply'), inp('cat', 'Category'), inp('use', 'Type of use', { ph: 'e.g. DWELLING' }), inp('scheme', 'Scheme of supply', { wide: true, area: true, rows: 7 }),
      h('h4', {}, 'Costs & funding'), inp('costOH', '(a) Cost of project with OH (RM)', { money: true }), inp('costNoOH', '(b) Cost of project without OH (RM)', { money: true }), inp('sst', 'SST %', { num: true }),
      ...only('subsidy', inp('subsidy', 'Government subsidy (Domestic only)', { opts: [['auto', 'By amount (≤ RM5,000 100% · ≤ RM10,000 70%)'], ['100', '100%'], ['70', '70%'], ['none', 'No subsidy']] }), inp('subsidyBV', 'Subsidy BV no.')),
      inp('cdpBV', 'CDP BV no.'),
      // (Existing / minimum assigned load and its wording: removed from the Long Text page; the calculator's figure is used)
      ...only('tk2', h('h4', {}, 'Turnkey (TK2)'), inp('hvLen', 'HV U/G cable total length (m)', { num: true }), inp('ltOhLen', 'LT O/H line total length (m)', { num: true }), inp('ltUgLen', 'LT U/G line total length (m)', { num: true }),
        inp('material', 'Material price (RM, blank = controlled items)', { num: true }), inp('trafoKva', 'Transformer kVA (performance bond)', { num: true }), inp('bondRate', 'Bond rate (RM/kVA)', { num: true }),
        inp('bondTrafoYears', 'Transformer bond valid for'), inp('bondOtherYears', 'Other installation bond valid for')),
      h('h4', {}, 'Source of supply'), inp('source', 'Existing substation', { ph: 'e.g. P/M KG PENAN MUSLIM 2 11KV S/S (DS71115)' }), inp('scada', 'SCADA loading', { ph: 'e.g. KIDJUN 33/11KV : 26/5/2026' }), inp('feeder', 'Feeder'), ...(w.inputs.scope === 'ltnew' ? [] : [inp('r', 'R (A)', { num: true }), inp('y', 'Y (A)', { num: true }), inp('b', 'B (A)', { num: true })]),
      h('h4', {}, 'Submission'), inp('submittedBy', 'Submitted by'), inp('date', 'Date of submission'), inp('remarks', 'Remarks (blank = automatic)', { wide: true })),
    h('div', { class: 'ltout' }, sums, sof, route, relNote, warn, h('div', { class: 'lthead' }, h('b', {}, 'Preview'), h('small', {}, 'You can edit the text here before saving. Changing a field above rebuilds it.')), pre,
      h('div', { class: 'ccsave' },
        // Save: keeps the Long Text (every field and your edits to the preview) with the calculation, the same as Save Final
        h('button', { class: 'ccbtn primary ltsave', onclick: () => { if (edited && pre.value.trim()) f.text = pre.value; else delete f.text; touch(w); save(row, info, w, 'Final'); } }, icon('star', 17), h('span', {}, 'Save')),
        h('button', { class: 'ccbtn primary', onclick: () => { navigator.clipboard.writeText(txt()).then(() => toast('Copied'), () => toast('Could not copy')); } }, icon('pages', 17), h('span', {}, 'Copy')),
        navigator.share ? h('button', { class: 'ccbtn primary', onclick: () => { const file = new File([txt()], name(), { type: 'text/plain' }); (navigator.canShare && navigator.canShare({ files: [file] }) ? navigator.share({ files: [file], title: name() }) : navigator.share({ title: name(), text: txt() })).catch(() => {}); } }, icon('export', 17), h('span', {}, 'Share')) : null,
        navigator.share ? null : h('button', { class: 'ccbtn primary', onclick: () => { download(name(), txt(), 'text/plain;charset=utf-8'); E.log(row, 'Connection charge', 'Long text saved as .txt: ' + name()); toast('Saved ' + name()); } }, icon('export', 17), h('span', {}, 'Save .txt')))));
  draw(); vis();
  // a thin line between the form and the preview: drag it left or right to make one side wider (kept on this device; double-click resets)
  { const form = body.querySelector(':scope > .ltform'), out = body.querySelector(':scope > .ltout');
    if (form && out) {
      const split = h('div', { class: 'ltsplit', role: 'separator', 'aria-orientation': 'vertical', 'aria-label': 'Drag to resize the two sides', title: 'Drag to resize · double-click to reset' });
      form.after(split);
      const setF = f => { if (f) body.style.setProperty('--ltf', String(f)); else body.style.removeProperty('--ltf'); };
      try { setF(+localStorage.getItem('folio-lt-split') || 0); } catch {}
      split.addEventListener('pointerdown', e => {
        if (getComputedStyle(body).gridTemplateColumns.split(' ').length < 3) return; // one column (narrow screen): nothing to resize
        e.preventDefault(); try { split.setPointerCapture(e.pointerId); } catch {} split.classList.add('on');
        const r = body.getBoundingClientRect();
        const move = ev => { const f = Math.max(0.25, Math.min(0.75, (ev.clientX - r.left) / r.width)); setF(f.toFixed(3)); };
        const up = () => { split.classList.remove('on'); split.removeEventListener('pointermove', move); split.removeEventListener('pointerup', up); split.removeEventListener('pointercancel', up);
          try { const f = body.style.getPropertyValue('--ltf'); if (f) localStorage.setItem('folio-lt-split', f); } catch {} fitPre(); };
        split.addEventListener('pointermove', move); split.addEventListener('pointerup', up); split.addEventListener('pointercancel', up);
      });
      split.addEventListener('dblclick', () => { setF(0); try { localStorage.removeItem('folio-lt-split'); } catch {} fitPre(); });
    } }
  const sh = sheet('Long Text — ' + shortApplicants(E.splitNameIc(info.title).name), body, { done: 'Close', wide: true, onDone: () => render() });
  sh.panel.classList.add('ltfull'); { const cb = sh.panel.querySelector('header .link'); if (cb) { cb.textContent = ''; cb.classList.add('ltclose'); cb.setAttribute('aria-label', 'Close'); cb.append(h('span', { class: 'ltclose-t' }, 'Close'), icon('close', 20)); } } sh.panel.parentElement.classList.add('ltfullback'); fitPre(); const onRs = () => { if (!sh.panel.isConnected) return removeEventListener('resize', onRs); fitPre(); ltGrowAll(body); }; addEventListener('resize', onRs); ltGrowAll(body); // the whole screen; the preview shows all of its text (no box to scroll inside)
}

/** a money box: shows 'RM 3,300.00' and turns back into the plain number while you type in it */
function moneyInput(val, onval, label) {
  const raw = v => String(v ?? '').replace(/rm/i, '').replace(/[,\s]/g, '');
  const fmt = v => { const t = raw(v); return t === '' || isNaN(+t) ? String(v ?? '') : 'RM ' + (+t).toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
  const i = h('input', { class: 'field ltmoney', value: fmt(val), inputmode: 'decimal', 'aria-label': label,
    onfocus: e => { const t = raw(e.target.value); e.target.value = t !== '' && !isNaN(+t) ? String(+t) : t; }, oninput: e => onval(raw(e.target.value)), onblur: e => { e.target.value = fmt(e.target.value); } });
  i.dataset.money = '1'; return i;
}
