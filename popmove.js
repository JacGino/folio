// Folio v2 — every pop-up card (sheets, small dialogs) can be resized from its four edges and moved freely by its title bar,
// with a mouse, a trackpad or a finger, on every screen. The size and place are remembered per pop-up and per screen
// (and kept inside the screen); double-click / double-tap the title bar to put it back to normal.
// Full-screen pages (Long Text, the file viewer) are left alone.
const SEL = '.sheet:not(.ltfull):not(.fviewfs), .gmodal';
const KEY = 'folio-popsize';
const MIN_W = 240, MIN_H = 160, EDGE = 8;
const all = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; } };
const save = a => { try { localStorage.setItem(KEY, JSON.stringify(a)); } catch {} };
const screenKey = () => `${document.body.dataset.device || 'pc'}:${innerWidth > innerHeight ? 'land' : 'port'}`;
const popKey = p => screenKey() + ':' + String(p.getAttribute('aria-label') || p.querySelector('h2')?.textContent || 'popup').split(' — ')[0].trim();
const bar = p => p.querySelector(':scope > header') || p.querySelector(':scope > h2');
const vw = () => (window.visualViewport ? visualViewport.width : innerWidth), vh = () => (window.visualViewport ? visualViewport.height : innerHeight);

function place(p, r) { // r: {l, t, w, h} in px; kept inside the screen
  const W = vw(), H = vh();
  const w = Math.max(MIN_W, Math.min(r.w, W - 2 * EDGE)), hh = Math.max(MIN_H, Math.min(r.h, H - 2 * EDGE));
  const l = Math.max(EDGE, Math.min(r.l, W - w - EDGE)), t = Math.max(EDGE, Math.min(r.t, H - hh - EDGE));
  const set = (k, v) => p.style.setProperty(k, v, 'important');
  p.classList.add('pm-on');
  set('position', 'fixed'); set('left', l + 'px'); set('top', t + 'px'); set('width', w + 'px'); set('height', hh + 'px');
  set('right', 'auto'); set('bottom', 'auto'); set('margin', '0'); set('max-width', 'none'); set('max-height', 'none'); set('min-height', '0'); set('transform', 'none');
  return { l, t, w, h: hh };
}
function unplace(p) {
  for (const k of ['position', 'left', 'top', 'width', 'height', 'right', 'bottom', 'margin', 'max-width', 'max-height', 'min-height', 'transform']) p.style.removeProperty(k);
  p.classList.remove('pm-on');
}
const rectOf = p => { const r = p.getBoundingClientRect(); return { l: r.left, t: r.top, w: r.width, h: r.height }; };

function attach(p) {
  if (p.dataset.pm) return; p.dataset.pm = '1';
  const k = popKey(p);
  // the remembered size and place for this pop-up on this screen
  const was = all()[k]; if (was) requestAnimationFrame(() => place(p, was));
  const store = r => { const a = all(); a[k] = r; save(a); };
  // drag: dir is 'move' or any of l / r / t / b
  const drag = (e, dir) => {
    if (e.button > 0) return;
    e.preventDefault(); e.stopPropagation();
    const el = e.currentTarget; try { el.setPointerCapture(e.pointerId); } catch {}
    const r0 = rectOf(p), x0 = e.clientX, y0 = e.clientY; let r = r0, moved = false;
    document.body.classList.add('pm-dragging');
    const mv = ev => {
      const dx = ev.clientX - x0, dy = ev.clientY - y0; if (!moved && Math.abs(dx) + Math.abs(dy) < 3) return; moved = true;
      const n = { ...r0 };
      if (dir === 'move') { n.l += dx; n.t += dy; }
      if (dir.includes('r')) n.w = r0.w + dx;
      if (dir.includes('b')) n.h = r0.h + dy;
      if (dir.includes('l')) { n.w = Math.max(MIN_W, r0.w - dx); n.l = r0.l + r0.w - n.w; } // from the left: the right edge stays put
      if (dir.includes('t')) { n.h = Math.max(MIN_H, r0.h - dy); n.t = r0.t + r0.h - n.h; } // from the top: the bottom edge stays put
      r = place(p, n);
    };
    const up = () => { el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); document.body.classList.remove('pm-dragging'); if (moved) store(r); };
    el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  };
  for (const d of ['l', 'r', 't', 'b']) {
    const hd = document.createElement('span'); hd.className = 'pmh pmh-' + d; hd.setAttribute('aria-hidden', 'true');
    hd.addEventListener('pointerdown', e => drag(e, d)); p.append(hd);
  }
  const hb = bar(p);
  if (hb) {
    hb.classList.add('pm-bar');
    hb.addEventListener('pointerdown', e => { if (e.target.closest('button, a, input, select, textarea, [contenteditable="true"]')) return; drag(e, 'move'); });
    // double-click / double-tap the title bar: back to the normal size and place
    let last = 0;
    const reset = () => { unplace(p); const a = all(); delete a[k]; save(a); };
    hb.addEventListener('dblclick', e => { if (!e.target.closest('button')) reset(); });
    hb.addEventListener('pointerup', e => { if (e.pointerType === 'mouse' || e.target.closest('button')) return; const t = Date.now(); if (t - last < 320) reset(); last = t; });
  }
}
// keep a moved pop-up inside the screen when the screen turns or the window changes size
const refit = () => document.querySelectorAll('.pm-on').forEach(p => place(p, rectOf(p)));
export function startPopMove() {
  let q = 0; const scan = () => { if (q) return; q = requestAnimationFrame(() => { q = 0; document.querySelectorAll(SEL).forEach(attach); }); };
  new MutationObserver(scan).observe(document.body, { childList: true, subtree: true });
  addEventListener('resize', () => requestAnimationFrame(refit));
  scan();
}
