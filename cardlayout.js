// Card layout: right-click (mouse) / two-finger click (trackpad) / long-press (touch) on any white card
// → Resize · Reposition · Reset. Layouts are kept per kind of device (iPhone, Duo, iPad, computer) and sync
// between devices of that kind. The gaps between cards are never changed: only size and order.
import * as D from './data.js';
import * as DB from './db.js';
import { h, icon, menu, toast } from './ui.js';

const CARD = '.hcard, .kb, .kstrip, .ccsec, .cchwrap, #main .group';
const SKIP = 'input, textarea, select, a, [contenteditable="true"], .cellpop, .menu, .sheet, .adjbar, .cledit-bar, [data-lp], .cover, .avatar, .colrz, .rzr, .rz';
const dev = () => document.body.dataset.device || 'pc';
// each device keeps its own card layout (and each Duo screen its own): an edit on this iPhone never changes the iPad, laptop or Mac.
// The device gets a random name of its own the first time; layouts are still kept with your data (synced), but only this device reads its own.
const devId = () => { try { let id = localStorage.getItem('folio-devid'); if (!id) { id = Math.random().toString(36).slice(2, 10); localStorage.setItem('folio-devid', id); } return id; } catch { return 'x'; } };
/* a computer (mouse / trackpad, no touch screen) keeps its own layout however narrow the window: a half-screen window is not a phone */
const computer = () => { try { return navigator.maxTouchPoints === 0 && !('ontouchstart' in window) && matchMedia('(pointer: fine)').matches; } catch { return false; } };
const screenKind = () => (computer() ? 'pc' : dev() + (document.body.dataset.duo ? '-' + document.body.dataset.duo : ''));
const orient = () => (computer() || dev() === 'pc' ? 'land' : innerWidth > innerHeight ? 'land' : 'port'); /* portrait and landscape keep their own layout on a phone / tablet; a computer has one (a narrow or half-screen window keeps it) */
const field = () => 'cl:' + devId() + ':' + screenKind() + ':' + orient();
globalThis.__clField = field; // which saved layout this screen uses (checks)
// the first time on this device: start from the layout that was kept for this kind of device before, so nothing you set up is lost
function migrate() {
  const r = rec(); if (!r || D.val(r, field()) != null) return;
  /* carried over once: the layout this device had before portrait / landscape were kept apart (it goes to both), or an older one per kind of device */
  const prev = D.val(r, 'cl:' + devId() + ':' + screenKind()); let old = prev && Object.keys(prev).length ? prev : D.val(r, 'cl:' + dev());
  // nothing kept under this device's name (a new device, or the phone cleared Folio's storage): take the layout kept for this kind of screen on another device, so it does not start from scratch
  if (!old || !Object.keys(old).length) { const tail = ':' + screenKind() + ':' + orient(); const ks = Object.keys((r && r.f) || {}).filter(x => x.startsWith('cl:') && x.endsWith(tail) && x.split(':').length === 4 && x !== field());
    const k = ks.sort((a, b) => String((r.f[b] || {}).ts || '').localeCompare(String((r.f[a] || {}).ts || '')))[0]; /* the most recently saved */ if (k) old = D.val(r, k); }
  if (old && Object.keys(old).length) D.update(r.id, { [field()]: JSON.parse(JSON.stringify(old)) });
}
const rec = () => D.live('home') || D.getRec('home');
const all = () => { migrate(); joinOverview(); const r = rec(); return JSON.parse(JSON.stringify((r && D.val(r, field())) || {})); }; // a copy: editing the saved one in place would look like no change
const save = (lay) => { const r = rec() || D.create('home', 'ws', { id: 'home', created: Date.now() }); /* no Home record yet: make it, so the layout is never dropped */ if (r) { D.update(r.id, { [field()]: JSON.parse(JSON.stringify(lay)) }); D.flush && D.flush(); } };

