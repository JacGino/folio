// Card layout: right-click (mouse) / two-finger click (trackpad) / long-press (touch) on any white card
// → Resize · Reposition · Reset. Layouts are kept per kind of device (iPhone, Duo, iPad, computer) and sync
// between devices of that kind. The gaps between cards are never changed: only size and order.
import * as D from './data.js';
import { h, icon, menu, toast } from './ui.js';

const CARD = '.hcard, .kb, .kstrip, .ccsec, .cchwrap, #main .group';
const SKIP = 'input, textarea, select, a, [contenteditable="true"], .cellpop, .menu, .sheet, .adjbar, .cledit-bar, [data-lp], .cover, .avatar, .colrz, .rzr, .rz';
const dev = () => document.body.dataset.device || 'pc';
const field = () => 'cl:' + dev();
const rec = () => D.live('home') || D.getRec('home');
const all = () => { const r = rec(); return JSON.parse(JSON.stringify((r && D.val(r, field())) || {})); }; // a copy: editing the saved one in place would look like no change
const save = (lay) => { const r = rec(); if (r) { D.update(r.id, { [field()]: JSON.parse(JSON.stringify(lay)) }); D.flush && D.flush(); } };

/** the page this card is on, without record ids: #/project/abc/cc → project/*\/cc */
const pageKey = () => (location.hash || '#/home').replace(/^#\/?/, '').split('/').map(p => /^[a-z]+\d|^r[0-9a-z]{6,}$|\d/.test(p) ? '*' : p).join('/') || 'home';
const sig = el => [...el.classList].filter(c => !/^(cl-|pressing|editing|on$|open$)/.test(c)).sort().join('.');
/** a stable name for a card: its kind + its title (or label), else its place among cards of that kind */
function cardKey(el) {
  const t = el.querySelector(':scope h2, :scope h3, :scope .hc-t, :scope small, :scope .gtitle, :scope b');
  const text = (t && t.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 40);
  if (text) return sig(el) + '|' + text;
  const box = host(el); const same = cardsIn(box).filter(c => sig(c) === sig(el));
  return sig(el) + '#' + same.indexOf(el);
}
/** the grid / flex box the card is laid out in (skips display: contents wrappers) */
function host(el) { let p = el.parentElement; while (p && getComputedStyle(p).display === 'contents') p = p.parentElement; return p; }
/** side-by-side columns (e.g. the two columns on a project page): a card may move from one into another */
function columns(box) {
  if (!box || box.matches(CARD)) return [box];
  const kids = b => [...b.children].filter(c => /(^|\s)(tabstack|pside|ccleft|ccright)(\s|$)/.test(c.className) && !c.matches(CARD));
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
function apply() {
  const main = document.getElementById('main'); if (!main) return;
  const lay = all()[pageKey()];
  if (!lay) { // nothing saved for this page: only undo what a reset left behind, and measure nothing (no lag while typing)
    main.querySelectorAll('.cl-sized, .cl-ordered').forEach(unstyle); main.querySelectorAll('.cl-flow').forEach(b => b.classList.remove('cl-flow')); main.querySelectorAll('.cl-wrap').forEach(b => b.classList.remove('cl-wrap')); return; }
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
      const pos = k => { const i = lay.order.indexOf(k); return i < 0 ? 1000 + keys.indexOf(k) : i; };
      const d = getComputedStyle(box).display; if (!/grid|flex/.test(d)) box.classList.add('cl-flow');
      cards.forEach((c, i) => { c.style.order = String(pos(keys[i]) * 10); c.classList.add('cl-ordered'); });
      // the other pieces in the column (button rows, notes) stay right after the card they came after, so nothing jumps around
      let last = -5, hi = -5; for (const ch of box.children) { if (cards.includes(ch)) { last = +ch.style.order; hi = Math.max(hi, last); continue; } if (ch.classList.contains('cl-ordered') || getComputedStyle(ch).display === 'contents') continue; ch.style.order = String((ch.querySelector(CARD) ? hi : last) + 5); ch.dataset.clFollow = '1'; }
    }
    cards.forEach((c, i) => { const s = lay.size && lay.size[keys[i]]; if (s) size(c, box, s); else if (c.classList.contains('cl-sized')) unsize(c); });
    wrapCheck(box);
  }
}
function unstyle(el) { el.style.order = ''; el.classList.remove('cl-ordered'); unsize(el); el.parentElement && el.parentElement.querySelectorAll(':scope > [data-cl-follow]').forEach(x => { x.style.order = ''; delete x.dataset.clFollow; }); }
function unsize(el) { for (const p of ['grid-column', 'width', 'height', 'justify-self', 'max-width', 'overflow', 'align-self', 'margin-left']) el.style.removeProperty(p); const was = el.classList.contains('cl-narrow'); el.classList.remove('cl-sized', 'cl-narrow'); if (was) wrapCheck(el.parentElement); }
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
    if (s.al === 'end') el.style.setProperty('margin-left', 'auto', 'important'); else el.style.removeProperty('margin-left');
  } else if (s.w) {
    el.style.removeProperty('margin-left');
    if (cs.display.includes('grid')) {
      const cols = cs.gridTemplateColumns.split(' ').filter(Boolean).length || 1;
      const span = Math.max(1, Math.min(cols, Math.ceil(s.w * cols - 0.08)));
      el.style.setProperty('grid-column', span >= cols ? '1 / -1' : 'span ' + span, 'important');
      el.style.setProperty('width', Math.min(100, s.w / (span / cols) * 100).toFixed(2) + '%', 'important');
      el.style.setProperty('justify-self', s.al === 'end' ? 'end' : 'start', 'important');
    } else { el.style.setProperty('width', (s.w * 100).toFixed(2) + '%', 'important'); el.style.setProperty('align-self', s.al === 'end' ? 'flex-end' : 'flex-start', 'important'); }
    el.style.setProperty('max-width', '100%', 'important');
  }
  if (s.h) { el.style.setProperty('height', s.h + 'px', 'important'); el.style.setProperty('overflow', 'auto', 'important'); el.style.setProperty('align-self', 'start', 'important'); }
  el.classList.add('cl-sized');
}

