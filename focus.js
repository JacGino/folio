// Folio v2 — the four Focus pages (Due Today, Pending Site Survey, Rejected ECPAR, Rejected ECX).
// They are filtered views of the same project, task, survey, ECPAR and ECX records: nothing here is copied or stored twice.
// Shared layout: cover banner header → 4 metrics → records table (left) + doughnut, breakdown and Quick Actions (right).
import * as D from './data.js';
import * as DB from './db.js';
import * as E from './entities.js';
import { h, icon, menu, toast, textbox, sheet } from './ui.js';
import { formatDate, toISODate, parseDate, dateAdd, startOfDay } from './dates.js';
import { state, now as NOW, render, go, moreMenu, hasNewAlerts, longPress, exportList, download } from './app.js';
import { pageHead, printReport, pdfDate } from './views.js';
import * as C from './cols.js';
import { badge, optPill, linkedField, formModal, newProjectSheet, rejectEcparFlow, resubmitEcparFlow, approveEcparFlow, rejectEcxFlow, resubmitEcxFlow, approveEcxFlow, editRejectionFlow, yearMenuItems } from './project.js';
import { dueItems, completeItem, pickProject, logSheet, coverInto, quickBtn, quickBar, heroNav } from './home.js';
import { promptBox } from './ui.js';
import * as Inbox from './inbox.js';
import { focusExportMenu } from './pdfx.js';

const { g } = E;
const P = n => { const d = DB.kpiDb(); return d && DB.propByName(d, n); };
const dmy = v => { const d = parseDate(v); return d ? formatDate(d, 'DD/MM/YYYY') : ''; };
const today = () => toISODate(new Date(NOW()));
const SHORT = { 'Turnkey Stage 1': 'Turnkey S1', 'Turnkey Stage 2': 'Turnkey S2', 'Substation Site Enquiry': 'Substation', 'Upgrading of Supply': 'Upgrading', 'Temporary Supply': 'Temporary' };
const short = c => SHORT[c] || c;
const catPill = cats => cats.length ? optPill('Project Category', short(cats[0])) : h('span', { class: 'muted' }, '—');
const priOf = row => (P('Priority') && DB.value(row, P('Priority'))) || '';
const PRI_ICON = { High: '↑', Medium: '=', Low: '✓' };
const priPill = p => p ? badge((PRI_ICON[p] || '') + ' ' + p, { High: 'red', Medium: 'orange', Low: 'green' }[p], false) : h('span', { class: 'muted' }, '—');
const setRowProp = (row, name, v) => { const p = P(name); if (p) D.update(row.id, { ['p:' + p.id]: v }); };

// ---------- per-page state (filters stay while you move around) ----------
const ST = {};
const st = kind => ST[kind] || (ST[kind] = { tab: 'all', q: '', cat: '', pri: '', date: '', status: '', sort: 'due', show: 60, sel: new Set(), pf: [], col: null });

// =====================================================================================
// Records for each page
// =====================================================================================
const TYPE_OF = { ecx: 'ECX', ecpar: 'ECPAR', survey: 'Site Survey' };
const TASK_STATUS_MAP = { 'Not Started': 'Pending', Pending: 'Pending', 'In Progress': 'In Progress', 'On Hold': 'On Hold', Completed: 'Completed' };
function dueRecords(n) {
  return dueItems(n).map(it => {
    const type = it.kind === 'task' ? (g(it.task, 'type') || 'Other') : TYPE_OF[it.kind] || (E.reportOnly(it.cats) ? 'Report' : 'Other');
    const priority = it.kind === 'task' ? (g(it.task, 'priority') || '') : priOf(it.row);
    const status = it.kind === 'task' ? TASK_STATUS_MAP[g(it.task, 'status')] || 'Pending'
      : it.kind === 'ecpar' ? (g(E.ecparOf(it.row) || { f: {} }, 'status') === 'In Revision' ? 'In Progress' : 'Pending')
      : it.kind === 'ecx' ? 'Pending'
      : it.status === 'Estimation' ? 'In Progress' : 'Pending';
    const risk = it.days != null && it.days < 0 ? 'overdue' : it.days === 0 && status !== 'In Progress' ? 'risk' : 'track';
    const ecxNo = it.kind === 'ecx' ? (g(D.live(it.ecxId) || { f: {} }, 'number') || it.ecx) : it.ecx;
    return { ...it, id: it.key, type, priority, status, risk, no: ecxNo ? String(ecxNo).split('\n')[0] : '', cats: it.cats };
  });
}
// Due Today: one row per project; everything due for it today (the project / site survey / ECPAR and its tasks) is listed in that row
const KIND_ORDER = { survey: 0, ecpar: 1, ecx: 2, project: 3, task: 4 };
function byProject(list) {
  const m = new Map();
  for (const r of list) { const k = r.row ? r.row.id : r.id; if (!m.has(k)) m.set(k, []); m.get(k).push(r); }
  return [...m.values()].map(items => {
    items.sort((a, b) => (KIND_ORDER[a.kind] ?? 9) - (KIND_ORDER[b.kind] ?? 9));
    const p = items[0];
    return { ...p, id: 'g' + (p.row ? p.row.id : p.id), items, tasks: items.filter(i => i.kind === 'task'),
      type: items.some(i => i.type === 'Site Survey') ? 'Site Survey' : p.type, rejected: items.some(i => i.kind === 'ecpar' || i.kind === 'ecx') };
  });
}
function surveyRecords(n) {
  const dbr = DB.kpiDb(); if (!dbr) return [];
  const g0 = DB.surveyGroups(n);
  return [...g0.overdue, ...g0.today, ...(g0.upcoming || [])].map(t => {
    const s = E.surveyInfo(t.row, t, n); if (s.state === 'Completed') return null;
    const sd = parseDate(s.scheduled), t0 = startOfDay(new Date(n));
    return { id: 'sv' + t.id, row: t.row, cust: t.title, cats: t.category, no: t.ecx ? String(t.ecx).split('\n')[0] : '', title: 'Site survey – ' + (t.category.length ? short(t.category[0]) : 'project'),
      priority: priOf(t.row), status: s.state, scheduled: s.scheduled, due: t.due, days: t.days, sdays: sd ? Math.round((startOfDay(sd) - t0) / 864e5) : null, address: t.address };
  }).filter(Boolean);
}
function ecparRecords(n) {
  const t0 = startOfDay(new Date(n));
  return [...DB.ecparGroups(n).overdue, ...DB.ecparGroups(n).today].map(t => {
    const e = E.ecparOf(t.row) || { f: {} }, s = g(e, 'status');
    const status = E.ECPAR_ACTIVE.includes(s) ? s : 'Pending Revision';
    const rj = g(e, 'rejected') || (t.rejected ? toISODate(t.rejected) : null), due = rj ? dateAdd(parseDate(rj), 1, 'days') : null;
    return { id: 'ep' + t.id, row: t.row, rec: D.live(e.id), cust: t.title, cats: t.category, ref: g(e, 'ref', ''), pref: DB.projectRef(t.row),
      status, rejected: rj, due, days: due ? Math.round((startOfDay(due) - t0) / 864e5) : null, rcat: g(e, 'rcat') || '', reason: g(e, 'reason', ''), correction: g(e, 'correction', ''), remarks: g(e, 'remarks', ''), priority: priOf(t.row) };
  });
}
// the page shows the ECX card's own status: Closed only when the card says Closed; a rejected ECX that is Submitted again counts as Resubmitted
const ECX_SHOW = s => E.ecxShown(s); // Open / Rejected / Closed
function ecxRecords(n) {
  const dbr = DB.kpiDb(); if (!dbr) return [];
  const t0 = startOfDay(new Date(n)), out = [];
  for (const x of D.all('ecx', x => !!g(x, 'rejected'))) {
    const row = D.live(D.val(x, 'project')); if (!row || D.val(row, 'db') !== dbr.id) continue;
    const info = DB.kpiInfo(row, dbr, n); // a rejected project is archived straight away, but its rejected ECX stays listed here
    const status = ECX_SHOW(g(x, 'status')), active = E.ECX_ACTIVE.includes(status);
    if (status !== 'Rejected') continue; // resubmitted or closed: back in normal progress, not on this page
    const rj = g(x, 'rejected'); // no due date: the rejection ends the ECX KPI, so it is never due or overdue
    out.push({ id: 'x' + x.id, x, row, cust: info.title, cats: info.category, no: g(x, 'number', ''), appid: g(x, 'appid', ''), status, active,
      rejected: rj, due: null, days: null, rcat: g(x, 'rcat') || '', reason: g(x, 'reason', ''), correction: g(x, 'correction', ''), remarks: g(x, 'remarks', ''), priority: priOf(row) });
  }
  return out;
}

