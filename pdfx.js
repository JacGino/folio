// Folio v2 — PDF and CSV exports for the Projects page (Total Projects) and one project (Project Detail).
// Same look as the Report PDF: white page, brown table header, ECX No over ECPAR No, portrait-safe.
import * as DB from './db.js';
import * as E from './entities.js';
import * as K from './kpi.js';
import { menu, toast } from './ui.js';
import { formatDate, parseDate } from './dates.js';
import { now as NOW, download, state } from './app.js';
import { projectScreen } from './project.js';
import { printReport, pdfDate } from './views.js';

const esc = v => String(v ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const one = v => String(v || '').split(/\r?\n/).map(x => x.trim()).filter(Boolean).join(' ');
const dm = d => d ? formatDate(d, 'DD/MM/YYYY') : '';
const refs = row => { const r = DB.refParts(row) || {}; return { ecx: one(r.ecx), ecpar: one(r.wbs) }; };
const refCell = rf => `<td><b>${esc(rf.ecx || 'N/A')}</b><small>${esc(rf.ecpar || 'N/A')}</small></td>`;
const addrOf = row => { const p = DB.propByName(DB.kpiDb(), 'Address'); return String((p && DB.value(row, p)) || '').replace(/\s*\n\s*/g, ', '); };
const shortName = t => { const s0 = String(t || ''), m = s0.match(/(?:^|\s)\d{1,2}\)\s/g); if (!m || m.length < 2) return { name: s0, more: 0 }; const first = s0.replace(/^\s*\d{1,2}\)\s*/, '').split(/\s*\(|\s\d{1,2}\)\s/)[0].trim(); return { name: first, more: m.length - 1 }; };
const cust = t => { const c = shortName(t); return esc(c.name) + (c.more ? `<small>+ ${c.more} other applicant${c.more > 1 ? 's' : ''}</small>` : ''); };
const tone = v => /closed|approved|completed|done|yes|on track/i.test(v) ? 'g' : /rejected|overdue|no\b/i.test(v) ? 'r' : /resubmitted|waiting|pending|due|amend|open/i.test(v) ? 'a' : /submitted|progress/i.test(v) ? 'b' : /not applicable|none|—|archived/i.test(v) ? 'n' : 'k';
const word = v => `<span class="t ${tone(v)}">${esc(v)}</span>`;
const card = (l, v, sub = '') => `<div class="rpc"><small>${esc(l)}</small><b>${esc(v)}</b>${sub ? ` <span class="rps">${esc(sub)}</span>` : ''}</div>`;
const XCSS = `<style>
#ccprint .keep{break-inside:avoid;page-break-inside:avoid} #ccprint table+table{margin-top:0}
#ccprint .pj col:nth-child(1){width:13%} #ccprint .pj col:nth-child(2){width:14%} #ccprint .pj col:nth-child(3){width:17%} #ccprint .pj col:nth-child(4){width:10%} #ccprint .pj col:nth-child(n+5):nth-child(-n+7){width:8%} #ccprint .pj col:nth-child(8){width:8%} #ccprint .pj col:nth-child(9){width:9%} #ccprint .pj col:nth-child(10){width:5%} #ccprint .pj.pja col:nth-child(8){width:5%} #ccprint .pj.pja col:nth-child(9){width:8%} #ccprint .pj.pja col:nth-child(10){width:9%} #ccprint .pj th{white-space:normal}
#ccprint .pd section+section{break-before:auto;margin-top:14px} #ccprint .pd .sect,#ccprint .pd .rpcs{break-after:avoid}
#ccprint .kvg{border-top:1px solid #e6e3de} #ccprint .kr{display:grid;grid-template-columns:24% 1fr;gap:10px;padding:6px 0;border-bottom:1px solid #e6e3de;break-inside:avoid} #ccprint .kr>span{color:#8f8c86;font-size:8pt} #ccprint .kr>div{font-size:9pt;overflow-wrap:anywhere}
#ccprint .st th:nth-child(1){width:60%} #ccprint .eh th:nth-child(1){width:6%} #ccprint .eh th:nth-child(3){width:38%} #ccprint .xh th:nth-child(5){width:38%}
@container rp (max-width: 820px){ #ccprint .pj col:nth-child(1){width:14%} #ccprint .pj col:nth-child(2){width:13%} #ccprint .pj col:nth-child(3){width:15%} #ccprint .pj col:nth-child(10){width:7%} #ccprint .pj.pja col:nth-child(10){width:9%} #ccprint .kr>span{font-size:7pt} #ccprint .kr>div{font-size:8pt} }
</style>`;
const fname = s => s.replace(/[\\/:*?"<>|]+/g, '-');
const q = v => { const t = String(v ?? ''); return /[",\r\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
const statusOf = f => f.archived && !f.done ? 'Archived' : f.state; // Completed / Overdue / Due ≤ 2 Days / On Track

/** Projects page: every project counted in Total Projects (the year picker applies) */
export function projectsExportMenu(anchor, rows, label, title = 'Total Projects') {
  menu(anchor, [{ label: 'Export PDF', icon: 'export', run: () => projectsPdf(rows, label, title) }, { label: 'Export Excel (CSV)', icon: 'table', run: () => projectsCsv(rows, label, title) }]);
}
function factsOf(rows) {
  const n = NOW();
  return rows.map(r => K.facts(r, n)).sort((a, b) => (a.assigned || 0) - (b.assigned || 0) || String(a.title).localeCompare(b.title));
}
function projectsPdf(rows, label, title = 'Total Projects') {
  const fs = factsOf(rows), n = NOW();
  const cnt = k => fs.filter(f => statusOf(f) === k).length, done = cnt('Completed'), over = cnt('Overdue'), open = fs.length - done, arch = /^Archived/.test(title);
  const rej = fs.filter(f => f.status === 'Rejected').length, late = fs.filter(f => f.within === false).length, fin = fs.filter(f => f.done && f.status !== 'Rejected').length;
  const pct = v => fs.length ? Math.round(v / fs.length * 100) + '%' : '';
  const lead = f => `${refCell(refs(f.row))}<td>${cust(f.title)}</td><td class="ad">${esc(addrOf(f.row) || '—')}</td><td>${esc(f.cats.join(', ') || 'Other')}</td><td>${pdfDate(f.assigned)}</td><td>${pdfDate(f.due)}</td><td>${pdfDate(f.completed)}</td>`;
  const astat = f => f.status === 'Rejected' ? 'Rejected' : f.done ? 'Completed' : 'Archived';
  const body = fs.map(f => arch
    ? `<tr>${lead(f)}<td class="num">${f.turnaround ?? '—'}</td><td>${f.within == null ? '<span class="t n">—</span>' : f.within ? '<span class="t g">✓ Yes</span>' : '<span class="t r">✕ No</span>'}</td><td>${word(astat(f))}</td></tr>`
    : `<tr>${lead(f)}<td>${word(f.stage)}</td><td>${word(statusOf(f))}</td><td class="num">${f.done ? 100 : f.progress ?? 0}%</td></tr>`).join('');
  const thead = arch ? '<th class="num">Days</th><th>Within 7 days</th><th>Status</th>' : '<th>Stage</th><th>Status</th><th class="num">Progress</th>';
  printReport(XCSS + `<div class="top"><div><h1>${esc(title)}</h1><p>${esc(label)}</p></div><div class="meta">${arch ? 'Archived projects' : 'Projects page'}<br>Generated ${dm(new Date(n))}</div></div>
    <section><div class="sect"><h2>Projects</h2><p>Sorted by Date Assigned</p></div>
    <div class="rpcs">${arch ? card('Total Archived', fs.length) + card('Overdue', late, pct(late)) + card('Rejected', rej, pct(rej)) + card('Completed', fin, pct(fin)) + card('KPI within 7 days', fs.filter(f => f.within != null).length ? Math.round(fs.filter(f => f.within).length / fs.filter(f => f.within != null).length * 100) + '%' : '—') : card('Total Projects', fs.length) + card('In Progress', open) + card('Completed', done) + card('Overdue', over) + card('Completed rate', fs.length ? Math.round(done / fs.length * 100) + '%' : '—')}</div>
    ${fs.length ? `<table class="pj${arch ? ' pja' : ''}"><colgroup>${'<col>'.repeat(10)}</colgroup><thead><tr><th>Reference No</th><th>Customer</th><th>Address</th><th>Category</th><th>Assigned</th><th>Due</th><th>Completed</th>${thead}</tr></thead><tbody>${body}</tbody></table>` : '<p class="empty">No projects.</p>'}</section>
    <p class="foot">Folio · ${esc(title)} · ${esc(label)}</p>`);
}
function projectsCsv(rows, label, title = 'Total Projects') {
  const fs = factsOf(rows), name = fname(title.replace(/ · /g, ' - ') + ' ' + label);
  const lines = [[title], ['Period', label], ['Generated', dm(new Date(NOW()))], [],
    ['ECX No', 'ECPAR No', 'Customer', 'Address', 'Category', 'Date Assigned', 'Due Date', 'Date Completed', 'Stage', 'Status', 'Progress (%)'],
    ...fs.map(f => { const rf = refs(f.row); return [rf.ecx, rf.ecpar, f.title, addrOf(f.row), f.cats.join(', '), dm(f.assigned), dm(f.due), dm(f.completed), f.stage, statusOf(f), f.progress ?? 0]; })];
  download(name + '.csv', '\ufeff' + lines.map(r => r.map(q).join(',')).join('\r\n'), 'text/csv;charset=utf-8'); toast('Saved ' + name + '.csv');
}

/** Project Detail: this customer's project only */
export function projectExportMenu(anchor, row) {
  menu(anchor, [{ label: 'Export PDF', icon: 'export', run: () => completeProjectPdf(row) }]);
}

/** the complete Project Detail: every tab of the project, each card with all its fields, read from the screens themselves (so every category's own cards are included) */
const TAB_NAMES = { overview: 'Overview', tasks: 'Tasks', survey: 'Site Survey', ecpar: 'ECPAR', ecx: 'ECX', docs: 'Documents', log: 'Activity Log' };
const clean = t => String(t || '').replace(/\u00a0/g, ' ').replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();
const valText = t => { const v = clean(t).replace(/\n/g, ' · '); return !v || /^(empty|choose…|choose\.\.\.|—)$/i.test(v) ? '—' : v; };
const isEmpty = el => el.matches('.empty') || !!el.querySelector('.fv.empty,.val.empty');
function kvVal(kv, lab) { // the value part of a label / value row: empty fields show their hint text on screen, here a dash
  const parts = [...kv.children].filter(c => c !== lab);
  const txt = parts.map(p => { if (p.matches('.c-act,.ebtn')) return ''; const sw = p.matches('[role=switch]') ? p : p.querySelector('[role=switch]'); if (sw) return sw.getAttribute('aria-checked') === 'true' ? 'Yes' : 'No'; const sub = [...p.querySelectorAll('.fv,.val')]; if (sub.length) return sub.map(x => x.matches('.empty') ? '' : clean(x.innerText)).filter(Boolean).join(' · ');
    return isEmpty(p) ? '' : clean(p.innerText); }).filter(Boolean).join(' · ');
  return valText(txt);
}
function readTab(row, tab) {
  const w = projectScreen(row.id, tab), box = document.createElement('div'); box.dataset.nocurve = '1';
  box.style.cssText = 'position:fixed;left:-12000px;top:0;width:900px;pointer-events:none'; // off screen but laid out, so the text reads as on screen
  box.append(w); document.body.append(box);
  try {
    const body = w.querySelector('.pbody'); if (!body) return [];
    return [...body.querySelectorAll('section.hcard')].filter(sec => !sec.parentElement.closest('section.hcard')).map(sec => {
      const h3 = sec.querySelector('h3, .phbar .ph'); // several ECX applications: the title is the ECX number field
      let title = '', note = '';
      if (h3 && !h3.matches('h3')) { title = h3.querySelector('.fv,.val') ? (h3.querySelector('.fv.empty,.val.empty') ? 'ECX application' : clean(h3.querySelector('.fv,.val').innerText)) : clean(h3.innerText).split('\n')[0]; }
      else if (h3) { const kids = [...h3.childNodes]; title = clean(kids.filter(k => k.nodeType === 3).map(k => k.textContent).join(' ')); note = kids.filter(k => k.nodeType === 1 && k.tagName !== 'svg' && k.tagName !== 'BUTTON').map(k => clean(k.innerText)).filter(Boolean).join(' · ');
        if (!title) title = clean(h3.innerText).split('\n')[0]; }
      const picked = [...sec.querySelectorAll('.kv, h4, .trow, li, p.hempty, .ccsum, table')].filter(el => el !== h3 && !(h3 && h3.contains(el)) && !el.closest('h3') && !el.closest('button.hnew'));
      const top = picked.filter(el => !picked.some(o => o !== el && o.contains(el)));
      const items = top.map(el => {
        if (el.matches('.kv')) { const l = el.querySelector('.kl'); const lab = clean(l ? l.innerText : ''); return { t: 'kv', l: lab, v: kvVal(el, l) }; }
        if (el.matches('h4')) return { t: 'sub', v: clean(el.innerText) };
        if (el.matches('.trow')) return { t: el.matches('.thd') ? 'th' : 'tr', cells: [...el.children].map(c => clean(c.innerText).replace(/\n/g, ' · ')) };
        if (el.matches('p.hempty')) return { t: 'empty', v: clean(el.innerText) };
        if (el.matches('table')) return { t: 'table', rows: [...el.rows].map(r => [...r.cells].map(c => clean(c.innerText).replace(/\n/g, ' · '))) };
        return { t: 'li', v: clean(el.innerText).replace(/\n/g, ' · ') };
      }).filter(i => i.t !== 'li' || i.v);
      return { title: title || 'Details', note, items };
    }).filter(sc => sc.items.length);
  } finally { box.remove(); }
}
// a card as separate blocks, so its title can be kept on the same page as its first rows (iPhone ignores "keep with next")
function cardBlocks(sc) {
  const out = []; let tbl = null;
  const flushT = () => { if (tbl) { const cols = Math.max(0, ...tbl.map(r => r.cells.length)); const keep = [...Array(cols).keys()].filter(i => tbl.some(r => r.cells[i]) || tbl.head?.[i]);
    out.push(`<table class="ct"><thead><tr>${keep.map(i => `<th>${esc(tbl.head?.[i] || '')}</th>`).join('')}</tr></thead><tbody>${tbl.map(r => `<tr>${keep.map(i => `<td>${esc(r.cells[i] || '')}</td>`).join('')}</tr>`).join('')}</tbody></table>`); tbl = null; } };
  for (const it of sc.items) {
    if (it.t === 'kv') { flushT(); out.push(`<div class="kr"><span>${esc(it.l)}</span><div>${esc(it.v)}</div></div>`); }
    else if (it.t === 'sub') { flushT(); out.push(`<h4>${esc(it.v)}</h4>`); }
    else if (it.t === 'th') { flushT(); tbl = []; tbl.head = it.cells; }
    else if (it.t === 'tr') { if (!tbl) { tbl = []; tbl.head = []; } tbl.push({ cells: it.cells }); }
    else if (it.t === 'table') { flushT(); const [hd, ...rs] = it.rows; tbl = rs.map(c => ({ cells: c })); tbl.head = hd; flushT(); }
    else if (it.t === 'empty') { flushT(); out.push(`<p class="empty">${esc(it.v)}</p>`); }
    else { flushT(); out.push(`<div class="li">${esc(it.v)}</div>`); }
  }
  flushT();
  return out;
}
/** a card; pre = a heading to keep with it (the tab name). Short cards never split; a long one keeps its title with its first rows */
function cardHtml(sc, pre = '') {
  const blocks = cardBlocks(sc), h3 = `<h3>${esc(sc.title)}${sc.note ? ` <small>${esc(sc.note)}</small>` : ''}</h3>`;
  const size = blocks.reduce((a, b) => a + 1 + b.replace(/<[^>]+>/g, '').length / 110 + (b.startsWith('<table') ? (b.match(/<tr>/g) || []).length : 0), 0);
  // a heading moving to a new page also takes its card; a header like "Tasks" never stays alone at the bottom
  if (size <= 22) return `<div class="keep">${pre}<div class="pc">${h3}${blocks.join('')}</div></div>`;
  const n = blocks[0] && blocks[0].startsWith('<table') ? 1 : Math.min(3, blocks.length);
  return `<div class="keep">${pre}<div class="pc pco">${h3}${blocks.slice(0, n).join('')}</div></div><div class="pc pcc">${blocks.slice(n).join('')}</div>`;
}
/** the step tracker exactly as the project page shows it (steps, which is done / current / next, Archived) */
function readTracker(row) {
  const w = projectScreen(row.id, 'overview'), box = document.createElement('div'); box.dataset.nocurve = '1';
  box.style.cssText = 'position:fixed;left:-12000px;top:0;width:900px;pointer-events:none';
  box.append(w); document.body.append(box);
  try { return [...w.querySelectorAll('.ptrack > li')].map(li => ({ st: li.classList.contains('parch') ? (li.classList.contains('on') ? 'arch' : 'later') : ['done', 'now', 'next'].find(c => li.classList.contains(c)) || 'later',
    name: clean(li.querySelector('.ptn')?.textContent), short: clean(li.querySelector('.pts-s')?.textContent) })); }
  finally { box.remove(); }
}
const themeRgb = () => { const t = document.createElement('i'); t.style.cssText = 'position:fixed;left:-99px;background:var(--btnc, #8a7a66)'; document.body.append(t); const c = getComputedStyle(t).backgroundColor; t.remove(); const m = c.match(/[\d.]+/g) || [138, 122, 102]; return m.slice(0, 3).map(Number); };
const mixHex = (c, pct, w = [255, 255, 255]) => '#' + c.map((v, i) => Math.round(v * pct + w[i] * (1 - pct)).toString(16).padStart(2, '0')).join('');
function trackerHtml(steps) {
  const tc = themeRgb(), col = { done: [mixHex(tc, .55), '#fff'], now: [mixHex(tc, 1), '#fff'], next: [mixHex(tc, .18), '#1c1b19'], later: ['#fff', '#8f8c86'], arch: ['#111111', '#fff'] };
  return `<ol class="trk">${steps.map(x => `<li class="${x.st}" style="background:${col[x.st][0]}!important;color:${col[x.st][1]}!important"><span class="tl">${x.st === 'done' || x.st === 'arch' ? '✓ ' : ''}${esc(x.name)}</span><span class="ts">${esc(x.short || x.name)}</span></li>`).join('')}</ol>`;
}
function completeProjectPdf(row) {
  const n = NOW(), f = K.facts(row, n), rf = refs(row), info = f.info, saved = state.ctx;
  const tabs = ['overview', 'tasks', ...(E.needsSurvey(info.category) ? ['survey'] : []), ...(f.rep ? [] : ['ecpar']), 'ecx', 'docs', 'log'];
  let parts;
  try { parts = tabs.map(t => ({ t, cards: readTab(row, t) })); } finally { state.ctx = saved; }
  let steps = ''; try { steps = trackerHtml(readTracker(row)); } finally { state.ctx = saved; } // the same step tracker as the project page
  const dd = v => v + (v === 1 ? ' day' : ' days'); const kpiTxt = f.turnaround != null ? dd(f.turnaround) : f.dueDays != null && !f.done ? (f.dueDays < 0 ? dd(-f.dueDays) + ' overdue' : dd(f.dueDays) + ' left') : '—';
  const css = `<style>
    #ccprint .keep{break-inside:avoid;page-break-inside:avoid}
    #ccprint .pc{border:1px solid #e6e3de;border-radius:10px;padding:10px 12px;margin:0 0 10px}
    #ccprint .pc.pco{border-bottom:0;border-radius:10px 10px 0 0;margin-bottom:0;padding-bottom:2px} #ccprint .pc.pcc{border-top:0;border-radius:0 0 10px 10px;padding-top:0}
    #ccprint .pc .kr,#ccprint .pc .li,#ccprint .pc tr{break-inside:avoid;page-break-inside:avoid}
    #ccprint .pc h3{font-size:10.5pt;margin:0 0 6px} #ccprint .pc h3 small{font-weight:500;color:#8f8c86;font-size:8pt}
    #ccprint .pc h4{font-size:8.5pt;margin:8px 0 3px;color:#55534e}
    #ccprint .pc .kr{grid-template-columns:34% 1fr;padding:4px 0;border-bottom:1px solid #e6e3de} #ccprint .pc .kr:last-child{border-bottom:0}
    #ccprint .pc .li{padding:4px 0;border-bottom:1px solid #f0eee9;font-size:8.5pt} #ccprint .pc .li:last-child{border-bottom:0}
    #ccprint .pc table.ct{table-layout:auto} #ccprint .pc table.ct td{font-size:8pt}
    #ccprint .tabh{font-size:13pt;margin:14px 0 8px;padding-bottom:4px;border-bottom:2px solid #8a6b52}
    #ccprint .trk{list-style:none;margin:0 0 12px;padding:0;display:flex;align-items:stretch;filter:none}
    #ccprint .trk li{flex:1 1 0;min-width:0;display:flex;align-items:center;justify-content:center;height:24px;margin-left:-6px;padding:0 8px 0 14px;font-size:7.5pt;font-weight:600;white-space:nowrap;overflow:hidden;
      clip-path:polygon(0 0,calc(100% - 8px) 0,100% 50%,calc(100% - 8px) 100%,0 100%,8px 50%);-webkit-print-color-adjust:exact;print-color-adjust:exact}
    #ccprint .trk li:first-child{margin-left:0;padding-left:10px;border-radius:999px 0 0 999px;clip-path:polygon(0 0,calc(100% - 8px) 0,100% 50%,calc(100% - 8px) 100%,0 100%)}
    #ccprint .trk li:last-child{border-radius:0 999px 999px 0;clip-path:polygon(0 0,100% 0,100% 100%,0 100%,8px 50%)}
    #ccprint .trk li.later{box-shadow:inset 0 0 0 1px #e6e3de} #ccprint .trk .tl,#ccprint .trk .ts{overflow:hidden;text-overflow:ellipsis} #ccprint .trk .ts{display:none}
    @container rp (max-width: 820px){ #ccprint .pc h3{font-size:9.5pt} #ccprint .trk .tl{display:none} #ccprint .trk .ts{display:inline} #ccprint .trk li{font-size:7pt} }
  </style>`;
  const body = parts.filter(p => p.cards.length).map(p => p.cards.map((c, i) => cardHtml(c, i ? '' : `<h2 class="tabh">${esc(TAB_NAMES[p.t])}</h2>`)).join('')).join(''); // each tab name stays with its first card
  printReport(XCSS + css + `<div class="pd"><div class="top"><div><h1>${cust(f.title)}</h1><p>${esc(rf.ecx || 'N/A')} · ${esc(rf.ecpar || 'N/A')} · ${esc(f.cats.join(', ') || 'Other')}${E.subOf(row) ? ' · ' + esc(E.subOf(row)) : ''}</p></div><div class="meta">Project Detail · ${word(statusOf(f))}<br>Generated ${dm(new Date(n))}</div></div>
    <section><div class="rpcs">${card('Status', info.status || '—')}${card('Stage', f.stage)}${card('Date Assigned', dm(f.assigned) || '—')}${card('Due Date', dm(f.due) || '—')}${card('KPI (7 days)', kpiTxt)}${card('Progress', (f.done ? 100 : f.progress ?? 0) + '%')}</div>${steps}</section>
    ${body}
    <p class="foot">Folio · Project Detail · ${esc(shortName(f.title).name)} · Connection Charge: see its Budgetary Estimate PDF</p></div>`);
}
function projectPdf(row) {
  const n = NOW(), f = K.facts(row, n), rf = refs(row), info = f.info;
  const ms = E.milestones(row, info);
  const g = (x, k) => E.g(x, k);
  // details
  const kv = (l, v) => `<div class="kr"><span>${esc(l)}</span><div>${v}</div></div>`;
  const surveyTxt = f.ev.survey ? pdfDate(f.ev.survey) + ' <span class="t g">Done</span>' : f.ev.surveyPlan ? 'Planned ' + pdfDate(f.ev.surveyPlan) : f.surveyState === 'done' ? '<span class="t g">Done</span>' : f.surveyState === 'pending' ? '<span class="t a">Pending</span>' : '—';
  const kpiTxt = f.turnaround != null ? `${f.turnaround} days ${f.within ? '<span class="t g">✓ Within 7 days</span>' : '<span class="t r">✕ Over 7 days</span>'}` : f.dueDays != null && !f.done ? (f.dueDays < 0 ? `<span class="t r">${-f.dueDays} days overdue</span>` : `${f.dueDays} days left`) : '—';
  const details = kv('Customer', esc(f.title)) + kv('Address', esc(addrOf(row) || '—')) + kv('Category', esc(f.cats.join(', ') || 'Other')) + kv('ECX No', esc(rf.ecx || 'N/A')) + kv('ECPAR No', esc(rf.ecpar || 'N/A'))
    + kv('Date Assigned', pdfDate(f.assigned)) + kv('Due Date', pdfDate(f.due)) + kv('Date Completed', pdfDate(f.completed)) + kv('Site Survey', surveyTxt) + kv('KPI (7 days)', kpiTxt);
  // progress steps
  const steps = ms.map(m => `<tr><td>${esc(m.label)}</td><td class="num">${m.pct}%</td><td>${m.done ? '<span class="t g">Done</span>' : m.pct ? '<span class="t a">In progress</span>' : '<span class="t n">Not yet</span>'}</td></tr>`).join('');
  // ECPAR history
  const cyc = f.rep ? [] : E.ecparCycles(row);
  const ep = E.ecparOf(row);
  const epHead = ep ? `ECPAR status: ${word(E.ecparClosed(row) ? 'Closed' : 'Open')}${g(ep, 'submitted') ? ' · Submitted ' + pdfDate(parseDate(g(ep, 'submitted'))) : ''}` : '';
  const cycRows = cyc.map((c, i) => { const d = c.resubmitted ? Math.round((c.resubmitted - c.rejected) / 864e5) : null;
    return `<tr><td class="num">${i + 1}</td><td>${pdfDate(c.rejected)}</td><td>${esc(c.reason || '—')}</td><td>${pdfDate(c.resubmitted)}</td><td class="num">${d ?? '—'}</td><td>${d == null ? '<span class="t a">Waiting</span>' : d <= 1 ? '<span class="t g">✓ Yes</span>' : '<span class="t r">✕ No</span>'}</td></tr>`; }).join('');
  // ECX applications
  const xs = f.ecx || [];
  const xRows = xs.map(x => `<tr><td><b>${esc(g(x, 'number') || 'N/A')}</b></td><td>${word(g(x, 'status') || 'Not submitted')}</td><td>${pdfDate(parseDate(g(x, 'submitted')))}</td><td>${pdfDate(parseDate(g(x, 'rejected')))}</td><td>${esc(g(x, 'reason') || '—')}</td></tr>`).join('');
  printReport(XCSS + `<div class="pd"><div class="top"><div><h1>${cust(f.title)}</h1><p>${esc(rf.ecx || 'N/A')} · ${esc(rf.ecpar || 'N/A')} · ${esc(f.cats.join(', ') || 'Other')}</p></div><div class="meta">Project Detail · ${word(statusOf(f))}<br>Generated ${dm(new Date(n))}</div></div>
    <section><div class="rpcs">${card('Stage', f.stage)}${card('Progress', (f.progress ?? 0) + '%')}${card('Date Assigned', dm(f.assigned) || '—')}${card('Due Date', dm(f.due) || '—')}${card('Days', f.turnaround ?? (f.assigned ? Math.max(0, Math.round((n - f.assigned) / 864e5)) : '—'), f.turnaround != null ? 'turnaround' : 'so far')}</div></section>
    <section><div class="sect"><h2>Project details</h2></div><div class="kvg">${details}</div></section>
    <section><div class="sect"><h2>Project progress</h2></div><table class="st"><thead><tr><th>Step</th><th class="num">Progress</th><th>Status</th></tr></thead><tbody>${steps}</tbody></table></section>
    ${f.rep ? '' : `<section><div class="sect"><h2>ECPAR history</h2><p>${epHead || 'No ECPAR yet'}</p></div>${cyc.length ? `<table class="eh"><thead><tr><th class="num">#</th><th>Rejected</th><th>Reason</th><th>Resubmitted</th><th class="num">Days</th><th>Within 1 day</th></tr></thead><tbody>${cycRows}</tbody></table>` : '<p class="empty">No ECPAR rejection.</p>'}</section>`}
    <section><div class="sect"><h2>ECX applications</h2></div>${xs.length ? `<table class="xh"><thead><tr><th>ECX No</th><th>Status</th><th>Submitted</th><th>Rejected</th><th>Reason</th></tr></thead><tbody>${xRows}</tbody></table>` : '<p class="empty">No ECX application.</p>'}</section>
    <p class="foot">Folio · Project Detail · ${esc(shortName(f.title).name)}</p></div>`);
}

// =====================================================================================
// Every other page: one builder, the same layout as the Report / Archive PDFs
// =====================================================================================
/** cols: [label, width %, { num }]; rows: arrays of HTML cells (already escaped) */
function sectionHtml({ h2, p = '', cards = [], cols = [], rows = [], empty = 'Nothing to show.' }) {
  const head = cols.map(([l, , o]) => `<th${o && o.num ? ' class="num"' : ''}>${esc(l)}</th>`).join('');
  const cg = cols.map(([, w]) => `<col style="width:${w}%">`).join('');
  // the title never stays alone at the bottom of a page: it is kept with its cards, or (no cards) with the first rows of its table
  const top = `<div class="sect"><h2>${esc(h2)}</h2>${p ? `<p>${esc(p)}</p>` : ''}</div>${cards.length ? `<div class="rpcs gx">${cards.map(c => card(...c)).join('')}</div>` : ''}`;
  const tr = rows.map(r => `<tr>${r.map((c, i) => `<td${cols[i] && cols[i][2] && cols[i][2].num ? ' class="num"' : cols[i] && cols[i][2] && cols[i][2].ad ? ' class="ad"' : ''}>${c ?? '—'}</td>`).join('')}</tr>`);
  const tbl = (part, withHead) => `<table><colgroup>${cg}</colgroup>${withHead ? `<thead><tr>${head}</tr></thead>` : ''}<tbody>${part.join('')}</tbody></table>`;
  if (!cols.length) return `<section><div class="keep">${top}</div></section>`;
  if (!rows.length) return `<section><div class="keep">${top}<p class="empty">${esc(empty)}</p></div></section>`;
  if (cards.length) return `<section><div class="keep">${top}</div>${tbl(tr, true)}</section>`;
  return `<section><div class="keep">${top}${tbl(tr.slice(0, 2), true)}</div>${tr.length > 2 ? tbl(tr.slice(2), false) : ''}</section>`;
}
function pagePdf({ title, sub = '', meta = '', sections, foot, flow = true }) {
  const n = NOW();
  printReport(XCSS + `<div class="${flow ? 'pd' : ''}">
    <div class="top"><div><h1>${esc(title)}</h1>${sub ? `<p>${esc(sub)}</p>` : ''}</div><div class="meta">${meta ? esc(meta) + '<br>' : ''}Generated ${dm(new Date(n))}</div></div>
    ${sections.map(sectionHtml).join('')}<p class="foot">Folio · ${esc(foot || title)}</p></div>`);
}
const pdfOnly = (anchor, run) => menu(anchor, [{ label: 'Export PDF', icon: 'export', run }]);
const refCellHtml = row => { const rf = refs(row); return `<b>${esc(rf.ecx || 'N/A')}</b><small>${esc(rf.ecpar || 'N/A')}</small>`; };
const daysTxt = d => d == null ? '—' : d < 0 ? `<span class="t r">${-d} overdue</span>` : d === 0 ? '<span class="t a">Today</span>' : `${d} left`;
const pDate = v => pdfDate(v instanceof Date ? v : parseDate(v));
const catOf = r => esc((r.cats || []).join(', ') || 'Other');

/** Due Today, Pending Site Survey, Rejected ECPAR, Rejected ECX: the rows the page shows (a selected card filters them) */
export function focusExportMenu(anchor, kind, def, metrics, rows) {
  pdfOnly(anchor, () => {
    const cards = metrics.slice(0, 5).map(m => [m[1], m[2]]);
    const COLS = {
      today: [['Reference No', 14], ['Customer', 16], ['Address', 22], ['Category', 11], ['Due', 'items', 20], ['Priority', 8], ['Status', 9]],
      survey: [['Reference No', 14], ['Customer', 16], ['Address', 22], ['Category', 11], ['Survey Date', 9], ['Due', 9], ['Days', 8], ['Status', 11]],
      ecpar: [['Reference No', 14], ['Customer', 15], ['Address', 19], ['Category', 10], ['Rejected', 8.5], ['Reason', 15], ['Resubmit by', 8.5], ['Status', 10]],
      ecx: [['ECX No', 14], ['Customer', 15], ['Address', 20], ['Category', 10], ['Rejected', 9], ['Reason', 22], ['Status', 10]],
    }[kind].map(c => c[1] === 'items' ? ['Due today', c[2]] : c);
    const reason = r => esc([r.rcat, r.reason || r.correction].filter(Boolean).join(' — ') || '—');
    const cells = r => {
      const base = [kind === 'ecx' ? `<b>${esc(r.no || 'N/A')}</b>${r.appid ? `<small>${esc(r.appid)}</small>` : ''}` : refCellHtml(r.row), cust(r.cust), esc(addrOf(r.row) || '—'), catOf(r)];
      if (kind === 'today') return [...base, esc((r.items || [r]).map(i => i.title).join(', ')), esc(r.priority || '—'), word(r.status || 'Pending')];
      if (kind === 'survey') return [...base, pDate(r.scheduled), pDate(r.due), daysTxt(r.days), word(r.status)];
      if (kind === 'ecpar') return [...base, pDate(r.rejected), reason(r), r.due ? pDate(r.due) + `<small>${r.days < 0 ? -r.days + ' days overdue' : r.days === 0 ? 'Today' : r.days + ' days left'}</small>` : '—', word(r.status)];
      return [...base, pDate(r.rejected), reason(r), word(r.status)];
    };
    pagePdf({ title: def.title, sub: def.desc, sections: [{ h2: def.title, p: `${rows.length} ${rows.length === 1 ? 'item' : 'items'}`, cards, cols: COLS.map(c => [c[0], c[1], c[0] === 'Address' ? { ad: 1 } : null]), rows: rows.map(cells), empty: 'Nothing on this page right now.' }] });
  });
}

/** Home: the five summary numbers and the projects still in progress */
export function homeExportMenu(anchor, k) {
  pdfOnly(anchor, () => {
    const n = NOW(), dbr = DB.kpiDb(); if (!dbr) return;
    const fs = DB.rows(dbr.id).map(r => K.facts(r, n)).filter(f => !f.archived && !f.done).sort((a, b) => (a.dueDays ?? 9999) - (b.dueDays ?? 9999));
    const pc = v => k.active ? Math.round(v / k.active * 100) + '%' : '';
    pagePdf({ title: 'Workspace Overview', sub: 'Planning KPI summary', sections: [
      { h2: 'Summary', cards: [['Active Projects', k.active, k.added ? '+' + k.added + ' this month' : ''], ['Completed', k.done, pc(k.done)], ['In Progress', k.prog, pc(k.prog)], ['Overdue', k.overdue, pc(k.overdue)], ['KPI Achievement', k.kpi == null ? '—' : k.kpi + '%', 'target 100%']] },
      { h2: 'Projects in progress', p: 'Sorted by due date', cols: [['Reference No', 14], ['Customer', 16], ['Address', 22], ['Category', 11], ['Assigned', 8.5], ['Due', 8.5], ['Days', 8], ['Stage', 12, null]].map(c => [c[0], c[1], c[0] === 'Address' ? { ad: 1 } : null]),
        rows: fs.map(f => [refCellHtml(f.row), cust(f.title), esc(addrOf(f.row) || '—'), catOf(f), pdfDate(f.assigned), pdfDate(f.due), daysTxt(f.dueDays), word(f.stage)]), empty: 'No project in progress.' }] });
  });
}

/** Calendar: every due date in the month shown */
export function calendarExportMenu(anchor, first) {
  pdfOnly(anchor, () => {
    const n = NOW(), last = new Date(first.getFullYear(), first.getMonth() + 1, 0, 23, 59);
    const ts = DB.kpiTasks(n).filter(t => t.due && t.due >= first && t.due <= last).sort((a, b) => a.due - b.due || a.title.localeCompare(b.title));
    const over = ts.filter(t => t.days < 0).length;
    pagePdf({ title: 'Calendar', sub: formatDate(first, 'MMMM YYYY'), sections: [{ h2: 'Due dates', p: formatDate(first, 'MMMM YYYY'), cards: [['Due this month', ts.length], ['Overdue', over], ['ECPAR to amend', ts.filter(t => t.amend).length]],
      cols: [['Due', 9], ['Reference No', 15], ['Customer', 18], ['Address', 25], ['Category', 12], ['Days', 9], ['Status', 12]].map(c => [c[0], c[1], c[0] === 'Address' ? { ad: 1 } : null]),
      rows: ts.map(t => [pdfDate(t.due), refCellHtml(t.row), cust(t.title), esc(addrOf(t.row) || '—'), esc((t.category || []).join(', ') || 'Other'), daysTxt(t.days), word(t.amend ? 'ECPAR to amend' : t.status || 'Open')]), empty: 'Nothing is due this month.' }] });
  });
}

/** Monthly KPI: the projects that count in the month (completed in it, or assigned in it and still open) */
export function kpiExportMenu(anchor, list, from, label) {
  pdfOnly(anchor, () => {
    const done = list.filter(f => f.turnaround != null), inN = done.filter(f => f.within).length, outN = done.length - inN;
    const tt = done.map(f => f.turnaround), avg = tt.length ? Math.round(tt.reduce((a, b) => a + b, 0) / tt.length * 10) / 10 : null;
    const rows = list.slice().sort((a, b) => (a.assigned || 0) - (b.assigned || 0));
    pagePdf({ title: 'Monthly KPI', sub: label, sections: [{ h2: 'ECX KPI · within 7 days', p: 'Date Assigned → KPI completion', cards: [['Projects', list.length], ['Completed', done.length], ['Within 7 Days', inN], ['Over 7 Days', outN], ['KPI', done.length ? Math.round(inN / done.length * 100) + '%' : '—', avg != null ? 'avg ' + avg + ' days' : '']],
      cols: [['Reference No', 14], ['Customer', 16], ['Address', 21], ['Category', 11], ['Assigned', 8.5], ['Completed', 8.5], ['Days', 6, { num: 1 }], ['Within 7 days', 9]].map(c => [c[0], c[1], c[2] || (c[0] === 'Address' ? { ad: 1 } : null)]),
      rows: rows.map(f => [refCellHtml(f.row), cust(f.title), esc(addrOf(f.row) || '—'), catOf(f), pdfDate(f.assigned), pdfDate(f.kpiEnd), f.turnaround ?? '—', f.within == null ? '<span class="t a">Open</span>' : f.within ? '<span class="t g">✓ Yes</span>' : '<span class="t r">✕ No</span>']), empty: 'No project in this month.' }] });
  });
}

/** Recent Activity: the log entries shown */
export function activityExportMenu(anchor, ev) {
  pdfOnly(anchor, () => pagePdf({ title: 'Recent Activity', sub: 'From every project’s Activity Log, newest first', sections: [{ h2: 'Activity', p: ev.length + ' entries',
    cols: [['Date', 11], ['Customer', 20], ['Category', 13], ['Event', 18], ['Details', 38]],
    rows: ev.map(e => [pdfDate(new Date(e.t)), cust(e.cust), esc(e.cat || '—'), word(e.title), esc(e.note && e.note !== e.title + '.' ? e.note : '—')]), empty: 'No activity yet.' }] }));
}

/** a note page or a task: its title and contents (from its Markdown) */
export function notePdf(title, md) {
  const inl = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*(?!\s)(.+?)\*/g, '$1<i>$2</i>').replace(/`(.+?)`/g, '<code>$1</code>');
  const lines = String(md || '').split('\n'); if (/^#\s/.test(lines[0] || '')) lines.shift();
  let html = '', list = '';
  const close = () => { if (list) { html += `</${list}>`; list = ''; } };
  for (const l of lines) {
    let m;
    if ((m = l.match(/^(#{1,3})\s+(.*)/))) { close(); html += `<h${m[1].length + 1}>${inl(m[2])}</h${m[1].length + 1}>`; }
    else if ((m = l.match(/^\s*[-*]\s+\[( |x)\]\s+(.*)/i))) { if (list !== 'ul') { close(); html += '<ul class="ck">'; list = 'ul'; } html += `<li>${m[1].trim() ? '☑' : '☐'} ${inl(m[2])}</li>`; }
    else if ((m = l.match(/^\s*[-*]\s+(.*)/))) { if (list !== 'ul') { close(); html += '<ul>'; list = 'ul'; } html += `<li>${inl(m[1])}</li>`; }
    else if ((m = l.match(/^\s*\d+[.)]\s+(.*)/))) { if (list !== 'ol') { close(); html += '<ol>'; list = 'ol'; } html += `<li>${inl(m[1])}</li>`; }
    else if (/^\|/.test(l)) { close(); if (!/^\|\s*-/.test(l)) html += `<p>${inl(l.replace(/^\||\|$/g, '').split('|').map(x => x.trim()).join('  ·  '))}</p>`; }
    else if (/^>\s?/.test(l)) { close(); html += `<blockquote>${inl(l.replace(/^>\s?/, ''))}</blockquote>`; }
    else if (/^---+$/.test(l.trim())) { close(); html += '<hr>'; }
    else if (l.trim()) { close(); html += `<p>${inl(l)}</p>`; }
    else close();
  }
  close();
  html = html.replace(/(<h[234]>.*?<\/h[234]>)((?:<ul[^>]*>.*?<\/ul>|<ol>.*?<\/ol>|<p>.*?<\/p>|<blockquote>.*?<\/blockquote>|<hr>))/g, '<div class="keep">$1$2</div>'); // a heading stays with what follows it
  const n = NOW();
  printReport(XCSS + `<style>#ccprint .nb{font-size:10pt;line-height:1.5} #ccprint .nb h2{font-size:13pt;margin:14px 0 6px} #ccprint .nb h3{font-size:11pt;margin:12px 0 4px} #ccprint .nb h4{font-size:10pt;margin:10px 0 4px} #ccprint .nb p{margin:0 0 6px} #ccprint .nb ul,#ccprint .nb ol{margin:0 0 6px;padding-left:20px} #ccprint .nb ul.ck{list-style:none;padding-left:4px} #ccprint .nb blockquote{margin:0 0 6px;padding-left:10px;border-left:3px solid #8a6b52;color:#55534e} #ccprint .nb hr{border:0;border-top:1px solid #e6e3de;margin:10px 0} #ccprint .nb code{background:#f3f1ed;padding:0 3px;border-radius:3px}</style>
    <div class="top"><div><h1>${esc(title)}</h1></div><div class="meta">Generated ${dm(new Date(n))}</div></div><div class="nb">${html || '<p class="empty">This page is empty.</p>'}</div><p class="foot">Folio · ${esc(title)}</p>`);
}

/** the classic card lists (Due Today, Site Survey, ECPAR): each group as its own table */
export function listPdf(title, groups) {
  const cols = [['Reference No', 15], ['Customer', 18], ['Address', 25], ['Category', 12], ['Due', 10], ['Days', 10], ['Status', 10]].map(c => [c[0], c[1], c[0] === 'Address' ? { ad: 1 } : null]);
  const sections = Object.entries(groups).filter(([, l]) => l.length).map(([k, l]) => ({ h2: k[0].toUpperCase() + k.slice(1), p: l.length + (l.length === 1 ? ' project' : ' projects'), cols,
    rows: l.map(t => [refCellHtml(t.row), cust(t.title), esc(addrOf(t.row) || '—'), esc((t.category || []).join(', ') || 'Other'), pdfDate(t.due), daysTxt(t.days), word(t.status || 'Open')]) }));
  pagePdf({ title, sections: sections.length ? sections : [{ h2: title, cols, rows: [], empty: 'Nothing on this list right now.' }] });
}
