// Folio v2 — the applicant block (Customer / Client Name + IC No) takes its two columns from the rows under it,
// measured on screen, so the IC No lines up with the value boxes on every device and every width.
const GAP = 10;
const TIGHT = 340; // a card resized narrower than this puts each label above its box, so the text and boxes wrap instead of squeezing
function run() {
  for (const c of document.querySelectorAll('#main .pbody .hcard')) { const w = c.offsetWidth; if (w) c.classList.toggle('cl-tight', w < TIGHT); }
  // any card you made narrower (tiles, charts, tables…): a very narrow one stacks its parts so nothing is cut off
  for (const c of document.querySelectorAll('#main :is(.kb, .kstrip > *, .ccsec, .cchwrap, .hcard, .group).cl-sized')) { const w = c.offsetWidth; if (w) c.classList.toggle('cl-tiny', w < 220); }
  for (const c of document.querySelectorAll('#main .cl-tiny:not(.cl-sized)')) c.classList.remove('cl-tiny');
  for (const ap of document.querySelectorAll('#main .aplwrap')) {
    if (!ap.offsetWidth) continue;
    if (ap.closest('.cl-tight')) { ap.style.removeProperty('--apl-c1'); continue; } // labels above the boxes: the name / IC columns share the width evenly
    const card = ap.closest('.hcard, .pcard') || ap.parentElement;
    const kv = [...card.querySelectorAll('.kv:not(.kvwide)')].find(k => k.offsetWidth && k.querySelector('.kvv'));
    if (!kv) { ap.style.removeProperty('--apl-c1'); continue; }
    const c1 = Math.round(kv.querySelector('.kvv').getBoundingClientRect().left - ap.getBoundingClientRect().left - GAP);
    if (c1 > 40 && ap.style.getPropertyValue('--apl-c1') !== c1 + 'px') ap.style.setProperty('--apl-c1', c1 + 'px');
  }
}
let queued = false;
const later = () => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; run(); }); };
export function startAlign() {
  const main = document.getElementById('main'); if (!main) return;
  new MutationObserver(later).observe(main, { childList: true, subtree: true, attributes: true, attributeFilter: ['style'] }); // a card or the line between two cards resized
  addEventListener('resize', later);
  if (window.ResizeObserver) new ResizeObserver(later).observe(main);
  later();
}