// =====================================================================================
// Page definitions
// =====================================================================================
// rejected within the last 7 days (the same rule the tabs and the summary cards use)
const LAST7 = r => !!r.rejected && (startOfDay(new Date(NOW())) - parseDate(r.rejected)) / 864e5 <= 7;
const PAGES = {
  // only what is due TODAY (overdue and coming-up items are not listed here)
  today: { title: 'Due Today', icon: 'date', desc: 'Projects and tasks due today that require your action.', records: n => byProject(dueRecords(n).filter(r => r.days === 0)), unit: 'Projects',
    tabs: [['all', 'All', null, () => true], ['survey', 'Site Survey', 'target', r => r.type === 'Site Survey'], ['rejected', 'Rejected Queue', 'xcircle', r => r.rejected]],
    metrics: rs => [['date', 'Total Due Today', rs.length, null, 'blue'], ['target', 'Site Survey', rs.filter(r => r.type === 'Site Survey').length, 'green', null, undefined, 'survey', r => r.type === 'Site Survey'], ['listcheck', 'Tasks', rs.reduce((a, r) => a + (r.tasks || []).length, 0), 'orange', null, 0, 'tasks', r => (r.tasks || []).length > 0], ['xcircle', 'Rejected Queue', rs.filter(r => r.rejected).length, 'red', null, undefined, 'rejected', r => !!r.rejected]],
    statuses: ['Pending', 'In Progress', 'On Hold'], search: r => [r.no, r.cust, ...(r.items || [r]).map(i => i.title), r.cats.join(' ')],
    dates: [['today', 'Due today', r => r.days === 0]],
    donut: { title: 'Due Today by Type', key: r => r.type, order: ['ECX', 'ECPAR', 'Site Survey', 'Report', 'Other'], colors: { ECX: '#3B82F6', ECPAR: '#E5484D', 'Site Survey': '#3FA45B', Report: '#A78BFA', Other: '#B4B2AD' } },
    bars: { title: 'Priority Breakdown', icon: 'barchart', key: r => r.priority || 'Not set', order: ['High', 'Medium', 'Low', 'Not set'], colors: { High: '#E5484D', Medium: '#E5A50A', Low: '#3FA45B', 'Not set': '#B4B2AD' } },
    cols: ['eCX & WBS No', 'Customer', 'Project Type', 'Priority', 'Due Date', 'Status'] },
  survey: { title: 'Pending Site Survey', icon: 'target', desc: 'Site survey requests that are pending action, scheduling or completion.', records: surveyRecords, unit: 'Surveys',
    tabs: [['all', 'All', null, () => true], ['to', 'To Schedule', 'date', r => r.status === 'To Schedule'], ['over', 'Overdue', 'info', r => r.status === 'Overdue']],
    metrics: rs => [['target', 'Total Pending', rs.length, null], ['date', 'To Schedule', rs.filter(r => r.status === 'To Schedule').length, 'blue', null, undefined, 'to', r => r.status === 'To Schedule'], ['okcircle', 'Scheduled', rs.filter(r => r.status === 'Scheduled').length, 'green', null, undefined, 'scheduled', r => r.status === 'Scheduled'], ['info', 'Overdue', rs.filter(r => r.status === 'Overdue').length, 'red', null, undefined, 'overdue', r => r.status === 'Overdue']],
    statuses: ['To Schedule', 'Scheduled', 'Overdue'], search: r => [r.no, r.cust, r.title, r.address, r.cats.join(' ')],
    dates: [['overdue', 'Past due date', r => r.days != null && r.days < 0], ['week', 'Survey in 7 days', r => r.sdays != null && r.sdays >= 0 && r.sdays <= 7], ['none', 'No survey date', r => !r.scheduled]],
    donut: { title: 'Site Survey by Status', key: r => r.status, order: ['To Schedule', 'Scheduled', 'Overdue'], colors: { 'To Schedule': '#3B82F6', Scheduled: '#3FA45B', Overdue: '#E5484D' } },
    bars: { title: 'By Project Category', icon: 'layers', key: r => r.cats[0] || 'No category', order: [...DB.CATEGORIES, 'No category'], label: short, colors: {} },
    cols: ['eCX & WBS No', 'Customer', 'Category', 'Priority', 'Site Survey Date', 'Status'] },
  ecpar: { title: 'Rejected ECPAR', icon: 'ecpar', desc: 'ECPAR submissions that were rejected and require review, revision or resubmission.', records: ecparRecords, unit: 'ECPAR',
    tabs: [['all', 'All', null, () => true], ['over', 'Overdue', 'info', r => r.days != null && r.days < 0]],
    metrics: rs => [['ecpar', 'Total Rejected ECPAR', rs.length, null], ['today', 'Due Today', rs.filter(r => r.days === 0).length, 'orange', null, undefined, 'today', r => r.days === 0], ['info', 'Overdue', rs.filter(r => r.days != null && r.days < 0).length, 'red', null, undefined, 'overdue', r => r.days != null && r.days < 0], ['redo', 'Rejected in the last 7 days', rs.filter(LAST7).length, null, null, null, 'week', LAST7]],
    statuses: E.ECPAR_ACTIVE, search: r => [r.ref, r.pref, r.cust, r.reason, r.correction, r.cats.join(' ')],
    dates: [['overdue', 'Overdue', r => r.days < 0], ['today', 'Due today', r => r.days === 0], ['week', 'Rejected in the last 7 days', r => r.rejected && (startOfDay(new Date(NOW())) - parseDate(r.rejected)) / 864e5 <= 7]],
    donut: { title: 'Rejected ECPAR by Status', key: r => r.status, order: E.ECPAR_ACTIVE, colors: { 'Pending Revision': '#3B82F6' } },
    cols: ['ECPAR No.', 'Customer', 'Project / Category', 'Rejection Details', 'Rejected Date', 'Due Date', 'Status'] },
  ecx: { title: 'Rejected ECX', icon: 'filex', desc: 'ECX applications that were rejected and require review or follow-up action.', records: ecxRecords, unit: 'ECX',
    tabs: [['all', 'All', null, () => true], ['week', 'This week', 'date', r => r.rejected && (startOfDay(new Date(NOW())) - parseDate(r.rejected)) / 864e5 <= 7], ['older', 'Older', 'hourglass', r => !(r.rejected && (startOfDay(new Date(NOW())) - parseDate(r.rejected)) / 864e5 <= 7)]],
    metrics: rs => { const wk = rs.filter(r => r.rejected && (startOfDay(new Date(NOW())) - parseDate(r.rejected)) / 864e5 <= 7).length, nc = rs.filter(r => !r.rcat).length; return [['filex', 'Total Rejected ECX', rs.length, null, null, rs.length], ['date', 'Rejected this week', wk, 'orange', null, rs.length, 'week', LAST7], ['hourglass', 'Older than 7 days', rs.length - wk, null, null, rs.length, 'older', r => !LAST7(r)], ['info', 'No reason category', nc, null, null, rs.length, 'norcat', r => !r.rcat]]; },
    statuses: ['Rejected'], search: r => [r.no, r.appid, r.cust, r.reason, r.correction, r.cats.join(' ')],
    dates: [['week', 'Rejected in the last 7 days', r => r.rejected && (startOfDay(new Date(NOW())) - parseDate(r.rejected)) / 864e5 <= 7]],
    donut: { title: 'Rejected ECX by Reason', key: r => r.rcat || 'Not categorised', order: [...E.ECX_REASONS, 'Not categorised'], colors: { 'Incomplete documents': '#E5484D', 'Drawing not compliant': '#E5A50A', 'Additional information required': '#F5C451', 'Revised documents required': '#A78BFA', Other: '#3B82F6', 'Not categorised': '#B4B2AD' } },
    bars: { title: 'By Project Category', icon: 'layers', key: r => r.cats[0] || 'No category', order: [...DB.CATEGORIES, 'No category'], label: short, colors: {} },
    cols: ['ECX No.', 'Customer', 'Project / Category', 'Rejection Details', 'Rejected Date', 'Status'] },
};
const CAT_COLORS = ['#3FA45B', '#F5C451', '#A78BFA', '#7BD389', '#E5A50A', '#9CC5F2', '#C9B6F2', '#E8A4A0', '#B4B2AD'];

