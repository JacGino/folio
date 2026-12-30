// Folio v2 — pages and task pages: cover, photo, title, properties, comments, block body.
import * as D from './data.js';
import { notePdf } from './pdfx.js';
import { richNode } from './richtext.js';
import * as DB from './db.js';
import * as Sync from './sync.js';
import { h, icon, toast, menu, sheet, group, row, confirmBox, promptBox, esc, textbox, pickImage, pickFile } from './ui.js';
import { mountEditor, blocksToMd, nb } from './editor.js';
import { formatDate, toISODate, parseDate } from './dates.js';
import { state, go, renderNav, download, layoutMode, browserUrl, now, moreMenu } from './app.js';
import { heroNav, coverInto } from './home.js';
import { renderDbBlock } from './table.js';
import { popEdit } from './popedit.js';

let editor = null; // only one main editor at a time
const urls = new Map(), blobs = new Map();
export async function fileUrl(id, hint) { // hint: the file entry ({ name, type }) when known
  if (!id) return null; if (urls.has(id)) return urls.get(id);
  const b = await Sync.fileBytes(id); if (!b) return null;
  const blob = new Blob([b.bytes], { type: b.type || hint?.type || guessType(b.name) || guessType(hint?.name) || sniffType(b.bytes) || 'application/octet-stream' });
  const u = URL.createObjectURL(blob); urls.set(id, u); blobs.set(id, blob); return u;
}
// a file downloaded from GitHub has no name or type with it: tell PDF / images apart by their first bytes, so the browser opens them properly
export function sniffType(bytes) {
  const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []), at = (o, ...v) => v.every((x, i) => u[o + i] === x), txt = (o, t) => [...t].every((c, i) => u[o + i] === c.charCodeAt(0));
  if (txt(0, '%PDF')) return 'application/pdf';
  if (at(0, 0x89, 0x50, 0x4E, 0x47)) return 'image/png';
  if (at(0, 0xFF, 0xD8, 0xFF)) return 'image/jpeg';
  if (txt(0, 'GIF8')) return 'image/gif';
  if (txt(0, 'RIFF') && txt(8, 'WEBP')) return 'image/webp';
  if (txt(4, 'ftyp') && /^(heic|heix|hevc|mif1|msf1)/.test(String.fromCharCode(...u.slice(8, 12)))) return 'image/heic';
  if (txt(0, 'PK')) return 'application/zip';
  return '';
}
const guessType = n => { const x = (/\.([a-z0-9]+)$/i.exec(n || '') || [])[1]?.toLowerCase(); return { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', heic: 'image/heic', gif: 'image/gif', webp: 'image/webp', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', doc: 'application/msword', xls: 'application/vnd.ms-excel', csv: 'text/csv', txt: 'text/plain', dwg: 'application/acad' }[x] || ''; };
const FILE_PROBLEM = {
  locked: 'Attachments are locked on this device. Unlock them in Settings › Encrypted attachments.',
  offline: 'GitHub is not connected on this device. Connect it in Settings to download this file.',
  missing: 'This file has not been uploaded yet. Open Folio on the device you added it from: it uploads by itself once attachments are unlocked there.',
  error: 'This file could not be downloaded right now. Check your connection and try again.',
};
const opening = new Set();
export async function openFile(f, load = fileUrl) { // load: how the file is fetched (tests pass a stand-in)
  // always say something: a big file takes a while to download, and a failure used to end in silence
  if (!f || opening.has(f.id)) return; opening.add(f.id);
  const name = f.name || 'the file', slow = setTimeout(() => toast('Opening ' + name + '…', 90000), 350);
  try {
    if (urls.has(f.id) && !blobs.has(f.id)) urls.delete(f.id); // a copy kept without its file: download it again
    const u = await Promise.race([load(f.id, f), new Promise((_, no) => setTimeout(() => no(new Error('timeout')), 90000))]);
    clearTimeout(slow);
    if (!u) { const why = await Sync.fileProblem(f.id);
      const when = f.added ? new Date(f.added).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
      const msg = why === 'missing' && f.from ? `This file has not been uploaded yet. It was added on your ${f.from}${when ? ' on ' + when : ''}: open Folio there (attachments unlocked) and it uploads by itself.`
        : (FILE_PROBLEM[why] || FILE_PROBLEM.error) + (f.from ? ` (Added on your ${f.from}${when ? ', ' + when : ''}.)` : '');
      toast(f.err || msg || FILE_PROBLEM.error, 7000); return; }
    toast('', 1); fileViewer(f, u, blobs.get(f.id));
  } catch (e) {
    clearTimeout(slow); console.error(e);
    toast(e && e.message === 'timeout' ? name + ' is taking too long to download. Check the connection and try again.'
      : 'Could not open ' + name + (e && e.message ? ': ' + e.message : '') + '. Try again, or open it on the device you added it from.', 7000);
  } finally { opening.delete(f.id); }
}
// Files open inside Folio on every device (iPhone, iPhone Duo, iPad, Mac, laptop): Home Screen apps on iPhone / iPad cannot
// open a file in a new tab, so photos and PDFs show here, with Share (Open in… / Save to Files) and Download as the way out
const isIOS = () => /iP(hone|ad|od)/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1); // iPad reports itself as a Mac with a touch screen
// PDFs: every page drawn by Folio itself (pdf.js), one under the other, full page width — the same on iPhone, iPad, Mac and laptop.
// (iPad showed a PDF inside the viewer as page 1 only, zoomed into one corner.) − / + zoom; falls back to the browser's own view if a PDF can't be read.
let pdfjsP = null;
// rotation chosen for a file (0 / 90 / 180 / 270), kept on this device so a sideways drawing opens the right way up next time
const rotKey = id => 'folio-rot:' + id;
const getRot = id => { try { return (+localStorage.getItem(rotKey(id)) || 0) % 360; } catch { return 0; } };
const setRot = (id, r) => { try { r ? localStorage.setItem(rotKey(id), String(r)) : localStorage.removeItem(rotKey(id)); } catch {} };
// pinch to zoom (touch), trackpad pinch / Ctrl + wheel (Mac, laptop), double-tap for 200% / back; the spot under your fingers stays put
function pinchZoom(wrap, getZ, setZ) {
  const clamp = z => Math.max(1, Math.min(4, z));
  const zoomAt = (z, cx, cy) => { const r = wrap.getBoundingClientRect(), z0 = getZ(), px = cx - r.left, py = cy - r.top;
    const fx = (wrap.scrollLeft + px) / z0, fy = (wrap.scrollTop + py) / z0; setZ(clamp(z)); const z1 = getZ();
    wrap.scrollLeft = fx * z1 - px; wrap.scrollTop = fy * z1 - py; };
  let d0 = 0, z0 = 1, lastTap = 0;
  const dist = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY), mid = t => [(t[0].clientX + t[1].clientX) / 2, (t[0].clientY + t[1].clientY) / 2];
  wrap.addEventListener('touchstart', e => {
    if (e.touches.length === 2) { d0 = dist(e.touches); z0 = getZ(); }
    else if (e.touches.length === 1) { const now = Date.now(), t = e.touches[0];
      if (now - lastTap < 300) { e.preventDefault(); zoomAt(getZ() > 1.05 ? 1 : 2, t.clientX, t.clientY); lastTap = 0; } else lastTap = now; }
  }, { passive: false });
  wrap.addEventListener('touchmove', e => { if (e.touches.length === 2 && d0) { e.preventDefault(); const [cx, cy] = mid(e.touches); zoomAt(z0 * dist(e.touches) / d0, cx, cy); } }, { passive: false });
  wrap.addEventListener('touchend', e => { if (e.touches.length < 2) d0 = 0; });
  wrap.addEventListener('wheel', e => { if (!e.ctrlKey) return; e.preventDefault(); zoomAt(getZ() * Math.exp(-e.deltaY / 200), e.clientX, e.clientY); }, { passive: false });
  // Safari on Mac: trackpad pinch arrives as gesture events
  let g0 = 1; wrap.addEventListener('gesturestart', e => { e.preventDefault(); g0 = getZ(); });
  wrap.addEventListener('gesturechange', e => { e.preventDefault(); zoomAt(g0 * e.scale, e.clientX, e.clientY); });
  wrap.addEventListener('dblclick', e => zoomAt(getZ() > 1.05 ? 1 : 2, e.clientX, e.clientY));
}
const rotBtn = onrot => h('button', { class: 'iconbtn sm frot', type: 'button', 'aria-label': 'Rotate 90°', title: 'Rotate', onclick: onrot }, icon('redo', 17));
const loadPdfjs = () => pdfjsP || (pdfjsP = import(new URL('pdfjs.min.js', document.baseURI).href).then(m => { m.GlobalWorkerOptions.workerSrc = new URL('pdfjs.worker.min.js', document.baseURI).href; return m; }));
function pdfPages(u, name, blob, id) {
  const pages = h('div', { class: 'pdfpages', role: 'document', 'aria-label': name });
  const status = h('p', { class: 'pdfstat muted' }, 'Loading pages…');
  let zoom = 1;
  const zl = h('span', { class: 'pdfzl', hidden: true }, '100%');
  const setZoom = z => { zoom = Math.max(1, Math.min(4, z)); pages.style.width = (zoom * 100) + '%'; zl.textContent = Math.round(zoom * 100) + '%'; zl.hidden = zoom < 1.01; };
  let rot = getRot(id), doc = null, run = 0;
  const zbar = h('div', { class: 'pdfzoom' }, status, h('span', { class: 'grow' }), zl, rotBtn(() => { rot = (rot + 90) % 360; setRot(id, rot); if (doc) draw(); }));
  const wrap = h('div', { class: 'fview-pdfwrap pdfjs pinch' }, pages);
  pinchZoom(wrap, () => zoom, setZoom);
  // draw every page (again after Rotate); an older drawing still running stops when a newer one starts
  const draw = async () => {
    const me = ++run; pages.replaceChildren();
    const cssW = Math.max(320, Math.min(wrap.clientWidth || 800, 1400)), dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    for (let i = 1; i <= doc.numPages; i++) {
      if (!wrap.isConnected || me !== run) return;
      const page = await doc.getPage(i), v1 = page.getViewport({ scale: 1, rotation: (page.rotate + rot) % 360 });
      const scale = Math.min(cssW * dpr * 1.6 / v1.width, 4096 / Math.max(v1.width, v1.height)); // sharp enough to zoom in a little
      const vp = page.getViewport({ scale, rotation: (page.rotate + rot) % 360 }), c = document.createElement('canvas');
      c.width = Math.floor(vp.width); c.height = Math.floor(vp.height); c.className = 'pdfpage'; c.setAttribute('aria-label', 'Page ' + i);
      pages.append(c);
      await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise; page.cleanup();
    }
  };
  (async () => {
    try {
      const lib = await loadPdfjs(); const data = new Uint8Array(await (blob || await fetch(u).then(r => r.blob())).arrayBuffer());
      doc = await lib.getDocument({ data, isEvalSupported: false, wasmUrl: new URL('./', document.baseURI).href, useWasm: false }).promise; // image decoders: the plain-JS versions (jbig2 / openjpeg) kept next to the app
      status.textContent = doc.numPages + (doc.numPages === 1 ? ' page' : ' pages');
      await draw();
    } catch (e) {
      console.error(e); status.textContent = 'Shown by the browser';
      wrap.replaceChildren(h('iframe', { class: 'fview-pdf', src: u, title: name })); zbar.querySelectorAll('button:not(.fdl), .pdfzl').forEach(x => x.remove());
    }
  })();
  return h('div', { class: 'pdfview' }, zbar, wrap);
}
// a photo with a Rotate button (turned on a canvas, so it still fits the viewer the right way round)
function imgView(u, name, id) {
  let rot = getRot(id); const img = h('img', { class: 'fview-img', src: u, alt: name });
  const c = h('canvas', { class: 'fview-img fview-rot', role: 'img', 'aria-label': name, hidden: true });
  const paint = () => { if (!rot) { img.hidden = false; c.hidden = true; return; } if (!img.naturalWidth) return;
    const w = img.naturalWidth, hh = img.naturalHeight, side = rot % 180 !== 0; c.width = side ? hh : w; c.height = side ? w : hh;
    const x = c.getContext('2d'); x.translate(c.width / 2, c.height / 2); x.rotate(rot * Math.PI / 180); x.drawImage(img, -w / 2, -hh / 2); img.hidden = true; c.hidden = false; };
  img.addEventListener('load', paint);
  let zoom = 1; const zl = h('span', { class: 'pdfzl', hidden: true }, '100%');
  const inner = h('div', { class: 'fimginner' }, img, c), wrap = h('div', { class: 'fimgwrap pinch' }, inner);
  const setZoom = z => { zoom = Math.max(1, Math.min(4, z)); inner.style.width = (zoom * 100) + '%'; inner.classList.toggle('zoomed', zoom > 1.01); zl.textContent = Math.round(zoom * 100) + '%'; zl.hidden = zoom < 1.01; };
  pinchZoom(wrap, () => zoom, setZoom);
  const bar = h('div', { class: 'pdfzoom' }, h('span', { class: 'grow' }), zl, rotBtn(() => { rot = (rot + 90) % 360; setRot(id, rot); paint(); }));
  return h('div', { class: 'pdfview' }, bar, wrap);
}
export function fileViewer(f, u, blob) {
  const type = blob?.type || '', name = f.name || 'File' + (type === 'application/pdf' ? '.pdf' : '');
  const file = blob ? new File([blob], name, { type }) : null;
  // iPhone / iPad: Save opens the share sheet (Save to Files, AirDrop…) instead of Apple's file preview window (which brings its own two ✕ buttons)
  const save = async () => {
    if (isIOS() && blob && navigator.canShare) {
      try { const file = new File([blob], name, { type: type || blob.type || 'application/octet-stream' });
        if (navigator.canShare({ files: [file] })) { await navigator.share({ files: [file] }); return; } }
      catch (e) { if (e && e.name === 'AbortError') return; } // closed the share sheet: nothing more to do
    }
    const a = h('a', { href: u, download: name }); document.body.append(a); a.click(); a.remove(); };
  const view = type.startsWith('image/') && type !== 'image/heic' ? imgView(u, name, f.id)
    // a PDF sits in a box you can scroll and pinch: iPad draws the whole document inside the frame but would not scroll it, so only one corner showed
    : type === 'application/pdf' ? pdfPages(u, name, blob, f.id)
    : h('div', { class: 'fview-none' }, icon('clip', 28), h('p', {}, 'This file type cannot be shown here.'), h('p', { class: 'muted' }, isIOS() ? 'Tap Save to keep it in Files.' : 'Tap Download to open it with an app on this computer.'));
  // the viewer keeps just two actions, together at the bottom: Rotate (photos/PDFs) and Save
  const rots = [...view.querySelectorAll('.frot')], rotTop = rots[0]; rots.forEach(b => { b.hidden = true; b.style.display = 'none'; });
  // Rotate and Save sit in the title bar beside ✓, so nothing covers the bottom of the pop-up (its drag handle stays free)
  const rotB = rotTop ? h('button', { class: 'fvb', type: 'button', 'aria-label': 'Rotate 90°', title: 'Rotate 90°', onclick: () => rotTop.click() }, icon('redo', 18)) : null;
  const saveB = h('button', { class: 'fvb', type: 'button', 'aria-label': isIOS() ? 'Save' : 'Download', title: isIOS() ? 'Save' : 'Download', onclick: save }, icon('import', 18));
  const sh = sheet(name, h('div', { class: 'fview' }, view), { wide: true });
  const hd = sh && sh.panel && sh.panel.querySelector('header'), dn = hd && hd.querySelector('.link');
  if (dn) { const wrap = h('div', { class: 'fvhd' }); dn.replaceWith(wrap); wrap.append(...[rotB, saveB].filter(Boolean), dn); }
  else if (sh && sh.panel) sh.panel.querySelector('.fview').append(h('div', { class: 'fview-bar' }, rotB, saveB));
}async function addFile(file) {
  try { const ref = await Sync.addFile(null, file); Sync.soon(); warnSize(); return ref; }
  catch (e) { toast(e.message, 4000); throw e; }
}
async function warnSize() { const n = await Sync.totalBlobBytes(); if (n > 950 * 1048576) toast(`Attachments use ${(n / 1073741824).toFixed(2)} GB. GitHub works best under 1 GB.`, 5000); }

