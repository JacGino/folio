// Folio v2 — the applicant block (Customer / Client Name + IC No) takes its two columns from the rows under it,
// measured on screen, so the IC No lines up with the value boxes on every device and every width.
const GAP = 10;
function run() {
  for (const ap of document.querySelectorAll('#main .aplwrap')) {
    if (!ap.offsetWidth) continue;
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
  new MutationObserver(later).observe(main, { childList: true, subtree: true });
  addEventListener('resize', later);
  if (window.ResizeObserver) new ResizeObserver(later).observe(main);
  later();
}