// =====================================================================================
// The page
// =====================================================================================
export function focusScreen(kind) {
  E.ensureAll();
  const def = PAGES[kind], S = st(kind), n = NOW();
  state.ctx = { export: a => focusExportMenu(a, kind, def, [], []), more: a => pageMenu(a, kind) };
  const wrap = h('div', { class: 'wrap home focus f-' + kind });
  wrap.append(header(kind, def));
  if (!DB.kpiDb()) { wrap.append(h('section', { class: 'hcard soon' }, h('p', {}, 'Import your Notion export, or make the Planning KPI Tracker, to see this list.'))); return wrap; }
  const all = def.records(n);
  // filters other than the tab: search, category, priority, status, date
  const q = S.q.trim().toLowerCase(), dateF = def.dates.find(d => d[0] === S.date);
  const base = all.filter(r => (!q || [...def.search(r), r.row ? E.custAddress(r.row) : ''].filter(Boolean).join(' ').toLowerCase().includes(q)) && (!S.cat || r.cats.includes(S.cat)) && (!S.pri || (r.priority || 'Not set') === S.pri)
    && (!S.status || r.status === S.status) && (!dateF || dateF[2](r)) && (!S.pf.length || S.pf.every(f => r.row && C.matches(DB.kpiDb(), r.row, f, n))));
  S.tab = 'all'; // the tab chips were removed: the cards filter the list now
  const tab = def.tabs.find(t => t[0] === S.tab) || def.tabs[0];
  const sorters = { due: (a, b) => (a.days ?? 99999) - (b.days ?? 99999), cust: (a, b) => a.cust.localeCompare(b.cust), pri: (a, b) => ({ High: 0, Medium: 1, Low: 2 }[a.priority] ?? 3) - ({ High: 0, Medium: 1, Low: 2 }[b.priority] ?? 3),
    rejected: (a, b) => String(b.rejected || '').localeCompare(String(a.rejected || '')), sched: (a, b) => String(a.scheduled || '9').localeCompare(String(b.scheduled || '9')) };
  const byCol = S.col && C.comparer(DB.kpiDb(), S.col, r => r.row, n);
  const cardF = (def.metrics(base).find(m => m[6] && m[6] === S.card) || [])[7]; // the selected summary card's filter, if any
  const rows = base.filter(tab[3]).filter(cardF || (() => true)).sort((a, b) => byCol?.(a, b) || sorters[S.sort]?.(a, b) || sorters.due(a, b) || a.cust.localeCompare(b.cust));
  for (const id of [...S.sel]) if (!rows.some(r => r.id === id)) S.sel.delete(id);
  state.ctx.export = a => focusExportMenu(a, kind, def, def.metrics(base), rows); // the PDF lists what the page shows
  if (kind === 'ecpar' && Inbox.unmatchedEmails().length) wrap.append(unmatchedCard());
  wrap.append(metricsBar(def, base, S), ...(cardF ? [h('p', { class: 'muted dmnote' }, `Showing ${rows.length} ${rows.length === 1 ? 'project' : 'projects'} for this card. Tap the card again to show all.`)] : []),
    h('div', { class: 'fgrid full' }, tableCard(kind, def, S, base, rows, n))); // the charts were removed (the 4 numbers above already give the counts)
  return wrap;
}
function pageMenu(a, kind) {
  const dbr = DB.kpiDb(), props = dbr ? [{ label: 'Properties', icon: 'sliders', run: () => { const lay = layout(kind, dbr), def = PAGES[kind]; C.visibilitySheet(dbr, { page: kind, pageTitle: def.title, pageCols: [...lay.allLead, ...lay.allTail], skip: lay.skip, scope: 'focus:' + kind, scopeName: def.title }); } }] : [];
  moreMenu(a, { extra: [...props, ...(kind === 'ecpar' ? [{ label: 'Paste rejection email', icon: 'mail', run: () => pasteEmailFlow() }] : []),{ label: 'Card view (classic list)', icon: 'list', run: () => go('#/list/' + kind) }, { label: 'Open Planning KPI Tracker', icon: 'table', run: () => go('#/tracker') }] });
}

// ---------- header with the cover banner ----------
function header(kind, def) {
  const n = NOW(), alerts = DB.kpiDb() ? DB.kpiTasks(n).filter(t => t.days != null && t.days <= 0).length + E.dueTasks(n).length : 0;
  return h('header', { class: 'fhead' }, coverInto(h('div', { class: 'fcover', 'aria-hidden': 'true' })), heroNav(),
    h('div', { class: 'fhead-in' },
      h('nav', { class: 'crumbs fcrumbs', 'aria-label': 'Breadcrumb' }, h('a', { href: '#/home', 'aria-label': 'Home' }, icon('home', 16)), icon('chevr', 14), h('span', {}, def.title)),
      h('div', { class: 'ftitle' }, h('span', { class: 'fic' }, icon(def.icon, 26)), h('div', {}, h('h1', {}, def.title), h('p', {}, def.desc)))),
    h('div', { class: 'hero-a fhead-a' }, quickCard(kind),
      h('button', { class: 'hbtn glass', 'aria-label': 'More options', onclick: e => pageMenu(e.currentTarget, kind) }, icon('more', 19), hasNewAlerts() ? h('i', { class: 'hdot' }) : null)));
}

// ---------- 4 metrics ----------
// a card with a filter (the 7th item) is a button: tap it to list the projects behind the number; tap again to show all
function metricsBar(def, base, S) {
  const ms = def.metrics(base);
  // Rejected ECPAR: the Archive is a card at the end of the row (the same as the Archived card on Projects)
  const arch = def === PAGES.ecpar ? h('button', { type: 'button', class: 'kb kbbtn kbarch k-violet', title: 'Open the Rejected ECPAR Archive', onclick: () => go('#/ecpar-archive') },
    h('span', { class: 'kbi' }, icon('archive', 20)), h('span', { class: 'kbt' }, h('small', {}, 'Archived'), h('span', { class: 'kbv' }, h('b', {}, String(ecparArchiveRows().filter(r => r.n === r.of && !r.ecx).length))))) : null;
  return h('section', { class: 'kbar5 fmetrics' + (arch ? ' fm5' : ''), 'aria-label': 'Summary' }, ...ms.map(([ic, label, v, tone, _x, of, key, pred], i) => {
    const total = of ?? ms[0][2], pct = i && total ? Math.round(v / total * 100) + '%' : null, on = !!pred && S.card === key;
    const body = [h('span', { class: 'kbi' }, icon(ic, 20)),
      h('span', { class: 'kbt' }, h('small', {}, label), h('span', { class: 'kbv' }, h('b', {}, String(v)), pct ? h('em', { class: 'kch ' + (tone === 'red' ? 'red' : tone === 'green' ? 'green' : tone === 'orange' ? 'orange' : 'gray') }, pct) : null))];
    if (!pred && i === 0) return h('button', { type: 'button', class: 'kb kbbtn k-' + (tone || 'base') + (!S.card ? ' on' : ''), 'aria-pressed': String(!S.card), title: 'Show all',
      onclick: () => { S.card = null; S.show = 60; render(); } }, ...body); // the first (total) card: selected while nothing else is chosen; tap it to show everything
    if (!pred) return h('div', { class: 'kb k-' + (tone || 'base') }, ...body);
    return h('button', { type: 'button', class: 'kb kbbtn k-' + (tone || 'base') + (on ? ' on' : ''), 'aria-pressed': String(on), title: on ? 'Show all' : 'Show ' + label.toLowerCase(),
      onclick: () => { S.card = on ? null : key; S.show = 60; render(); } }, ...body);
  }), ...(arch ? [arch] : []));
}