export function newPage(parent = null) { return D.create('page', 'ws', { title: '', parent, blocks: [nb()], created: Date.now(), edited: Date.now(), order: Date.now() }); }
const fontClass = () => ''; // the font is now one setting for the whole app (⋯ → Font)

// ---------- cover + photo ----------
// a small copy of the photo / cover travels with the normal synced data, so it shows straight away on a device whose
// attachments are not on it yet (re-added to the Home Screen, new device, attachments locked); the full file replaces it once it loads
const THUMB = { icon: { key: 'iconThumb', px: 256, q: .82 }, cover: { key: 'coverThumb', px: 720, q: .72 } };
async function makeThumb(url, px, q) {
  const img = new Image(); img.src = url; await img.decode();
  const k = Math.min(1, px / Math.max(img.naturalWidth, img.naturalHeight)), w = Math.max(1, Math.round(img.naturalWidth * k)), hh = Math.max(1, Math.round(img.naturalHeight * k));
  const cv = document.createElement('canvas'); cv.width = w; cv.height = hh; cv.getContext('2d').drawImage(img, 0, 0, w, hh);
  return cv.toDataURL('image/jpeg', q);
}
function showImage(el, rec, field) {
  const ref = D.val(rec, field), t = THUMB[field], th = D.val(rec, t.key);
  if (th && th.id === ref.id && th.data) el.style.backgroundImage = `url("${th.data}")`;
  fileUrl(ref.id).then(async u => {
    if (!u) return; el.style.backgroundImage = `url("${u}")`;
    if (!th || th.id !== ref.id) { try { const data = await makeThumb(u, t.px, t.q); const r = D.getRec(rec.id); if (r && (D.val(r, field) || {}).id === ref.id) D.update(rec.id, { [t.key]: { id: ref.id, data } }); } catch (e) { /* not an image the browser can draw */ } }
  });
}
export function coverAndPhoto(rec, { always = false } = {}) {
  const cover = D.val(rec, 'cover'), photo = D.val(rec, 'icon');
  const pick = (field) => pickImage(async f => { const ref = await addFile(f); D.update(rec.id, { [field]: ref }); go(location.hash); }, { max: field === 'cover' ? 2000 : 800 });
  const out = [];
  if (cover || always || D.val(rec, 'db')) { // pages holding a database always show a cover; a soft default until one is picked
    const c = h('div', { class: 'cover' + (cover ? '' : ' default'), role: 'img', 'aria-label': 'Cover photo' }, h('button', { class: 'chg', onclick: () => menu(c.querySelector('.chg'), [{ label: 'Change cover', icon: 'paint', run: () => pick('cover') }, ...(cover || always ? [{ label: cover ? 'Reposition & resize' : 'Resize', icon: 'expand', run: () => adjust(c, rec, 'cover') }] : []), { label: 'Remove cover', icon: 'trash', danger: true, run: () => { D.update(rec.id, { cover: null, coverThumb: null }); go(location.hash); } }]) }, 'Change cover'));
    if (cover) showImage(c, rec, 'cover');
    c.style.backgroundPosition = D.val(rec, 'coverPos', '50% 50%'); if (D.val(rec, 'coverH')) c.style.setProperty('height', D.val(rec, 'coverH') + 'px', 'important');
    out.push(c);
  }
  const av = h('button', { class: 'avatar', 'aria-label': photo ? 'Change profile photo' : 'Add profile photo', onclick: () => menu(av, [
    { label: photo ? 'Change photo' : 'Add photo', icon: 'person', run: () => pick('icon') }, ...(photo ? [{ label: 'Reposition & resize', icon: 'expand', run: () => adjust(av, rec, 'icon') }, { label: 'Move photo', icon: 'drag', run: () => moveAvatar(av, rec) }, { label: 'Remove photo', icon: 'trash', danger: true, run: () => { D.update(rec.id, { icon: null, iconThumb: null }); go(location.hash); } }] : []),
    ...(!cover ? [{ label: 'Add cover', icon: 'paint', run: () => pick('cover') }] : [])]) }, photo ? null : icon('person', 34));
  if (photo) showImage(av, rec, 'icon');
  av.style.backgroundPosition = D.val(rec, 'iconPos', '50% 50%');
  const zm = +D.val(rec, 'iconZoom', 1); if (photo && zm > 1) { let n = 0; const t = setInterval(() => { if (av.style.backgroundImage || ++n > 40) { clearInterval(t); photoZoom(av, zm); } }, 100); }
  const sz = D.val(rec, 'iconSize'); if (sz) { av.style.setProperty('width', sz + 'px', 'important'); av.style.setProperty('height', sz + 'px', 'important'); }
  { const mv = D.val(rec, moveKey()); if (mv && (mv.x || mv.y)) av.style.setProperty('translate', `${mv.x}px ${mv.y}px`, 'important'); }
  return { out, av, hasPhotoUi: !!(cover || photo) };
}

