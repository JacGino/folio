// One corner curve everywhere: any box drawn on the page (cards, panels, tinted rows, fields, buttons, tags …) whose corners
// are still nearly square gets the 24px curve, and a tall box with tight side padding gets enough inside space that no text
// sits in the curved corners. This also catches boxes that only appear with real data (rejection notes, checklist notes,
// Connection Charge summaries, Long Text, …). Floating buttons, table cells, checkboxes, covers and images are left alone.
const SKIP = '#fnav, #fnav *, #fplate, #fplate *, #backfab, #backfab *, .pdnav, .pdnav *, svg, svg *, canvas, img, video, '
  + 'input[type="checkbox"], input[type="radio"], input[type="range"], .clh, .adjh, .cledit-bar *, .hero, .fhead, .cover, .fcover, .pgcover, '
  + '#ccprint, #ccprint *, .td, .th, .tr, .hrow, .frow, .rrow, .ccr, .rjr, .gtr, .ccell, .ccgsep, .kbar, .dot, .clock *, .cctog, [role="switch"], [data-nocurve], [data-nocurve] *';
const R = 24;

function visible(c) {
  const bg = c.backgroundColor;
  const hasBg = bg && bg !== 'transparent' && !/rgba\([^)]*,\s*0\)$/.test(bg) && !/\/\s*0\)$/.test(bg);
  const hasBorder = parseFloat(c.borderTopWidth) > 0 && parseFloat(c.borderLeftWidth) > 0 && c.borderTopStyle !== 'none';
  return hasBg || hasBorder || c.boxShadow !== 'none';
}

// a box that holds its text itself (a note, a tag, a value) — not a container laying out other boxes (columns, panels, lists)
const INLINE = new Set(['SPAN', 'B', 'SMALL', 'I', 'EM', 'STRONG', 'A', 'BR', 'CODE', 'SVG', 'svg', 'P', 'U', 'S', 'SUB', 'SUP', 'MARK', 'TIME', 'LABEL']);
function holdsText(el) {
  if (![...el.childNodes].some(n => (n.nodeType === 3 && n.textContent.trim()) || (n.nodeType === 1 && n.textContent.trim()))) return false;
  return [...el.children].every(k => INLINE.has(k.tagName));
}
// read first, write after: measuring every box before changing any keeps the page from laying itself out again for each box (no lag on big lists)
function plan(el) {
  if (el.dataset.cv || !el.isConnected) return null;
  if (el.matches(SKIP)) return null;
  const w = el.offsetWidth, h = el.offsetHeight;
  if (w < 40 || h < 22) return null;
  const c = getComputedStyle(el);
  const tl = c.borderTopLeftRadius;
  if (tl.includes('%') || tl.includes(' ')) return null;                   // circles / elliptical shapes stay as they are
  const r = parseFloat(tl) || 0;
  if (r < 2 || r >= 20) return null;                                        // square on purpose (0) or already curved
  if (c.borderTopRightRadius !== tl || c.borderBottomLeftRadius !== tl || c.borderBottomRightRadius !== tl) return null; // joined groups
  if (!visible(c)) return null;
  // a tall box with tight sides: room so text never sits in the curve
  const pad = h >= 36 && !el.matches('button, select, input, textarea, a') && parseFloat(c.paddingLeft) < 12 && holdsText(el) ? 2 : el.matches('select, input, textarea') && parseFloat(c.paddingLeft) < 12 ? 1 : 0;
  return { el, rad: Math.min(R, h / 2), pad };
}
function apply({ el, rad, pad }) {
  el.dataset.cv = '1';
  el.style.setProperty('border-radius', rad + 'px', 'important');
  if (pad) el.style.setProperty('padding-left', '14px', 'important');
  if (pad === 2) el.style.setProperty('padding-right', '14px', 'important');
}

let queue = new Set(), timer = 0, pending = [];
// a plain text piece with no class or style of its own never draws a box: not worth measuring
const PLAIN = new Set(['SPAN', 'B', 'SMALL', 'I', 'EM', 'STRONG', 'BR', 'P', 'U', 'S', 'SUB', 'SUP', 'MARK', 'TIME', 'LABEL', 'LI', 'UL', 'OL', 'TBODY', 'THEAD', 'TR', 'COL', 'COLGROUP', 'OPTION', 'SCRIPT', 'STYLE', 'TEMPLATE']);
const worth = e => !(e instanceof SVGElement) && !(PLAIN.has(e.tagName) && !e.classList.length && !e.hasAttribute('style'));
// long lists draw only the rows on screen (content-visibility): a row is looked at when it comes near the screen, not all at once
const LAZY = '.task, .hubitem, .gantt .gtr:not(.ghd), .grid .chunk, .tline.full > li';
let io = null;
const lazyIO = () => io || (io = new IntersectionObserver(es => { for (const e of es) if (e.isIntersecting) { io.unobserve(e.target); e.target.dataset.cvok = '1'; soon(e.target); } }, { rootMargin: '300px 0px' }));
function collect(root, out, seen) {
  const walk = el => { for (let c = el.firstElementChild; c; c = c.nextElementSibling) {
    if (c instanceof SVGElement) continue;
    if (!c.dataset.cvok && c.matches(LAZY)) { lazyIO().observe(c); continue; }
    if (!c.dataset.cv && !seen.has(c) && worth(c)) { seen.add(c); out.push(c); }
    walk(c);
  } };
  if (!seen.has(root) && worth(root)) { seen.add(root); out.push(root); }
  walk(root);
}
function run() {
  timer = 0;
  const roots = [...queue]; queue = new Set();
  const seen = new Set(pending);
  for (const root of roots) if (root.isConnected && root.nodeType === 1) {
    if (root !== document.body && !root.dataset.cvok && root.matches(LAZY)) { lazyIO().observe(root); continue; }
    collect(root, pending, seen);
  }
  slice();
}
// big pages are done a slice at a time (one frame each), so opening a long list never freezes the screen
function slice() {
  const t0 = performance.now(), todo = [];
  while (pending.length && performance.now() - t0 < 8) { const batch = pending.splice(0, 120); for (const el of batch) { const p = plan(el); if (p) todo.push(p); } }
  todo.forEach(apply);
  if (pending.length) requestAnimationFrame(slice);
}
function soon(node) { queue.add(node); if (!timer) timer = setTimeout(run, 120); }

export function startCurves() {
  soon(document.body);
  new MutationObserver(ms => { for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1) soon(n); })
    .observe(document.body, { childList: true, subtree: true });
}