// ---------- the menu ----------
function open(card, x, y) {
  if (document.querySelector('.cl-edit')) return;
  const anchor = h('span', { style: { position: 'fixed', left: x + 'px', top: y + 'px', width: '1px', height: '1px' } }); document.body.append(anchor);
  menu(anchor, [
    { label: 'Resize', icon: 'expand', run: () => resize(card) },
    { label: 'Reposition', icon: 'drag', run: () => reposition(card) },
    { label: 'Reset layout', icon: 'undo', run: () => resetPage() },
  ]);
  setTimeout(() => anchor.remove(), 400);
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
function resize(card) {
  const box = host(card), key = cardKey(card);
  card.classList.add('cl-edit');
  const hs = ['l', 't', 'r', 'b', 'rb'].map(k => h('span', { class: 'clh clh-' + k, 'aria-label': 'Drag to resize' })); // all four edges and the corner
  card.append(...hs);
  let s = { ...((all()[pageKey()] || {}).size || {})[key] };
  const finish = () => { card.classList.remove('cl-edit'); hs.forEach(x => x.remove()); b.remove(); document.removeEventListener('keydown', esc); };
  const esc = e => { if (e.key === 'Escape') done(); };
  const done = () => { store(l => { l.size = l.size || {}; if (s.w || s.h) l.size[key] = s; else delete l.size[key]; }); finish(); toast('Saved'); };
  const b = bar('Drag the edges to resize', done, () => { s = {}; unsize(card); }, card);
  document.addEventListener('keydown', esc);
  hs.forEach(hd => hd.addEventListener('pointerdown', e => {
    e.preventDefault(); e.stopPropagation(); try { hd.setPointerCapture(e.pointerId); } catch {}
    const r0 = card.getBoundingClientRect(), bw = box.getBoundingClientRect().width, x0 = e.clientX, y0 = e.clientY, k = hd.className;
    const move = ev => {
      const side = k.includes('clh-l') ? 'l' : k.includes('clh-t') ? 't' : '';
      if (k.includes('clh-r')) { s.w = Math.max(0.15, Math.min(1, (r0.width + ev.clientX - x0) / bw)); delete s.al; }
      if (side === 'l') { s.w = Math.max(0.15, Math.min(1, (r0.width - (ev.clientX - x0)) / bw)); s.al = 'end'; } // from the left: the right edge stays put
      if (k.includes('clh-b') || k.includes('clh-rb')) s.h = Math.round(Math.max(60, r0.height + ev.clientY - y0));
      if (side === 't') s.h = Math.round(Math.max(60, r0.height - (ev.clientY - y0))); // from the top: drag up for taller, down for shorter
      if (s.w > 0.985) { s.w = 1; delete s.al; }
      else if (k.includes('clh-r') || side === 'l') { const near = [1 / 3, 1 / 2, 2 / 3].find(f => Math.abs(s.w - f) < 0.06); if (near) s.w = +near.toFixed(4); } // snaps to ⅓ · ½ · ⅔, so narrowed cards fit side by side
      size(card, box, s); wrapCheck(box);
    };
    const up = () => { hd.removeEventListener('pointermove', move); hd.removeEventListener('pointerup', up); hd.removeEventListener('pointercancel', up); };
    hd.addEventListener('pointermove', move); hd.addEventListener('pointerup', up); hd.addEventListener('pointercancel', up);
  }));
}

// ---------- reposition: pick the card up and drop it before / after another card ----------
// the screen gaps a moving card may not cross: the card area's own left / right edges (at least 8px in from the screen, like the cover photo),
// and 16px below the top of the screen (below the status bar / notch on iPhone and iPad)
function lockGaps(box) {
  const b = box.getBoundingClientRect(); let safe = 0;
  try { const pr = document.createElement('div'); pr.style.cssText = 'position:fixed;top:0;left:0;height:env(safe-area-inset-top,0px);width:1px;visibility:hidden;pointer-events:none'; document.body.append(pr); safe = pr.offsetHeight; pr.remove(); } catch {}
  return { l: Math.max(8, b.left), r: Math.min(innerWidth - 8, b.right), t: safe + 16, top: b.top }; // top: where the cards start (just under the tabs / title), never passed
}
function reposition(first) {
  // page-wide: every card on the page can be picked up and dropped, as many times as you like, until Done
  const main = document.getElementById('main'); if (!main) return;
  const hash = location.hash;
  const mark = () => main.querySelectorAll(CARD).forEach(c => { if (c.offsetParent !== null && !c.closest('.cledit-bar')) c.classList.add('cl-edit', 'cl-move'); });
  const clear = () => main.querySelectorAll('.cl-before, .cl-after').forEach(c => c.classList.remove('cl-before', 'cl-after'));
  let dragging = false;
  const finish = () => {
    clearInterval(tick); main.removeEventListener('pointerdown', down, true); document.removeEventListener('keydown', esc);
    main.querySelectorAll('.cl-move, .cl-lift').forEach(c => { c.classList.remove('cl-edit', 'cl-move', 'cl-lift'); c.style.removeProperty('transform'); });
    clear(); b.remove();
  };
  const esc = e => { if (e.key === 'Escape') finish(); };
  const b = bar('Drag any card to its new place', finish, null, null);
  // cards drawn again (a sync arrives) join in; going to another page ends it
  const tick = setInterval(() => { if (location.hash !== hash || !b.isConnected) finish(); else if (!dragging) mark(); }, 500);
  mark(); document.addEventListener('keydown', esc);
  const visualOrder = box => cardsIn(box).map(c => [c, c.getBoundingClientRect()]).sort((a, b) => Math.abs(a[1].top - b[1].top) > 12 ? a[1].top - b[1].top : a[1].left - b[1].left).map(x => x[0]);
  // the box that really scrolls (Folio scrolls inside #main, not the window)
  const scroller = el => { for (let n = el.parentElement; n && n !== document.body; n = n.parentElement) { const o = getComputedStyle(n).overflowY; if (/(auto|scroll)/.test(o) && n.scrollHeight > n.clientHeight + 2) return n; } return document.scrollingElement; };
  const down = e => {
    if (e.button > 0 || e.target.closest('.cledit-bar')) return;
    const card = e.target.closest(CARD); if (!card || !main.contains(card)) return;
    if (!card.classList.contains('cl-move')) mark();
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
    const x0 = e.clientX, y0 = e.clientY; card.classList.add('cl-lift'); dragging = true; b.style.pointerEvents = 'none'; // the floating bar never hides the place under the finger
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
      if (t && t !== card && cols.includes(colOf(t, cols))) {
        const hb = colOf(t, cols), rt = t.getBoundingClientRect(); const wide = rt.width > rectOf(hb).width * 0.7;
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
      card.removeEventListener('pointermove', move); card.removeEventListener('pointerup', up); card.removeEventListener('pointercancel', up);
      document.removeEventListener('touchmove', noScroll); cancelAnimationFrame(raf); sc.removeEventListener('scroll', onScroll); removeEventListener('scroll', onScroll);
      card.style.removeProperty('transform'); card.classList.remove('cl-lift'); dragging = false; b.style.pointerEvents = '';
      const toCol = target ? colOf(target, cols) : into, fromCol = colOf(card, cols);
      if (toCol) {
        // the order of the column it lands in (and of the one it left), as you see them
        const list = colCards(toCol, card); const i = target ? list.indexOf(target) : list.length; list.splice(target && after ? i + 1 : i, 0, card);
        const from = toCol === fromCol ? [] : colCards(fromCol, card);
        const keys = [...from.map(cardKey), ...list.map(cardKey)];
        if (toCol !== fromCol) { if (target) (after ? target.after(card) : target.before(card)); else toCol.append(card); }
        store(l => {
          const old = (l.order || []).filter(k => !keys.includes(k)); l.order = [...old, ...keys];
          if (cols.length > 1) { l.col = l.col || {}; list.forEach(c => l.col[cardKey(c)] = cols.indexOf(toCol)); from.forEach(c => l.col[cardKey(c)] = cols.indexOf(fromCol)); }
        });
        apply(); toast('Moved');
      }
      clear(); target = null; into = null;
    };
    card.addEventListener('pointermove', move); card.addEventListener('pointerup', up); card.addEventListener('pointercancel', up);
  };
  main.addEventListener('pointerdown', down, true);
}

// ---------- the menu bar (computer): drag its right edge ----------
function sideResize() {
  const side = document.getElementById('side'); if (!side || document.body.dataset.layout !== 'wide') return;
  side.classList.add('cl-edit'); const hd = h('span', { class: 'clh clh-r' }); side.append(hd);
  let w = (all().__side || {}).w || side.offsetWidth;
  const finish = () => { side.classList.remove('cl-edit'); hd.remove(); b.remove(); };
  const b = bar('Drag the right edge to resize the menu bar', () => { store(() => {}); const a = all(); a.__side = { w }; save(a); finish(); toast('Saved'); },
    () => { w = 0; document.body.style.removeProperty('--sidew'); document.body.classList.remove('cl-sidew'); const a = all(); delete a.__side; save(a); });
  hd.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); try { hd.setPointerCapture(e.pointerId); } catch {}
    const x0 = e.clientX, w0 = side.offsetWidth;
    const move = ev => { w = Math.round(Math.max(220, Math.min(520, w0 + ev.clientX - x0))); sideApply(w); };
    const up = () => { hd.removeEventListener('pointermove', move); hd.removeEventListener('pointerup', up); };
    hd.addEventListener('pointermove', move); hd.addEventListener('pointerup', up); });
}
function sideApply(w) { if (w) { document.body.style.setProperty('--sidew', w + 'px'); document.body.classList.add('cl-sidew'); } else { document.body.style.removeProperty('--sidew'); document.body.classList.remove('cl-sidew'); } }