// ---------- records table ----------
function tableCard(kind, def, S, base, rows, n) {
  const list = h('div', { class: 'flist', role: 'table', 'aria-label': def.title });
  const tabEls = def.tabs.map(([k, l, ic, f]) => h('button', { class: 'dchip' + (S.tab === k ? ' on' : ''), 'aria-pressed': S.tab === k ? 'true' : 'false', onclick: () => { S.tab = k; S.show = 60; render(); } }, ic ? icon(ic, 14) : null, l, h('span', { class: 'dcount' }, base.filter(f).length)));
  if (kind === 'ecpar') tabEls.push(h('button', { class: 'dchip ecpaste', onclick: () => pasteEmailFlow(), title: 'Record a rejection from a SAP_WFRT email you copy and paste' }, icon('mail', 14), 'Paste email'));
  S.q = ''; // the search box was removed from these pages: an old search must not keep filtering the list
  const search = textbox({ value: S.q, cls: 'hsearch-in', placeholder: { today: 'Search ECX, customer, address…', survey: 'Search project, customer, address…', ecpar: 'Search ECPAR no., customer, address…', ecx: 'Search ECX, customer, address…' }[kind], label: 'Search',
    oninput: () => { S.q = search.value; clearTimeout(search._t); search._t = setTimeout(() => refreshInPlace(kind, search), 220); } });
  const active = [S.cat && ['Category: ' + short(S.cat), () => S.cat = ''], S.pri && ['Priority: ' + S.pri, () => S.pri = ''], S.status && ['Status: ' + S.status, () => S.status = ''],
    S.date && ['Date: ' + def.dates.find(d => d[0] === S.date)[1], () => S.date = ''], S.q && ['Search: ' + S.q, () => S.q = ''],
    ...S.pf.map(f => [C.filterText(DB.kpiDb(), f), () => S.pf = S.pf.filter(x => x !== f)]), S.col && ['Sorted by ' + C.label(DB.kpiDb(), S.col.id) + (S.col.dir === 'desc' ? ' ↓' : ' ↑'), () => S.col = null]].filter(Boolean);
  const addFilter = pid => C.addFilterSheet(DB.kpiDb(), f => { S.pf = [...S.pf, f]; S.show = 60; render(); }, pid);
  const cats = [...new Set(DB.CATEGORIES.concat((P('Project Category')?.options || []).map(o => o.name)))];
  const filterMenu = a => menu(a, [
    { el: h('div', { class: 'mhead' }, 'Category') }, { label: 'All categories', checked: !S.cat, run: () => { S.cat = ''; render(); } }, ...cats.map(c => ({ label: c, checked: S.cat === c, run: () => { S.cat = c; render(); } })), '-',
    { el: h('div', { class: 'mhead' }, 'Priority') }, ...['', 'High', 'Medium', 'Low', 'Not set'].map(p => ({ label: p || 'Any priority', checked: S.pri === p, run: () => { S.pri = p; render(); } })), '-',
    { el: h('div', { class: 'mhead' }, 'Status') }, ...['', ...def.statuses].map(p => ({ label: p || 'Any status', checked: S.status === p, run: () => { S.status = p; render(); } })), '-',
    { el: h('div', { class: 'mhead' }, 'Date') }, { label: 'Any date', checked: !S.date, run: () => { S.date = ''; render(); } }, ...def.dates.map(([k, l]) => ({ label: l, checked: S.date === k, run: () => { S.date = k; render(); } })), '-',
    { el: h('div', { class: 'mhead' }, 'Sort by') }, ...sortOptions(kind).map(([k, l]) => ({ label: l, checked: S.sort === k, run: () => { S.sort = k; render(); } })), '-',
    { label: 'Filter by any property…', icon: 'plus', run: () => addFilter() }, { label: 'Clear filters', icon: 'close', run: () => clearFilters(S) }], { width: 260 });
  const shown = rows.slice(0, S.show);
  const dbr = DB.kpiDb(), lay = layout(kind, dbr);
  C.gridOf(list, [26, ...lay.lead.map(c => ({ id: c.id, w: c.w, fixed: c.fixed }))], lay.shared, [...lay.tail.map(c => ({ id: c.id, w: c.w, fixed: c.fixed })), 30]);
  const pageHead = c => h('span', { class: 'cc', role: 'columnheader' }, h('button', { class: 'chd', type: 'button', 'aria-label': c.label + ' column options', onclick: e => { e.stopPropagation(); menu(e.currentTarget, [
    { label: 'Rename column', icon: 'pencil', run: async () => { const v = await promptBox('Column name', c.label); if (v == null) return; const k = C.cfg(dbr), t = v.replace(/\s+/g, ' ').trim().slice(0, 60); if (!t || t === c.def) delete k.names[c.id]; else k.names[c.id] = t; C.save(dbr, k); render(); } },
    ...(c.lock ? [] : [{ label: 'Hide on this page', icon: 'eye', run: () => { const k = C.cfg(dbr); k.page = { ...k.page, [kind]: [...new Set([...(k.page[kind] || []), c.id])] }; C.save(dbr, k); render(); } }])], { width: 220 }); } }, h('span', {}, c.label)));
  const allChk = h('input', { type: 'checkbox', class: 'hchk', 'aria-label': 'Select all', checked: shown.length && shown.every(r => S.sel.has(r.id)) ? true : null, onchange: e => { shown.forEach(r => e.target.checked ? S.sel.add(r.id) : S.sel.delete(r.id)); render(); } });
  list.append(...[h('div', { class: 'frow fhd', role: 'row' }, h('span', { class: 'fc-chk' }, allChk), lay.lead.map(pageHead),
      lay.shared.map(c => h('span', { class: 'cc', role: 'columnheader' }, C.headCell(dbr, c, { scope: 'focus:' + kind, sort: S.col, onSort: c.p ? v => { S.col = v; render(); } : null, onFilter: addFilter }))), lay.tail.map(pageHead), h('span', { class: 'fc-act' })),
    ...shown.map(r => recordRow(kind, r, S, n, lay)),
    rows.length ? null : h('p', { class: 'hempty' }, active.length ? 'Nothing matches these filters. Clear them to see everything.' : { today: 'Nothing due today. Nice.', survey: 'No site survey is pending.', ecpar: 'No rejected ECPAR needs action.', ecx: 'No rejected ECX application here.' }[kind])].filter(Boolean));
  C.attachResizers(list, dbr, 'focus:' + kind);
  return h('section', { class: 'hcard ftable' },
    // no buttons above the table: the cards filter it, Properties and Paste email are in the ⋯ menu
    active.length ? h('div', { class: 'hchips' }, active.map(([l, c]) => h('button', { class: 'hchip', onclick: () => { c(); render(); } }, l, icon('close', 13))), h('button', { class: 'link sm', onclick: () => clearFilters(S) }, 'Clear filters')) : null,
    S.sel.size ? bulkBar(kind, S, rows, n) : null,
    list,
    h('div', { class: 'pfoot' }, h('span', {}, rows.length ? `Showing ${shown.length} of ${rows.length}` : ''), rows.length > shown.length ? h('button', { class: 'btn', onclick: () => { S.show += 100; render(); } }, 'Show more') : null));
}
/** search while typing: rebuild the metrics, table and charts, but keep the search box (and the cursor) where it is */
function refreshInPlace(kind, search) {
  const wrap = search.closest('.focus'); if (!wrap) return;
  const fresh = focusScreen(kind);
  for (const sel of ['.fmetrics', '.fgrid']) { const a = wrap.querySelector(sel), b = fresh.querySelector(sel); if (a && b) a.replaceWith(b); }
  const slot = wrap.querySelector('.fsearch .tbox'); if (slot && slot !== search) { const x = slot.nextSibling && slot.nextSibling.classList && slot.nextSibling.classList.contains('tclear') ? slot.nextSibling : null; slot.replaceWith(search); if (x) x.remove(); }
  search._placeClear && search._placeClear();
}
const clearFilters = S => { Object.assign(S, { q: '', cat: '', pri: '', status: '', date: '', tab: 'all', pf: [], col: null, card: null }); render(); };
const sortOptions = kind => [['due', 'Due date'], ['cust', 'Customer'], ['pri', 'Priority'], ...(kind === 'survey' ? [['sched', 'Survey date']] : []), ...(kind === 'ecpar' || kind === 'ecx' ? [['rejected', 'Rejected date (newest)']] : [])];
function bulkBar(kind, S, rows, n) {
  const chosen = rows.filter(r => S.sel.has(r.id));
  const btn = (ic, l, run) => h('button', { class: 'btn', onclick: run }, icon(ic, 15), l);
  const done = msg => { toast(msg); S.sel.clear(); render(); };
  const statusMenu = (a, list, set) => menu(a, list.map(s => ({ label: s, run: () => { chosen.forEach(r => set(r, s)); done(chosen.length + ' updated'); } })));
  return h('div', { class: 'hbulk' }, h('b', {}, chosen.length + ' selected'),
    kind === 'today' ? btn('check', 'Mark completed', async () => { for (const r of chosen) for (const i of (r.items || [r])) if (i.kind !== 'project') await completeItem(i, n); done(chosen.length + ' completed'); }) : null,
    kind === 'survey' ? btn('date', 'Schedule', async () => { const v = await formModal({ title: 'Schedule ' + chosen.length + ' site surveys', fields: [{ key: 'date', type: 'date', label: 'Survey date', required: true }], ok: 'Schedule' }); if (v) { chosen.forEach(r => E.scheduleSurvey(r.row, v.date)); done('Scheduled'); } }) : null,
    kind === 'survey' ? btn('check', 'Mark completed', async () => { const v = await formModal({ title: 'Mark ' + chosen.length + ' site surveys completed', fields: [{ key: 'date', type: 'date', label: 'Survey date', required: true }], ok: 'Mark completed' }); if (v) { chosen.forEach(r => E.completeSurvey(r.row, v.date, n)); done('Completed'); } }) : null,
    kind === 'ecpar' ? btn('status', 'Set status', e => statusMenu(e.currentTarget, E.ECPAR_ACTIVE, (r, s) => E.setEcparStatus(r.row, s))) : null,
    kind === 'ecx' ? btn('status', 'Set status', e => statusMenu(e.currentTarget, ['Rejected', 'Closed'], (r, s) => s === 'Closed' ? E.closeEcx(r.row, r.x) : E.setEcxStatus(r.row, r.x, s))) : null,
    h('button', { class: 'btn', onclick: () => { S.sel.clear(); render(); } }, 'Clear'));
}

// ---------- columns of each page: its own working columns around the shared tracker properties ----------
const muted = t => h('span', { class: 'muted' }, t);
// Due Date columns show the date (DD/MM/YYYY), red when late and amber when due today; Days Left shows the count
const dueCell = r => r.days == null ? muted('—') : h('span', { class: 'fdue' + (r.days < 0 ? ' late' : r.days === 0 ? ' today' : '') }, icon('date', 13), formatDate(r.due || dateAdd(startOfDay(new Date(NOW())), r.days, 'day'), 'DD/MM/YYYY'));
const PAGE_COLS = {
  // the status column already says what is due (Site Survey, Estimation, Rejected…), so only the number is shown; a task you named keeps its name
  // no eCX & WBS No column here (it is a project property: show it from Properties if you want it)
  // one row per project (everything due for it today is grouped into that row); no extra column
  today: { lead: [],
    tail: [{ k: 'pri', def: 'Priority', w: 96, cell: r => priPill(r.priority) }, { k: 'due', def: 'Due Date', w: 112, cell: dueCell },
      { k: 'status', def: 'Status', w: 132, cell: r => h('span', { class: 'fstat' }, badge(r.status, { Pending: 'blue', 'In Progress': 'yellow', 'On Hold': 'orange', Completed: 'green' }[r.status])) }] },
  survey: { lead: [],
    tail: [{ k: 'pri', def: 'Priority', w: 96, cell: r => priPill(r.priority) },
      { k: 'sdate', def: 'Site Survey Date', w: 112, cell: r => r.scheduled ? h('span', { class: r.status === 'Overdue' && r.sdays < 0 ? 'late' : '' }, dmy(r.scheduled)) : muted('—') },
      { k: 'status', def: 'Status', w: 112, cell: r => badge(r.status, undefined, false) }] },
  ecpar: { lead: [{ k: 'no', def: 'ECPAR No.', w: 136, fixed: true, cell: r => h('span', { class: 'fid' }, linkedField(r.rec || E.ecpar(r.row), { key: 'ref', label: 'ECPAR No.', mono: true, ph: 'No ECPAR no.' }) ) }],
    tail: [{ k: 'rej', def: 'Rejection Details', w: 230, cell: r => rejectionDetails(r, () => editRejectionFlow(E.ecpar(r.row), E.ECPAR_REASONS)) },
      { k: 'rdate', def: 'Rejected Date', w: 100, cell: r => r.rejected ? dmy(r.rejected) : muted('—') }, { k: 'due', def: 'Due Date', w: 104, cell: dueCell },
      { k: 'status', def: 'Status', w: 132, cell: r => badge(r.status, undefined, false) }] },
  ecx: { lead: [{ k: 'no', def: 'ECX No.', w: 136, fixed: true, cell: r => h('span', { class: 'fid' }, linkedField(r.x, { key: 'number', label: 'ECX No.', mono: true, ph: 'No ECX no.' }), r.appid ? h('small', {}, r.appid) : null) }],
    // no Due Date: an ECX rejection ends the ECX KPI (7 days from Date Assigned), unlike ECPAR's 1-day resubmission
    tail: [{ k: 'rej', def: 'Rejection Details', w: 230, cell: r => rejectionDetails(r, () => editRejectionFlow(r.x, E.ECX_REASONS)) },
      { k: 'rdate', def: 'Rejected Date', w: 100, cell: r => r.rejected ? dmy(r.rejected) : muted('—') },
      { k: 'status', def: 'Status', w: 132, cell: r => badge(r.status, undefined, false) }] } };
