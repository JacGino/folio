// Folio v2 — formatting (bold, italic, underline, strike, text colour, highlight) typed with the iPhone's formatting bar or ⌘B / ⌘I / ⌘U.
// The field itself always keeps its plain text (Long Text, ECX, PDF, search and sorting read that); the formatting is kept beside it
// under 'p:_fmt_<key>' and is shown only while its text still matches the field, so a change made elsewhere falls back to plain text.
import * as D from './data.js';

const TAGS = new Set(['B', 'STRONG', 'I', 'EM', 'U', 'S', 'STRIKE', 'DEL', 'SPAN', 'FONT', 'MARK', 'BR', 'DIV', 'P']);
const STYLES = ['color', 'background-color', 'font-weight', 'font-style', 'text-decoration', 'text-decoration-line']; // never font size or face: text size stays fixed

export const fkey = id => 'p:_fmt_' + id;

/** only the formatting Folio keeps: allowed tags, colour / weight / style / decoration; everything else becomes its text */
export function clean(html) {
  const t = document.createElement('template'); t.innerHTML = String(html || '');
  const walk = n => {
    for (const c of [...n.childNodes]) {
      if (c.nodeType === 3) continue;
      if (c.nodeType !== 1) { c.remove(); continue; }
      walk(c);
      if (!TAGS.has(c.tagName)) { c.replaceWith(...c.childNodes); continue; }
      const keep = {}; for (const k of STYLES) { const v = c.style.getPropertyValue(k); if (v) keep[k] = v; }
      if (c.tagName === 'FONT' && c.getAttribute('color')) keep.color = c.getAttribute('color');
      let el = c;
      if (c.tagName === 'FONT') { el = document.createElement('span'); el.append(...c.childNodes); c.replaceWith(el); }
      for (const a of [...el.attributes]) el.removeAttribute(a.name);
      for (const [k, v] of Object.entries(keep)) el.style.setProperty(k, v);
      if (el.tagName === 'SPAN' && !el.getAttribute('style')) el.replaceWith(...el.childNodes);
    }
  };
  walk(t.content);
  return t.innerHTML;
}
/** true when the html carries any real formatting (not only line breaks) */
export const formatted = html => /<(b|strong|i|em|u|s|strike|del|mark)\b|style=/i.test(html || '');
/** the plain text of saved formatting, lines kept */
export function plainOf(html) {
  const t = document.createElement('template');
  t.innerHTML = String(html || '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/(div|p)>/gi, '\n');
  return (t.content.textContent || '').replace(/ /g, ' ');
}
const norm = s => String(s ?? '').replace(/\s+/g, ' ').trim();

/** the saved formatting of a field, when it still matches the field's text */
export function fmtOf(rec, id, plain) {
  if (!rec) return null;
  const html = D.val(rec, fkey(id));
  if (!html || !formatted(html)) return null;
  return norm(plainOf(html)) === norm(plain) ? html : null;
}
/** a node showing the field with its formatting, or null to show the plain text as before */
export function richNode(rec, id, plain) {
  const html = fmtOf(rec, id, plain); if (!html) return null;
  const s = document.createElement('span'); s.className = 'rtx'; s.innerHTML = clean(html); return s;
}
/** keep (or drop) the formatting typed in the edit box */
export function saveFmt(recId, id, html) {
  const rec = D.getRec(recId); if (!rec) return;
  const c = clean(html), want = formatted(c) ? c : null, cur = D.val(rec, fkey(id)) ?? null;
  if (want !== cur) D.update(recId, { [fkey(id)]: want });
}