// ---------- start ----------
export function startCardLayout() {
  try { const t = sessionStorage.getItem('folio-toast'); if (t) { sessionStorage.removeItem('folio-toast'); setTimeout(() => toast(t), 400); } } catch {}
  // right-click / two-finger click
  document.addEventListener('contextmenu', e => {
    if (e.defaultPrevented || !e.target.closest) return;
    if (e.target.closest('#side') && !e.target.closest('input, textarea, a, [data-lp]') && document.body.dataset.layout === 'wide') {
      e.preventDefault(); const a = h('span', { style: { position: 'fixed', left: e.clientX + 'px', top: e.clientY + 'px' } }); document.body.append(a);
      menu(a, [{ label: 'Resize menu bar', icon: 'expand', run: sideResize }, { label: 'Reset menu bar', icon: 'undo', run: () => { const x = all(); delete x.__side; save(x); sideApply(0); } }]); setTimeout(() => a.remove(), 400); return;
    }
    const card = e.target.closest(CARD);
    if (!card || !card.closest('#main') || e.target.closest(SKIP)) return;
    e.preventDefault(); open(card, e.clientX, e.clientY);
  });
  // long-press (touch screens)
  let timer = 0, x0 = 0, y0 = 0, fired = false;
  const cancel = () => { clearTimeout(timer); timer = 0; };
  document.addEventListener('pointerdown', e => {
    fired = false; if (e.pointerType === 'mouse' || !e.target.closest) return;
    const card = e.target.closest(CARD); if (!card || !card.closest('#main') || card.classList.contains('cl-move') || e.target.closest(SKIP + ', button:not(.kb), .tag, .dchip, .fv, .val, [role="row"]')) return;
    x0 = e.clientX; y0 = e.clientY; cancel();
    timer = setTimeout(() => { timer = 0; fired = true; try { navigator.vibrate && navigator.vibrate(12); } catch {} open(card, x0, y0); }, 550);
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
  addEventListener('hashchange', later); addEventListener('resize', later); D.onChange(ev => { if (!ev || ev.id === 'home' || ev.type === 'sync') later(); });
  later(); main();
}
export const _test = { pageKey, cardKey, apply };