// the page already has its own status, due date and priority, so the project's ones are not repeated here
const SKIP_SHARED = ['Status', 'Due Date', 'Priority'];
function layout(kind, dbr) {
  const hid = C.pageHidden(dbr, kind), pc = PAGE_COLS[kind];
  const W = C.cfg(dbr).widths, mk = c => { const id = 'f:' + kind + ':' + c.k; return { ...c, id, label: C.pageLabel(dbr, id, c.def), w: W[id] || c.w, fixed: !!W[id] }; };
  const allLead = pc.lead.map(mk), allTail = pc.tail.map(mk);
  return { allLead, allTail, lead: allLead.filter(c => !hid.has(c.id)), tail: allTail.filter(c => !hid.has(c.id)),
    // every property switched on in Property visibility shows here (Days Left, ECPAR, … too); only a project column the page
    // already has under the same name (its own Status / Due Date / Priority) is left out, so it is not there twice
    // Rejected ECX is never due or overdue: no Due Date / Days Left there
    skip: [...SKIP_SHARED.filter(n => [...pc.lead, ...pc.tail].some(c => c.def === n)), ...(kind === 'ecx' ? ['Due Date', 'x:days'] : [])],
    get shared() { return C.columns(dbr, { computed: true, skip: this.skip, scope: 'focus:' + kind }); } };
}

// the columns Folio works out (Site Survey, ECPAR, ECX, Days Left), drawn as in the Projects table
function computedCell(id, row, dbr, n) {
  const t = DB.kpiInfo(row, dbr, n), rep = E.reportOnly(t.category), none = () => h('span', { class: 'muted' }, '—');
  if (id === 'x:survey') { const ss = E.surveyState(row, t); return ss === 'done' ? icon('check', 18, 'ok') : ss === 'pending' ? h('span', { class: 'muted sm' }, 'Pending') : none(); }
  if (id === 'x:ecpar') { const ep = rep ? '' : E.ecparStatus(row, t); return ep ? badge(E.ecparShown(E.ecparOf(row)), E.ecparShown(E.ecparOf(row)) === 'Closed' ? 'green' : 'blue', false) : none(); }
  if (id === 'x:ecx') { const xs = E.ecxOf(t.id); return xs.length ? String(xs.length) : none(); }
  if (id === 'x:days') { const l = DB.daysLeftLabel(t, t.days, n); return l ? h('span', { class: 'dlt ' + l.tone }, l.text) : none(); }
  return none();
}
// ---------- one row per page ----------
function recordRow(kind, r, S, n, lay) {
  const chk = h('input', { type: 'checkbox', class: 'hchk', 'aria-label': 'Select ' + r.cust, checked: S.sel.has(r.id) ? true : null, onclick: e => e.stopPropagation(), onchange: e => { e.target.checked ? S.sel.add(r.id) : S.sel.delete(r.id); render(); } });
  const tab = { today: r.tab, survey: 'survey', ecpar: 'ecpar', ecx: 'ecx' }[kind] || '';
  const open = () => go('#/project/' + r.row.id + (tab ? '/' + tab : ''));
  const more = h('button', { class: 'c-act ebtn fc-act', 'aria-label': 'Actions for ' + r.cust, onclick: e => { e.stopPropagation(); rowMenu(kind, r, e.currentTarget, n); } }, icon('more', 18));
  const dbr = DB.kpiDb();
  const pageCell = c => h('span', { class: 'cc fc fpc-' + c.k, 'data-col': c.id }, c.cell(r));
  const shared = c => { if (!c.p) return h('span', { class: 'cc cx', 'data-col': c.id, title: c.label }, computedCell(c.id, r.row, dbr, n)); const el = C.cell(dbr, c, r.row); if (C.isRefCol(c.p) || (c.p.type === 'title' && !lay.shared.some(k => C.isRefCol(k.p)))) el.append(h('button', { class: 'copen', type: 'button', 'aria-label': 'Open ' + r.cust, title: 'Open', onclick: e => { e.stopPropagation(); open(); } }, 'Open')); return el; };
  const el = h('div', { class: 'frow' + (S.sel.has(r.id) ? ' sel' : ''), role: 'row', 'data-rid': r.row.id, tabindex: '0', onclick: open, onkeydown: e => { if (e.key === 'Enter' && e.target === el) open(); } },
    h('span', { class: 'fc-chk' }, chk), ...lay.lead.map(pageCell), ...lay.shared.map(shared), ...lay.tail.map(pageCell), more);
  longPress(el, () => rowMenu(kind, r, el, n));
  return el;
}
/** reason category, reason, required correction and remarks; long text folds away */
function rejectionDetails(r, edit) {
  const extra = [r.correction && ['Correction', r.correction], r.remarks && ['Remarks', r.remarks]].filter(Boolean);
  const long = (r.reason + extra.map(x => x[1]).join(' ')).length > 90;
  const body = [h('p', {}, r.reason || h('span', { class: 'muted' }, 'No reason recorded'))];
  const more = extra.map(([k, v]) => h('p', {}, h('b', {}, k + ': '), v));
  return h('div', { class: 'rjd' + (edit ? ' rjedit' : ''), title: edit ? 'Tap to edit the rejection details' : null, onclick: edit ? async e => { if (e.target.closest('summary')) return; e.stopPropagation(); if (await edit()) render(); } : null },
    h('span', { class: 'rjc' }, icon('info', 13), r.rcat || 'Not categorised'),
    ...(long ? [h('details', { onclick: e => e.stopPropagation() }, h('summary', {}, body[0].textContent.slice(0, 70) + (body[0].textContent.length > 70 ? '…' : '')), ...body, ...more)] : [...body, ...more]));
}