// the profile photo can be zoomed inside its circle (so there is always room to move it): 1 = just fills the circle
function photoZoom(el, zoom) {
  zoom = +zoom || 1;
  if (zoom <= 1.001) { el.style.backgroundSize = ''; return; }
  const m = /url\("?(.*?)"?\)/.exec(el.style.backgroundImage || ''); if (!m) return;
  const set = ar => { el.style.setProperty('background-size', ar < 1 ? `${(zoom * 100).toFixed(1)}% auto` : `auto ${(zoom * 100).toFixed(1)}%`, 'important'); };
  if (el._ar && el._arUrl === m[1]) return set(el._ar);
  const img = new Image(); img.onload = () => { el._ar = img.naturalWidth / img.naturalHeight; el._arUrl = m[1]; set(el._ar); }; img.src = m[1];
}


// ---------- move the whole profile photo around the cover (kept per kind of device: the covers differ in shape) ----------
const moveKey = () => 'iconMove:' + (document.body.dataset.device || 'pc');
function moveAvatar(el, rec) {
  if (el.classList.contains('adjust')) return;
  const box = el.closest('.hero, .fhead, .cover, .ptitle') || el.parentElement;
  let mv = { ...(D.val(rec, moveKey()) || { x: 0, y: 0 }) };
  const apply = () => el.style.setProperty('translate', `${Math.round(mv.x)}px ${Math.round(mv.y)}px`, 'important');
  const done = () => { D.update(rec.id, { [moveKey()]: { x: Math.round(mv.x), y: Math.round(mv.y) } }); finish(); toast('Saved'); };
  const reset = () => { mv = { x: 0, y: 0 }; apply(); };
  const bar = h('div', { class: 'adjbar glass adjfloat' }, h('span', {}, 'Drag the photo to move it'),
    h('button', { class: 'btn', type: 'button', onclick: e => { e.stopPropagation(); reset(); } }, 'Reset'),
    h('button', { class: 'btn primary', type: 'button', onclick: e => { e.stopPropagation(); done(); } }, 'Done'));
  el.classList.add('adjust', 'adjmove'); document.body.append(bar);
  const place = () => { if (!bar.isConnected) return; const r = el.getBoundingClientRect(); bar.style.setProperty('top', Math.round(Math.max(12, Math.min(r.bottom + 12, innerHeight - bar.offsetHeight - 12))) + 'px', 'important'); };
  place(); const tick = setInterval(() => bar.isConnected ? place() : clearInterval(tick), 120);
  const stopClick = e => { if (e.target.closest('.adjbar')) return; e.stopPropagation(); e.preventDefault(); };
  el.addEventListener('click', stopClick, true);
  const onDown = e => {
    if (e.target.closest('.adjbar')) return;
    e.preventDefault(); e.stopPropagation(); try { el.setPointerCapture(e.pointerId); } catch {}
    const x0 = e.clientX, y0 = e.clientY, m0 = { ...mv };
    const r = el.getBoundingClientRect(), base = { l: r.left - mv.x, t: r.top - mv.y, w: r.width, h: r.height }, B = box.getBoundingClientRect(), pad = 8;
    const move = ev => { // stays inside the cover, 8px from its edges
      mv.x = Math.max(B.left + pad - base.l, Math.min(B.right - pad - base.w - base.l, m0.x + ev.clientX - x0));
      mv.y = Math.max(B.top + pad - base.t, Math.min(B.bottom - pad - base.h - base.t, m0.y + ev.clientY - y0)); apply(); };
    const up = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); };
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  };
  el.addEventListener('pointerdown', onDown);
  function finish() { el.classList.remove('adjust', 'adjmove'); bar.remove(); clearInterval(tick); el.removeEventListener('pointerdown', onDown); setTimeout(() => el.removeEventListener('click', stopClick, true), 0); }
}

