// Budgetary Estimate as a real PDF file, made in Folio (pdf-lib, MIT, kept next to the app as pdflib.min.js).
// Printing a web page through the system added the page address, the date / time and "Page 1 of 1" on iPhone / iPad;
// a PDF made here has nothing on it but the estimate. A4, Helvetica.
let libP = null;
export const loadPdfLib = () => libP || (libP = import(new URL('pdflib.min.js', document.baseURI).href));
const A4 = [595.28, 841.89], M = 42; /* page size and margin (pt) */
const hex = (lib, x) => lib.rgb(parseInt(x.slice(1, 3), 16) / 255, parseInt(x.slice(3, 5), 16) / 255, parseInt(x.slice(5, 7), 16) / 255);
/* d = { title, sub, stamp, stampSub, info: [{ label, value } | { heading } | { gap }], head: ['No.', 'Description', 'Amount (RM)'], rows: [{ group } | { n, desc, q, amount }],
   totalLabel, total, warn, notesTitle, notes: [text…] } */
export async function budgetPdf(d, lib) {
  lib = lib || await loadPdfLib();
  const pdf = await lib.PDFDocument.create(); pdf.setTitle(d.title); pdf.setCreator('Folio'); pdf.setProducer('Folio');
  const F = await pdf.embedFont(lib.StandardFonts.Helvetica), B = await pdf.embedFont(lib.StandardFonts.HelveticaBold);
  const C = { ink: hex(lib, '#1b1b1b'), sub: hex(lib, '#555555'), mid: hex(lib, '#8e8e93'), light: hex(lib, '#aeaeb2'), red: hex(lib, '#9a2b2b'), tint: hex(lib, '#faf8f5'), line: hex(lib, '#e8e4dd'), q: hex(lib, '#8a8580') };
  /* only characters Helvetica can print */
  const safe = (f, t) => [...String(t ?? '')].map(ch => { try { f.encodeText(ch); return ch; } catch { return ({ '≤': '<=', '≥': '>=', '→': '->', '’': "'", '‘': "'", '“': '"', '”': '"' })[ch] || '?'; } }).join('');
  const wrap = (f, size, text, width) => { /* lines that fit the width */
    const out = []; for (const para of safe(f, text).split('\n')) { let line = '';
      for (const word of para.split(' ')) { const t = line ? line + ' ' + word : word;
        if (f.widthOfTextAtSize(t, size) <= width || !line) line = t; else { out.push(line); line = word; }
        while (f.widthOfTextAtSize(line, size) > width && line.length > 1) { let i = line.length; while (i > 1 && f.widthOfTextAtSize(line.slice(0, i), size) > width) i--; out.push(line.slice(0, i)); line = line.slice(i); } }
      out.push(line); } return out; };
  let page, y; const W = A4[0] - 2 * M;
  const newPage = () => { page = pdf.addPage(A4); y = A4[1] - M; };
  const need = h => { if (y - h < M) { newPage(); return true; } return false; };
  const text = (t, x, yy, f, size, color) => page.drawText(safe(f, t), { x, y: yy, size, font: f, color });
  const right = (t, xr, yy, f, size, color) => text(t, xr - f.widthOfTextAtSize(safe(f, t), size), yy, f, size, color);
  const rrect = (x, yTop, w, hgt, r, opt) => page.drawSvgPath(`M${r},0 H${w - r} A${r},${r} 0 0 1 ${w},${r} V${hgt - r} A${r},${r} 0 0 1 ${w - r},${hgt} H${r} A${r},${r} 0 0 1 0,${hgt - r} V${r} A${r},${r} 0 0 1 ${r},0 Z`, { x, y: yTop, ...opt });
  newPage();
  // heading and the stamp
  const sw = Math.max(B.widthOfTextAtSize(d.stamp, 9.5), F.widthOfTextAtSize(d.stampSub, 7.5)) + 20;
  rrect(A4[0] - M - sw, y, sw, 34, 4, { borderColor: C.red, borderWidth: 1.3 });
  right(d.stamp, A4[0] - M - 10, y - 14, B, 9.5, C.red); const ssw = F.widthOfTextAtSize(d.stampSub, 7.5); text(d.stampSub, A4[0] - M - sw / 2 - ssw / 2, y - 26, F, 7.5, C.red);
  text(d.title, M, y - 18, B, 20, C.ink); text(d.sub, M, y - 34, F, 10.5, C.sub);
  y -= 44; page.drawLine({ start: { x: M, y }, end: { x: A4[0] - M, y }, thickness: 1.8, color: C.ink }); y -= 16;
  // the project and the customer: label, value (one under another)
  const lw = 168, vw = W - lw;
  for (const r of d.info) {
    if (r.gap) { y -= 6; continue; }
    if (r.heading) { need(26); y -= 8; text(r.heading, M, y - 10, B, 10.5, C.ink); y -= 17; continue; }
    const ls = wrap(F, 9.5, r.value, vw - 4); need(ls.length * 12.5 + 5);
    text(r.label, M, y - 10, F, 9.5, C.sub); text(':', M + lw - 12, y - 10, F, 9.5, C.sub);
    ls.forEach((t, k) => text(t, M + lw, y - 10 - k * 12.5, F, 9.5, C.ink)); y -= ls.length * 12.5 + 5;
  }
  y -= 8;
  // the charges on one tinted panel (drawn per page, behind the rows)
  /* columns: No. · Description · Qty · Unit · Unit Rate · Amount */
  const nx = M + 12, dx = M + 36, ax = A4[0] - M - 12, rr = ax - 82, ux = rr - 76 - 44, qr = ux - 10, descW = qr - 34 - dx;
  const rowsOut = []; /* measured first, then drawn */
  for (const r of d.rows) {
    if (r.group) rowsOut.push({ kind: 'g', lines: wrap(B, 9.5, r.group, W - 24), h: 0 });
    else { const main = wrap(F, 9.5, r.desc, descW), un = wrap(F, 9.5, r.unit || '', 44); rowsOut.push({ kind: 'i', r, lines: main, un, h: 0 }); }
  }
  rowsOut.forEach(o => { o.h = Math.max(o.lines.length, (o.un || []).length) * 12 + 9; });
  /* the panel is cut page by page (the tint drawn first, then its rows); the total always sits under the last rows */
  const totH = 34, pages = []; { let yy = y - 8 - 22, cur = [];
    rowsOut.forEach(o => { if (yy - o.h < M + 8) { pages.push(cur); cur = []; yy = A4[1] - M - 8 - 22; } cur.push(o); yy -= o.h; });
    if (yy - totH < M + 8 && cur.length > 1) { const last = cur.pop(); pages.push(cur); cur = [last]; }
    pages.push(cur); }
  pages.forEach((list, pi) => {
    if (pi > 0) newPage();
    const hgt = 8 + 22 + list.reduce((s, o) => s + o.h, 0) + (pi === pages.length - 1 ? totH : 0) + 8;
    rrect(M, y, W, hgt, 7, { color: C.tint });
    let yy = y - 8;
    text(d.head[0], nx, yy - 13, B, 9, C.ink); text(d.head[1], dx, yy - 13, B, 9, C.ink); right(d.head[2], qr, yy - 13, B, 9, C.ink); text(d.head[3], ux, yy - 13, B, 9, C.ink); right(d.head[4], rr, yy - 13, B, 9, C.ink); right(d.head[5], ax, yy - 13, B, 9, C.ink);
    yy -= 20; page.drawLine({ start: { x: M + 10, y: yy }, end: { x: A4[0] - M - 10, y: yy }, thickness: 0.9, color: hex(lib, '#bdb8b0') }); yy -= 2;
    for (const o of list) {
      if (o.kind === 'g') o.lines.forEach((t, k) => text(t, nx, yy - 13 - k * 12, B, 9.5, C.ink));
      else { const r = o.r; if (r.n) right(String(r.n), dx - 14, yy - 13, F, 9.5, C.sub);
        o.lines.forEach((t, k) => text(t, dx, yy - 13 - k * 12, F, 9.5, C.ink));
        if (r.qty !== '' && r.qty != null) right(String(r.qty), qr, yy - 13, F, 9.5, C.ink);
        o.un.forEach((t, k) => text(t, ux, yy - 13 - k * 12, F, 9.5, C.ink));
        if (r.rate) right(r.rate, rr, yy - 13, F, 9.5, C.ink);
        right(r.amount, ax, yy - 13, F, 9.5, C.ink); }
      yy -= o.h; page.drawLine({ start: { x: M + 10, y: yy + 1 }, end: { x: A4[0] - M - 10, y: yy + 1 }, thickness: 0.5, color: C.line });
    }
    if (pi === pages.length - 1) {
      page.drawLine({ start: { x: M + 10, y: yy + 1 }, end: { x: A4[0] - M - 10, y: yy + 1 }, thickness: 1.2, color: C.ink });
      const tw = B.widthOfTextAtSize(safe(B, d.total), 13); right(d.total, ax, yy - 20, B, 13, C.ink); right(d.totalLabel, ax - tw - 14, yy - 19, B, 11, C.ink); yy -= totH;
    }
    y = yy - 8 - 6;
  });
  if (d.warn) { const ls = wrap(B, 9, d.warn, W); need(ls.length * 12 + 6); ls.forEach((t, k) => text(t, M, y - 10 - k * 12, B, 9, C.red)); y -= ls.length * 12 + 8; }
  // notes: title medium grey, text light grey
  y -= 6; need(30); text(d.notesTitle, M, y - 11, B, 10.5, C.mid); y -= 18;
  d.notes.forEach((nt, i) => { const ls = wrap(F, 8.5, nt, W - 14); need(ls.length * 11 + 2); text((i + 1) + '.', M + 2, y - 9, F, 8.5, C.light); ls.forEach((t, k) => text(t, M + 14, y - 9 - k * 11, F, 8.5, C.light)); y -= ls.length * 11 + 3; });
  return pdf.save();
}