// ---------- row actions ----------
const logFor = row => logSheet(row);
async function schedule(r) {
  const v = await formModal({ title: (r.scheduled ? 'Reschedule' : 'Schedule') + ' site survey · ' + r.cust, fields: [{ key: 'date', type: 'date', label: 'Survey date', value: r.scheduled || today(), required: true }, { key: 'note', type: 'long', label: 'Note' }], ok: r.scheduled ? 'Reschedule' : 'Schedule' });
  if (!v) return; E.scheduleSurvey(r.row, v.date, v.note); toast('Site survey ' + (r.scheduled ? 'rescheduled' : 'scheduled')); render();
}
async function completeSurveyFlow(r, n) {
  const v = await formModal({ title: 'Site survey completed · ' + r.cust, fields: [{ key: 'date', type: 'date', label: 'Survey date', value: r.scheduled || today(), required: true }, { key: 'findings', type: 'long', label: 'Findings' }], ok: 'Mark completed' });
  if (!v) return; E.completeSurvey(r.row, v.date, n); if (v.findings) { const w = E.work(r.row); D.update(w.id, { 'p:findings': [g(w, 'findings'), v.findings].filter(Boolean).join('\n') }); }
  toast('Site survey completed. It moves to the project history.'); render();
}
async function findingsFlow(r) {
  const v = await formModal({ title: 'Site survey findings · ' + r.cust, fields: [{ key: 'text', type: 'long', label: 'Findings', required: true }], ok: 'Save' });
  if (!v) return; E.surveyFindings(r.row, v.text); if (v.loading != null && v.loading !== '') D.update(E.work(r.row).id, { 'p:loading': v.loading }); toast('Findings saved'); render();
}
function rowMenu(kind, r, anchor, n) {
  const open = tab => go('#/project/' + r.row.id + (tab ? '/' + tab : ''));
  const items = [];
  if (kind === 'today') {
    items.push({ label: 'Open project', icon: 'expand', run: () => open(r.tab) }, { label: 'Mark completed', icon: 'check', run: async () => { for (const i of (r.items || [r])) if (i.kind !== 'project' || !r.items) await completeItem(i, n); } },
      { label: 'Priority…', icon: 'sort', run: () => menu(anchor, ['High', 'Medium', 'Low'].map(p => ({ label: p, checked: r.priority === p, run: () => { if (r.kind === 'task') D.update(r.task.id, { 'p:priority': p }); else setRowProp(r.row, 'Priority', p); render(); } }))) });
    if (r.kind === 'task') items.push({ label: 'Status…', icon: 'status', run: () => menu(anchor, ['Pending', 'In Progress', 'On Hold'].map(s => ({ label: s, checked: r.status === s, run: () => { D.update(r.task.id, { 'p:status': s }); render(); } }))) },
      { label: 'Task type…', icon: 'list', run: () => menu(anchor, E.TASK_TYPES.map(s => ({ label: s, checked: r.type === s, run: () => { D.update(r.task.id, { 'p:type': s }); render(); } }))) });
  } else if (kind === 'survey') {
    items.push({ label: r.scheduled ? 'Reschedule survey' : 'Schedule survey', icon: 'date', run: () => schedule(r) }, { label: 'Mark survey completed', icon: 'check', run: () => completeSurveyFlow(r, n) },
      { label: 'Record findings', icon: 'pencil', run: () => findingsFlow(r) }, { label: 'Priority…', icon: 'sort', run: () => menu(anchor, ['High', 'Medium', 'Low'].map(p => ({ label: p, checked: r.priority === p, run: () => { setRowProp(r.row, 'Priority', p); render(); } }))) },
      { label: 'Open project', icon: 'expand', run: () => open('survey') });
  } else if (kind === 'ecpar') {
    items.push({ label: 'Review ECPAR', icon: 'expand', run: () => open('ecpar') },
      { label: 'Edit rejection details', icon: 'pencil', run: async () => { if (await editRejectionFlow(E.ecpar(r.row), E.ECPAR_REASONS)) render(); } },
      { label: 'Resubmit ECPAR', icon: 'redo', run: async () => { if (await resubmitEcparFlow(r.row)) render(); } });
  } else {
    items.push({ label: 'Review ECX', icon: 'expand', run: () => open('ecx') },
      { label: 'Update status…', icon: 'status', run: () => menu(anchor, ['Rejected', 'Closed'].map(s => ({ label: s, checked: r.status === s, run: () => { if (s === 'Closed') E.closeEcx(r.row, r.x); else E.setEcxStatus(r.row, r.x, s); render(); } }))) },
      { label: 'Edit rejection details', icon: 'pencil', run: async () => { if (await editRejectionFlow(r.x, E.ECX_REASONS)) render(); } });
    if (r.status !== 'Closed') items.push({ label: 'Resubmit ECX', icon: 'redo', run: async () => { if (await resubmitEcxFlow(r.row, r.x)) render(); } });
  }
  items.push('-', { label: 'Log activity', icon: 'history', run: () => logFor(r.row) });
  menu(anchor, items, { width: 250 });
}

// ---------- right panel: doughnut, breakdown, quick actions ----------
function donutCard(def, base) {
  const d = def.donut, counts = Object.fromEntries(d.order.map(k => [k, 0])); for (const r of base) { const k = d.key(r); if (k in counts) counts[k]++; }
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const R = 46, C = 2 * Math.PI * R, gap = total > 1 ? 2 : 0;
  let off = 0; const segs = [];
  for (const k of d.order) { const v = counts[k]; if (!v) continue; const len = C * v / total; segs.push(`<circle cx="60" cy="60" r="${R}" fill="none" stroke="${d.colors[k]}" stroke-width="14" stroke-dasharray="${Math.max(0, len - gap)} ${C}" stroke-dashoffset="${-off}" transform="rotate(-90 60 60)"><title>${k}: ${v}</title></circle>`); off += len; }
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('viewBox', '0 0 120 120'); svg.setAttribute('class', 'donut'); svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', d.title + ': ' + d.order.map(k => k + ' ' + counts[k]).join(', '));
  svg.innerHTML = `<circle cx="60" cy="60" r="${R}" fill="none" stroke="var(--bg2)" stroke-width="14"/>` + segs.join('') + `<text x="60" y="60" text-anchor="middle" class="dn">${total}</text><text x="60" y="76" text-anchor="middle" class="du">${def.unit}</text>`;
  return h('section', { class: 'hcard fpanel' }, h('div', { class: 'chead' }, icon('date', 18), h('h2', {}, d.title)),
    h('div', { class: 'dwrap' }, svg, h('ul', { class: 'dleg' }, d.order.map(k => h('li', {}, h('i', { style: { background: d.colors[k] } }), h('span', {}, k), h('b', {}, counts[k]), h('small', {}, '(' + (total ? Math.round(counts[k] / total * 100) : 0) + '%)'))))));
}
function barsCard(def, base) {
  const b = def.bars, counts = new Map(); for (const r of base) { const k = b.key(r); counts.set(k, (counts.get(k) || 0) + 1); }
  const keys = b.order.filter(k => counts.get(k) || (def.bars.title !== 'By Project Category' && k !== 'Not categorised')), total = base.length;
  return h('section', { class: 'hcard fpanel' }, h('div', { class: 'chead' }, icon(b.icon, 18), h('h2', {}, b.title)),
    keys.length ? h('ul', { class: 'fbars' }, keys.map((k, i) => { const v = counts.get(k) || 0, pct = total ? Math.round(v / total * 100) : 0;
      return h('li', {}, h('span', { class: 'fbl' }, (b.label || (x => x))(k)), h('span', { class: 'fbt' }, h('i', { style: { width: pct + '%', background: b.colors[k] || CAT_COLORS[i % CAT_COLORS.length] } })), h('b', {}, v), h('small', {}, '(' + pct + '%)')); }))
      : h('p', { class: 'hempty' }, 'Nothing to break down yet.'));
}
function quickCard(kind) {
  const qa = quickBtn;
  const pickFrom = async (title, list) => {
    if (!list.length) { toast('Nothing in this list right now.'); return null; }
    return new Promise(res => { let chosen = null;
      const s = sheet(title, h('ul', { class: 'plpick' }, list.map(r => h('li', {}, h('button', { onclick: () => { chosen = r; s.close(); } }, h('b', {}, r.cust), h('small', {}, [r.ref || r.no || r.title, r.status].filter(Boolean).join(' · ')))))), { done: 'Cancel', float: 'lg', onDone: () => res(chosen) });
    });
  };
  const recs = () => PAGES[kind].records(NOW());
  const common = [qa('plus', 'New Project', () => newProjectSheet())];
  const logQA = qa('history', 'Log Activity', async () => { const row = await pickProject('Log activity for…'); if (row) logSheet(row); });
  let btns;
  if (kind === 'today') btns = [...common,
    qa('filex', 'Add ECX', async () => { const row = await pickProject('Add ECX to…', { fullOnly: true }); if (!row) return; const no = await promptBox('New ECX application', '', 'ECX number (you can add it later)'); if (no == null) return; E.addEcx(row, no.trim()); go('#/project/' + row.id + '/ecx'); }),
    qa('ecpar', 'Add ECPAR', async () => { const row = await pickProject('Add ECPAR to…', { fullOnly: true }); if (!row) return; if (E.ecparOf(row)) { toast('This project already has its ECPAR. Opening it.'); } else { E.ecpar(row); E.log(row, 'ECPAR', 'ECPAR record added.', { ecpar: true }); } go('#/project/' + row.id + '/ecpar'); }), logQA];
  else if (kind === 'survey') btns = [...common,
    qa('date', 'Schedule Site Survey', async () => { const r = await pickFrom('Schedule which survey?', recs().filter(x => x.status !== 'Scheduled')); if (r) schedule(r); }),
    qa('pencil', 'Update Site Survey', async () => { const r = await pickFrom('Update which survey?', recs()); if (r) menu((document.querySelector('.hbtn[aria-label="More options"]') || document.body), [{ label: r.scheduled ? 'Reschedule' : 'Schedule', icon: 'date', run: () => schedule(r) }, { label: 'Mark completed', icon: 'check', run: () => completeSurveyFlow(r, NOW()) }, { label: 'Record findings', icon: 'pencil', run: () => findingsFlow(r) }]); }), logQA];
  else if (kind === 'ecpar') btns = [
    qa('expand', 'Review ECPAR', async () => { const r = await pickFrom('Review which ECPAR?', recs()); if (r) go('#/project/' + r.row.id + '/ecpar'); }),
    qa('pencil', 'Update Revision', async () => { const r = await pickFrom('Update which ECPAR?', recs()); if (r) menu((document.querySelector('.hbtn[aria-label="More options"]') || document.body), [...E.ECPAR_ACTIVE.map(s => ({ label: 'Status: ' + s, checked: r.status === s, run: () => { E.setEcparStatus(r.row, s); render(); } })), '-', { label: 'Edit rejection details', icon: 'pencil', run: async () => { if (await editRejectionFlow(E.ecpar(r.row), E.ECPAR_REASONS)) render(); } }]); }),
    qa('redo', 'Resubmit ECPAR', async () => { const r = await pickFrom('Resubmit which ECPAR?', recs()); if (r && await resubmitEcparFlow(r.row)) render(); }), logQA];
  else btns = [
    qa('expand', 'Review ECX', async () => { const r = await pickFrom('Review which ECX?', recs().filter(x => x.status !== 'Closed')); if (r) go('#/project/' + r.row.id + '/ecx'); }),
    qa('pencil', 'Update ECX', async () => { const r = await pickFrom('Update which ECX?', recs()); if (r) menu((document.querySelector('.hbtn[aria-label="More options"]') || document.body), [...['Rejected', 'Closed'].map(s => ({ label: 'Status: ' + s, checked: r.status === s, run: () => { if (s === 'Closed') E.closeEcx(r.row, r.x); else E.setEcxStatus(r.row, r.x, s); render(); } })), '-', { label: 'Edit rejection details', icon: 'pencil', run: async () => { if (await editRejectionFlow(r.x, E.ECX_REASONS)) render(); } }]); }),
    qa('redo', 'Resubmit ECX', async () => { const r = await pickFrom('Resubmit which ECX?', recs().filter(x => x.active)); if (r && await resubmitEcxFlow(r.row, r.x)) render(); }), logQA];
  return quickBar(btns);
}