// ---------- reposition & resize the cover or the profile photo ----------
// drag the photo to move it; drag the handle to resize (cover: bottom edge = taller/shorter; photo: corner = bigger/smaller)
function adjust(el, rec, kind) {
  if (el.classList.contains('adjust')) return;
  const isCover = kind === 'cover';
  let [px, py] = (D.val(rec, isCover ? 'coverPos' : 'iconPos', '50% 50%') + '').split(' ').map(v => parseFloat(v) || 50);
  let size = isCover ? el.offsetHeight : el.offsetWidth;
  let zoom = isCover ? 1 : (+D.val(rec, 'iconZoom', 1) || 1);
  const z = parseFloat(getComputedStyle(el.closest('.wrap') || el).zoom) || 1;
  const apply = () => { el.style.backgroundPosition = `${px.toFixed(1)}% ${py.toFixed(1)}%`;
    if (isCover) el.style.setProperty('height', size + 'px', 'important'); else { el.style.setProperty('width', size + 'px', 'important'); el.style.setProperty('height', size + 'px', 'important'); photoZoom(el, zoom); } };
  const handle = h('span', { class: 'adjh ' + (isCover ? 'edge' : 'corner'), 'aria-label': isCover ? 'Drag to change the cover height' : 'Drag to change the photo size' });
  const done = () => { D.update(rec.id, isCover ? { coverPos: `${px.toFixed(1)}% ${py.toFixed(1)}%`, coverH: Math.round(size) } : { iconPos: `${px.toFixed(1)}% ${py.toFixed(1)}%`, iconSize: Math.round(size), iconZoom: +zoom.toFixed(2) }); finish(); toast('Saved'); };
  const reset = () => { px = py = 50; size = isCover ? (+el.dataset.base || 150) : 72; zoom = 1; if (zr) zr.value = 100; apply(); };
  // photo: a Zoom slider, so even a square photo has room to be moved inside the circle
  const zr = isCover ? null : h('input', { type: 'range', class: 'adjzoom', min: '100', max: '300', step: '5', value: String(Math.round(zoom * 100)), 'aria-label': 'Zoom photo',
    onpointerdown: e => e.stopPropagation(), oninput: e => { zoom = (+e.target.value || 100) / 100; apply(); } });
  const bar = h('div', { class: 'adjbar glass' }, h('span', {}, isCover ? 'Drag to move · drag the bottom edge to resize' : 'Drag to move · drag the corner to resize · zoom'),
    zr ? h('label', { class: 'adjzl', onpointerdown: e => e.stopPropagation() }, 'Zoom', zr) : null,
    h('button', { class: 'btn', type: 'button', onclick: e => { e.stopPropagation(); reset(); } }, 'Reset'),
    h('button', { class: 'btn primary', type: 'button', onclick: e => { e.stopPropagation(); done(); } }, 'Done'));
  el.classList.add('adjust'); el.append(handle);
  { // every device: the bar floats right under the photo / cover and follows it as it is resized (never on top of the photo)
    bar.classList.add('adjfloat'); document.body.append(bar);
    const place = () => { if (!bar.isConnected) return; const r = el.getBoundingClientRect(); bar.style.setProperty('top', Math.round(Math.max(12, Math.min(r.bottom + 12, innerHeight - bar.offsetHeight - 12))) + 'px', 'important'); };
    place(); const ro = new ResizeObserver(place); ro.observe(el); const tick = setInterval(() => bar.isConnected ? place() : (clearInterval(tick), ro.disconnect()), 120);
  }
  const stopClick = e => { if (e.target.closest('.adjbar')) return; e.stopPropagation(); e.preventDefault(); };
  el.addEventListener('click', stopClick, true);
  const onDown = e => {
    if (e.target.closest('.adjbar')) return;
    e.preventDefault(); e.stopPropagation(); try { el.setPointerCapture(e.pointerId); } catch {}
    const resizing = e.target === handle, x0 = e.clientX, y0 = e.clientY, p0 = [px, py], s0 = size;
    const move = ev => { const dx = (ev.clientX - x0) / z, dy = (ev.clientY - y0) / z;
      if (resizing) size = isCover ? Math.max(80, Math.min(560, s0 + dy)) : Math.max(40, Math.min(240, s0 + Math.max(dx, dy)));
      else { px = Math.max(0, Math.min(100, p0[0] - dx / el.offsetWidth * 100)); py = Math.max(0, Math.min(100, p0[1] - dy / el.offsetHeight * 100)); }
      apply(); };
    const up = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); };
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  };
  el.addEventListener('pointerdown', onDown);
  function finish() { el.classList.remove('adjust'); handle.remove(); bar.remove(); el.removeEventListener('pointerdown', onDown); setTimeout(() => el.removeEventListener('click', stopClick, true), 0); }
}