/** the page this card is on, without record ids: #/project/abc/cc → project/*\/cc */
const pageKey = () => { const k = (location.hash || '#/home').replace(/^#\/?/, '').split('/').map(p => /^[a-z]+\d|^r[0-9a-z]{6,}$|\d/.test(p) ? '*' : p).join('/') || 'home';
  const k2 = k === 'project/*/overview' ? 'project/*' : k; // the Overview tab and the project opened from a list are one page: one layout
  // a project's pages are kept per project (per customer): arranging one project's cards never moves another project's, whatever its category
  if (k2 === 'project/*' || k2.startsWith('project/*/')) { const id = (location.hash || '').replace(/^#\/?/, '').split('/')[1]; if (id) return 'project/' + id + k2.slice('project/*'.length); }
  return k2; };
/** the project category of the project on screen (several: joined), the name of its Overview layout */
function projectCat() {
  try { const id = (location.hash || '').replace(/^#\/?/, '').split('/')[1], row = id && D.live(id), d = DB.kpiDb();
    const cats = row && d ? (DB.kpiInfo(row, d).category || []) : []; return cats.length ? [...cats].sort().join('+') : 'none'; } catch { return 'none'; }
}
/* the Overview layout used to be one for every category: a category without its own takes it over only when it was arranged
   with this category's cards (every card it names is on this page), so a NEM Solar arrangement never lands on another category */
function adoptShared(main) {
  return; // layouts are per project now: nothing is taken over from a category or a shared layout
  const k = pageKey(); if (!k.startsWith('project/*#')) return; const a = all(); if (a[k] || !a['project/*']) return;
  const L = a['project/*'], keys = new Set([...(L.order || []), ...Object.keys(L.size || {}), ...Object.keys(L.col || {}), ...Object.keys(L.host || {})]);
  const here = new Set([...main.querySelectorAll(CARD)].map(cardKey));
  if (keys.size && [...keys].every(x => here.has(x))) { a[k] = L; save(a); }
}
/* once: a layout kept under the Overview tab's own address joins the project page's (the one with more arranged cards is kept) */
function joinOverview() {
  const r = rec(); if (!r) return; const lay = D.val(r, field()); if (!lay || !lay['project/*/overview']) return;
  const a = JSON.parse(JSON.stringify(lay)), o = a['project/*/overview'], p = a['project/*'];
  const n = l => !l ? -1 : (l.order || []).length + Object.keys(l.size || {}).length + Object.keys(l.col || {}).length;
  if (n(o) > n(p)) a['project/*'] = o; delete a['project/*/overview'];
  D.update(r.id, { [field()]: a }); D.flush && D.flush();
}
const sig = el => [...el.classList].filter(c => !/^(cl-|pressing|editing|on$|open$)/.test(c)).sort().join('.');
/** a stable name for a card: its kind + its title (or label), else its place among cards of that kind */
function cardKey(el) {
  // the card's heading first; a small label only when it has none. Never a time, a date or a count (they change, and the layout would be lost)
  const steady = x => x && /[a-z]{3}/i.test(x.textContent || '');
  const t = [':scope h2, :scope h3, :scope .hc-t, :scope .gtitle', ':scope small, :scope b'].map(q => [...el.querySelectorAll(q)].find(steady)).find(Boolean);
  // a status badge or button inside the heading (ECX Applications · Open / Rejected / Closed) is not part of the name: the card keeps its place and size when the status changes
  const own = t && t.matches('h2, h3, .hc-t, .gtitle') ? (() => { const c = t.cloneNode(true); c.querySelectorAll('.badge, .pill, .hcount, .sdot, button, .val, .fv, select, input').forEach(x => x.remove()); return c.textContent; })() : t && t.textContent;
  const text = (own || '').replace(/\s+/g, ' ').replace(/[0-9]+([:.,/][0-9]+)*%?/g, '').trim().slice(0, 40);
  if (text) return sig(el) + '|' + text;
  const box = host(el); const same = cardsIn(box).filter(c => sig(c) === sig(el));
  return sig(el) + '#' + same.indexOf(el);
}
/** the name cards had before (kept only to carry saved layouts over to the new names) */
function legacyKey(el) {
  const t = el.querySelector(':scope h2, :scope h3, :scope .hc-t, :scope small, :scope .gtitle, :scope b');
  const text = (t && t.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 40);
  return text ? sig(el) + '|' + text : null;
}
/** saved under an old name: rename it in place (sizes, order, columns, groups) */
function renameOld(lay, main) {
  if (!lay) return false; let ch = renameStatus(lay, main);
  if (lay.__k2) return ch;
  for (const c of main.querySelectorAll(CARD)) {
    const o = legacyKey(c), n = cardKey(c); if (!o || o === n) continue;
    if (lay.size && lay.size[o] && !lay.size[n]) { lay.size[n] = lay.size[o]; delete lay.size[o]; ch = true; }
    for (const m of ['col', 'host']) if (lay[m] && o in lay[m] && !(n in lay[m])) { lay[m][n] = lay[m][o]; delete lay[m][o]; ch = true; }
    if (lay.order) { const i = lay.order.indexOf(o); if (i > -1 && !lay.order.includes(n)) { lay.order[i] = n; ch = true; } }
  }
  return ch;
}
/** a card saved under a name that had its status in it ('…|ECX ApplicationsSubmitted'): moved to its plain name, keeping its place and size */
function renameStatus(lay, main) {
  let ch = false; const here = new Set([...main.querySelectorAll(CARD)].map(cardKey));
  const keysOf = () => new Set([...(lay.order || []), ...Object.keys(lay.size || {}), ...Object.keys(lay.col || {}), ...Object.keys(lay.host || {})]);
  for (const n of here) {
    const old = [...keysOf()].filter(o => o !== n && !here.has(o) && o.startsWith(n) && /^(Open|Rejected|Closed|Submitted|Resubmitted|Not submitted|In Progress|Pending Revision|Approved|Completed|Pending|Scheduled|Done|Not yet)$/i.test(o.slice(n.length).trim()));
    for (const o of old) {
      if (lay.size && lay.size[o]) { if (!lay.size[n]) lay.size[n] = lay.size[o]; delete lay.size[o]; ch = true; }
      for (const m of ['col', 'host']) if (lay[m] && o in lay[m]) { if (!(n in lay[m])) lay[m][n] = lay[m][o]; delete lay[m][o]; ch = true; }
      if (lay.order) { const i = lay.order.indexOf(o); if (i > -1) { if (!lay.order.includes(n)) lay.order[i] = n; else lay.order.splice(i, 1); ch = true; } }
    }
  }
  return ch;
}
/** the grid / flex box the card is laid out in (skips display: contents wrappers) */
function host(el) { let p = el.parentElement; while (p && getComputedStyle(p).display === 'contents') p = p.parentElement; return p; }
/** side-by-side columns (e.g. the two columns on a project page): a card may move from one into another */
function columns(box) {
  if (!box || box.matches(CARD)) return [box];
  const kids = b => { const k = [...b.children].filter(c => !c.matches(CARD)); const cc = k.filter(c => c.classList.contains('clcol')); return cc.length ? cc : k.filter(c => /(^|\s)(tabstack|pside|ccleft|ccright)(\s|$)/.test(c.className)); }; // two real columns (see twoCols) come first
  const root = kids(box).length ? box : box.parentElement; if (!root) return [box];
  const cols = kids(root), direct = [...root.children].some(c => c.matches(CARD));
  const group = direct ? [root, ...cols] : cols;
  return group.length > 1 && (group.includes(box) || kids(box).length) ? group : [box]; // the grid itself (its columns have no frame of their own on the computer) groups them too
}
/** the column a card sits in, even one with no frame of its own (display: contents) */
function colOf(el, cols) { return cols.includes(el.parentElement) ? el.parentElement : host(el); }
/** a column's place on screen: its own box, or the cards it holds when it has no frame */
function rectOf(col) {
  if (getComputedStyle(col).display !== 'contents') return col.getBoundingClientRect();
  const rs = [...col.children].filter(c => c.offsetParent !== null).map(c => c.getBoundingClientRect()); if (!rs.length) return { left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0 };
  const l = Math.min(...rs.map(r => r.left)), r = Math.max(...rs.map(r => r.right)), t = Math.min(...rs.map(r => r.top)), bt = Math.max(...rs.map(r => r.bottom));
  return { left: l, right: r, top: t, bottom: bt, width: r - l, height: bt - t };
}
/** the cards of one column, in the order you see them */
function colCards(col, skip) { return (getComputedStyle(col).display === 'contents' ? [...col.children].filter(c => c.matches(CARD) && c.offsetParent !== null) : cardsIn(col)).filter(c => c !== skip).map(c => [c, c.getBoundingClientRect()]).sort((a, b) => Math.abs(a[1].top - b[1].top) > 12 ? a[1].top - b[1].top : a[1].left - b[1].left).map(x => x[0]); }
function cardsIn(box) { return [...box.querySelectorAll(CARD)].filter(c => host(c) === box && c.offsetParent !== null); }

// ---------- apply the saved layout ----------
// ---------- two cards side by side in one grid: the line between them can be dragged (one card grows, the other shrinks) ----------
function gridKey(el) { const m = document.getElementById('main'), cls = [...el.classList].find(c => !c.startsWith('cl-')); return cls ? cls + ':' + [...m.querySelectorAll('.' + cls)].indexOf(el) : null; }
function tracks(el) { const cs = getComputedStyle(el); return cs.display === 'grid' ? cs.gridTemplateColumns.split(' ').filter(Boolean).length : 0; }
function setSplit(el, x) { el.style.setProperty('grid-template-columns', `minmax(0, ${x}fr) minmax(0, ${+(1 - x).toFixed(4)}fr)`, 'important'); el.dataset.clSplit = '1'; }
function splitGrid(card) {
  // the nearest two-column grid around the card: two cards side by side, or the left / right columns of the page (tablet)
  // only the card's own grid, or the grid right around the column it sits in (a project page's left / right column) — never a grid further out
  let n = host(card); if (!n || n.id === 'main') return null;
  if (tracks(n) !== 2) {
    const col = n, g = host(col); if (!g || g.id === 'main' || tracks(g) !== 2) return null;
    if (col.getBoundingClientRect().width > g.getBoundingClientRect().width * 0.8) return null; // the box around the card spans the whole grid: it is not one of its columns
    n = g;
  }
  const cs = getComputedStyle(n), r = n.getBoundingClientRect(), t0 = parseFloat(cs.gridTemplateColumns), gap = parseFloat(cs.columnGap) || 0, key = gridKey(n);
  const cr = card.getBoundingClientRect(), t1 = parseFloat(cs.gridTemplateColumns.split(' ')[1]) || 0;
  if (cr.width > Math.max(t0, t1) + gap / 2) return null; // a card across both columns has no line beside it: it resizes itself
  return key ? { el: n, key, rect: r, gap, col: cr.left < r.left + t0 + gap / 2 ? 0 : 1 } : null;
}
function applySplits(main, lay) {
  main.querySelectorAll('[data-cl-split]').forEach(el => { el.style.removeProperty('grid-template-columns'); delete el.dataset.clSplit; });
  for (const [k, x] of Object.entries((lay && lay.split) || {})) {
    const i = k.lastIndexOf(':'), el = main.querySelectorAll('.' + k.slice(0, i))[+k.slice(i + 1)];
    if (el && tracks(el) === 2) setSplit(el, x); // only where the screen already shows two columns (never on iPhone)
  }
}
/* a two-column grid whose cards sit in display: contents boxes (the project Overview on wide screens) fills row by row, so moving one
   card made every card after it hop to the other column. Once the page has a layout (or a card is picked up), it becomes two real
   columns: each card stays in the column it was put in, in its own order. Back to the normal grid on one-column screens. */
function twoCols(main, wrap) {
  for (const g of main.querySelectorAll('.pdgrid')) {
    const cols2 = tracks(g) === 2, have = [...g.children].filter(c => c.classList.contains('clcol'));
    if (!wrap || !cols2) { // put every card back where the page drew it
      if (!have.length) continue;
      const cards = have.flatMap(c => [...c.children]).filter(c => c._clHome).sort((a, b) => a._clHi - b._clHi);
      for (const c of cards) { c.classList.remove('cl-ordered'); c.style.order = ''; c._clHome.append(c); }
      have.forEach(c => c.remove()); continue;
    }
    const loose = [...g.querySelectorAll(CARD)].filter(c => c.offsetParent !== null && !c.closest('.clcol') && c.parentElement !== g && getComputedStyle(c.parentElement).display === 'contents');
    if (!loose.length) continue; // already real columns (or nothing to wrap)
    // where each card is on screen now (left or right), before anything moves
    const gr = g.getBoundingClientRect(), mid = gr.left + gr.width / 2;
    const pos = loose.map(c => { const r = c.getBoundingClientRect(); return { c, side: r.left + r.width / 2 < mid ? 0 : 1, y: r.top }; });
    let cl = have;
    if (!cl.length) { const gap = getComputedStyle(g).rowGap || '12px'; cl = [0, 1].map(i => { const d = document.createElement('div'); d.className = 'clcol'; d.dataset.c = String(i); d.style.gap = gap; return d; }); g.prepend(...cl); }
    pos.forEach((p, i) => { if (!p.c._clHome) { p.c._clHome = p.c.parentElement; p.c._clHi = [...p.c.parentElement.children].indexOf(p.c) + (p.c.parentElement.classList.contains('pside') ? 1000 : 0); } });
    pos.sort((a, b) => a.y - b.y).forEach(p => cl[p.side].append(p.c));
  }
}
function apply() {
  const main = document.getElementById('main'); if (!main) return;
  adoptShared(main);
  const lay = all()[pageKey()];
  if (lay && renameOld(lay, main)) { const a = all(); a[pageKey()] = lay; save(a); } // older saved names → today's names (once)
  applySplits(main, lay);
  twoCols(main, !!lay || !!session || !!main.querySelector('.cl-lift')); // kept while you are arranging, even before anything is saved
  if (!lay) { // nothing saved for this page: only undo what a reset left behind, and measure nothing (no lag while typing)
    main.querySelectorAll('.cl-areas').forEach(b => { b.style.removeProperty('grid-template-areas'); b.classList.remove('cl-areas'); delete b.dataset.clAreas; b.querySelectorAll(':scope > [data-cl-span]').forEach(c => { c.style.removeProperty('grid-area'); c.style.removeProperty('grid-column'); delete c.dataset.clSpan; }); }); // named slots back
    main.querySelectorAll('.cl-sized, .cl-ordered').forEach(unstyle); main.querySelectorAll('.cl-flow').forEach(b => b.classList.remove('cl-flow')); main.querySelectorAll('.cl-wrap').forEach(b => b.classList.remove('cl-wrap')); return; }
  if (lay.host) for (const [k, hk] of Object.entries(lay.host)) { // cards moved into another group of cards on the page
    const i = hk.lastIndexOf(':'), hostEl = main.querySelectorAll('.' + hk.slice(0, i))[+hk.slice(i + 1)];
    const c = [...main.querySelectorAll(CARD)].find(x => cardKey(x) === k); if (!c || !hostEl || host(c) === hostEl || c.contains(hostEl)) continue;
    const ord = lay.order || [], at = ord.indexOf(k);
    const inBox = [...hostEl.children].filter(x => x !== c && x.matches(CARD));
    const prev = at > 0 ? inBox.filter(x => { const j = ord.indexOf(cardKey(x)); return j > -1 && j < at; }).sort((a, b) => ord.indexOf(cardKey(b)) - ord.indexOf(cardKey(a)))[0] : null;
    if (prev) prev.after(c); else if (inBox[0]) inBox[0].before(c); else hostEl.append(c);
  }
  if (lay.col) for (const c of main.querySelectorAll(CARD)) { // cards moved into another column go back there
    const k = cardKey(c), i = lay.col[k]; if (i == null) continue;
    const cols = columns(host(c)), own = colOf(c, cols); if (cols.length > 1 && cols[i] && cols[i] !== own) {
      // a page that redraws one column leaves the old copy of a moved card behind in the other: drop it first, so a card is never shown twice
      [...cols[i].children].filter(x => x !== c && x.matches(CARD) && cardKey(x) === k).forEach(x => x.remove());
      // back where it was dropped: right after the card saved before it in that column (else before the first card there), never behind the other boxes
      const inCol = [...cols[i].children].filter(x => x !== c && x.matches(CARD)), ord = lay.order || [], at = ord.indexOf(k);
      const prev = at > 0 ? inCol.filter(x => { const j = ord.indexOf(cardKey(x)); return j > -1 && j < at; }).sort((a, b) => ord.indexOf(cardKey(b)) - ord.indexOf(cardKey(a)))[0] : null;
      if (prev) prev.after(c); else if (inCol[0]) inCol[0].before(c); else cols[i].append(c);
    }
  }
  const boxes = new Set([...main.querySelectorAll(CARD)].map(host).filter(Boolean));
  main.querySelectorAll('.cl-wrap').forEach(b => { if (!boxes.has(b)) b.classList.remove('cl-wrap'); }); // a column that no longer holds its own cards (wide screens) drops its old side-by-side mode
  boxes.forEach(b => b.classList.remove('cl-flow'));
  if (!lay) return;
  for (const box of boxes) {
    const cards = cardsIn(box); if (!cards.length) continue;
    const keys = cards.map(cardKey);
    if (lay.order && keys.some(k => lay.order.includes(k))) {
      // a grid that places its cards in named slots ignores the order: switch it to ordinary placement, each card keeping its width (half, full…)
      if (!box.dataset.clAreas && getComputedStyle(box).gridTemplateAreas !== 'none') {
        const bcs = getComputedStyle(box), tr = bcs.gridTemplateColumns.split(' ').map(parseFloat).filter(x => x > 0), gap = parseFloat(bcs.columnGap) || 0, n = tr.length || 1;
        for (const c of cards) { const w = c.getBoundingClientRect().width; let span = 1, acc = tr[0] || w; while (span < n && w > acc + 2) { acc += gap + tr[span]; span++; } c.dataset.clSpan = span >= n ? 'all' : String(span); }
        box.dataset.clAreas = '1'; box.style.setProperty('grid-template-areas', 'none', 'important'); box.classList.add('cl-areas');
      }
      if (box.dataset.clAreas) for (const c of cards) { c.style.setProperty('grid-area', 'auto', 'important'); c.style.setProperty('grid-column', c.dataset.clSpan === 'all' ? '1 / -1' : 'span ' + (c.dataset.clSpan || 1), 'important'); }
      const pos = k => { const i = lay.order.indexOf(k); return i < 0 ? 1000 + keys.indexOf(k) : i; };
      const d = getComputedStyle(box).display; if (!/grid|flex/.test(d)) box.classList.add('cl-flow');
      cards.forEach((c, i) => { c.style.order = String(pos(keys[i]) * 10); c.classList.add('cl-ordered'); });
      // the other pieces in the column (button rows, notes) stay right after the card they came after, so nothing jumps around
      let last = -5, hi = -5; for (const ch of box.children) { if (cards.includes(ch)) { last = +ch.style.order; hi = Math.max(hi, last); continue; } if (ch.classList.contains('cl-ordered') || getComputedStyle(ch).display === 'contents') continue; ch.style.order = String((ch.querySelector(CARD) ? hi : last) + 5); ch.dataset.clFollow = '1'; }
    }
    cards.forEach((c, i) => { const s = lay.size && lay.size[keys[i]]; if (s) size(c, box, s); else if (c.classList.contains('cl-sized')) unsize(c); });
    wrapCheck(box);
  }
  /* after every card has its size: the ones grown over empty space beside them */
  for (const c of main.querySelectorAll('.cl-ext')) { const s = lay.size && lay.size[cardKey(c)]; if (!s || !(s.xr || s.xl)) setExt(c, 'r', 0), setExt(c, 'l', 0); }
  const extPass = () => { for (const box of boxes) for (const c of cardsIn(box)) { const s = lay.size && lay.size[cardKey(c)]; if (s && (s.xr || s.xl)) extApply(c, s); } };
  extPass(); if (main.querySelector('.cl-ext')) { clearTimeout(apply._x); apply._x = setTimeout(extPass, 350); } /* once more after the page settles (fonts, late rows) */
}
function unstyle(el) { el.style.order = ''; el.classList.remove('cl-ordered'); unsize(el); el.parentElement && el.parentElement.querySelectorAll(':scope > [data-cl-follow]').forEach(x => { x.style.order = ''; delete x.dataset.clFollow; }); }
function unsize(el) { for (const p of ['grid-area', 'grid-column', 'width', 'height', 'min-height', 'justify-self', 'max-width', 'overflow', 'align-self', 'margin-left', 'margin-right']) el.style.removeProperty(p); delete el.dataset.clXr; delete el.dataset.clXl; el.classList.remove('cl-ext'); const was = el.classList.contains('cl-narrow'); el.classList.remove('cl-sized', 'cl-narrow'); if (was) wrapCheck(el.parentElement); }
/* extending into empty space: a full-width card with nothing beside it (the other column is empty at its height) can grow over
   that space. Stored as s.xr / s.xl, a share of the grid's width; put on with a negative margin, so no other card moves. Checked again
   every time the layout goes on: if something is beside it by then, it only grows up to that card (or not at all). */
function gridAround(card) { const main = document.getElementById('main'); for (let n = host(card); n && n !== main && n !== document.body; n = n.parentElement) if (tracks(n) >= 2) return n; return null; }
function extOf(card) { return { r: parseFloat(card.dataset.clXr) || 0, l: parseFloat(card.dataset.clXl) || 0 }; }
function roomBeside(card, side) {
  const g = gridAround(card); if (!g) return { px: 0, g: null };
  const gr = g.getBoundingClientRect(), e = extOf(card), cr0 = card.getBoundingClientRect();
  const cr = { left: cr0.left + e.l, right: cr0.right - e.r, top: cr0.top, bottom: cr0.bottom }; /* the card without its extension */
  const gap = parseFloat(getComputedStyle(g).columnGap) || 12;
  let limit = side === 'r' ? gr.right : gr.left;
  for (const o of g.querySelectorAll(CARD)) {
    if (o === card || o.contains(card) || card.contains(o) || o.offsetParent === null) continue;
    const r = o.getBoundingClientRect(); if (!r.width || r.bottom <= cr.top + 2 || r.top >= cr.bottom - 2) continue; /* not at the card's height */
    if (side === 'r' && r.left >= cr.right - 2) limit = Math.min(limit, r.left - gap);
    if (side === 'l' && r.right <= cr.left + 2) limit = Math.max(limit, r.right + gap);
  }
  return { px: Math.max(0, side === 'r' ? limit - cr.right : cr.left - limit), g, gw: gr.width };
}
function setExt(card, side, px) {
  const prop = side === 'r' ? 'margin-right' : 'margin-left', d = side === 'r' ? 'clXr' : 'clXl';
  if (px > 0.5) { card.style.setProperty(prop, -px.toFixed(1) + 'px', 'important'); card.dataset[d] = px.toFixed(1); card.classList.add('cl-ext'); }
  else { if (card.dataset[d]) card.style.removeProperty(prop); delete card.dataset[d]; if (!card.dataset.clXr && !card.dataset.clXl) card.classList.remove('cl-ext'); }
}
function extApply(card, s) {
  const full = !(s && s.w && s.w < 1);
  for (const side of ['r', 'l']) {
    const want = full && s ? +(side === 'r' ? s.xr : s.xl) || 0 : 0;
    if (!want) { setExt(card, side, 0); continue; }
    const rm = roomBeside(card, side); setExt(card, side, Math.min(rm.px, want * (rm.gw || 0)));
  }
}
/** s = { w: share of the box width (0–1), h: height in px } */
/** a box that lays its cards out one under another (one grid column, a flex column or plain blocks) */
function oneCol(box) {
  // measured from the box's own layout every time (never from an earlier wrap): a page that is one column on a narrow window is two on a wide one
  const had = box.classList.contains('cl-wrap'); if (had) box.classList.remove('cl-wrap');
  try { return oneColNow(box); } finally { if (had) box.classList.add('cl-wrap'); }
}
function oneColNow(box) {
  const cs = getComputedStyle(box);
  if (cs.display.includes('grid')) return cs.gridTemplateColumns.split(' ').filter(Boolean).length <= 1;
  if (cs.display.includes('flex')) return cs.flexDirection.startsWith('column') || box.classList.contains('cl-flow');
  return true;
}
/** in a one-column box, narrowed cards sit side by side when they fit (two half-width cards share a row) */
function wrapCheck(box) { if (!box) return; const any = [...box.children].some(c => c.classList.contains('cl-narrow')); box.classList.toggle('cl-wrap', any); }
function size(el, box, s) {
  const cs = getComputedStyle(box);
  el.classList.remove('cl-narrow');
  if (s.w && s.w < 1 && oneCol(box)) {
    box.classList.add('cl-wrap'); el.classList.add('cl-narrow');
    const gap = parseFloat(getComputedStyle(box).columnGap) || 12;
    for (const p of ['grid-column', 'justify-self', 'align-self']) el.style.removeProperty(p);
    el.style.setProperty('width', `calc(${(s.w * 100).toFixed(2)}% - ${((1 - s.w) * gap).toFixed(1)}px)`, 'important');
    el.style.setProperty('max-width', '100%', 'important');
    if (s.al === 'end') el.style.setProperty('margin-left', 'auto', 'important'); else if (s.ml) el.style.setProperty('margin-left', Math.max(0, Math.min(1 - s.w, s.ml) * 100).toFixed(2) + '%', 'important'); else el.style.removeProperty('margin-left');
  } else if (s.w) {
    el.style.removeProperty('margin-left');
    if (cs.display.includes('grid')) {
      // the real column widths (they need not be equal): the card spans as many columns as its width needs, from the one it is in
      const tr = cs.gridTemplateColumns.split(' ').map(parseFloat).filter(x => x > 0), cols = tr.length || 1, gap = parseFloat(cs.columnGap) || 0;
      const gr = box.getBoundingClientRect(), W = gr.width, want = s.w * W;
      el.style.removeProperty('grid-column'); el.style.removeProperty('width'); el.style.removeProperty('margin-left');
      let start = 0, acc = gr.left + (parseFloat(cs.paddingLeft) || 0); const left = el.getBoundingClientRect().left;
      for (let i = 0; i < cols; i++) { if (left >= acc + tr[i] - 1) { acc += tr[i] + gap; start = i + 1; } else break; }
      start = Math.min(start, cols - 1);
      let span = 1, area = tr[start]; while (area + 1 < want + (s.ml || 0) * W && start + span < cols) { area += gap + tr[start + span]; span++; }
      el.style.setProperty('grid-column', span >= cols ? '1 / -1' : 'span ' + span, 'important');
      el.style.setProperty('width', Math.min(100, want / area * 100).toFixed(2) + '%', 'important');
      el.style.setProperty('justify-self', s.al === 'end' ? 'end' : 'start', 'important');
      if (s.ml && s.al !== 'end') el.style.setProperty('margin-left', Math.max(0, Math.min(100 - want / area * 100, s.ml * W / area * 100)).toFixed(2) + '%', 'important'); // never past its column
    } else { el.style.setProperty('width', (s.w * 100).toFixed(2) + '%', 'important'); el.style.setProperty('align-self', s.al === 'end' ? 'flex-end' : 'flex-start', 'important'); if (s.ml && s.al !== 'end') el.style.setProperty('margin-left', Math.max(0, Math.min(1 - s.w, s.ml) * 100).toFixed(2) + '%', 'important'); }
    el.style.setProperty('max-width', '100%', 'important');
  }
  if (s.h) { el.style.setProperty('min-height', s.h + 'px', 'important'); el.style.removeProperty('height'); el.style.removeProperty('overflow');
    /* the height is a minimum: the card never gets shorter than what is inside it, so it never scrolls on its own (on iOS an inner scroll traps the finger and the page can't be scrolled) */
    // in a grid row: don't stretch to the row's height. In a one-column stack (flex column) align-self would shrink the width instead, so leave it
    const fcol = /flex/.test(cs.display) && /column/.test(cs.flexDirection);
    if (!fcol) el.style.setProperty('align-self', 'start', 'important'); else if (!s.w || s.w >= 1) el.style.removeProperty('align-self'); }
  el.classList.add('cl-sized');
}

// ---------- where the pointer is on a card: an edge (resize), the title area (move), or neither ----------
const TITLE = ':scope > h3, :scope > .phbar, :scope > header, :scope > .chead, :scope > .ccsh, :scope > .ccbh, :scope > h2';
const ACTIVE = 'button, a, input, select, textarea, label, [contenteditable="true"], .fv, .val, .tag, .hp, .pswitch, .cctog, .tbox, .menu';
function zoneAt(card, x, y, pad) {
  const r = card.getBoundingClientRect();
  if (x < r.left - 1 || x > r.right + 1 || y < r.top - 1 || y > r.bottom + 1) return null;
  const cp = pad * 1.5, L = x - r.left < cp, R = r.right - x < cp, T = y - r.top < cp, Bt = r.bottom - y < cp; /* the four corners first */
  if (R && Bt) return 'rb'; if (L && Bt) return 'lb'; if (R && T) return 'rt'; if (L && T) return 'lt';
  if (x - r.left < pad) return 'l'; if (r.right - x < pad) return 'r';
  if (y - r.top < pad) return 't'; if (r.bottom - y < pad) return 'b';
  const tt = card.querySelector(TITLE), tb = tt ? tt.getBoundingClientRect().bottom + 6 : r.top + 52;
  return y < tb ? 'title' : null;
}
function resetPage() { const a = all(); if (!a[pageKey()]) { toast('This page already has the default layout'); return; } delete a[pageKey()]; save(a); try { sessionStorage.setItem('folio-toast', 'Layout reset'); } catch {} setTimeout(() => location.reload(), 250); } // a fresh page: every card back in its own column and place // the page is drawn again, so cards moved into another column go home too
function main_unstyle() { const m = document.getElementById('main'); if (m) apply(); }
function store(fn) { const a = all(), k = pageKey(); a[k] = a[k] || {}; fn(a[k]); save(a); }

function bar(text, onDone, onReset, card) {
  document.querySelectorAll('.cledit-bar').forEach(x => x.remove()); // never two bars
  const b = h('div', { class: 'adjbar glass adjfloat cledit-bar' }, h('span', {}, text),
    onReset ? h('button', { class: 'btn', type: 'button', onclick: onReset }, 'Reset') : null,
    h('button', { class: 'btn primary', type: 'button', onclick: onDone }, 'Done'));
  // while a card is being resized or moved, the floating buttons step aside so nothing under them is hidden; they come back on Done / close
  document.body.classList.add('cl-editing');
  b.remove = function () { clearInterval(b._watch); document.body.classList.remove('cl-editing'); Element.prototype.remove.call(this); };
  // if the page is redrawn while editing (a sync arrives, you go to another page), the bar goes too instead of staying behind
  if (card) b._watch = setInterval(() => { if (!card.isConnected) b.remove(); }, 400);
  document.body.append(b);
  // room under the card for the bar, and the card's bottom edge scrolled above it so every handle can be reached
  if (card) requestAnimationFrame(() => { const r = card.getBoundingClientRect(), room = innerHeight - b.offsetHeight - 40; if (r.bottom > room && r.height < room - 60) scrollBy({ top: r.bottom - room, behavior: 'smooth' }); });
  return b;
}

// ---------- resize: drag any edge (left, top, right, bottom) or the corner ----------
// after a drag, the click that follows letting go must not open the card (a tile is a link)
function eatClick() { const eat = ev => { ev.stopPropagation(); ev.preventDefault(); }; document.addEventListener('click', eat, { capture: true, once: true }); setTimeout(() => document.removeEventListener('click', eat, true), 500); }
// one edge drag (k: 'l' | 'r' | 't' | 'b' | 'rb'); saved as soon as you let go. evEl gets the pointer (a handle or the card itself)
function edgeDrag(card, k, e, evEl) {
  e.preventDefault(); e.stopPropagation(); try { evEl.setPointerCapture(e.pointerId); } catch {}
  /* the two real columns first (as they will be once the size is saved), so the room beside the card is measured where it will really be */
  { const m = document.getElementById('main'); if (m) twoCols(m, true); }
  let box = host(card); const key = cardKey(card); if (!box) return;
  let s = { ...((all()[pageKey()] || {}).size || {})[key] }, split = null, moved = false;
  const r0 = card.getBoundingClientRect(), br = box.getBoundingClientRect(), bw = br.width, bl = br.left, x0 = e.clientX, y0 = e.clientY;
  const minW = Math.min(0.5, 120 / bw); // never narrower than 120px
  const atRight = r0.right >= br.right - 2;
  const colL = r0.left - (parseFloat(getComputedStyle(card).marginLeft) || 0); // where the card's column starts (its left edge without its own offset) // a card touching the right side stays right-aligned
  // the inner edge of a card beside another (right edge of the left card, left edge of the right card) moves the line between them
  const full = !(s.w && s.w < 1); // a card already narrower than its column resizes on its own; a full one moves the line between the columns
  /* k: an edge (l r t b) or a corner (lt rt lb rb): its side part and its top / bottom part */
  const hk = k.includes('l') ? 'l' : k.includes('r') ? 'r' : null, vk = k.includes('t') ? 't' : k.includes('b') ? 'b' : null;
  const vh = ev => vk === 't' ? Math.round(Math.max(60, r0.height - (ev.clientY - y0))) : Math.round(Math.max(60, r0.height + ev.clientY - y0));
  const sp = splitGrid(card), inner = full && sp && ((sp.col === 0 && hk === 'r') || (sp.col === 1 && hk === 'l'));
  document.body.classList.add('cl-dragging'); sessionStart(); card.classList.add('cl-edit');
  /* nothing beside the card on that side (empty space in the other column): it grows over the space, the other column stays as it is */
  const e0 = extOf(card); let ext = null, extRoom = null;
  const move = ev => {
    /* the page drew the card again in the middle of the drag (new data arrived): carry on with the new one */
    if (!card.isConnected) { const n = [...document.querySelectorAll('#main :is(' + CARD + ')')].find(x => cardKey(x) === key); if (!n) return; card = n; box = host(n) || box; card.classList.add('cl-edit'); }
    if (!moved && Math.abs(ev.clientX - x0) + Math.abs(ev.clientY - y0) < 3) return;
    if (!moved && full && hk) {
      const side = hk, out = side === 'r' ? ev.clientX > x0 : ev.clientX < x0;
      const rm = roomBeside(card, side); if ((out && rm.px > 8) || e0[side] > 0.5) { ext = side; extRoom = rm; }
    }
    moved = true;
    if (ext) {
      const dx = ev.clientX - x0, px = Math.max(0, Math.min(extRoom.px, e0[ext] + (ext === 'r' ? dx : -dx)));
      setExt(card, ext, px); const f = extRoom.gw ? +(px / extRoom.gw).toFixed(4) : 0;
      if (ext === 'r') { if (f) s.xr = f; else delete s.xr; } else { if (f) s.xl = f; else delete s.xl; }
      if (vk) { s.h = vh(ev); size(card, box, s); setExt(card, ext, px); }
      return;
    }
    if (inner) {
      const W = sp.rect.width - sp.gap, dx = ev.clientX - x0;
      const lw = sp.col === 0 ? r0.right + dx - sp.rect.left : r0.left + dx - sp.gap - sp.rect.left;
      let x = Math.max(0.2, Math.min(0.8, lw / W)); if (Math.abs(x - 0.5) < 0.025) x = 0.5;
      x = +x.toFixed(4); setSplit(sp.el, x); split = { key: sp.key, x }; delete s.w; delete s.al;
      if (vk) s.h = vh(ev);
      size(card, box, s); wrapCheck(box); return;
    }
    if (hk === 'r') { s.w = Math.max(minW, Math.min(1 - (s.ml || 0), (r0.width + ev.clientX - x0) / bw)); if (s.al === 'end') { s.ml = Math.max(0, (r0.left - colL) / bw); delete s.al; } } // from the right: the left edge stays put
    if (hk === 'l') { // from the left: the right edge stays put
      s.w = Math.max(minW, Math.min((r0.right - bl) / bw, (r0.width - (ev.clientX - x0)) / bw));
      if (atRight) { s.al = 'end'; delete s.ml; } else { delete s.al; s.ml = Math.max(0, (r0.right - colL) / bw - s.w); } // measured from the start of the card's own column
    }
    if (vk) s.h = vh(ev); // from the bottom: drag down for taller; from the top: drag up for taller
    if (s.w > 0.985) { s.w = 1; delete s.al; delete s.ml; }
    else if (hk && !s.ml) { const near = [1 / 3, 1 / 2, 2 / 3].find(f => Math.abs(s.w - f) * bw < 10); /* a light snap (10px), so a small drag never feels stuck */ if (near) s.w = +near.toFixed(4); } // snaps to ⅓ · ½ · ⅔, so narrowed cards fit side by side
    size(card, box, s); wrapCheck(box);
    // keep the opposite edge exactly where it was (the margin is a share of the column, measured and corrected)
    const keepRight = hk === 'l' && !atRight && s.ml != null, keepLeft = hk === 'r' && s.ml;
    if (keepRight || keepLeft) for (let i = 0; i < 6; i++) {
      const nr = card.getBoundingClientRect(), off = keepRight ? r0.right - nr.right : r0.left - nr.left; if (Math.abs(off) < 0.5) break;
      s.ml = Math.max(0, s.ml + off / bw); size(card, box, s);
    }
  };
  const up = () => {
    if (ended) return; ended = true;
    document.removeEventListener('pointermove', move, true); document.removeEventListener('pointerup', up, true); document.removeEventListener('pointercancel', up, true); window.removeEventListener('blur', up); document.body.classList.remove('cl-dragging');
    if (!moved) return; eatClick();
    store(l => { l.size = l.size || {}; if (s.w || s.h || s.xr || s.xl) l.size[key] = s; else delete l.size[key];
      if (split) { l.split = l.split || {}; l.split[split.key] = split.x; } });
  };
  /* listened for on the whole page, not on the card: a card drawn again in the middle of a drag (a sync arriving) or the mouse let go
     outside the card / the window would otherwise leave the page stuck in "dragging", and no card could be resized or moved any more */
  let ended = false;
  document.addEventListener('pointermove', move, true); document.addEventListener('pointerup', up, true); document.addEventListener('pointercancel', up, true); window.addEventListener('blur', up);
}
// back to its normal size (and the line between two cards back to the middle)
function unsizeCard(card) {
  const key = cardKey(card), sp = splitGrid(card); unsize(card);
  if (sp) { sp.el.style.removeProperty('grid-template-columns'); delete sp.el.dataset.clSplit; }
  store(l => { if (l.size) delete l.size[key]; if (sp && l.split) delete l.split[sp.key]; });
}
// the resize handles on a card (touch screens, while editing)
function addHandles(card) {
  if (card.querySelector(':scope > .clh')) return;
  card.append(...['l', 't', 'r', 'b', 'lt', 'rt', 'lb', 'rb'].map(k => { const hd = h('span', { class: 'clh clh-' + k, 'aria-label': 'Drag to resize' }); hd.addEventListener('pointerdown', e => edgeDrag(card, k, e, hd)); return hd; }));
}

// ---------- reposition: pick the card up and drop it before / after another card ----------
// the screen gaps a moving card may not cross: the card area's own left / right edges (at least 8px in from the screen, like the cover photo),
// and 16px below the top of the screen (below the status bar / notch on iPhone and iPad)
function lockGaps(box) {
  const b = box.getBoundingClientRect(); let safe = 0;
  try { const pr = document.createElement('div'); pr.style.cssText = 'position:fixed;top:0;left:0;height:env(safe-area-inset-top,0px);width:1px;visibility:hidden;pointer-events:none'; document.body.append(pr); safe = pr.offsetHeight; pr.remove(); } catch {}
  return { l: Math.max(8, b.left), r: Math.min(innerWidth - 8, b.right), t: safe + 16, top: b.top }; // top: where the cards start (just under the tabs / title), never passed
}
// ---------- an editing session: starts with the first move / resize, ends with a tap or click outside the cards; Esc cancels it ----------
let session = null; // { key, before, end }
function sessionStart(onEnd) {
  if (session) { if (onEnd) session.ends.push(onEnd); return; }
  const key = pageKey(), cur = all()[key];
  session = { key, before: cur ? JSON.stringify(cur) : null, ends: onEnd ? [onEnd] : [] };
}
export function sessionEnd(cancel = false) {
  if (!session) return; const s0 = session; session = null;
  s0.ends.forEach(f => { try { f(); } catch {} });
  const main = document.getElementById('main'); if (main) main.querySelectorAll('.cl-edit').forEach(c => c.classList.remove('cl-edit'));
  if (cancel) { // put the page back as it was before this session
    const a = all(); if (s0.before) a[s0.key] = JSON.parse(s0.before); else delete a[s0.key]; save(a);
    try { sessionStorage.setItem('folio-toast', 'Changes cancelled'); sessionStorage.setItem('folio-stay', location.hash); } catch {} /* reopen on this same page */
    Promise.resolve(D.flush && D.flush()).catch(() => {}).then(() => setTimeout(() => location.reload(), 60)); /* only once the old layout is safely saved */
  }
}
const inCard = t => t && t.closest && (t.closest(CARD) || t.closest('.clh'));
// a tap / click outside every card ends the session (that tap does nothing else); Esc cancels it
document.addEventListener('pointerdown', e => {
  if (!session || inCard(e.target) || e.button > 0) return;
  e.preventDefault(); e.stopPropagation(); sessionEnd(false);
  const eat = ev => { ev.stopPropagation(); ev.preventDefault(); }; document.addEventListener('click', eat, { capture: true, once: true }); setTimeout(() => document.removeEventListener('click', eat, true), 600);
}, true);
document.addEventListener('keydown', e => { if (session && e.key === 'Escape') { e.preventDefault(); sessionEnd(true); } }, true);
addEventListener('hashchange', () => sessionEnd(false));

function reposition(first, opts = {}) { // opts.press: start dragging this card right away, with no bar (computer: drag by the title)
  // page-wide: every card on the page can be picked up and dropped, as many times as you like, until Done
  const main = document.getElementById('main'); if (!main) return;
  const hash = location.hash;
  const quiet = !!opts.press;
  const mark = () => { if (quiet) return; main.querySelectorAll(CARD).forEach(c => { if (c.offsetParent !== null && !c.closest('.cledit-bar')) { c.classList.add('cl-edit', 'cl-move'); addHandles(c); } }); }; // touch: every card can be moved and resized at the same time
  const clear = () => main.querySelectorAll('.cl-before, .cl-after').forEach(c => c.classList.remove('cl-before', 'cl-after'));
  let dragging = false;
  const finish = () => {
    clearInterval(tick); main.removeEventListener('pointerdown', down, true);
    main.querySelectorAll('.cl-move, .cl-lift').forEach(c => { c.classList.remove('cl-edit', 'cl-move', 'cl-lift'); c.style.removeProperty('transform'); });
    main.querySelectorAll(':scope .clh').forEach(x => x.remove());
    if (!quiet) document.body.classList.remove('cl-editing');
    clear(); if (b) b.remove();
  };
  const b = null; // no bar: a tap outside the cards ends it, Esc cancels it
  // cards drawn again (a sync arrives) join in; going to another page ends it
  const tick = quiet ? 0 : setInterval(() => { if (location.hash !== hash) finish(); else if (!dragging) mark(); }, 500);
  mark(); if (quiet) { sessionStart(); first.classList.add('cl-edit'); } else { sessionStart(finish); document.body.classList.add('cl-editing'); } // touch: room under the last card and the floating buttons step aside, so every edge can be reached
  const visualOrder = box => cardsIn(box).map(c => [c, c.getBoundingClientRect()]).sort((a, b) => Math.abs(a[1].top - b[1].top) > 12 ? a[1].top - b[1].top : a[1].left - b[1].left).map(x => x[0]);
  // the box that really scrolls (Folio scrolls inside #main, not the window)
  const scroller = el => { for (let n = el.parentElement; n && n !== document.body; n = n.parentElement) { const o = getComputedStyle(n).overflowY; if (/(auto|scroll)/.test(o) && n.scrollHeight > n.clientHeight + 2) return n; } return document.scrollingElement; };
  const down = e => {
    if (e.button > 0 || e.target.closest('.cledit-bar, .clh')) return; // a resize handle: that is a resize, not a move
    const card = e.target.closest(CARD); if (!card || !main.contains(card)) return;
    if (!card.classList.contains('cl-move')) mark();
    /* a finger just beside a handle (near the card's edge): that is a resize too, so a thin handle never has to be hit exactly */
    if (e.pointerType !== 'mouse') { const z = zoneAt(card, e.clientX, e.clientY, 16); if (z && z !== 'title') { edgeDrag(card, z, e, card); return; } }
    const box = host(card); if (!box) return;
    if (e.pointerType === 'mouse') { e.preventDefault(); e.stopPropagation(); start(e, card, box); return; }
    // finger: a quick swipe scrolls the page; holding the card still for a moment picks it up
    const x0 = e.clientX, y0 = e.clientY, id = e.pointerId;
    let timer = setTimeout(() => { timer = 0; off(); try { navigator.vibrate && navigator.vibrate(10); } catch {} start({ clientX: x0, clientY: y0, pointerId: id }, card, box); }, 220);
    const mv = ev => { if (ev.pointerId === id && Math.abs(ev.clientX - x0) + Math.abs(ev.clientY - y0) > 8) { clearTimeout(timer); off(); } };
    const stop = ev => { if (ev.pointerId === id) { clearTimeout(timer); off(); } };
    const off = () => { document.removeEventListener('pointermove', mv, true); document.removeEventListener('pointerup', stop, true); document.removeEventListener('pointercancel', stop, true); };
    document.addEventListener('pointermove', mv, true); document.addEventListener('pointerup', stop, true); document.addEventListener('pointercancel', stop, true);
  };
  const start = (e, card, box) => {
    try { card.setPointerCapture(e.pointerId); } catch {}
    const sc = scroller(card), st0 = sc.scrollTop;
    const noScroll = ev => ev.preventDefault(); document.addEventListener('touchmove', noScroll, { passive: false }); // while a card is held the finger moves the card, not the page
    const x0 = e.clientX, y0 = e.clientY; card.classList.add('cl-lift'); dragging = true; if (b) b.style.pointerEvents = 'none'; // the floating bar never hides the place under the finger
    twoCols(main, true); box = host(card) || box; // real columns before the card moves
    const cols = columns(box), outer = cols.length > 1 && cols.includes(box) ? box.parentElement : box;
    let tx = 0, ty = 0, target = null, after = false, into = null, last = { clientX: x0, clientY: y0 }, raf = 0; const g = lockGaps(outer); // measured once per drag, so moving stays smooth
    const colAt = (x, y) => { // a column under the finger, also its empty space below the last card
      const hit = cols.filter(c => { const r = rectOf(c); return r.width && x >= r.left && x <= r.right; }).sort((a, b) => rectOf(a).width - rectOf(b).width); // a column inside another (the side column in the grid) wins
      return hit.find(c => y >= rectOf(c).top) || null; // narrowest first: under the finger, or the empty space below its last card
    };
    const move = ev => {
      last = { clientX: ev.clientX, clientY: ev.clientY };
      // the card is locked inside the screen gaps: it never passes the left / right card margins or the top gap, so it can't overshoot
      const r = card.getBoundingClientRect(), bl = r.left - tx, br = r.right - tx, bt = r.top - ty;
      tx = ev.clientX - x0; ty = ev.clientY - y0 + (sc.scrollTop - st0);
      tx = Math.max(g.l - bl, Math.min(g.r - br, tx)); if (br - bl > g.r - g.l) tx = g.l - bl;
      ty = Math.max(Math.max(g.t, g.top - (sc.scrollTop - st0)) - bt, ty); // the gap under the tabs / title stays: the card stops at the top of the card area
      card.style.setProperty('transform', `translate(${tx}px, ${ty}px)`, 'important');
      card.style.pointerEvents = 'none'; const over = document.elementFromPoint(ev.clientX, ev.clientY); card.style.pointerEvents = '';
      const t = over && over.closest(CARD); clear(); target = null; into = null;
      const okT = t && t !== card && !card.contains(t) && !t.contains(card) && main.contains(t) && host(t) && !t.closest('.cledit-bar');
      if (okT) { // a card anywhere on this page: in its own column, another column, or another group of cards
        const hb = cols.includes(colOf(t, cols)) ? colOf(t, cols) : host(t), rt = t.getBoundingClientRect();
        /* a card with nothing beside it (one under another): above / below by its top and bottom half; a card beside another (a row of cards): left / right half */
        const beside = [...main.querySelectorAll(CARD)].some(o => { if (o === t || o.contains(t) || t.contains(o) || (o !== card && o.contains(card)) || o.offsetParent === null || host(o) !== host(t)) return false;
          // the card being moved counts where it sits in the row (not where the finger has taken it)
          const q = o === card ? { left: bl, right: br, top: bt, bottom: bt + r.height, width: r.width, height: r.height } : o.getBoundingClientRect(); return q.width && Math.min(q.bottom, rt.bottom) - Math.max(q.top, rt.top) > Math.min(q.height, rt.height) * 0.5 && (q.right <= rt.left + 2 || q.left >= rt.right - 2); });
        const wide = !beside || rt.width > rectOf(hb).width * 0.7;
        after = wide ? ev.clientY > rt.top + rt.height / 2 : ev.clientX > rt.left + rt.width / 2;
        t.classList.add(after ? 'cl-after' : 'cl-before'); target = t;
      } else if (cols.length > 1) { // empty space in a column (even below its last card): the card goes to the end of that column
        const col = colAt(ev.clientX, ev.clientY);
        if (col && col !== colOf(card, cols)) { const lc = colCards(col, card).pop(); if (lc) { target = lc; after = true; lc.classList.add('cl-after'); } else into = col; }
      }
      if (!target && !into && !(t && t !== card)) { // empty space under a card that shares a grid with this one (two cards side by side): goes after the lowest card above the finger
        const above = cols.flatMap(c => colCards(c, card)).map(c => [c, c.getBoundingClientRect()]).filter(([, r]) => ev.clientX >= r.left && ev.clientX <= r.right && r.bottom <= ev.clientY).sort((a, b) => b[1].bottom - a[1].bottom)[0];
        if (above) { target = above[0]; after = true; above[0].classList.add('cl-after'); }
      }
      if (!target && !into) { /* empty space anywhere else (beside a narrowed card, below the last one): the nearest card decides the place, so a drop never springs back */
        let best = null, bd = 1e9;
        for (const c of cols.flatMap(cl => colCards(cl, card))) { const r = c.getBoundingClientRect(); if (!r.width) continue;
          const dx = Math.max(r.left - ev.clientX, 0, ev.clientX - r.right), dy = Math.max(r.top - ev.clientY, 0, ev.clientY - r.bottom), d = dx * dx + dy * dy;
          if (d < bd) { bd = d; best = [c, r]; } }
        if (best) { const [c, r] = best; target = c; after = ev.clientY > r.bottom || (ev.clientY >= r.top && ev.clientX > r.left + r.width / 2); c.classList.add(after ? 'cl-after' : 'cl-before'); }
      }
    };
    // keeps scrolling while the finger rests near the top or bottom edge
    const edge = () => {
      raf = 0; if (!dragging) return;
      const y = last.clientY, top = sc === document.scrollingElement ? 0 : Math.max(0, sc.getBoundingClientRect().top), bot = sc === document.scrollingElement ? innerHeight : Math.min(innerHeight, sc.getBoundingClientRect().bottom);
      const sp = y < top + 80 ? -Math.ceil((top + 80 - y) / 5) : y > bot - 80 ? Math.ceil((y - (bot - 80)) / 5) : 0;
      if (sp) { const b4 = sc.scrollTop; sc.scrollTop += sp; if (sc.scrollTop !== b4) move(last); }
      raf = requestAnimationFrame(edge);
    };
    raf = requestAnimationFrame(edge);
    const onScroll = () => { if (dragging) move(last); }; sc.addEventListener('scroll', onScroll, { passive: true }); if (sc === document.scrollingElement) addEventListener('scroll', onScroll, { passive: true }); // mouse wheel / trackpad scroll while holding: the card stays under the pointer
    const up = () => {
      document.removeEventListener('pointermove', move, true); document.removeEventListener('pointerup', up, true); document.removeEventListener('pointercancel', up, true);
      document.removeEventListener('touchmove', noScroll); cancelAnimationFrame(raf); sc.removeEventListener('scroll', onScroll); removeEventListener('scroll', onScroll);
      eatClick(); card.style.removeProperty('transform'); card.classList.remove('cl-lift'); dragging = false; if (b) b.style.pointerEvents = '';
      const toCol = target ? colOf(target, cols) : into, fromCol = colOf(card, cols);
      if (toCol) {
        // the order of the column it lands in (and of the one it left), as you see them
        const list = colCards(toCol, card); const i = target ? list.indexOf(target) : list.length; list.splice(target && after ? i + 1 : i, 0, card);
        const from = toCol === fromCol ? [] : colCards(fromCol, card);
        const keys = [...from.map(cardKey), ...list.map(cardKey)];
        if (toCol !== fromCol) { if (target) (after ? target.after(card) : target.before(card)); else toCol.append(card); }
        store(l => {
          const old = (l.order || []).filter(k => !keys.includes(k)); l.order = [...old, ...keys];
          const foreign = !cols.includes(toCol) && toCol !== fromCol; // dropped into another group of cards on the page
          if (cols.length > 1 && !foreign) { l.col = l.col || {}; list.forEach(c => l.col[cardKey(c)] = cols.indexOf(toCol)); from.forEach(c => l.col[cardKey(c)] = cols.indexOf(fromCol)); }
          l.host = l.host || {}; const ck = cardKey(card), hk = gridKey(toCol);
          if (foreign && hk) { l.host[ck] = hk; if (l.col) delete l.col[ck]; } else if (cols.includes(toCol)) delete l.host[ck];
        });
        apply(); if (!quiet) toast('Moved');
      }
      clear(); target = null; into = null; if (quiet) { finish(); card.classList.add('cl-edit'); } // stays marked until a click outside
    };
    document.addEventListener('pointermove', move, true); document.addEventListener('pointerup', up, true); document.addEventListener('pointercancel', up, true); // anywhere on the page: letting go outside the card still drops it
  };
  if (quiet) { const bx = host(first); if (bx) start(opts.press, first, bx); else finish(); }
  else main.addEventListener('pointerdown', down, true);
}

// ---------- the menu bar (computer): drag its right edge ----------
function sideApply(w) { if (w) { document.body.style.setProperty('--sidew', w + 'px'); document.body.classList.add('cl-sidew'); } else { document.body.style.removeProperty('--sidew'); document.body.classList.remove('cl-sidew'); } }

// ---------- start ----------
export function startCardLayout() {
  try { const t = sessionStorage.getItem('folio-toast'); if (t) { sessionStorage.removeItem('folio-toast'); setTimeout(() => toast(t), 400); } } catch {}
  // the menu bar (computer, wide layout): point at its right edge and drag to resize it; double-click that edge to put it back
  const sideEdge = e => { const sd = document.getElementById('side'); if (!sd || document.body.dataset.layout !== 'wide' || e.pointerType !== 'mouse') return null; const r = sd.getBoundingClientRect(); return e.clientY >= r.top && e.clientY <= r.bottom && Math.abs(e.clientX - r.right) <= 6 ? sd : null; };
  document.addEventListener('pointermove', e => { if (e.buttons) return; document.body.classList.toggle('cl-side-edge', !!sideEdge(e)); }, true);
  document.addEventListener('pointerdown', e => {
    const sd = sideEdge(e); if (!sd || e.button !== 0) return;
    e.preventDefault(); e.stopPropagation(); const x0 = e.clientX, w0 = sd.offsetWidth; let w = w0; document.body.classList.add('cl-dragging');
    const move = ev => { w = Math.round(Math.max(220, Math.min(520, w0 + ev.clientX - x0))); sideApply(w); };
    const up = () => { document.removeEventListener('pointermove', move, true); document.removeEventListener('pointerup', up, true); document.body.classList.remove('cl-dragging'); if (w !== w0) { const a = all(); a.__side = { w }; save(a); } };
    document.addEventListener('pointermove', move, true); document.addEventListener('pointerup', up, true);
  }, true);
  document.addEventListener('dblclick', e => { if (sideEdge(e)) { const x = all(); delete x.__side; save(x); sideApply(0); } }, true);
  // computer (mouse / trackpad): no mode. Point at an edge (left, right, top, bottom) or the bottom-right corner and drag to resize;
  // drag the title area to move the card; double-click the title to put its size back
  const CUR = { l: 'cl-cur-ew', r: 'cl-cur-ew', t: 'cl-cur-ns', b: 'cl-cur-ns', rb: 'cl-cur-nwse', lt: 'cl-cur-nwse', rt: 'cl-cur-nesw', lb: 'cl-cur-nesw', title: 'cl-cur-grab' };
  let hov = null;
  const unhover = () => { if (hov) { hov.classList.remove(...Object.values(CUR), 'cl-hov'); delete hov.dataset.clHz; hov = null; } };
  /* never stuck: a new press while nothing is being dragged clears a leftover "dragging" state */
  document.addEventListener('pointerdown', e => { if (document.body.classList.contains('cl-dragging') && e.isPrimary && !sideEdge(e)) document.body.classList.remove('cl-dragging'); }, true);
  /* a rounded corner leaves the very corner outside the card for the pointer: find the card under it from the cards' boxes */
  const cardNear = (x, y) => { const m = document.getElementById('main'); if (!m) return null; let best = null;
    for (const c of m.querySelectorAll(CARD)) { if (c.offsetParent === null || c.closest('.sheet, .menu')) continue; const r = c.getBoundingClientRect(); if (x >= r.left - 1 && x <= r.right + 1 && y >= r.top - 1 && y <= r.bottom + 1 && (!best || best.contains(c))) best = c; }
    return best; };
  const cardAt = e => { if (!e.target.closest || document.body.classList.contains('cl-dragging')) return null; let c = e.target.closest(CARD);
    if (!c && !e.target.closest('button, a, input, select, textarea, .sheet, .menu, #fnav, #fplate')) { const n = cardNear(e.clientX, e.clientY); if (n && zoneAt(n, e.clientX, e.clientY, 7) && zoneAt(n, e.clientX, e.clientY, 7) !== 'title') c = n; } return c && c.closest('#main .pbody, #main') && !c.closest('.cledit-bar') && !c.classList.contains('cl-move') ? c : null; };
  // a control inside the card (a button, a field, a link…) keeps working; the card itself being a link or a button does not count
  const inside = (c, e, sel) => { const a = e.target.closest(sel); return !!(a && a !== c && c.contains(a)); };
  const zone = (c, e) => { const z = zoneAt(c, e.clientX, e.clientY, 7); return z === 'title' && inside(c, e, ACTIVE) ? null : z; };
  document.addEventListener('pointermove', e => {
    if (e.pointerType !== 'mouse' || e.buttons) return;
    if (e.target.closest && e.target.closest('.cl-hov > .clh')) return; /* on the shown handle: keep it */
    const c = cardAt(e); if (c !== hov) unhover();
    if (!c) return; const z = zone(c, e); if ((!z || z === 'title') && inside(c, e, SKIP)) return; // the outer edge always resizes, even over a table or a link
    hov = c; c.classList.remove(...Object.values(CUR)); if (z) c.classList.add(CUR[z]);
    /* the handle of the edge or corner under the pointer shows (hidden otherwise) */
    if (z && z !== 'title') { addHandles(c); c.classList.add('cl-hov'); c.dataset.clHz = z; } else { c.classList.remove('cl-hov'); delete c.dataset.clHz; }
  }, true);
  document.addEventListener('pointerdown', e => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    const c = cardAt(e); if (!c || e.target.closest('.clh')) return;
    const z = zone(c, e); if (!z || (z === 'title' && inside(c, e, SKIP))) return; // the outer edge always resizes, even over a table or a link
    unhover();
    if (z !== 'title') { e.preventDefault(); e.stopPropagation(); edgeDrag(c, z, e, c); return; }
    // the title: a move starts once the pointer really moves, so a plain click still opens a card that is a link
    const x0 = e.clientX, y0 = e.clientY;
    const mv = ev => { if (Math.abs(ev.clientX - x0) + Math.abs(ev.clientY - y0) < 5) return; off(); try { getSelection().removeAllRanges(); } catch {} reposition(c, { press: ev }); };
    const off = () => { document.removeEventListener('pointermove', mv, true); document.removeEventListener('pointerup', off, true); };
    document.addEventListener('pointermove', mv, true); document.addEventListener('pointerup', off, true);
    e.preventDefault(); // no text selection while dragging (a click still happens)
  }, true);
  /* Safari (Mac, mouse or Magic Trackpad): stopping the pointer press is not enough there. Its own text selection and
     "drag a link / picture / text out of the page" then take over in the middle of a resize or move: the card stops, jumps back
     or stays stuck. The mouse press itself is stopped too, and no native drag or selection can start while a card is held. */
  const held = () => document.body.classList.contains('cl-dragging') || !!document.querySelector('#main .cl-lift') || document.body.classList.contains('pm-dragging');
  document.addEventListener('mousedown', e => {
    if (e.button !== 0 || !e.target.closest) return;
    if (e.target.closest('.clh, .pmh, .pm-bar, .pm-grab')) { e.preventDefault(); return; }
    const c = cardAt(e); if (!c) return; const z = zone(c, e);
    if (z && !(z === 'title' && inside(c, e, SKIP))) { e.preventDefault(); try { getSelection().removeAllRanges(); } catch {} }
  }, true);
  for (const t of ['dragstart', 'selectstart']) document.addEventListener(t, e => { if (held()) e.preventDefault(); }, true);
  document.addEventListener('dblclick', e => { const c = cardAt(e); if (c && zone(c, e) === 'title') { e.preventDefault(); unsizeCard(c); toast('Size reset'); } }, true);
  document.addEventListener('contextmenu', e => { if ((fired || timer || session) && e.target.closest && e.target.closest(CARD)) e.preventDefault(); }, true);
  // touch screens: a long-press on a card's edge (top, bottom, left or right) turns on moving and resizing together, for every card
  let timer = 0, x0 = 0, y0 = 0, fired = false;
  const cancel = () => { clearTimeout(timer); timer = 0; };
  document.addEventListener('pointerdown', e => {
    fired = false; if (e.pointerType === 'mouse' || !e.target.closest) return;
    const card = e.target.closest(CARD); if (!card || !card.closest('#main') || card.classList.contains('cl-move') || document.querySelector('.cl-move') || e.target.closest(SKIP)) return;
    const z = zoneAt(card, e.clientX, e.clientY, 26); if (!z || z === 'title') return; // only near the edges: the middle of a card stays for scrolling and typing
    x0 = e.clientX; y0 = e.clientY; cancel();
    timer = setTimeout(() => { timer = 0; fired = true; try { navigator.vibrate && navigator.vibrate(12); } catch {} reposition(card); }, 550);
  }, true);
  document.addEventListener('pointermove', e => { if (timer && Math.abs(e.clientX - x0) + Math.abs(e.clientY - y0) > 8) cancel(); }, true);
  for (const ev of ['pointerup', 'pointercancel']) document.addEventListener(ev, cancel, true);
  document.addEventListener('scroll', cancel, true);
  document.addEventListener('click', e => { if (fired) { e.stopPropagation(); e.preventDefault(); fired = false; } }, true);
  // keep the saved layout on every screen
  let q = 0; const later = () => { if (!q) q = requestAnimationFrame(() => { q = 0; apply(); sideApply((all().__side || {}).w); }); };
  const main = () => document.getElementById('main');
  // only when a card is added (a new screen or a redrawn section), not on every keystroke
  const isCard = n => n.nodeType === 1 && !n.classList.contains('clh') && (n.matches(CARD) || (n.firstElementChild && n.querySelector(CARD)));
  new MutationObserver(ms => { for (const m of ms) if (m.addedNodes.length && m.target.closest && m.target.closest('#main') && [...m.addedNodes].some(isCard)) { later(); return; } })
    .observe(document.body, { childList: true, subtree: true });
  addEventListener('hashchange', later);
  /* turning the screen: the other orientation's layout goes on. iOS reports the final size a little late, so put it on again once things settle */
  let lastO = orient(); const turned = () => { later(); if (orient() !== lastO) { lastO = orient(); for (const t of [120, 400, 900, 1600]) setTimeout(later, t); } };
  addEventListener('resize', turned); addEventListener('orientationchange', () => { for (const t of [0, 150, 500, 1000, 1800]) setTimeout(turned, t); });
  try { matchMedia('(orientation: portrait)').addEventListener('change', () => { for (const t of [0, 200, 700, 1500]) setTimeout(turned, t); }); } catch {}
  if (window.visualViewport) visualViewport.addEventListener('resize', turned);
  // coming back from another app: iOS can report odd sizes for a moment, so the device kind (and with it which saved layout is used)
  // may flip and flip back. Put the saved layout on again whenever the device kind changes, and once more after returning
  new MutationObserver(later).observe(document.body, { attributes: true, attributeFilter: ['data-device', 'data-layout', 'data-duo'] });
  const back = () => { if (document.visibilityState === 'visible') { later(); setTimeout(later, 400); setTimeout(later, 1500); } };
  document.addEventListener('visibilitychange', back); addEventListener('pageshow', back); addEventListener('focus', back); D.onChange(ev => { if (!ev || ev.id === 'home' || ev.type === 'sync') later(); });
  later(); main();
}
export { resetPage };
export const hasLayout = () => !!all()[pageKey()];
export const _test = { pageKey, cardKey, apply, legacyKey };