/** how many records each Focus page lists (no filters): used by the sidebar so the numbers always agree */
export function focusCounts(n) {
  const out = {};
  for (const k of Object.keys(PAGES)) { const all = PAGES[k].records(n); out[k] = all.filter(PAGES[k].tabs[0][3]).length; }
  const dbr = DB.kpiDb(); out.projects = dbr ? DB.rows(dbr.id).filter(r => !DB.kpiInfo(r, dbr, n).archived).length : 0; // the Total Projects card (archived projects not counted)
  return out;
}

// ---------------- Rejected ECPAR archive: every ECPAR rejection, by year, for the KPI review ----------------
let EA = { year: null, tile: 'all' }; // tile: which KPI card is selected (not remembered between visits)
try { const v = JSON.parse(localStorage.getItem('folio-ecpar-year') || 'null'); if (v) EA.year = v; } catch (e) {}
/** all ECPAR rejections of the tracker and of the year archives (a closed year's projects keep their history here) */
export function ecparArchiveRows() {
  const k = DB.kpiDb(); if (!k) return [];
  const dbs = [k, ...DB.yearArchives()], out = [];
  for (const d of dbs) for (const row of DB.rows(d.id)) {
    const cyc = E.ecparCycles(row); if (!cyc.length) continue;
    const info = DB.kpiInfo(row, k), ep = D.live('ep' + row.id), no = (ep && g(ep, 'ref')) || DB.refParts(row).wbs || '';
    cyc.forEach((c, i) => out.push({ row, id: row.id + ':' + i, no, ref: DB.refParts(row).ecx, cust: info.title, cats: info.category, n: i + 1, of: cyc.length, ...c,
      year: c.rejected.getFullYear(), unrec: i < cyc.length - 1 && !c.resubmitted, ecx: i === cyc.length - 1 && DB.ecxRejectedSince(row.id, c.rejected), state: i < cyc.length - 1 ? 'Not counted' : c.days == null ? 'Waiting' : c.days <= 1 ? 'Within KPI' : 'Over KPI', where: d === k ? '' : 'Archive ' + D.val(d, 'year') }));
  }
  return out.sort((a, b) => b.rejected - a.rejected);
}
export function ecparArchiveScreen() {
  const hist = ecparArchiveRows(), all = hist.filter(r => r.n === r.of && !r.ecx) /* an ECX rejected on or after the latest ECPAR rejection: the project moved on to ECX, so it is not in this archive */, years = [...new Set(all.map(r => r.year))].sort((a, b) => b - a);
  const cy = new Date(NOW()).getFullYear();
  if (EA.year == null || (EA.year !== 'all' && !years.includes(+EA.year))) EA.year = years.includes(cy) ? String(cy) : years.length ? String(years[0]) : 'all';
  const rows = EA.year === 'all' ? all : all.filter(r => r.year === +EA.year);
  const keep = () => { try { localStorage.setItem('folio-ecpar-year', JSON.stringify(EA.year)); } catch (e) {} };
  // one export for this page, from the share button and from Export in the ⋯ menu: a clean PDF report, or the CSV file
  const exportMenu = a => menu(a, [{ label: 'Export PDF', icon: 'export', run: () => pdf() }, { label: 'Download as CSV', icon: 'table', run: () => csv() }]);
  state.ctx = { export: a => exportMenu(a), more: a => moreMenu(a, { extra: [{ label: 'Back to Rejected ECPAR', icon: 'ecpar', run: () => go('#/ecpar') }, ...yearMenuItems(NOW())] }) }; // Export PDF / Download as CSV: under Export in Actions
  const pdf = () => { // the ECPAR KPI report for the year (and card) you are viewing: the same look as the Report's PDF
    const esc = v => String(v ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const one = v => String(v || '').split(/\r?\n/).map(x => x.trim()).filter(Boolean).join(' ');
    const addrP = DB.propByName(DB.kpiDb(), 'Address');
    const cust = t => { const s0 = String(t || ''), m = s0.match(/(?:^|\s)\d{1,2}\)\s/g); if (!m || m.length < 2) return esc(s0); const first = s0.replace(/^\s*\d{1,2}\)\s*/, '').split(/\s*\(|\s\d{1,2}\)\s/)[0].trim(); return esc(first) + `<small>+ ${m.length - 1} other applicant${m.length > 2 ? 's' : ''}</small>`; };
    const list = shown.slice().sort((a, b) => a.rejected - b.rejected);
    const body = list.map(r => { const rf = DB.refParts(r.row) || {}, ecx = one(rf.ecx), ep = one(rf.wbs) || r.no;
      const st = r.state === 'Within KPI' ? '<span class="t g">✓ Yes</span>' : r.state === 'Over KPI' ? '<span class="t r">✕ No</span>' : r.days == null ? '<span class="t a">Waiting</span>' : '<span class="t n">—</span>';
      return `<tr><td><b>${esc(ecx || 'N/A')}</b><small>${esc(ep || 'N/A')}</small></td><td>${cust(r.cust)}</td><td class="ad">${esc(String((addrP && DB.value(r.row, addrP)) || '—').replace(/\s*\n\s*/g, ', '))}</td><td>${esc([].concat(DB.value(r.row, DB.propByName(DB.kpiDb(), 'Project Category')) || []).join(', ') || '—')}</td><td>${pdfDate(r.rejected)}</td><td>${pdfDate(r.resubmitted)}</td><td>${E.ecparClosed(r.row) ? '<span class="t g">Closed</span>' : '<span class="t a">Open</span>'}</td><td class="num">${r.days ?? '—'}</td><td>${st}</td></tr>`; }).join('');
    const card = (l, v) => `<div class="rpc"><small>${esc(l)}</small><b>${esc(v)}</b></div>`;
    const col = pct == null ? '#8f8c86' : pct >= 90 ? '#2f7d4f' : '#c98a2e';
    const period = EA.year === 'all' ? 'All years' : 'Year ' + EA.year;
    printReport(`<div class="top"><div><h1>Rejected ECPAR Archive</h1><p>${esc(period)}${tile !== 'all' ? ' · ' + esc(TILE[tile][0]) : ''}</p></div><div class="meta">Latest ECPAR rejection of each project<br>Generated ${fmt(new Date(NOW()))}</div></div>
      <section><div class="sect"><h2>ECPAR KPI · resubmit within 1 day</h2><p>Rejection Date → Resubmission Date</p></div>
      <div class="rpcs">${card('Total Rejected ECPAR', rows.length)}${card('Resubmitted', within + over)}${card('Within 1 Day', within)}${card('Over 1 Day', over)}${card('Waiting', wait)}<div class="rpc rph"><small>ECPAR KPI</small><b style="color:${col}">${pct == null ? '—' : pct + '%'}</b> <span class="rps">${within} of ${within + over} within 1 day</span><div class="rpb"><i style="width:${pct ?? 0}%;background:${col}"></i></div></div></div>
      ${list.length ? `<table class="ep"><colgroup>${'<col>'.repeat(9)}</colgroup><thead><tr><th>Reference No</th><th>Customer</th><th>Address</th><th>Category</th><th>Rejected</th><th>Resubmitted</th><th>ECPAR Status</th><th class="num">Days</th><th>Within 1 day</th></tr></thead><tbody>${body}</tbody></table>` : '<p class="empty">No ECPAR rejections in this view.</p>'}</section>
      <p class="foot">Folio · Rejected ECPAR Archive · ${esc(period)}</p>`);
  };
  const fmt = d => d ? formatDate(d, 'DD/MM/YYYY') : '—';
  const csv = () => { const q = v => '"' + String(v ?? '').replace(/"/g, '""') + '"';
    const lines = [['ECPAR No', 'Reference No (ECX No)', 'Customer', 'Rejection', 'Rejection Date', 'Resubmission Date', 'Days', 'KPI', 'Reason Category', 'Reason'].map(q).join(','),
      ...rows.map(r => [r.no, r.ref, r.cust, r.n + ' of ' + r.of, fmt(r.rejected), r.unrec ? 'Not recorded' : fmt(r.resubmitted), r.days ?? '', r.state, r.cat, r.reason].map(q).join(','))];
    download(`ECPAR rejections ${EA.year === 'all' ? 'all years' : EA.year}.csv`, '﻿' + lines.join('\n'), 'text/csv'); };
  const within = rows.filter(r => r.state === 'Within KPI').length, over = rows.filter(r => r.state === 'Over KPI').length, wait = rows.filter(r => r.state === 'Waiting').length;
  const pct = within + over ? Math.round(within / (within + over) * 100) : null;
  const yearBtn = h('button', { class: 'hbtn glass yearbtn on', 'aria-label': 'Year', onclick: e => menu(e.currentTarget, [{ label: 'All years', checked: EA.year === 'all', run: () => { EA.year = 'all'; keep(); render(); } },
    ...years.map(y => ({ label: `${y}  (${all.filter(r => r.year === y).length})`, checked: String(EA.year) === String(y), run: () => { EA.year = String(y); keep(); render(); } }))]) }, h('span', { class: 'ybadge' }, EA.year === 'all' ? 'All' : String(EA.year)));
  // each tile is a button: tap it to list the projects behind the number; tap it again (or Rejections) to show all
  const TILE = { all: ['all rejections', rows], within: ['resubmitted within 1 day', rows.filter(r => r.state === 'Within KPI')], over: ['over 1 day', rows.filter(r => r.state === 'Over KPI')],
    kpi: ['with a KPI result', rows.filter(r => r.state === 'Within KPI' || r.state === 'Over KPI')], waiting: ['waiting for resubmission', rows.filter(r => r.state === 'Waiting')] };
  const tile = TILE[EA.tile] ? EA.tile : 'all', shown = TILE[tile][1];
  const metric = (key, ic, label, v, tone) => h('button', { type: 'button', class: 'hcard dmetric dmbtn' + (tile === key ? ' on' : ''), 'aria-pressed': String(tile === key), title: 'Show ' + TILE[key][0],
    onclick: () => { EA.tile = tile === key && key !== 'all' ? 'all' : key; render(); } }, h('span', { class: 'dmi ' + (tone || '') }, icon(ic, 18)), h('div', {}, h('small', {}, label), h('b', {}, String(v))));
  // the same table as Rejected ECPAR and the other focus pages: drag a column's edge in the header to change its width, the line under a row to change its height
  const dbr = DB.kpiDb(), cw = C.cfg(dbr, 'focus:ecarch').widths || {};
  const COLS = [['no', 'ECPAR No', 150], ['cust', 'Customer', 240], ['rej', 'Rejected', 110], ['res', 'Resubmitted', 124], ['days', 'Days', 118], ['reason', 'Reason', 280]]
    .map(([k, label, w]) => ({ id: 'x:ea-' + k, label, w: cw['x:ea-' + k] || w, fixed: !!cw['x:ea-' + k] }));
  const table = h('div', { class: 'flist eatable', role: 'table', 'aria-label': 'ECPAR rejections' });
  C.gridOf(table, [], COLS, []);
  const cellOf = (r, k) => k === 'no' ? h('span', { class: 'fid' }, h('span', { class: 'mono' }, r.no || '—'), h('small', {}, [r.ref, r.of > 1 ? `rejection ${r.n} of ${r.of}` : '', r.where].filter(Boolean).join(' · ')))
    : k === 'cust' ? r.cust : k === 'rej' ? fmt(r.rejected)
    : k === 'res' ? (r.unrec ? h('span', { class: 'muted', title: 'A later rejection came in, so this one was resubmitted, but the date was not recorded' }, 'Not recorded') : fmt(r.resubmitted))
    : k === 'days' ? h('span', { class: 'eadays' }, h('span', { class: 'dl amdone ' + (r.state === 'Within KPI' ? 'ok' : r.state === 'Over KPI' ? 'late' : '') }, r.days == null ? (r.unrec || r.ecx ? '—' : 'Waiting') : `${r.days} ${r.days === 1 ? 'day' : 'days'}`), r.state === 'Not counted' ? h('small', { class: 'eanc' }, r.ecx ? 'Moved to ECX' : 'Not in KPI') : null)
    : h('span', { class: 'eareason' }, [r.cat, r.reason].filter(Boolean).join(' — ') || '—');
  table.append(h('div', { class: 'frow fhd', role: 'row' }, ...COLS.map(c => h('span', { class: 'cc', role: 'columnheader' }, h('button', { class: 'chd', type: 'button', tabindex: '-1' }, h('span', {}, c.label))))),
    ...(shown.length ? shown.map(r => { const open = () => go('#/project/' + r.row.id + '/ecpar');
      return h('div', { class: 'frow', role: 'row', 'data-rid': r.id, tabindex: '0', onclick: open, onkeydown: e => { if (e.key === 'Enter') open(); } }, ...COLS.map(c => h('span', { class: 'cc fc', 'data-col': c.id }, cellOf(r, c.id.slice(5))))); })
      : [h('p', { class: 'hempty' }, tile !== 'all' ? `No projects ${TILE[tile][0]} in this view.` : EA.year === 'all' ? 'No ECPAR rejections yet.' : `No ECPAR rejections in ${EA.year}.`)]));
  C.attachResizers(table, dbr, 'focus:ecarch');
  return h('div', { class: 'wrap home focus ecarch' },
    pageHead('Rejected ECPAR Archive', 'The latest ECPAR rejection of each project and how fast it was resubmitted (1 day allowed), by year — for the KPI review. Closed years stay here.', 'ecpar',
      { crumb: h('span', {}, h('a', { href: '#/ecpar' }, 'Rejected ECPAR'), ' › Archive'), tools: [yearBtn] /* no round export button here: Export PDF and Download as CSV are in the ⋯ menu */ }),
    h('div', { class: 'dmetrics' }, metric('all', 'ecpar', 'Total Rejected ECPAR', rows.length), metric('within', 'okcircle', 'Resubmitted within 1 day', within, 'green'), metric('over', 'info', 'Over 1 day', over, 'red'),
      metric('kpi', 'target', 'KPI', pct == null ? '—' : pct + '%', pct == null ? '' : pct >= 90 ? 'green' : 'red'), wait ? metric('waiting', 'date', 'Waiting', wait, 'blue') : null),
    h('section', { class: 'hcard ftable' }, tile !== 'all' ? h('p', { class: 'muted dmnote' }, `Showing ${shown.length} ${shown.length === 1 ? 'project' : 'projects'}: ${TILE[tile][0]}. Tap the card again to show all.`) : null, table));
}