// ---------- standalone page (also the Planning KPI Tracker page) ----------
export function renderPage(id, { view } = {}) {
  const rec = D.live(id);
  if (!rec) return h('div', { class: 'wrap' }, h('p', { class: 'empty' }, 'This page was deleted or has not synced yet.'));
  const { out, av, hasPhotoUi } = coverAndPhoto(rec, { always: true });
  // every page has a cover like the other pages (its own, or the workspace cover until one is picked) with the same round buttons on it
  if (out[0] && !D.val(rec, 'cover')) coverInto(out[0]);
  if (out[0]) {
    const fav = !!D.val(rec, 'fav'), ctx = () => state.ctx || {};
    out[0].classList.add('pgcover');
    out[0].append(heroNav(), h('div', { class: 'hero-a pgcover-a' },
      h('button', { class: 'hbtn glass' + (fav ? ' on' : ''), 'aria-label': fav ? 'Remove from Favourites' : 'Add to Favourites', onclick: e => { e.stopPropagation(); D.update(rec.id, { fav: !fav }); toast(fav ? 'Removed from Favourites' : 'Added to Favourites'); go(location.hash); } }, icon(fav ? 'starf' : 'star', 19)),
      h('button', { class: 'hbtn glass', 'aria-label': 'More options', onclick: e => { e.stopPropagation(); (ctx().more || (a => moreMenu(a)))(e.currentTarget); } }, icon('more', 19))));
  }
  const title = h('h1', { contenteditable: 'true', 'aria-label': 'Page title', 'data-ph': 'Untitled', oninput: e => D.update(id, { title: e.target.textContent, edited: Date.now() }), onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); editor && editor.focusEnd(); } } }, D.val(rec, 'title', ''));
  const body = h('div', {});
  const wrap = h('div', { class: 'wrap ' + fontClass(rec) + (D.val(rec, 'db') ? ' wide-page' : '') }, out, h('div', { class: 'ptitle' }, hasPhotoUi || D.val(rec, 'db') ? av : null, title), body);
  editor && editor.destroy();
  editor = mountEditor(body, {
    blocks: D.val(rec, 'blocks', []), onChange: b => D.update(id, { blocks: b, edited: Date.now() }), onFile: addFile, fileUrl, openFile,
    openPage: pid => go('#/p/' + pid), pageTitle: pid => D.val(D.getRec(pid), 'title') || 'Untitled', newSubPage: () => newPage(id).id,
    renderDb: dbId => renderDbBlock(dbId, { initialView: view })
  });
  state.ctx = { export: a => exportPage(a, rec, () => '# ' + (D.val(rec, 'title') || 'Untitled') + '\n\n' + blocksToMd(editor.blocks())), more: a => pageMore(a, rec, () => coverAndPhoto(rec)),
    tools: toolsFor() };
  if (!D.val(rec, 'title') && !D.val(rec, 'db')) setTimeout(() => title.focus(), 50);
  return wrap;
}
function toolsFor() {
  const b = (label, ic, fn) => h('button', { class: 'b', 'aria-label': label, title: label, onclick: fn }, icon(ic, 20));
  return [b('Add block', 'plus', () => editor && editor.addBlock()), b('Attach file', 'clip', () => editor && editor.insertFile()), b('Undo', 'undo', () => editor && editor.undo())];
}
function exportPage(anchor, rec, md) {
  const name = (D.val(rec, 'title') || DB.title(rec) || 'Untitled').replace(/[\\/:*?"<>|]/g, '');
  menu(anchor, [
    { label: 'Share', icon: 'export', run: () => navigator.share ? navigator.share({ title: name, text: md() }).catch(() => {}) : navigator.clipboard.writeText(md()).then(() => toast('Copied as text')) },
    { label: 'Save as Markdown', icon: 'pages', run: () => download(name + '.md', md(), 'text/markdown') },
    { label: 'Export PDF', icon: 'export', run: () => notePdf(name, md()) }]); // the same layout as the Report PDF
}
function pageMore(anchor, rec) {
  moreMenu(anchor, { rec, onTrash: async () => { if (await confirmBox('Move this page to Trash? You can restore it from Trash.', 'Move to Trash')) { D.trash(rec.id); go('#/today'); toast('Moved to Trash'); } } });
}

// ---------- task page (database row) ----------
export function renderRow(id, { inPane = false } = {}) {
  const rec = D.live(id);
  if (!rec) return h('div', { class: 'wrap' }, h('p', { class: 'empty' }, 'This task was deleted or has not synced yet.'));
  const dbr = DB.db(D.val(rec, 'db')); if (!dbr) return h('div', { class: 'wrap' }, h('p', { class: 'empty' }, 'Its database is missing.'));
  const ps = DB.props(dbr), tp = DB.titleProp(dbr);
  const pageRec = D.getRec(D.val(dbr, 'page'));
  const title = h('h1', { class: 'tt', contenteditable: 'true', 'aria-label': tp?.name || 'Title', oninput: e => tp && D.update(id, { ['p:' + tp.id]: e.target.textContent }), onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } } }, tp ? DB.raw(rec, tp) || '' : '');
  const dl = h('dl', { class: 'props' }, ps.filter(p => p.type !== 'title' && !(D.val(dbr, 'hiddenOnPage', []) || []).includes(p.id)).map(p => [
    h('dt', {}, icon(DB.TYPE_ICON[p.type] || 'text', 16), h('span', { title: p.name }, p.name)), h('dd', { 'data-p': p.id }, propEditor(rec, p, dbr))]));
  const body = h('div', {});
  const wrap = h('div', { class: 'wrap ' + fontClass(rec) },
    h('p', { class: 'crumb' }, h('a', { href: '#/tracker' }, D.val(pageRec, 'title') || D.val(dbr, 'name') || 'Database'),
      D.val(dbr, 'role') === 'kpi' || dbr === DB.kpiDb() ? h('a', { class: 'pdlink', href: '#/project/' + id }, icon('building', 14), 'Project details') : null),
    title, dl,
    h('button', { class: 'addprop', onclick: () => import('./table.js').then(m => m.editProperties(dbr, () => go(location.hash))) }, icon('plus', 16), 'Add a property'),
    comments(rec), h('hr', { class: 'sep' }), body);
  const refreshFormulas = e => { if (!wrap.isConnected) return document.removeEventListener('folio-row', refreshFormulas); if (e.detail !== id) return;
    for (const p of ps.filter(x => x.type === 'formula')) { const dd = dl.querySelector(`dd[data-p="${p.id}"]`); if (dd) dd.replaceChildren(propEditor(D.getRec(id), p, DB.db(dbr.id))); } };
  document.addEventListener('folio-row', refreshFormulas);
  const ed = mountEditor(body, { blocks: D.val(rec, 'blocks', []), onChange: b => D.update(id, { blocks: b }), onFile: addFile, fileUrl, openFile, openPage: pid => go('#/p/' + pid), pageTitle: pid => D.val(D.getRec(pid), 'title') || 'Untitled', newSubPage: () => newPage(id).id });
  if (!inPane) { editor && editor.destroy(); editor = ed;
    state.ctx = { export: a => exportPage(a, rec, () => rowMd(rec, dbr, ed)), more: a => pageMore(a, rec), tools: toolsFor() }; }
  if (inPane) wrap.prepend(h('div', { style: { display: 'flex', justifyContent: 'flex-end', gap: '4px', margin: '-8px -8px 0 0' } },
    h('button', { class: 'iconbtn', 'aria-label': 'Open as full page', onclick: () => go('#/r/' + id) }, icon('expand', 18)),
    h('button', { class: 'iconbtn', 'aria-label': 'Close', onclick: () => { state.pane = null; go(location.hash); } }, icon('close', 18))));
  return wrap;
}
function rowMd(rec, dbr, ed) {
  const ps = DB.props(dbr), t = DB.title(rec);
  const lines = ['# ' + t, '', '| Property | Value |', '| --- | --- |', ...ps.filter(p => p.type !== 'title').map(p => `| ${p.name} | ${DB.display(rec, p, now()).replace(/\|/g, '\\|')} |`), ''];
  const cs = D.all('cmt', c => D.val(c, 'parent') === rec.id); if (cs.length) lines.push('## Comments', '', ...cs.map(c => '> ' + D.val(c, 'text', '').replace(/\n/g, '\n> ')), '');
  return lines.join('\n') + '\n' + blocksToMd(ed.blocks());
}

