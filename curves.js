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

let queue = new Set(), timer = 0;
function run() {
  timer = 0;
  const roots = [...queue]; queue = new Set();
  const els = [];
  for (const root of roots) if (root.isConnected && root.nodeType === 1) { els.push(root); root.querySelectorAll('*').forEach(e => els.push(e)); }
  const todo = []; for (const el of new Set(els)) { const p = plan(el); if (p) todo.push(p); }
  todo.forEach(apply);
}
function soon(node) { queue.add(node); if (!timer) timer = setTimeout(run, 120); }

export function startCurves() {
  soon(document.body);
  new MutationObserver(ms => { for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1) soon(n); })
    .observe(document.body, { childList: true, subtree: true });
}