// ---------- ECPAR rejection emails (from the iPhone shortcut, or pasted) ----------
const emailLine = p => [p.ref, p.date ? Inbox.shortDate(p.date) : '', p.notes].filter(Boolean).join(' · ');
/** emails whose BTU number matched no project: pick the project, or dismiss */
function unmatchedCard() {
  const items = Inbox.unmatchedEmails();
  return h('section', { class: 'hcard emailwait', 'aria-label': 'Rejection emails not matched' },
    h('h3', {}, icon('mail', 16), items.length === 1 ? '1 rejection email did not match a project' : `${items.length} rejection emails did not match a project`),
    h('p', { class: 'muted' }, 'No project has this Project Reference (ECPAR No). Choose the project, or dismiss the email.'),
    items.map(it => h('div', { class: 'ewrow' }, h('span', { class: 'ewtx' }, emailLine(it)),
      h('span', { class: 'ewact' },
        h('button', { class: 'gbtn primary', onclick: async () => { const row = await pickProject('Record ' + it.ref + ' rejection on…', { all: true }); if (!row) return; await Inbox.resolveUnmatched(it, row); toast('ECPAR rejected: ' + DB.title(row)); render(); } }, 'Choose project'),
        h('button', { class: 'gbtn', onclick: async () => { await Inbox.resolveUnmatched(it, null); toast('Email dismissed.'); render(); } }, 'Dismiss')))));
}
/** paste one or more SAP_WFRT rejection emails (ones that came before the shortcut, or without it) */
export function pasteEmailFlow() {
  const box = textbox({ multiline: true, cls: 'field gtext ewpaste', label: 'Email text', placeholder: '' });
  const out = h('div', { class: 'muted ewout', role: 'status' });
  let found = [];
  const closedNote = row => { const i = DB.kpiInfo(row, DB.kpiDb(), NOW()); return i.archived ? ' (archived — it will be taken out of the archive)' : ''; };
  const read = () => {
    found = Inbox.parseEmails(box.value).map(p => ({ p, row: Inbox.findProject(p.ref) }));
    out.replaceChildren(...(!box.value.trim() ? [h('p', {}, 'Copy the whole email in Mail or Outlook, then paste it here. You can paste several emails one after another.')]
      : !found.length ? [h('p', {}, 'No BTU number found in this text.')]
      : found.map(({ p, row }) => h('p', {}, `${p.ref} · rejected ${p.date ? Inbox.shortDate(p.date) : '(no date — today)'}${p.notes ? ' · ' + p.notes : ''} → ${row ? DB.title(row) + closedNote(row) : 'no project with this Project Reference (you will choose one)'}`))));
  };
  box.addEventListener('input', read); read();
  const s = sheet('Paste rejection email', h('div', { class: 'ewsheet' }, box, out,
    h('button', { class: 'btn primary block', onclick: async () => {
      if (!found.length) { toast('Paste the rejection email first.'); return; }
      const done = [], already = [];
      for (const { p, row } of found) {
        let r = row; if (!r) { r = await pickProject('Record ' + p.ref + ' rejection on…', { all: true }); if (!r) continue; }
        (Inbox.recordRejection(r, p) === 'already' ? already : done).push(p.ref + ' ' + DB.title(r));
      }
      s.close(); render();
      toast([done.length ? 'ECPAR rejected: ' + done.join(', ') : '', already.length ? 'Already recorded: ' + already.join(', ') : ''].filter(Boolean).join(' · ') || 'Nothing recorded.', 6000);
    } }, 'Record rejection')), { done: 'Cancel', float: 'lg' });
}