// ---------- property editors ----------
export function propEditor(rec, p, dbr, { compact = false, dfmt } = {}) {
  const key = 'p:' + p.id, v = DB.raw(rec, p), set = val => { D.update(rec.id, { [key]: val }); document.dispatchEvent(new CustomEvent('folio-row', { detail: rec.id })); };
  const refresh = (el) => { const n = propEditor(D.getRec(rec.id), p, DB.db(dbr.id), { compact, dfmt }); el.replaceWith(n); n.querySelector?.('button,input')?.focus(); };
  switch (p.type) {
    case 'text': case 'title': case 'number': case 'url': {
      // tap the value: a Notion-style white edit card opens over it
      const mono = /^ecx/i.test(p.name) && p.type !== 'url'; // ECX numbers in mono; links read as normal text
      const show = val => {
        if (val == null || val === '') return h('span', { class: 'muted emptyv' }, 'Empty');
        if (p.type === 'url') { try { const x = new URL(/^[a-z][a-z0-9+.-]*:/i.test(val) ? val : 'https://' + val); return h('span', { class: 'url' }, h('b', {}, x.hostname), h('i', {}, decodeURIComponent(x.pathname + x.search).replace(/\/$/, ''))); } catch {} } // like Notion: host dark, rest grey
        return (p.type === 'text' || p.type === 'title') && richNode(D.getRec(rec.id), p.id, val) || String(val); // formatting typed in the edit box
      };
      if (p.type === 'url') {
        // a link: the blue text opens it; tapping anywhere else in the cell edits it (no globe button)
        const a = h('a', { class: 'ulink', target: '_blank', rel: 'noopener' }), wrap = h('span', { class: 'ulwrap' }, a);
        const btn = h('button', { class: 'val tval uedit', type: 'button' });
        const paint = val => { const has = !(val == null || val === ''); a.hidden = !has; wrap.hidden = !has;
          if (has) { a.href = browserUrl(/^[a-z][a-z0-9+.-]*:/i.test(val) ? val : 'https://' + val); a.setAttribute('aria-label', 'Open ' + p.name + ': ' + val); a.replaceChildren(show(val)); }
          btn.replaceChildren(has ? '' : show(val)); btn.classList.toggle('empty', !has); btn.setAttribute('aria-label', 'Edit ' + p.name + ': ' + (has ? val : 'Empty')); };
        btn.addEventListener('click', () => popEdit(btn, D.getRec(rec.id), p, () => paint(DB.raw(D.getRec(rec.id), p))));
        paint(v);
        return h('span', { class: 'urlrow ulinkrow' }, btn, wrap);
      }
      const btn = h('button', { class: 'val tval' + (v == null || v === '' ? ' empty' : ''), type: 'button', 'aria-label': p.name + ': ' + (v ?? 'Empty'), style: mono ? { fontFamily: 'var(--mono)' } : null,
        onclick: () => popEdit(btn, D.getRec(rec.id), p, () => { const nv = DB.raw(D.getRec(rec.id), p); btn.replaceChildren(show(nv)); btn.classList.toggle('empty', nv == null || nv === ''); }) }, show(v));
      return btn;
    }
    case 'checkbox': return h('input', { type: 'checkbox', checked: v ? true : null, 'aria-label': p.name, style: { width: '18px', height: '18px', margin: '4px', accentColor: 'var(--blue)' }, onchange: e => set(e.target.checked) });
    case 'select': case 'status': {
      const btn = h('button', { class: 'val' + (v ? '' : ' empty'), 'aria-label': p.name + ': ' + (v || 'Empty'), onclick: () => {
        const opts = (DB.props(DB.db(dbr.id)).find(x => x.id === p.id).options || []);
        menu(btn, [...opts.map(o => ({ label: o.name, checked: o.name === v, run: () => { set(o.name); refresh(btn); } })), '-',
          { label: 'New option…', icon: 'plus', run: async () => { const n = await promptBox('New option'); if (n && n.trim()) { DB.addOption(DB.db(dbr.id), p, n.trim()); set(n.trim()); refresh(btn); } } },
          ...(v ? [{ label: 'Clear', icon: 'close', run: () => { set(null); refresh(btn); } }] : []), { label: 'Choose colours…', icon: 'paint', run: dbColours(dbr, p, opts, () => refresh(btn)) }], { side: p.name === 'Status' });
      } }, v ? chip(p, v) : 'Empty');
      return btn;
    }
    case 'multi': {
      const vals = Array.isArray(v) ? v : [];
      const btn = h('button', { class: 'val' + (vals.length ? '' : ' empty'), 'aria-label': p.name, onclick: () => {
        const opts = (DB.props(DB.db(dbr.id)).find(x => x.id === p.id).options || []);
        // Project Category takes one choice only: picking one replaces the other (Overview, Tasks and Connection Charge follow it)
        const one = DB.SINGLE_CHOICE.includes(p.name), cat = p.name === 'Project Category';
        // Project Category: UOS and TOS are SAL100KW sub-categories (chosen on the project), so they are not listed here
        const salFam = x => ['SAL100KW', 'Upgrading of Supply', 'Temporary Supply'].includes(x);
        // (old labels brought over from Notion, e.g. New Application / Resubmission / NEM, are not offered unless the project still has one)
        const shownOpts = cat ? opts.filter(o => !['Upgrading of Supply', 'Temporary Supply'].includes(o.name) && (DB.CATEGORIES.includes(o.name) || vals.includes(o.name))) : opts;
        menu(btn, [...shownOpts.map(o => ({ label: o.name, checked: vals.includes(o.name) || (cat && o.name === 'SAL100KW' && vals.some(salFam)), run: () => { if (cat && o.name === 'SAL100KW' && vals.some(salFam)) return; set(one ? (vals.length === 1 && vals[0] === o.name ? vals : [o.name]) : vals.includes(o.name) ? vals.filter(x => x !== o.name) : [...vals, o.name]); refresh(btn); } })), '-',
          { label: 'New option…', icon: 'plus', run: async () => { const n = await promptBox('New option'); if (n && n.trim()) { DB.addOption(DB.db(dbr.id), p, n.trim()); set(one ? [n.trim()] : [...vals, n.trim()]); refresh(btn); } } },
          { label: 'Choose colours…', icon: 'paint', run: dbColours(dbr, p, cat ? opts.filter(o => DB.CATEGORIES.includes(o.name) || salFam(o.name) || vals.includes(o.name)) : opts, () => refresh(btn)) }]); // Upgrading / Temporary Supply can be coloured too (they show on the project)
      } }, vals.length ? DB.shownCats(p, vals).map(x => chip(p, x)) : 'Empty');
      return btn;
    }
    case 'date': {
      const btn = h('button', { class: 'val' + (v ? '' : ' empty'), 'aria-label': p.name + ': ' + (v ? formatDate(v) : 'Empty'), onclick: () => {
        const inp = h('input', { type: 'date', class: 'field', value: toISODate(v) || '' });
        const s = sheet(p.name, h('div', {}, inp, h('button', { class: 'btn block', onclick: () => { inp.value = toISODate(new Date(now())); } }, 'Today'),
          h('button', { class: 'btn block danger', onclick: () => { inp.value = ''; s.close(); } }, 'Clear')), { float: true, onDone: () => { set(inp.value || null); refresh(btn); } });
      } }, v ? formatDate(v, dfmt || 'DD/MM/YYYY') : 'Empty');
      return btn;
    }
    case 'files': {
      const list = Array.isArray(v) ? v : [];
      return h('span', { style: { display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center' } }, list.map((f, i) => h('span', { class: 'fchip' }, h('button', { class: 'tag', style: { background: 'var(--bg2)', border: 0 }, title: f.from ? `Added on your ${f.from}` + (f.added ? ' · ' + new Date(f.added).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '') : f.name, onclick: () => openFile(f) }, icon('clip', 12), ' ', f.name),
        // remove a file uploaded by mistake (asks first)
        h('button', { class: 'fdel', type: 'button', 'aria-label': 'Remove ' + f.name, title: 'Remove file', onclick: async e => { e.stopPropagation(); const host = e.currentTarget.closest('.fchip').parentElement;
          if (!await confirmBox(`Remove "${f.name}" from ${p.name}?`, 'Remove')) return;
          const cur = D.val(D.getRec(rec.id) || rec, 'p:' + p.id), arr = Array.isArray(cur) ? cur.slice() : [];
          const k = arr.findIndex(x => x === f || (x && f && x.id && x.id === f.id)); arr.splice(k >= 0 ? k : i, 1); set(arr.length ? arr : null); toast('Removed ' + f.name); if (host && host.isConnected) refresh(host); } }, icon('close', 12)))),
        h('button', { class: 'iconbtn', 'aria-label': 'Add file', onclick: e => { const host = e.currentTarget.parentElement; pickFile(async f => { const ref = await addFile(f); const cur = D.val(D.getRec(rec.id) || rec, 'p:' + p.id); set([...(Array.isArray(cur) ? cur : []), ref]); toast('Added ' + f.name); if (host && host.isConnected) refresh(host); }); } }, icon('plus', 16)));
    }
    case 'formula': {
      const txt = DB.display(rec, p, now());
      const c = /OVERDUE|REJECTED/.test(txt) ? 'var(--red)' : /COMPLETED/.test(txt) ? '#448361' : /🟠/.test(txt) ? 'var(--orange)' : 'inherit';
      return h('span', { class: 'val fxv', style: { fontWeight: /[🔴🚨🟠✅❌🔵]/u.test(txt) ? 600 : 400, color: c } }, txt || h('span', { class: 'muted emptyv' }, 'Empty'));
    }
    case 'created': return h('span', { class: 'val' }, formatDate(D.val(rec, 'created', 0)));
  }
  return h('span', {}, String(v ?? ''));
}
/** Choose colours…: a pastel for each choice. get(o) → colour name, set(o, name) saves it, pill(o) draws the preview */
export function colourSheet(title, options, get, set, pill, onDone) {
  const rows = options.map(o => {
    const prev = h('span', { class: 'pcprev' }, pill(o));
    const sw = Object.entries(DB.PASTEL).map(([name, [bg, fg, label]]) => {
      const b = h('button', { class: 'pcsw' + ((get(o) || 'gray') === name ? ' on' : ''), type: 'button', 'aria-label': label + ' for ' + o, title: label, style: { background: bg, color: fg }, onclick: () => {
        set(o, name); prev.replaceChildren(pill(o)); b.parentElement.querySelectorAll('.pcsw').forEach(x => x.classList.toggle('on', x === b)); } }, 'A');
      return b;
    });
    return h('div', { class: 'pcrow' }, prev, h('div', { class: 'pcsws' }, sw));
  });
  sheet('Colours · ' + title, h('div', {}, h('p', { class: 'muted small pad' }, 'Pick a colour for each choice. It shows the same on every project.'), h('div', { class: 'agrp pclist' }, rows)), { done: 'Done', float: 'lg', onDone });
}
const dbColours = (dbr, p, opts, refresh) => () => colourSheet(p.name, opts.map(o => o.name), o => { const c = DB.optColorName(DB.props(DB.db(dbr.id)).find(x => x.id === p.id), o); return DB.isPastel(c) ? c : 'gray'; },
  (o, c) => DB.setOptColor(DB.db(dbr.id), DB.props(DB.db(dbr.id)).find(x => x.id === p.id), o, c), o => chip(DB.props(DB.db(dbr.id)).find(x => x.id === p.id), o), refresh);
