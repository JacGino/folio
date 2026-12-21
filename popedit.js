// Folio v2 — Notion-style edit card: a white card over the field you tapped.
// It lives inside the scrolling page (so it moves with the row, never drifts away),
// and the page scrolls so the card is always visible above the keyboard and the shortcut bar.
import * as D from './data.js';
import * as DB from './db.js';
import { h, textbox } from './ui.js';
import * as RT from './richtext.js';

const TOPBAR = 64, BAR = 76; // room for the top bar, and for the shortcut bar above the keyboard
export function popEdit(anchor, rec, p, after) {
  document.querySelector('.cellpop')?.dispatchEvent(new Event('commit'));
  if (!anchor.isConnected) return null; // the screen changed under the tap; nothing to edit
  const host = anchor.closest('#pane') || document.getElementById('main') || document.body;
  const num = p.type === 'number';
  // Enter starts a new line in text (remarks, address, findings…); one-line values (numbers, links, IDs, phone, email) finish on Enter.
  // Either way, ✓ above the keyboard or tapping outside saves.
  const single = p.single === true || num || p.type === 'url' || p.type === 'title' || /\b(ecx|wbs|ref|reference|id|phone|contact|tel|email|e-mail|number|no)\b/i.test(p.name || '');
  const inp = textbox({ cls: 'popin', multiline: true, label: p.name, attrs: { inputmode: num ? 'decimal' : p.type === 'url' ? 'url' : null, autocapitalize: p.type === 'url' ? 'off' : null, spellcheck: p.type === 'text' || p.type === 'title' ? null : 'false' } });
  if (/^ecx/i.test(p.name)) inp.style.fontFamily = 'var(--mono)';
  inp.value = 'value' in p ? (p.value ?? '') : (DB.raw(rec, p) ?? '');
  // formatting (B / I / U / S, text colour, highlight) in text fields of a record; never numbers, links, phone, email or reference numbers,
  // never the Long Text or the Connection Charge calculator (those use their own boxes or editInline, which has no record)
  const rich = !!rec && p.rich !== false && !num && p.type !== 'url' && !/\b(ecx|ecpar|wbs|ref|reference|id|phone|contact|tel|email|e-mail|ic)\b/i.test(p.name || '');
  if (rich) { inp.contentEditable = 'true'; inp.classList.add('rich'); const html = RT.fmtOf(rec, p.id, inp.value); if (html) inp.innerHTML = RT.clean(html); }
  if (p.ph) { inp.placeholder = p.ph; inp.setAttribute('aria-label', p.ph); }
  const box = h('div', { class: 'cellpop' + (host.clientWidth < 700 ? ' popwide' : '') }, inp);
  // room below the page while editing, so a field near the bottom (Wayleave, Technical findings…) can still scroll up above the keyboard
  const spacer = h('div', { class: 'popspace', 'aria-hidden': 'true', style: `height:${Math.round(innerHeight * 0.7)}px` });
  const place = () => {
    const a = anchor.getBoundingClientRect(), hr = host.getBoundingClientRect();
    // narrow screens (iPhone, Duo outer): the card takes the whole width, short of the floating buttons on the right, so the text being typed is easy to see
    // the floating buttons standing on the right side (Duo outer, iPad): the card stops just before them; at the bottom (iPhone) they don't matter
    const side = [...document.querySelectorAll('#fnav *, #fplate, #backfab')].map(e => e.getBoundingClientRect()).filter(r => r.width > 20 && r.width < 140 && r.left > innerWidth * 0.6 && r.bottom > 0 && r.top < innerHeight);
    const column = side.length && Math.max(...side.map(r => r.bottom)) - Math.min(...side.map(r => r.top)) > 150; // a column of buttons, not the iPhone's row at the bottom
    const fl = column ? Math.min(...side.map(r => r.left)) : Infinity;
    const rightEdge = (fl < Infinity ? Math.min(host.clientWidth, fl - hr.left) : host.clientWidth) - 8;
    const wide = narrow();
    const w = wide ? rightEdge - 8 : Math.min(Math.max(a.width + 2, 260), anchor.closest('.kvwide') ? 1200 : 460, host.clientWidth - 16); // full-width rows edit at full width
    const left = wide ? 8 : Math.max(8, Math.min(a.left - hr.left + host.scrollLeft - 1, host.clientWidth - w - 8));
    box.style.left = left + 'px'; box.style.top = (a.top - hr.top + host.scrollTop - 1) + 'px'; box.style.width = w + 'px';
  };
  // keep the card between the top bar and the keyboard
  // measured against the shortcut bar itself when it is showing, so the card and the bar always agree on where the keyboard is
  let revealQueued = false;
  const reveal = () => {
    if (!box.isConnected || revealQueued) return; revealQueued = true;
    requestAnimationFrame(() => {
      revealQueued = false; if (!box.isConnected) return;
      const vv = window.visualViewport, vh = vv ? vv.height : innerHeight;
      const kb = document.querySelector('.kbar:not([hidden])') || document.querySelector('.ktog:not([hidden])'), kr = kb && kb.getBoundingClientRect(); // the format bar, or Aa when the bar is off: both sit right above the iPhone's bar
      let top, bottom;
      if (kr && kr.height) { bottom = kr.top - 10; top = kr.bottom + 8 - vh + TOPBAR; }
      else { top = (vv ? vv.offsetTop : 0) + TOPBAR; bottom = (vv ? vv.offsetTop + vv.height : innerHeight) - BAR; }
      const r = box.getBoundingClientRect();
      if (r.bottom > bottom + 3) host.scrollTop += Math.min(r.bottom - bottom + 12, Math.max(0, r.top - top));
      else if (r.top < top - 3 && r.bottom + (top - r.top) < bottom) host.scrollTop -= top - r.top + 12; // only move down if that doesn't hide it at the bottom
    });
  };
  // long text (a full-width row such as Technical findings) opens as a taller box
  const narrow = () => host.clientWidth < 700;
  const tall = !single && (!!anchor.closest('.kvwide') || narrow()); // on a narrow screen every multi-line field opens tall
  // never taller than the space between the top bar and the keyboard / shortcut bar (in CSS px: the card is zoomed with ⋯ → Zoom)
  const room = () => { const vv = window.visualViewport, kb = document.querySelector('.kbar:not([hidden])') || document.querySelector('.ktog:not([hidden])'), kr = kb && kb.getBoundingClientRect();
    const bottom = kr && kr.height ? kr.top : (vv ? vv.height : innerHeight); const z = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--zoom')) || 1;
    return Math.max(60, (bottom - TOPBAR - 24) / z); };
  const grow = () => { inp.style.height = 'auto'; inp.style.height = Math.min(room(), Math.max(tall ? 120 : 0, Math.min(inp.scrollHeight, innerHeight * (tall ? 0.42 : 0.35)))) + 'px'; };
  let done = false;
  const vvOn = () => setTimeout(() => { grow(); reveal(); }, 30);
  const close = save => {
    if (done) return; done = true;
    if (save && p.save) p.save(inp.value.replace(/\n+$/, '')); // custom fields (numbers with units, IC No, ECX / ECPAR No…) save themselves
    else if (save) {
      let val = inp.value.replace(/\n+$/, '');
      if (num) val = val.trim() === '' ? null : +val; else if (p.type === 'url') val = val.trim();
      const cur = D.getRec(rec.id);
      if (cur && val !== (DB.raw(cur, p) ?? (num ? null : ''))) { D.update(rec.id, { ['p:' + p.id]: val }); document.dispatchEvent(new CustomEvent('folio-row', { detail: rec.id })); }
    }
    if (save && rich) RT.saveFmt(rec.id, p.id, inp.innerHTML); // the formatting is kept beside the plain text
    if (save && !p.save && anchor.isConnected && anchor.childElementCount === 0 && inp.value.trim()) anchor.textContent = inp.value.replace(/\n+$/, ''); // show the new text right away
    box.remove(); anchor.classList.remove('editing'); document.dispatchEvent(new Event('folio-popclose')); // the format bar hides with the box (a removed box sends no blur)
    { const st = host.scrollTop; spacer.remove(); host.scrollTop = Math.min(st, host.scrollHeight - host.clientHeight); }
    if (window.visualViewport) { visualViewport.removeEventListener('resize', vvOn); visualViewport.removeEventListener('scroll', vvOn); }
    after && after();
  };
  inp.addEventListener('input', () => { grow(); reveal(); });
  inp.setAttribute('enterkeyhint', single ? 'done' : 'enter');
  inp.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && single) { e.preventDefault(); close(true); } if (e.key === 'Escape') { e.preventDefault(); close(false); } });
  inp.addEventListener('blur', () => setTimeout(() => close(true), 0));
  box.addEventListener('commit', () => close(true));
  host.append(spacer, box); anchor.classList.add('editing'); place(); grow();
  // stay on the field being edited: if the page moves under it (cards settling into place, a card above growing), the box follows straight away
  let lastTop = anchor.getBoundingClientRect().top, lastLeft = anchor.getBoundingClientRect().left;
  const lab = anchor.getAttribute('aria-label') || '';
  let off = box.getBoundingClientRect().top - anchor.getBoundingClientRect().top; // where the box sits against its field right after placing
  const follow = () => { if (!box.isConnected) return;
    if (!anchor.isConnected) { // the page was drawn again (the field you just left was saved): find this field in the new page and stay on it
      const same = lab ? [...host.querySelectorAll('[aria-label]')].filter(x => x.getAttribute('aria-label').split(':')[0] === lab.split(':')[0] && !x.closest('.cellpop')) : [];
      if (!same.length) return; // nothing like it any more: the box stays where it is
      const was = box.getBoundingClientRect().top; const again = same.sort((a, b) => Math.abs(a.getBoundingClientRect().top - was) - Math.abs(b.getBoundingClientRect().top - was))[0]; // two fields with the same name: the one nearest
      anchor = again; anchor.classList.add('editing'); lastTop = NaN; }
    const r = anchor.getBoundingClientRect(), b = box.getBoundingClientRect();
    // re-place when the field moved, or when the box and the field are no longer on the same line (the page scrolled under one of them)
    if (r.top !== lastTop || r.left !== lastLeft || (off != null && Math.abs(b.top - r.top - off) > 2)) { lastTop = r.top; lastLeft = r.left; place(); off = box.getBoundingClientRect().top - anchor.getBoundingClientRect().top; }
    requestAnimationFrame(follow); };
  requestAnimationFrame(follow);
  inp.focus({ preventScroll: true }); const n = inp.value.length; try { inp.setSelectionRange(n, n); } catch {}
  if (window.visualViewport) { visualViewport.addEventListener('resize', vvOn); visualViewport.addEventListener('scroll', vvOn); }
  setTimeout(reveal, 60); setTimeout(reveal, 400); setTimeout(reveal, 800); // the keyboard takes a moment to slide up
  return box;
}

/** type straight into the field (same card as every other field) instead of a sheet.
 *  onSave gets the typed text when you tap ✓, press Done or tap outside; Esc cancels. */
export function editInline(anchor, label, value, onSave, { num = false, single = true, ph = '' } = {}) {
  return popEdit(anchor, null, { id: 'inline', name: label, type: num ? 'number' : 'text', single, ph, value: value == null ? '' : String(value), save: v => { if (v !== (value == null ? '' : String(value))) onSave(v); } });
}