export function chip(p, name) {
  const [bg, dot] = DB.optColor(p, name);
  if (DB.isPastel(DB.optColorName(p, name))) return h('span', { class: 'tag', style: { background: bg, color: dot } }, name); // a chosen pastel: its own text colour, no dot
  return p.type === 'status' ? h('span', { class: 'pill', style: { background: bg } }, h('i', { style: { background: dot } }), name) : h('span', { class: 'tag', style: { background: bg } }, name);
}

// ---------- comments ----------
function comments(rec) {
  const box = h('section', { class: 'comments', 'aria-label': 'Comments' });
  const draw = () => {
    const list = D.all('cmt', c => D.val(c, 'parent') === rec.id).sort((a, b) => D.val(a, 'created', 0) - D.val(b, 'created', 0));
    const ta = textbox({ cls: 'cbox', multiline: true, placeholder: 'Add a comment…', label: 'Add a comment',
      onkeydown: e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); send(); } } });
    const send = () => { const t = ta.value.trim(); if (!t) return; D.create('cmt', rec.sh, { parent: rec.id, text: t, created: Date.now(), author: 'You' }); draw(); };
    box.replaceChildren(...list.map(c => {
      const txt = h('div', { class: 'txt' }, D.val(c, 'text', ''));
      const edited = D.val(c, 'edited');
      return h('article', { class: 'cmt' }, h('div', { class: 'av', 'aria-hidden': 'true' }, (D.val(c, 'author', 'You')[0] || 'Y').toUpperCase()),
        h('div', {}, h('div', { class: 'who' }, h('b', {}, D.val(c, 'author', 'You')), h('small', {}, formatDate(D.val(c, 'created', 0), 'D MMM') + (edited ? ' (edited)' : ''))), txt,
          h('div', { class: 'acts' },
            h('button', { onclick: () => { txt.contentEditable = 'true'; txt.focus(); txt.onblur = () => { txt.contentEditable = 'false'; const nt = txt.innerText.trim(); if (nt && nt !== D.val(c, 'text')) D.update(c.id, { text: nt, edited: Date.now() }); draw(); }; } }, 'Edit'),
            h('button', { onclick: async () => { if (await confirmBox('Delete this comment?')) { D.trash(c.id); draw(); } } }, 'Delete'))));
    }), h('div', { class: 'newc' }, h('div', { class: 'av', 'aria-hidden': 'true' }, 'Y'), ta, h('button', { class: 'link', style: { fontSize: '15px' }, onclick: send }, 'Send')));
  };
  draw(); return box;
}
