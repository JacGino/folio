// Folio v2 — ECX "Long Text" for the connection charge (same layout as the user's Subsidy 100% / 70% examples).
// Pure text from the calculation result + a few project fields; no screen code, so it can be tested on its own.

const r2 = n => Math.round((n + Number.EPSILON) * 100) / 100;
const NF2 = new Intl.NumberFormat('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 }), NFK = new Intl.NumberFormat('en-MY', { maximumFractionDigits: 2 }); // made once: toLocaleString builds a new formatter on every call
export const RM = n => (n < 0 ? '- ' : '') + 'RM ' + NF2.format(Math.abs(r2(n)));
const kv = n => NFK.format(Number(n));
const num = v => v === '' || v == null || isNaN(+v) ? null : +v;

// unit wording used in the long text
export const unitLabel = u => ({ 'per span with pole': 'per pole span', 'per span without pole': 'per span', meter: 'per m', 'meter (circuit length)': 'per m circuit length' }[u] || u);
export const qtyUnit = u => /span/i.test(u) ? 'span' : /^meter/i.test(u) ? 'm' : u === 'each' ? 'ea' : u === 'set' ? 'set' : /unit/i.test(u) ? 'unit' : /house/i.test(u) ? 'house' : /substation/i.test(u) ? 'substation' : /km/i.test(u) ? 'km' : /panel/i.test(u) ? 'panel' : 'no';
const GROUP = { lt: 'LOW TENSION COST', ltstreet: 'LOW TENSION COST FOR STREET LIGHTING', ht: 'HIGH TENSION COST', htexcess: 'HIGH TENSION COST IN EXCESS OF 1000M', substation: 'SUBSTATION COST',
  perhouse: 'PER HOUSE FEE', admin: 'ADMINISTRATION FEE', testing: 'TESTING FEE', controlled: 'CONTROLLED ITEMS', engfee: 'ENGINEERING FEE' };
export const SUBSIDY_RULE = ['(i) Connection Charge Subsidy 2020:', '(1) Connection Charge up to RM 5,000.00, 100% subsidy from State Government', '(2) Connection Charge above RM 5,000.00 to RM 10,000.00,', '70% subsidy from State Government & 30% borne by customer'];

/** which subsidy applies to an amount under the Connection Charge Subsidy 2020 rules: 1 (100%), 2 (70%) or null (above RM10,000) */
export const subsidyBand = total => total <= 5000 ? 1 : total <= 10000 ? 2 : null;

/** draft "scheme of supply" from the charge items (you can edit it) */
export function schemeDraft(lines) {
  const erect = [], install = [];
  for (const l of lines) {
    if (['scc', 'lcc'].includes(l.comp)) continue;
    const d = l.desc.replace(/\s*\(.*?\)\s*$/, m => /phase|wire|twin/i.test(m) ? m : '');
    if (/span/i.test(l.unit)) erect.push(`- To erect ${kv(l.qty)} span ${d}.`);
    else if (/^meter/i.test(l.unit)) erect.push(`- To lay ${kv(l.qty)}m ${d}.`);
    else if (l.comp === 'meter') install.push(`- ${kv(l.qty)} no ${/single|1-phase/i.test(l.desc) ? '1-phase' : '3-phase'} Meter`);
    else install.push(`- ${kv(l.qty)} no ${d}`);
  }
  return [erect.length ? 'a. At the existing LT OHL Pole ID ____ :\r\n' + erect.join('\r\n') : null, install.length ? (erect.length ? 'b' : 'a') + '. To install :\r\n' + install.join('\r\n') : null].filter(Boolean).join('\r\n\r\n');
}

/**
 * f: { shortTitle, ref, projectRef, title, consultant, client, ic, contact, appType, load, target, cat, use, scheme,
 *      costOH, costNoOH, sst, subsidy: 'auto'|'100'|'70'|'none', subsidyBV, cdpBV, source, feeder, r, y, b, submittedBy, date, remarks, desc: { [lineId]: text } }
 * res: calculate() result. Returns { text, totals, warnings }.
 */
/** the original layout: Domestic with government subsidy (the user's Subsidy 100% / 70% examples) */
function subsidyText(f, res) {
  const W = [], out = [], P = (...x) => out.push(...x);
  const lines = res.lines, desc = l => (f.desc || {})[l.id] || l.desc;
  const conn = lines.filter(l => !['scc', 'lcc', 'meter'].includes(l.comp)), cap = lines.filter(l => l.comp === 'scc' || l.comp === 'lcc'), met = lines.filter(l => l.comp === 'meter');
  const adjCap = res.adjustments.filter(a => /Contribution/i.test(a.label)), adjConn = res.adjustments.filter(a => !/Contribution/i.test(a.label));
  const sum = (a, k = 'amount') => r2(a.reduce((x, l) => x + l[k], 0));
  const c = r2(sum(conn) + sum(adjConn)), d = r2(sum(cap) + sum(adjCap)), e = sum(met), total = r2(c + d + e);
  if (Math.abs(total - res.total) > 0.005) W.push('The long text total does not match the calculator total.');
  if (!res.complete) W.push('The calculation is incomplete: ' + res.incomplete.join('; '));
  const b = num(f.costNoOH), oh = num(f.costOH) ?? 0, sst = num(f.sst) ?? 0;
  if (b == null) W.push('Enter (b) Total cost of project (without OH) for the CDP line.');
  P(String(f.shortTitle || '').toUpperCase(), '', `REF. NO : ${f.ref || ''}`, `PROJECT REF: ${f.projectRef || ''}`, `PROJECT TITLE : ${String(f.title || '').toUpperCase()}`, '',
    `CONSULTANT/CONTRACTOR : ${String(f.consultant || '').toUpperCase()}`, ...clientLines(f), `CONTACT NUM : ${f.contact || ''}`, '',
    `1 ) TYPE OF APPLICATION : ${String(f.appType || '').toUpperCase()}`, `2 ) ESTIMATED CONNECTED LOAD : ${f.load ?? ''} KVA`, `3 ) TARGET DATE OF SUPPLY : ${f.target || ''}`, `4 ) CATEGORY : ${f.cat || ''}`,
    `5 ) TYPE OF USE : ${String(f.use || '').toUpperCase()}`, '6 ) SCHEME OF SUPPLY (with drawing attached):', '', ...(String(f.scheme || '').split(/\r?\n/)), '',
    '7 ) CONNECTION CHARGE CALCULATIONS :', `(a) TOTAL COST OF PROJECT (WITH OH) : ${RM(oh)}`, `(b) TOTAL COST OF PROJECT (WITHOUT OH) : ${RM(b ?? 0)}`, '(c) CONNECTION COST:', '');
  // (c) grouped by component
  const groups = [...new Set(conn.map(l => l.comp))];
  for (const g of groups) {
    const gl = conn.filter(l => l.comp === g);
    P(`${GROUP[g] || g.toUpperCase()} :`, '', ...gl.map(l => `- ${RM(l.rate)} ${desc(l)} (${unitLabel(l.unit)}) x ${kv(l.qty)} ${qtyUnit(l.unit)} = ${RM(l.amount)}`), '');
  }
  for (const a of adjConn) P(`- LESS ${a.label.replace(/^Less /i, '')} = ${RM(a.amount)}`, '');
  const parts = [...conn.map(l => l.amount), ...adjConn.map(a => a.amount)];
  P(conn.length ? `TOTAL COST : ${parts.map(RM).join(' + ').replace(/\+ - /g, '- ')} = ${RM(c)}` : 'TOTAL COST : RM 0.00', '');
  // (d) capacity charge
  if (cap.length) {
    const names = cap.map(l => l.comp === 'scc' ? 'SUBSTATION CAPACITY CHARGE' : 'LINE CAPACITY CHARGE').join(' + ');
    P(`(d) CAPACITY CHARGE : ${names}`);
    if (res.load && res.load.perApplicant && res.load.items && res.load.gross == null) P(`= LOAD PER APPLICANT: ${res.load.items.map(kv).join(' + ')} kVA = ${kv(res.load.total)} kVA`);
    P(`= [${cap.map(l => `(${kv(l.qty)} kVA x ${RM(l.rate)})`).join(' + ')}] = ${RM(sum(cap))}`);
    for (const a of adjCap) P(`LESS ${a.label} = ${RM(a.amount)}`, `CAPACITY CHARGE PAYABLE = ${RM(d)}`);
  } else P(capWaived(res) || '(d) CAPACITY CHARGE : NOT APPLICABLE = RM 0.00');
  P('');
  // (e) meter fee
  const meterName = l => /single|1-phase/i.test(l.desc) ? '1-Phase Meter' : /Three Phase whole current/i.test(l.desc) ? '3-Phase Meter' : desc(l);
  P(met.length ? `(e) NON-TAXABLE ITEM (METER FEE) : ${met.map(l => l.qty === 1 ? `${RM(l.rate)} (${meterName(l)})` : `${RM(l.rate)} x ${kv(l.qty)} (${meterName(l)}) = ${RM(l.amount)}`).join(' + ')}${met.length > 1 ? ' = ' + RM(e) : ''}` : '(e) NON-TAXABLE ITEM (METER FEE) : RM 0.00', '');
  P(`(f) TOTAL CUSTOMER CONNECTION CHARGE : (c) + (d) + (e) = ${RM(total)}`);
  const cdp = b == null ? 0 : r2(b - c - d), cdpSeek = Math.max(0, cdp);
  P(`(g) CAPACITY DEVELOPMENT BV (CDP) : (b) - (c) - (d) = ${RM(cdp)}`, '', `*To seek ${RM(cdpSeek)} from Capacity Development BV ${f.cdpBV || ''}.*`, '');
  const taxable = r2(total - e), sstAmt = r2(taxable * sst / 100), h = r2(total + sstAmt);
  P(`(h) TOTAL CUSTOMER CONNECTION CHARGE + ${kv(sst)}% SST BEFORE SUBSIDY:`, `(c) + (d) + (e)${sst ? ` + ${kv(sst)}% SST` : ''} = ${RM(h)}`, '');
  // (i)–(k) subsidy (Domestic only)
  let band = null, pct = 0;
  if (f.subsidy === 'none') band = null;
  else if (f.subsidy === '100') band = 1; else if (f.subsidy === '70') band = 2; else band = subsidyBand(h);
  const auto = subsidyBand(h);
  if (f.subsidy && f.subsidy !== 'none' && f.subsidy !== 'auto' && auto !== band) W.push(`The amount ${RM(h)} falls under subsidy (${auto ?? 'none — above RM 10,000.00'}), but ${f.subsidy}% was chosen.`);
  if (f.subsidy !== 'none' && auto == null && f.subsidy === 'auto') W.push(`${RM(h)} is above RM 10,000.00, which the Connection Charge Subsidy 2020 rules above do not cover: no subsidy is applied. Choose 100% or 70% if it should apply.`);
  pct = band === 1 ? 100 : band === 2 ? 70 : 0;
  const gov = r2(h * pct / 100), cust = r2(h - gov);
  if (pct) {
    P(...SUBSIDY_RULE, '', `*This project falls under (${band}).`, '',
      '(j) TOTAL CUSTOMER CONNECTION CHARGE (LESS GOVERNMENT SUBSIDY) :', `Subsidy (${band})`, `= ${pct}% x ${RM(h)} = ${RM(gov)}`, `To seek : ${RM(gov)} from BV ${f.subsidyBV || ''}.`, '',
      '(k) TOTAL CUSTOMER CONNECTION CHARGE (AFTER LESS GOVERNMENT SUBSIDY) :', `= ${100 - pct}% x ${RM(h)} = ${RM(cust)}`, `To seek : ${RM(cust)} from Customer.`, '');
  } else P('(i) Connection Charge Subsidy 2020 : NOT APPLICABLE', '', '(j) TOTAL CUSTOMER CONNECTION CHARGE (NO GOVERNMENT SUBSIDY) :', `= 100% x ${RM(h)} = ${RM(cust)}`, `To seek : ${RM(cust)} from Customer.`, '');
  P('(l) BUDGET ALLOCATION SUMMARY:', `i) TOTAL CCG W/O SST = ${RM(total)}`, `ii) TOTAL NON-TAXABLE ITEM-TAX CODE S0 = ${RM(e)} (METER FEE)`,
    `iii) TOTAL TAXABLE ITEM-TAX CODE S0 : (i - ii) + ${kv(sst)}% = ${RM(taxable)} + ${kv(sst)}% (${RM(sstAmt)}) = ${RM(r2(taxable + sstAmt))}`,
    `iv) TOTAL CCG INCLUSIVE OF SERVICE TAX ${kv(sst)}% = ${RM(h)}`, `v) CDP BV ${f.cdpBV || ''} = ${RM(cdpSeek)}`,
    ...(pct ? [`vi) GOVERNMENT SUBSIDY BV ${f.subsidyBV || ''} (${pct}%) = ${RM(gov)}`] : []), `${pct ? 'vii' : 'vi'}) CUSTOMER CONTRIBUTION (${100 - pct}%) = ${RM(cust)}`, '');
  const src = String(f.source || '').toUpperCase();
  P(`8) SOURCE OF SUPPLY IS FROM EXISTING : ${src}`);
  if (f.scada) P('', `SCADA LOADING ${up(f.scada)}`); // the user's commercial NTK example: SCADA LOADING <station> : <date>, then the feeders
  if (f.noRyb) { if (feederName(f)) P(`FEEDER = ${feederName(f)}`); }
  else if (f.feeder || f.r || f.y || f.b) P(`FEEDER = ${f.feeder || ''}`, `R - ${f.r ?? ''} A`, `Y - ${f.y ?? ''} A`, `B - ${f.b ?? ''} A`);
  const remark = fundRemark(f, { sst, cdpSeek, pct: pct && gov ? pct : 0 });
  P('', `9 ) SUBMITTED BY : ${String(f.submittedBy || '').toUpperCase()}`, '', `10 ) DATE OF SUBMISSION : ${String(f.date || '').toUpperCase()}`, '', `11) REMARKS : ${remark.toUpperCase()}`);
  return { text: out.join('\r\n'), totals: { c, d, e, total, cdp, cdpSeek, h, pct, gov, cust, band }, warnings: W };
}

// =====================================================================================
// Layouts by project category (the user's TK2, SAL100KW, TOS and UOS examples)
// =====================================================================================
export const LAYOUTS = { subsidy: 'Domestic with government subsidy', standard: 'Standard (SAL100KW)', ntk: 'Non Turnkey (NTK)', tos: 'Temporary Supply (TOS)', uos: 'Upgrading of Supply (UOS)', tk2: 'Turnkey Stage 2 (TK2)' };
/** which layout fits a project: by its category, and for SAL100KW / NTK by tariff and subsidy */
export function layoutFor(cats = [], tariff = '', subsidy = '') {
  const has = c => cats.includes(c);
  if (has('Turnkey Stage 2')) return 'tk2';
  if (has('Temporary Supply')) return 'tos';
  if (has('Upgrading of Supply')) return 'uos';
  if ((has('SAL100KW') || has('Non Turnkey')) && tariff !== 'Commercial' && subsidy === 'Yes') return 'subsidy'; // NTK follows SAL100KW
  if (has('Non Turnkey') && !has('SAL100KW')) return 'ntk';
  return 'standard';
}
const up = v => String(v ?? '').toUpperCase();
/** Low Tension with New Substation and/or Extension HT Line (f.noRyb): no R / Y / B readings and no 'RYB' placeholder — only a real feeder name */
const feederName = f => { const n = String(f.feeder || '').trim(); return /^ryb$/i.test(n) ? '' : n; };
/** '1) SELIMAH AK JARAK (720308-…) 2) GLORIA …' → [{name, ic}, …]; one name → [] (one ECX application, many applicants — e.g. a longhouse) */
export function applicantsOf(t) {
  const ps = String(t || '').split(/(?:^|\s)\d{1,2}\s*[).]\s+/).map(x => x.trim()).filter(Boolean);
  if (ps.length < 2) return [];
  return ps.map(x => { const m = x.match(/^(.*?)\s*\(([^)]*)\)\s*$/); return m ? { name: m[1].trim(), ic: m[2].trim() } : { name: x, ic: '' }; });
}
/** DEVELOPER/CLIENT: several applicants are listed one per line, each with the Applicant ID (IC No) beside it */
function clientLines(f, label = 'DEVELOPER/CLIENT') {
  const a = applicantsOf(f.client);
  if (!a.length) return [`${label} : ${up(f.client)}${f.ic ? ` (${f.ic})` : ''}`];
  const left = a.map((x, i) => `${i + 1}) ${up(x.name)}`), wd = Math.max(...left.map(x => x.length));
  return [`${label} :`, ...left.map((x, i) => a[i].ic ? `${x.padEnd(wd)}   IC NO : ${a[i].ic}` : x)];
}
const kvRM = n => 'RM ' + kv(n); // "RM 445" as written in the UOS example
const meterShort = l => /single|1-phase/i.test(l.desc) ? '1PH METER' : /Three Phase whole current/i.test(l.desc) ? '3PH METER' : l.desc;
const unitWord = u => u === 'each' ? ' each' : '';
const qtyWord = u => u === 'each' ? 'ea' : /^meter/i.test(u) ? 'meter' : qtyUnit(u);
const ceilDiv = (len, per) => Math.ceil(len / per);
/** extra items that are not in the Guidelines catalogue (e.g. road reinstatement): { desc, rate, markup (%), qty, unit } */
export function extras(f) {
  return (f.extras || []).map(x => ({ desc: String(x.desc || '').trim(), rate: num(x.rate), markup: num(x.markup), qty: num(x.qty), unit: String(x.unit || 'meter').trim(), group: x.group || 'lt' }))
    .filter(x => x.desc && x.rate != null && x.qty != null)
    .map(x => { const r = x.markup ? r2(x.rate * x.markup / 100) : x.rate; return { ...x, unitRate: r, amount: r2(r * x.qty) }; });
}
const extraLines = xs => xs.flatMap(x => x.markup
  ? [`- ${x.desc} : ${RM(x.rate)} x ${kv(x.markup)}% = ${RM(x.unitRate)}`, `  ${RM(x.unitRate)} x ${kv(x.qty)} ${x.unit} = ${RM(x.amount)}`]
  : [`- ${x.desc} : ${RM(x.rate)} x ${kv(x.qty)} ${x.unit} = ${RM(x.amount)}`]);
/** pieces shared by the layouts: what goes in (c), (d), (e) and the totals */
function parts(f, res) {
  const lines = res.lines, desc = l => (f.desc || {})[l.id] || l.desc;
  const conn = lines.filter(l => !['scc', 'lcc', 'meter', 'admin', 'testing', 'controlled'].includes(l.comp)), cap = lines.filter(l => l.comp === 'scc' || l.comp === 'lcc');
  const met = lines.filter(l => l.comp === 'meter'), admin = lines.filter(l => l.comp === 'admin'), test = lines.filter(l => l.comp === 'testing'), ctrl = lines.filter(l => l.comp === 'controlled');
  const adjCap = res.adjustments.filter(a => /Contribution/i.test(a.label)), adjConn = res.adjustments.filter(a => !/Contribution/i.test(a.label));
  const sum = (a, k = 'amount') => r2(a.reduce((x, l) => x + l[k], 0));
  const xs = extras(f);
  const c = r2(sum(conn) + sum(adjConn) + sum(xs)), d = r2(sum(cap) + sum(adjCap)), e = sum(met), adm = sum(admin), tst = sum(test), mat = sum(ctrl);
  return { desc, conn, cap, met, admin, test, ctrl, adjCap, adjConn, xs, c, d, e, adm, tst, mat, sum };
}
function common(f, res, P, W) {
  if (!res.complete) W.push('The calculation is incomplete: ' + res.incomplete.join('; '));
  const b = num(f.costNoOH), oh = num(f.costOH) ?? 0, sst = num(f.sst) ?? 0;
  if (b == null) W.push('Enter (b) Total cost of project (without OH) for the CDP line.');
  return { b, oh, sst };
}
function capText(p, style) { // (d) for the standard / TOS / UOS layouts
  const scc = p.cap.find(l => l.comp === 'scc'), lcc = p.cap.find(l => l.comp === 'lcc');
  const names = [lcc && 'LINE CAPACITY CHARGE', scc && 'SUBSTATION CAPACITY CHARGE'].filter(Boolean);
  const ordered = [scc, lcc].filter(Boolean);
  return { names, ordered };
}
/** taxable items' tax code: X1 for State / Federal Government (BDA, JKR Sarawak, JKR Federal); X2 for non-domestic with an SST relief letter
 *  (Section 34 exemption); otherwise S1 (non-domestic). Domestic is S0, decided where it is written. */
/** State / Federal Government: a Non Turnkey BDA / JKR project, or a client named BDA / JKR on any project (e.g. public lighting) */
const govClient = f => { const n = String(f.client || '').toUpperCase(); return /\b(BDA|JKR)\b/.test(n) || ['BDA', 'JKR'].includes(govShort(n)); };
export const isGov = f => !!f && ((f.layout === 'ntk' && ['bda', 'jkrs', 'jkrf'].includes(f.ntkType)) || govClient(f));
export const taxCode = f => isGov(f) ? 'X1' : f && f.sstExempt ? 'X2' : 'S1';
function budget(P, total, e, sst, cdpBV, cdpSeek, { na = true, exempt = false, code = 'S1' } = {}) {
  const taxable = r2(total - e), sstAmt = r2(taxable * sst / 100), withTax = r2(taxable + sstAmt), grand = r2(withTax + e);
  P(`a) TOTAL CCG W/O SST = ${RM(total)}`, `b) TOTAL NON-TAXABLE ITEM-TAX CODE S0 = ${RM(e)} (METER FEE)`,
    sst || exempt || code === 'X1' ? `c) TOTAL TAXABLE ITEM-TAX CODE ${code} : (a - b) + ${kv(sst)}% = ${RM(taxable)} + ${kv(sst)}% (${RM(sstAmt)}) = ${RM(withTax)}`
        : `c) TOTAL TAXABLE ITEM-TAX CODE S0 (DOMESTIC) : (a - b) + 0% = ${RM(taxable)} + 0% = ${RM(withTax)}`,
    ...(exempt && !sst ? ['   *(Less : Tax exempted under Section 34 of Service Tax Act 2018)*'] : []),
    `d) TOTAL CCG INCLUSIVE OF SERVICE TAX ${kv(sst)}% (c + b) = ${RM(grand)}`, `e) BV CDP ${cdpBV || ''} = ${cdpSeek ? RM(cdpSeek) : na ? 'N/A' : RM(0)}`);
  return { taxable, sstAmt, grand };
}
/** 11) Remarks, following the Source of Fund (typed Remarks win):
 *  Customer: FUND TO BE SOUGHT FROM CUSTOMER [+ 6% SST] [& CDP BV …]
 *  Subsidy 100%: … GOVERNMENT SUBSIDY 100% BV … [& CDP BV …]
 *  Subsidy 70%: … GOVERNMENT SUBSIDY 70% BV … & CUSTOMER · with CDP: … CUSTOMER, GOVERNMENT SUBSIDY 70% BV … & CDP BV …
 *  NTK BDA / JKR Sarawak / JKR Federal: … <payer> SERVICE ORDER [+ 6% SST] [& CDP BV …] */
/** Site Survey's Wayleave (Private/Utilities) needs a utility's wayleave: it names one (BDA, JKR, TM, SW / Sarawak Water, utility…)
 *  and does not say none is needed */
export function needUtilWayleave(v) {
  const t = String(v || '').toUpperCase().trim();
  if (!t || /^(N\/?A|NIL|NONE|NO|-|—|PRIVATE)\.?$/.test(t) || /\bNO (UTILIT\w*\s+)?WAYLEAVE\b|\bNOT (NEEDED|REQUIRED)\b|\bNO NEED\b/.test(t)) return false;
  return /\bUTILIT(Y|IES)\b|\bBDA\b|\bJKR\b|\bTM\b|\bTELEKOM\b|\bSW\b|SARAWAK WATER|\bJBALB\b|\bLAKU\b/.test(t);
}
export const WAYLEAVE_REMARK = 'NEED WAYLEAVE FROM UTILITIES (BDA/JKR/TM/SW)';
export function fundRemark(f, o = {}) { const r = fundRemark0(f, o); return f.utilWayleave && !/WAYLEAVE FROM UTILIT/i.test(r) ? (r + ' ' + WAYLEAVE_REMARK).trim() : r; }
function fundRemark0(f, { sst = 0, cdpSeek = 0, pct = 0 } = {}) {
  if (f.remarks) return f.remarks;
  const tax = sst ? ` + ${kv(sst)}% SST` : '', cdp = cdpSeek > 0.004 ? `CDP BV ${f.cdpBV || ''}`.trim() : '', gov = `GOVERNMENT SUBSIDY ${pct}% BV ${f.subsidyBV || ''}`.trim();
  const so = f.layout === 'ntk' && NTK_TYPES[f.ntkType] && NTK_TYPES[f.ntkType].payer !== 'CUSTOMER' ? NTK_TYPES[f.ntkType].payer : '';
  let x;
  if (pct === 100) x = gov + (cdp ? ` & ${cdp}` : '');
  else if (pct === 70) x = cdp ? `CUSTOMER${tax}, ${gov} & ${cdp}` : `${gov} & CUSTOMER${tax}`;
  else x = (so || 'CUSTOMER') + tax + (cdp ? ` & ${cdp}` : '');
  return 'FUND TO BE SOUGHT FROM ' + x + '.';
}
const remarkOf = (f, sst, cdpSeek = 0) => fundRemark(f, { sst, cdpSeek });

// capacity charge set to RM 0.00 by hand in the calculator (special case, not a waiver): '(d) CAPACITY CHARGE : RM 0.00'
const capWaived = (res, lbl = '(d) CAPACITY CHARGE :') => res && res.waiveCap ? `${lbl} RM 0.00` : null;
/** SAL100KW (Commercial), NTK and TOS: the user's SAL100KW / TOS examples */
function standardText(f, res, tos = false) {
  const W = [], out = [], P = (...x) => out.push(...x), p = parts(f, res), { b, oh, sst } = common(f, res, P, W);
  P(up(f.shortTitle), '', `REF. NO : ${f.ref || ''}`, `PROJECT REF: ${f.projectRef || ''}`, `PROJECT TITLE : ${up(f.title)}`, '',
    `CONSULTANT/CONTRACTOR : ${up(f.consultant)}`, ...clientLines(f), `CONTACT NO : ${f.contact || ''}`, '',
    `1 ) TYPE OF APPLICATION : ${up(f.appType)}`, `2 ) ESTIMATED CONNECTED LOAD : ${f.load ?? ''} KVA`, `3 ) TARGET DATE OF SUPPLY : ${f.target || ''}`, `4 ) CATEGORY : ${f.cat || ''}`,
    `5 ) TYPE OF USE : ${up(f.use)}`, '6 ) SCHEME OF SUPPLY (with drawing attached):', '', ...String(f.scheme || '').split(/\r?\n/), '',
    '7 ) CONNECTION CHARGE CALCULATIONS:', `(a) TOTAL COST OF PROJECT (WITH OH) : ${RM(oh)}`, `(b) TOTAL COST OF PROJECT (WITHOUT OH) : ${RM(b ?? 0)}`, '(c) CONNECTION COST:', '');
  const items = [...p.conn.map(l => `- ${RM(l.rate)} ${p.desc(l)}${unitWord(l.unit)} x ${kv(l.qty)} ${qtyWord(l.unit)} = ${RM(l.amount)}`), ...p.adjConn.map(a => `- LESS ${a.label.replace(/^Less /i, '')} = ${RM(a.amount)}`)];
  const amounts = [...p.conn.map(l => l.amount), ...p.adjConn.map(a => a.amount), ...p.xs.map(x => x.amount)];
  if (tos) {
    P('LT COST:', ...items, ...(p.xs.length ? ['', ...extraLines(p.xs)] : []), '', `Total LT Cost : ${amounts.map(RM).join(' + ').replace(/\+ - /g, '- ')} = ${RM(p.c)}`, '');
  } else {
    P(...items, ...(p.xs.length ? ['', ...extraLines(p.xs)] : []), '', `Total = ${amounts.length > 1 ? amounts.map(RM).join(' + ').replace(/\+ - /g, '- ') + ' = ' : ''}${RM(p.c)}`, '');
  }
  const { names, ordered } = capText(p);
  if (ordered.length) {
    P(`(d) CAPACITY CHARGE : ${names.join(' + ')}`);
    if (res.load && res.load.perApplicant && res.load.items && res.load.gross == null) P(`= LOAD PER APPLICANT: ${res.load.items.map(kv).join(' + ')} kVA = ${kv(res.load.total)} kVA`);
    P(`= ${ordered.map(l => `(${kv(l.qty)} kVA X ${RM(l.rate)})`).join(' + ')} = ${RM(p.sum(p.cap))}`);
    for (const a of p.adjCap) P(`LESS ${a.label} = ${RM(a.amount)}`, `CAPACITY CHARGE PAYABLE = ${RM(p.d)}`);
  } else if (capWaived(res)) P(capWaived(res));
  else P(tos ? '(d) CAPACITY CHARGE : LINE CAPACITY CHARGE + SUBSTATION CAPACITY CHARGE' : '(d) CAPACITY CHARGE : NOT APPLICABLE', tos ? '= WAIVE FOR TEMPORARY SUPPLY' : '= RM 0.00');
  P('', p.met.length ? `(e) METER FEE : ${p.met.map(l => l.qty === 1 ? `${RM(l.rate)} (${meterShort(l)})` : `${RM(l.rate)} x ${kv(l.qty)} (${meterShort(l)}) = ${RM(l.amount)}`).join(' + ')}` : '(e) METER FEE : RM 0.00', '');
  const total = r2(p.c + p.d + p.e), cdp = b == null ? 0 : r2(b - p.c - p.d), cdpSeek = Math.max(0, cdp);
  P(`(f) TOTAL CUSTOMER CONNECTION CHARGE : (c) + (d) + (e) = ${RM(total)}`, `(g) CAPACITY DEVELOPMENT BV (CDP) : (b) - (c) - (d) = ${RM(cdp)}`, `To seek from ${RM(cdpSeek)} Capacity Development BV ${f.cdpBV || ''}.`, '', '(h) BUDGET ALLOCATION SUMMARY:');
  const bt = budget(P, total, p.e, sst, f.cdpBV, cdpSeek, { exempt: !!f.sstExempt, code: taxCode(f) });
  P('', `10 ) SUPPLY TAKEN FROM THE EXISTING : ${up(f.source)}`);
  if (f.scada) P('', `SCADA LOADING ${up(f.scada)}`); // the user's commercial NTK example: SCADA LOADING <station> : <date>, then the feeders
  if (f.noRyb) { if (feederName(f)) P(`FEEDER : ${feederName(f)}`); }
  else if (f.feeder || f.r || f.y || f.b) P(`FEEDER : ${f.feeder || ''}`, `R - ${f.r ?? ''} A`, `Y - ${f.y ?? ''} A`, `B - ${f.b ?? ''} A`);
  P('', `11 ) REMARKS : ${up(remarkOf(f, sst, cdpSeek))}`, '', `12 ) SUBMITTED BY : ${up(f.submittedBy)}`, '', `13 ) DATE OF SUBMISSION : ${up(f.date)}`);
  check(W, res, total, p);
  return { text: out.join('\r\n'), totals: { c: p.c, d: p.d, e: p.e, total, cdp, cdpSeek, h: bt.grand, pct: 0, gov: 0, cust: bt.grand, band: null }, warnings: W };
}
function check(W, res, total, p) {
  const xs = p.sum(p.xs);
  if (Math.abs(total - xs - res.total) > 0.005) W.push('The long text total does not match the calculator total.');
}

/** NTK types of application: who pays, and the defaults each one sets (Type of application, SST %).
 *  Everyone pays 6% SST except Residential; a client with an SST relief letter attached is 0% (Section 34 note).
 *  Service orders go straight to NTK; commercial / residential come through SSE first, then TK1 & TK2 or NTK. */
export const NTK_TYPES = {
  bda: { label: 'BDA Service Order (State Government)', payer: 'BDA SERVICE ORDER', appType: 'Commercial', sst: '6' },
  jkrs: { label: 'JKR Sarawak Service Order (State Government)', payer: 'JKR SARAWAK SERVICE ORDER', appType: 'Commercial', sst: '6' },
  jkrf: { label: 'JKR Federal Service Order (Federal Government)', payer: 'JKR FEDERAL SERVICE ORDER', appType: 'Commercial', sst: '6' },
  commercial: { label: 'Commercial (shoplot, warehouse, factory…)', payer: 'CUSTOMER', appType: 'Commercial', sst: '6' },
  mixed: { label: 'Commercial + Residential (shoplot & housing)', payer: 'CUSTOMER', appType: 'Commercial + Residential', sst: '6' },
  residential: { label: 'Residential (housing)', payer: 'CUSTOMER', appType: 'Domestic', sst: '0' },
};
/** a first guess from the customer's name and tariff (you can change it) */
export function ntkTypeFor(client = '', tariff = '') {
  const c = String(client).toUpperCase();
  if (/\bBDA\b|BINTULU DEVELOPMENT AUTHORITY/.test(c)) return 'bda';
  if (/\bJKR\b|JABATAN KERJA RAYA/.test(c)) return /MALAYSIA|PERSEKUTUAN|FEDERAL/.test(c) ? 'jkrf' : 'jkrs';
  if (/domestic/i.test(tariff)) return 'residential';
  return 'commercial';
}
/** Non Turnkey (NTK): the user's NTK examples (BDA / JKR service orders, commercial HT/LT/substation).
 *  (c) is grouped LT / HT / Substation, each with its own total, and a TOTAL CONNECTION COST block when there is more than one group;
 *  then 8) supply, 9) submitted by, 10) date, 11) remarks. */
const NTK_GROUP = { lt: ['LOW TENSION COST', 'LT'], ltstreet: ['LOW TENSION COST', 'LT'], ht: ['HIGH TENSION COST', 'HT'], htexcess: ['HIGH TENSION COST', 'HT'], substation: ['SUBSTATION COST', 'Substation'] };
const ntkGroupOf = comp => NTK_GROUP[comp] ? (comp.startsWith('lt') ? 'lt' : comp.startsWith('ht') ? 'ht' : comp) : comp;
const ntkQty = (q, u) => /^meter/i.test(u) ? `${kv(q)}m` : `${kv(q)} ${qtyWord(u)}`;
function ntkText(f, res) {
  const W = [], out = [], P = (...x) => out.push(...x), p = parts(f, res), { b, oh, sst } = common(f, res, P, W);
  const load = String(f.load ?? '').trim();
  P(up(f.shortTitle), '', ...(f.ref ? [`REF. NO : ${f.ref}`] : []), `PROJECT REF: ${f.projectRef || ''}`, `PROJECT TITLE : ${up(f.title)}`, '',
    `CONSULTANT/CONTRACTOR : ${up(f.consultant) || 'N/A'}`, ...clientLines(f), ...(f.contact ? [`CONTACT NO : ${f.contact}`] : []), '',
    `1 ) TYPE OF APPLICATION : ${up(f.appType)}`, `2 ) ESTIMATED CONNECTED LOAD : ${load === '' || isNaN(+load) ? load : load + ' KVA'}`, `3 ) TARGET DATE OF SUPPLY : ${f.target || ''}`, `4 ) CATEGORY : ${f.cat || ''}`,
    `5 ) TYPE OF USE : ${up(f.use)}`, '6 ) SCHEME OF SUPPLY (with drawing attached):', '', ...String(f.scheme || '').split(/\r?\n/), '',
    '7 ) CONNECTION CHARGE CALCULATIONS :', `(a) TOTAL COST OF PROJECT (WITH OH) : ${oh ? RM(oh) : '-'}`, `(b) TOTAL COST OF PROJECT (WITHOUT OH) : ${RM(b ?? 0)}`, '', '(c) CONNECTION COST:', '');
  // items by group (catalogue items, then extra items placed in that group)
  const keys = [...new Set([...p.conn.map(l => ntkGroupOf(l.comp)), ...p.xs.map(x => x.group)])];
  const order = ['lt', 'ht', 'substation'];
  keys.sort((a, b) => (order.indexOf(a) + 1 || 9) - (order.indexOf(b) + 1 || 9));
  const totals = [];
  for (const k of keys) {
    const [head, short] = NTK_GROUP[k] || [GROUP[k] || up(k), up(k)];
    const gl = p.conn.filter(l => ntkGroupOf(l.comp) === k), gx = p.xs.filter(x => x.group === k);
    const amts = [...gl.map(l => l.amount), ...gx.map(x => x.amount)], tot = r2(amts.reduce((a, b) => a + b, 0));
    P(`${head} :`, '', ...gl.map(l => `- ${RM(l.rate)} ${p.desc(l)} (${l.unit}) x ${ntkQty(l.qty, l.unit)} = ${RM(l.amount)}`),
      ...gx.flatMap(x => x.markup ? [`- ${x.desc} :`, `  = ${RM(x.rate)} per ${x.unit} x ${kv(r2(x.markup - 100))}% = ${RM(x.unitRate)}`, `  = ${RM(x.unitRate)} x ${ntkQty(x.qty, x.unit)} = ${RM(x.amount)}`]
        : [`- ${RM(x.rate)} ${x.desc} (${x.unit}) x ${ntkQty(x.qty, x.unit)} = ${RM(x.amount)}`]),
      '', `Total ${short} Cost : ${amts.length > 1 ? amts.map(RM).join(' + ') + ' = ' : ''}${RM(tot)}`, '');
    totals.push([head, tot]);
  }
  for (const a of p.adjConn) P(`- LESS ${a.label.replace(/^Less /i, '')} = ${RM(a.amount)}`, '');
  if (!keys.length) P('NOT APPLICABLE = RM 0.00', '');
  if (totals.length > 1 || p.adjConn.length) {
    const amts = [...totals.map(t => t[1]), ...p.adjConn.map(a => a.amount)];
    P('---------------------------------------------------------------------------', '', `TOTAL CONNECTION COST : ${totals.map(t => t[0]).join(' + ')}`,
      `= ${amts.map(RM).join(' + ').replace(/\+ - /g, '- ')} = ${RM(p.c)}`, '', '---------------------------------------------------------------------------', '');
  }
  // (d) capacity charge: SCC + LCC; per unit × units when every unit has the same load
  const scc = p.cap.find(l => l.comp === 'scc'), lcc = p.cap.find(l => l.comp === 'lcc'), L = res.load || {};
  if (p.cap.length) {
    P(`(d) CAPACITY CHARGE : ${[scc && 'SUBSTATION CAPACITY CHARGE', lcc && 'LINE CAPACITY CHARGE'].filter(Boolean).join(' + ')}`);
    if (L.perApplicant && L.items && L.gross == null) P(`= LOAD PER APPLICANT: ${L.items.map(kv).join(' + ')} kVA = ${kv(L.total)} kVA`);
    const each = !L.perApplicant && L.gross == null && L.perUnit != null && L.perUnit >= 1 && L.units > 1 && Math.abs(L.perUnit * L.units - p.cap[0].qty) < 0.005;
    if (each) { const one = r2([scc, lcc].filter(Boolean).reduce((a, l) => a + l.rate * L.perUnit, 0));
      P(`= ${[scc, lcc].filter(Boolean).map(l => `(${kv(L.perUnit)} kVA X ${RM(l.rate)})`).join(' + ')} = ${RM(one)} x ${kv(L.units)} ea = ${RM(p.sum(p.cap))}`); }
    else P(`= ${[scc, lcc].filter(Boolean).map(l => `(${RM(l.rate)} x ${kv(l.qty)} kVA)`).join(' + ')}`, `= ${RM(p.sum(p.cap))}`);
    for (const a of p.adjCap) P(`LESS ${a.label} = ${RM(a.amount)}`, `CAPACITY CHARGE PAYABLE = ${RM(p.d)}`);
  } else P(capWaived(res) || '(d) CAPACITY CHARGE : N/A');
  P('');
  // (e) meter fee: N/A, one line, or a list with its total
  if (!p.met.length) P('(e) METER FEE : N/A');
  else if (p.met.length === 1) { const l = p.met[0]; P(`(e) METER FEE : ${RM(l.rate)} (${meterShort(l)}) x ${kv(l.qty)} ea = ${RM(l.amount)}`); }
  else { const rn = ['i)', 'ii)', 'iii)', 'iv)', 'v)', 'vi)'];
    P('(e) NON-TAXABLE ITEM (METER FEE) :', ...p.met.map((l, i) => `${rn[i] || '-'} ${RM(l.rate)} ${p.desc(l)} (${l.unit}) x ${kv(l.qty)} ea = ${RM(l.amount)}`), '',
      `Total Non-Taxable Item (Meter Fee) = ${p.met.map(l => RM(l.amount)).join(' + ')} = ${RM(p.e)}`); }
  P('');
  const total = r2(p.c + p.d + p.e), cdp = b == null ? 0 : r2(b - p.c - p.d), cdpSeek = Math.max(0, cdp);
  P(`(f) TOTAL CUSTOMER CONNECTION CHARGE : (c) + (d) + (e) = ${RM(total)}`, `(g) CAPACITY DEVELOPMENT BV (CDP) : (b) - (c) - (d) = ${RM(cdp)}`, `To seek ${RM(cdpSeek)} from Capacity Development BV ${f.cdpBV || ''}.`, '', '(h) BUDGET ALLOCATION SUMMARY:');
  const taxable = r2(total - p.e), sstAmt = r2(taxable * sst / 100), withTax = r2(taxable + sstAmt), grand = r2(withTax + p.e);
  const domestic = /domestic/i.test(f.appType || '');
  P(`i) TOTAL CCG W/O SST = ${RM(total)}`, `ii) TOTAL NON-TAXABLE ITEM-TAX CODE S0 = ${p.e ? RM(p.e) + ' (METER FEE)' : 'N/A'}`,
    `iii) TOTAL TAXABLE ITEM-TAX CODE ${isGov(f) || !domestic ? taxCode(f) : 'S0'} : (i - ii) + ${kv(sst)}% = ${RM(taxable)} + ${kv(sst)}% (${RM(sstAmt)}) = ${RM(withTax)}`,
    ...(!sst && (!domestic || isGov(f)) && f.sstExempt ? ['   *(Less : Tax exempted under Section 34 of Service Tax Act 2018)*'] : []),
    ...(!sst && (!domestic || isGov(f)) && !f.sstExempt ? (W.push('SST is 0% but this is not Residential: tick "SST relief letter attached" if the client has one, otherwise SST is 6%.'), []) : []),
    `iv) TOTAL CCG INCLUSIVE OF SERVICE TAX ${kv(sst)}% (ii + iii) = ${RM(grand)}`, `v) CDP BV ${f.cdpBV || ''} = ${cdpSeek ? RM(cdpSeek) : 'N/A'}`, '');
  P(`8) SUPPLY IS TAKEN FROM EXISTING : ${up(f.source)}`);
  if (f.scada) P('', `SCADA LOADING ${up(f.scada)}`); // the user's commercial NTK example: SCADA LOADING <station> : <date>, then the feeders
  if (f.noRyb) { if (feederName(f)) P(`Feeder : ${feederName(f)}`); }
  else if (f.feeder || f.r || f.y || f.b) P(`Feeder : ${f.feeder || ''}`, `R - ${f.r ?? ''} A`, `Y - ${f.y ?? ''} A`, `B - ${f.b ?? ''} A`);
  const remark = fundRemark(f, { sst, cdpSeek });
  P('', `9 ) SUBMITTED BY : ${up(f.submittedBy)}`, '', `10 ) DATE OF SUBMISSION : ${up(f.date)}`, '', `11 ) REMARKS : ${up(remark)}`);
  check(W, res, total, p);
  return { text: out.join('\r\n'), totals: { c: p.c, d: p.d, e: p.e, total, cdp, cdpSeek, h: grand, pct: 0, gov: 0, cust: grand, band: null }, warnings: W };
}

/** Upgrading of Supply: the user's UOS example (capacity = actual declared load − existing / minimum assigned load) */
function uosText(f, res) {
  const W = [], out = [], P = (...x) => out.push(...x), p = parts(f, res), { b, oh, sst } = common(f, res, P, W);
  P(up(f.shortTitle), '', `1) REF. NO : ${f.ref || ''}`, `2) PROJECT REF : ${f.projectRef || ''}`, `3) PROJECT TITLE : ${up(f.title)}`, '',
    `4) CONSULTANT/CONTRACTOR : ${up(f.consultant)}`, ...clientLines(f, '5) DEVELOPER/CLIENT'), `6) CONTACT NO : ${f.contact || ''}`, '',
    `7) TYPE OF APPLICATION: ${up(f.appType)}`, `8) ESTIMATED CONNECTED LOAD: ${f.load ?? ''} kVA`, `9) TARGET DATE OF SUPPLY: ${f.target || ''}`, `10) CATEGORY: ${f.cat || ''}`,
    `11) TYPE OF USE: ${up(f.use)}`, '12) SCHEME OF SUPPLY (With drawing attached)', '', ...String(f.scheme || '').split(/\r?\n/), '',
    '13) CONNECTION CHARGE CALCULATIONS:', `(a) TOTAL COST OF PROJECT (WITH OH): ${RM(oh)}`, `(b) TOTAL COST OF PROJECT (WITHOUT OH): ${RM(b ?? 0)}`, '(c) CONNECTION COST:', '', 'LT Cost:', '',
    ...p.conn.map(l => l.qty === 1 && l.unit === 'each' ? `- ${p.desc(l)} = ${RM(l.amount)}` : `- ${p.desc(l)} : ${RM(l.rate)} x ${kv(l.qty)} ${qtyWord(l.unit)} = ${RM(l.amount)}`),
    ...p.adjConn.map(a => `- LESS ${a.label.replace(/^Less /i, '')} = ${RM(a.amount)}`), ...(p.xs.length ? ['', ...extraLines(p.xs)] : []));
  const amounts = [...p.conn.map(l => l.amount), ...p.adjConn.map(a => a.amount), ...p.xs.map(x => x.amount)];
  P('', `Total = ${amounts.length > 1 ? amounts.map(RM).join(' + ').replace(/\+ - /g, '- ') + ' = ' : ''}${RM(p.c)}`, '');
  const scc = p.cap.find(l => l.comp === 'scc'), lcc = p.cap.find(l => l.comp === 'lcc');
  if (p.cap.length) {
    const L = res.load || {}, ex = num(f.existing), q = p.cap[0].qty;
    P(`(d) CAPACITY CHARGE: ${[scc && 'SUBSTATION CAPACITY CHARGE', lcc && 'LINE CAPACITY CHARGE'].filter(Boolean).join(' + ')}`);
    if (L.perApplicant && L.items && L.items.length && L.gross == null) P(`= LOAD PER APPLICANT: ${L.items.map(kv).join(' + ')} kVA = ${kv(q)} kVA`);
    if (L.gross != null && L.minus != null) P(`= ACTUAL DECLARE LOAD - ${up(f.existingLabel || 'MINIMUM ASSIGNED LOAD')}`, `= ${kv(L.gross)} kVA - ${kv(L.minus)} kVA = ${kv(q)} kVA`);
    else if (ex != null && L.perUnit != null) P(`= ACTUAL DECLARE LOAD - ${up(f.existingLabel || 'MINIMUM ASSIGNED LOAD')}`, `= ${kv(L.perUnit * (L.units || 1))} kVA - ${kv(ex)} kVA = ${kv(q)} kVA`);
    P(`=[${[scc, lcc].filter(Boolean).map(l => `(${kvRM(l.rate)} x ${kv(l.qty)} kVA)`).join(' + ')}]`, `= ${RM(p.sum(p.cap))}`);
    for (const a of p.adjCap) P(`LESS ${a.label} = ${RM(a.amount)}`, `CAPACITY CHARGE PAYABLE = ${RM(p.d)}`);
  } else P(capWaived(res, '(d) CAPACITY CHARGE:') || '(d) CAPACITY CHARGE: NOT APPLICABLE = RM 0.00');
  P('', p.met.length ? `(e) METER FEE: ${p.met.map(l => l.qty === 1 ? RM(l.rate) : `${RM(l.rate)} x ${kv(l.qty)} = ${RM(l.amount)}`).join(' + ')}` : '(e) METER FEE: RM 0.00', '');
  const total = r2(p.c + p.d + p.e), cdp = b == null ? 0 : r2(b - p.c - p.d), cdpSeek = Math.max(0, cdp);
  P(`(f) TOTAL CUSTOMER CONNECTION CHARGE: (c) + (d) + (e) = ${RM(total)}`, `(g) CAPACITY DEVELOPMENT BV (CDP): (b) - (c) - (d) = ${RM(cdp)}`, `     To seek ${RM(cdpSeek)} from Capacity Development BV.`, '', '(h) BUDGET ALLOCATION SUMMARY:');
  const bt = budget(P, total, p.e, sst, f.cdpBV, cdpSeek, { na: false, exempt: !!f.sstExempt, code: taxCode(f) });
  P('', `14) SUPPLY TAKEN FROM EXISTING: ${up(f.source)}`);
  if (f.scada) P('', `SCADA LOADING ${up(f.scada)}`); // the user's commercial NTK example: SCADA LOADING <station> : <date>, then the feeders
  if (f.noRyb) { if (feederName(f)) P(`FEEDER : ${feederName(f)}`); }
  else if (f.feeder || f.r || f.y || f.b) P(`FEEDER : ${f.feeder || ''}`, `R - ${f.r ?? ''} A   Y - ${f.y ?? ''} A   B - ${f.b ?? ''} A`);
  P('', `15) SUBMITTED BY : ${up(f.submittedBy)}`, '', `16) REMARKS : ${up(remarkOf(f, sst, cdpSeek))}`, '', `17) DATE OF SUBMISSION : ${up(f.date)}`);
  if (p.cap.length && num(f.existing) == null && !(res.load && res.load.minus != null)) W.push('Upgrading of Supply: enter the existing / minimum assigned load in the calculator to show "actual declared load − existing load".');
  check(W, res, total, p);
  return { text: out.join('\r\n'), totals: { c: p.c, d: p.d, e: p.e, total, cdp, cdpSeek, h: bt.grand, pct: 0, gov: 0, cust: bt.grand, band: null }, warnings: W };
}

/** Turnkey Stage 2: the user's TK2 example (meters, turnkey administration fee, capacity charge, performance bonds, connection cost, budget) */
function tk2Text(f, res) {
  const W = [], out = [], P = (...x) => out.push(...x), p = parts(f, res), { b, sst } = common(f, res, P, W);
  P(up(f.shortTitle), '', `REF. NO.: ${f.ref || ''}`, `PROJECT REF: ${f.projectRef || ''}`, `PROJECT TITLE: ${up(f.title)}`, '',
    `CONSULTANT / CONTRACTOR : ${up(f.consultant)}`, ...clientLines(f),
    `1 ) TYPE OF APPLICATION : ${up(f.appType)}`, `2 ) ESTIMATED CONNECTED LOAD : ${f.load ?? ''} kVA`, `3 ) TARGET DATE OF SUPPLY : ${f.target || ''}`, `4 ) CATEGORY : ${f.cat || ''}`,
    `5) TYPE OF USE: ${up(f.use)}`, '6) SCHEME OF SUPPLY (with drawing attached):', '', ...String(f.scheme || '').split(/\r?\n/), '');
  // meters charged under the connection charge
  if (p.met.length) {
    P('*THE FOLLOWING METERS SHALL BE SUPPLIED BY SYARIKAT SESCO BERHAD AND SHALL BE CHARGED UNDER THE CONNECTION CHARGE: -',
      ...p.met.map((l, i) => `${i + 1}. ${RM(l.rate)} ${p.desc(l)} (each) x ${kv(l.qty)} ea = ${RM(l.amount)}`), '',
      `Total : ${p.met.length > 1 ? p.met.map(l => RM(l.amount)).join(' + ') + ' = ' : ''}${RM(p.e)}`, '');
  }
  // turnkey administration fee
  const af = code => p.admin.find(l => l.code === code), roman = ['i.', 'ii.', 'iii.', 'iv.', 'v.'];
  const len = k => num(f[k]);
  P('7). TURNKEY ADMINISTRATION FEE:-');
  const civ = af('AF-01'), ele = af('AF-02'), hv = af('AF-03'), lv = af('AF-04'), shown = [];
  P(civ ? `${roman[0]}   SUBSTATION CIVIL WORKS - ${RM(civ.rate)} X ${kv(civ.qty)} Nos. = ${RM(civ.amount)}` : `${roman[0]}   SUBSTATION CIVIL WORKS - N/A`);
  P(ele ? `${roman[1]}  SUBSTATION ELECTRICAL WORKS - ${RM(ele.rate)} X ${kv(ele.qty)} Nos. = ${RM(ele.amount)}` : `${roman[1]}  SUBSTATION ELECTRICAL WORKS - N/A`);
  const lenLines = (label, l, m, per, unitTxt, rateTxt) => {
    if (m == null && !l) return [`${label} TOTAL LENGTHS = N/A`];
    const n = m != null ? ceilDiv(m, per) : l.qty, rate = l ? l.rate : null;
    const outL = [`${label} TOTAL LENGTHS = ${m != null ? kv(m) + 'm' : 'N/A'}`];
    if (m != null) outL.push(`     Total = ${kv(m)}m/${unitTxt} = (${kv(r2(m / per))}) Roundup to next whole number = ${n}`);
    if (rate != null) outL.push(`           = (${rateTxt}) = ${RM(rate)} x ${n} = ${RM(r2(rate * n))}`);
    return outL;
  };
  const hvM = len('hvLen'), ohM = len('ltOhLen'), ugM = len('ltUgLen');
  P(...lenLines(`${roman[2]} HIGH VOLTAGE U/G CABLES`, hv, hvM, 1000, '1km', `RM ${hv ? kv(hv.rate) : 500}/Per 1km circuit`).map((x, i) => i ? x : x.replace(/^iii\. /, 'iii. ')));
  P(...lenLines(`${roman[3]}  LOW VOLTAGE LT O/H LINES`, ohM != null ? lv : null, ohM, 500, '500m', `RM ${lv ? kv(lv.rate) : 200}/Per 500m circuit`));
  P(...lenLines(`${roman[4]}   LOW VOLTAGE LT U/G LINES`, ugM != null ? lv : null, ugM, 500, '500m', `RM ${lv ? kv(lv.rate) : 200}/Per 500m circuit`));
  if (hv && hvM != null && ceilDiv(hvM, 1000) !== hv.qty) W.push(`HV length ${hvM}m gives ${ceilDiv(hvM, 1000)} circuit(s), but the calculator has ${hv.qty}.`);
  const lvN = (ohM != null ? ceilDiv(ohM, 500) : 0) + (ugM != null ? ceilDiv(ugM, 500) : 0);
  if (lv && (ohM != null || ugM != null) && lvN !== lv.qty) W.push(`LT lengths give ${lvN} circuit(s), but the calculator has ${lv.qty}.`);
  if (lv && ohM == null && ugM == null) W.push('Enter the LT O/H or U/G length to show the low voltage administration fee working.');
  P('', `TOTAL : ${p.admin.length ? p.admin.map(l => RM(l.amount)).join(' + ') + ' = ' : ''}${RM(p.adm)}`, '(to be translated into salary, transportation & miscellaneous charges)', '');
  // capacity charge
  P('CAPACITY CHARGE :');
  const lcc = p.cap.find(l => l.comp === 'lcc'), scc = p.cap.find(l => l.comp === 'scc');
  if (scc) P(`SUBSTATION CAPACITY CHARGE : ${kv(scc.qty)} kVA X ${RM(scc.rate)} = ${RM(scc.amount)}`);
  P(lcc ? `8) LINE CAPACITY CHARGE : ${kv(lcc.qty)} kVA X ${RM(lcc.rate)} = ${RM(lcc.amount)}` : '8) LINE CAPACITY CHARGE : N/A');
  for (const a of p.adjCap) P(`LESS ${a.label} = ${RM(a.amount)}`);
  // performance bonds
  const bond = num(f.bondRate) ?? 50, tr = num(f.trafoKva), ld = num(f.load);
  P('', '9 ) PERFORMANCE BOND FOR TRANSFORMER :-', tr != null ? `    RM${kv(bond)}/KVA X ${kv(tr)} kVA = ${RM(bond * tr)} , made valid for ${f.bondTrafoYears || 'two (2)'} years.` : '    N/A', '',
    '    PERFORMANCE BOND FOR OTHER INSTALLATION :-', ld != null ? `    RM${kv(bond)}/KVA X ${kv(ld)} kVA = ${RM(bond * ld)} , made valid for ${f.bondOtherYears || 'one (1)'} year.` : '    N/A', '');
  // testing fee
  P(p.test.length ? '10) TESTING FEE :' : '10) TESTING FEE : N/A', ...p.test.map(l => `    - ${RM(l.rate)} ${p.desc(l)} x ${kv(l.qty)} = ${RM(l.amount)}`), ...(p.test.length > 1 ? [`    TOTAL : ${RM(p.tst)}`] : []), '');
  // connection cost
  const matOv = num(f.material), mat = matOv ?? p.mat;
  if (matOv != null && Math.abs(matOv - p.mat) > 0.005) W.push(`Material price ${RM(matOv)} was typed in; the calculator's controlled items come to ${RM(p.mat)}.`);
  const cdp = b == null ? 0 : r2(b - mat - p.tst - p.d - p.adm), cdpSeek = Math.max(0, cdp);
  P('11 ) CONNECTION COST :', `    b) TOTAL COST OF PROJECT (WITHOUT OH) = ${RM(b ?? 0)}`, `    c) MATERIAL PRICE = ${RM(mat)}`, `    d) TESTING FEE = ${p.test.length ? RM(p.tst) : 'N/A'}`,
    `    e) CAPACITY CHARGE = ${RM(p.d)}`, `    f) ADMINISTRATION FEE = ${RM(p.adm)}`, `    g) METER FEE = ${RM(p.e)}`, `    h) CDP(${f.cdpBV || ''}): (b) - (c) - (d) - (e) - (f) = ${RM(cdp)}`, '',
    `*To seek ${RM(cdpSeek)} from Capacity Development BV.`, '');
  // budget: meter fee + material are not taxable; testing + capacity + administration are
  const total = r2(mat + p.tst + p.d + p.adm + p.e + p.c), s0 = r2(p.e + mat), taxable = r2(p.tst + p.d + p.adm + p.c), sstAmt = r2(taxable * sst / 100), grand = r2(s0 + taxable + sstAmt);
  P('12) BUDGET ALLOCATION SUMMARY:', `a) TOTAL CCG W/O SST = ${RM(total)}`, `b) TOTAL NON-TAXABLE ITEM-TAX CODE S0 = METER FEE + MATERIAL PRICE = ${RM(p.e)} + ${RM(mat)} = ${RM(s0)}`,
    `c) TOTAL TAXABLE ITEM-TAX CODE ${sst ? 'S1' : 'S0'}: ((d) + (e) + (f)) + ${kv(sst)}% = ${RM(taxable)} + ${kv(sst)}% (${RM(sstAmt)} ) = ${RM(r2(taxable + sstAmt))}`,
    `d) TOTAL CCG INCLUSIVE OF SERVICE TAX ${kv(sst)}% (b + c) = ${RM(grand)}`, `e) ${f.cdpBV || ''} BV CDP = ${RM(cdpSeek)}`, '',
    `13) SUBMITTED BY: ${up(f.submittedBy)}`, '', `14) DATE OF SUBMISSION: ${up(f.date)}`, '', `15) REMARKS : ${up(remarkOf(f, 0, cdpSeek))}`);
  if (p.conn.length) W.push('This Turnkey project also has normal connection cost items; they are included in the totals but not listed in the TK2 layout.');
  if (matOv == null) check(W, res, total, p);
  return { text: out.join('\r\n'), totals: { c: r2(mat + p.c), d: p.d, e: p.e, total, cdp, cdpSeek, h: grand, pct: 0, gov: 0, cust: grand, band: null, adm: p.adm, tst: p.tst, mat }, warnings: W };
}

/** f.layout picks the layout (see LAYOUTS); without it, the subsidy layout (the original one) */
// every value you key in comes out in capitals (the settings that pick the layout stay as they are)
const CAPS = ['ref', 'projectRef', 'ic', 'contact', 'target', 'cat', 'scheme', 'cdpBV', 'subsidyBV', 'feeder', 'scada', 'existingLabel', 'bondTrafoYears', 'bondOtherYears', 'client', 'title', 'shortTitle', 'consultant', 'appType', 'use', 'source', 'submittedBy', 'date', 'remarks'];
export function longText(f, res) {
  f = { ...f }; for (const k of CAPS) if (typeof f[k] === 'string') f[k] = f[k].toUpperCase();
  switch (f.layout) {
    case 'standard': return standardText(f, res, false);
    case 'ntk': return ntkText(f, res);
    case 'tos': return standardText(f, res, true);
    case 'uos': return uosText(f, res);
    case 'tk2': return tk2Text(f, res);
    default: return subsidyText(f, res);
  }
}

/** Source of Fund (SOF) from the charges: who pays, by project type, with Self added when there is CDP to seek.
 *  A normal / NTK / UOS / TOS: Self + Customer · B subsidy 100%: State Grant + Self · C subsidy 70%: Self + State Grant + Customer
 *  D Turnkey: Customer + Self · E BDA and F JKR Sarawak: State Grant + Self · G JKR Federal: Federal Grant + Self */
export function sourceOfFund(f, t) {
  const cdp = (+(t && t.cdpSeek) || 0) > 0.004, pct = f.layout === 'subsidy' ? +(t && t.pct) || 0 : 0, nt = f.layout === 'ntk' ? f.ntkType : '';
  let group, base, withCdp;
  if (pct === 100) { group = 'Subsidy 100%'; base = ['State Grant']; withCdp = ['State Grant', 'Self']; }
  else if (pct === 70) { group = 'Subsidy 70%'; base = ['State Grant', 'Customer']; withCdp = ['Self', 'State Grant', 'Customer']; }
  else if (f.layout === 'tk2') { group = 'Turnkey'; base = ['Customer']; withCdp = ['Customer', 'Self']; }
  else if (nt === 'bda') { group = 'BDA'; base = ['State Grant']; withCdp = ['State Grant', 'Self']; }
  else if (nt === 'jkrs') { group = 'JKR Sarawak'; base = ['State Grant']; withCdp = ['State Grant', 'Self']; }
  else if (nt === 'jkrf') { group = 'JKR Federal'; base = ['Federal Grant']; withCdp = ['Federal Grant', 'Self']; }
  else { group = f.layout === 'ntk' ? 'NTK' : f.layout === 'uos' ? 'UOS' : f.layout === 'tos' ? 'TOS' : 'Normal project'; base = ['Customer']; withCdp = ['Self', 'Customer']; }
  return { group, cdp, text: (cdp ? withCdp : base).join(' + ') };
}

/** Route to Regional Costing: a project the customer pays for goes as a Normal CC Bill; one without customer payment
 *  (subsidy 100%, BDA / JKR service orders) goes as SDEC / Service Order / etc. A label only: no bill tracking. */
export function routeToCosting(f, t) {
  const so = f.layout === 'ntk' && /^(bda|jkrs|jkrf)$/.test(f.ntkType || '');
  const pays = !so && /\bCustomer\b/.test(sourceOfFund(f, t).text);
  return pays ? 'Customer Payment (Normal CC Bill)' : 'Customer Payment (SDEC/Service Order/etc.)';
}

// ---------- auto Short title (SAP: 40 characters, spaces included) ----------
/** work code from the Connection Charge items, joined in this order: HT (HT poles / lines, substation, RMU, transformer),
 *  LT (LT poles / lines and LV equipment such as pillars), SL (service line, riser), SC (service cable) — e.g. LTSL, LTSC, HTLT;
 *  only public / street lighting: ST LIGHT */
export function workCode(lines = []) {
  const has = fn => lines.some(fn), d = l => String(l.desc || l.spec || '');
  const sl = l => l.comp === 'lt' && /service line|belian riser/i.test(d(l)), sc = l => l.comp === 'lt' && /service cable/i.test(d(l));
  const st = l => l.comp === 'ltstreet' || (l.comp === 'lt' && /street ?light/i.test(d(l))); // public / street lighting
  const ht = has(l => ['ht', 'htexcess', 'substation'].includes(l.comp)), lt = has(l => l.comp === 'lt' && !sl(l) && !sc(l) && !st(l)), light = has(st);
  if (light && !ht && !lt && !has(sl) && !has(sc)) return 'ST LIGHT'; // only public lighting
  return (ht ? 'HT' : '') + (lt || light ? 'LT' : '') + (has(sl) ? 'SL' : '') + (has(sc) ? 'SC' : '');
}
const HONOR = /^(EN|ENCIK|PUAN|PN|CIK|TUAN|MR|MRS|MS|MDM|DR|HJ|HAJI|HJH|HAJAH|DATO|DATUK|DATIN|TAN SRI|IR|SR)\.?$/i;
/** first word of the (first) customer's name: 'ZULKIPLI BIN RAMBLI' → 'ZULKIPLI' */
export function firstName(name = '') {
  const first = String(name).split(/(?:^|\s)\d{1,2}\s*[).]\s+/).map(s => s.trim()).filter(Boolean)[0] || '';
  const words = first.replace(/\([^)]*\)/g, ' ').toUpperCase().split(/\s+/).filter(Boolean);
  return words.find(w => !HONOR.test(w)) || words[0] || '';
}
const ABBR = { BLOCK: 'BLK', SUBLOT: 'SL', RUMAH: 'RH', KAMPUNG: 'KG', KAMPONG: 'KG', JALAN: 'JLN', TAMAN: 'TMN', LORONG: 'LRG', BATU: 'BT', SUNGAI: 'SG', LONGHOUSE: 'LH', 'RUMAH PANJAI': 'RH' };
/** address → { core, extra } parts: LOT / BLOCK first, then the place (abbreviated); no postcode, district, state */
export function shortAddress(addr = '') {
  let town = '';
  const segs = String(addr).toUpperCase().replace(/\s+/g, ' ').split(/[,;\n]/).map(s => s.trim().replace(/\.$/, '').replace(/\s*\b[A-Z-]+\s+(?:LAND\s+|TOWN\s+)?DISTRICT\b/g, '').replace(/^DAERAH\s+\S+/, '').trim()).filter(Boolean)
    .filter(s => { const m = s.match(/^\d{5}\s+(.+)$/); if (m) { town = town || m[1]; return false; } if (STATION_SHORT[s.replace(/[-/]+/g, ' ')]) { town = town || s; return false; } return true; }) // the town / station: only at the very end, if there is room
    .filter(s => !/^\d{5}\b/.test(s) && !/\bDISTRICT\b|\bDAERAH\b|^(SARAWAK|MALAYSIA|SABAH)$/.test(s))
    .map(s => s.replace(/\bSUB[- ]LOT\b/g, 'SUBLOT').replace(/\s+(OF|DI)\s+/g, ' ').split(' ').map(w => ABBR[w] || w).join(' '));
  const lotblk = segs.filter(s => /\b(LOT|BLK)\b/.test(s)), rest = segs.filter(s => !/\b(LOT|BLK)\b/.test(s));
  const core = lotblk.length ? lotblk : rest.slice(0, 1), extra = lotblk.length ? rest : rest.slice(1);
  return { core, extra, town };
}
/** the name for the Short title: a Chinese name as surname + initials (TAN ML); otherwise the first word, or the first two when the first is short (SF LOGISTICS, then SF LOGISTIC), else the first word alone */
/** common Chinese surnames (Sarawak spellings) */
const CN_SURNAME = new Set('TAN LIM LEE LI NG ONG WONG WANG CHONG CHUNG CHANG CHAN CHEN CHIN CHIEW CHIA CHAI CHEW CHOO CHUA CHIONG FOO FU GOH HO HII HIEW HOU HU HUANG KHO KOH KONG KUEH KUOK KIU KUNG LAI LAU LAW LEONG LIEW LIU LING LO LOH LOI LU LUK LAM LAH MAH NGU NGO NGIENG PANG PUI POH QUEK SIA SIAW SIM SIEW SII SIOW SOO SU SIE SEE SEOW TAY TEH TEO TIONG TING TIE TIEW TOH TONG TSEN TAI THAM WEE WU YAP YEO YII YONG YU DING JONG KHOO PHANG SAW YEOH ZHANG'.split(' '));
const COMPANY = /\b(SDN|BHD|BERHAD|ENTERPRISE|TRADING|COMPANY|CO|PLC|RESOURCES|CONSTRUCTION|HOLDINGS|LOGISTICS|DEVELOPMENT|INDUSTRIES|SERVICES)\b|&/;
const GOV = { 'BINTULU DEVELOPMENT AUTHORITY': 'BDA', 'LEMBAGA KEMAJUAN BINTULU': 'BDA', 'JABATAN KERJA RAYA': 'JKR', 'PUBLIC WORKS DEPARTMENT': 'JKR', 'SARAWAK ENERGY BERHAD': 'SEB', 'SYARIKAT SESCO BERHAD': 'SESCO' };
/** a government body or agency as its initials; known ones from the list, others when the name has AUTHORITY / JABATAN / MAJLIS … */
export function govShort(name = '') {
  const n = String(name).toUpperCase().replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
  for (const [k, v] of Object.entries(GOV)) if (n.includes(k)) return v;
  if (!/\b(AUTHORITY|JABATAN|MAJLIS|KEMENTERIAN|LEMBAGA|DEPARTMENT|COUNCIL|PERBADANAN|MINISTRY|AGENCY)\b/.test(n)) return '';
  return n.split(' ').filter(x => !/^(OF|DAN|AND|&|THE|-)$/.test(x)).map(x => x[0]).join('');
}
export function nameOptions(name = '') {
  const first = String(name).split(/(?:^|\s)\d{1,2}\s*[).]\s+/).map(s => s.trim()).filter(Boolean)[0] || '';
  const w = first.replace(/\([^)]*\)/g, ' ').toUpperCase().split(/\s+/).filter(Boolean).filter((x, i, a) => !(HONOR.test(x) && i < a.length - 1));
  if (!w.length) return [''];
  // government bodies: the short form (BINTULU DEVELOPMENT AUTHORITY → BDA, JABATAN KERJA RAYA → JKR)
  const gov = govShort(w.join(' ')); if (gov) return [gov];
  // a Chinese name: surname + initials, TAN MEI LING → TAN ML
  if (CN_SURNAME.has(w[0]) && w.length >= 2 && w.length <= 4 && !COMPANY.test(first.toUpperCase()) && !w.slice(1).some(x => /^(BIN|BINTI|AK|ANAK|A\/L|A\/P|@)$/.test(x)))
    return [w[0] + ' ' + w.slice(1).map(x => x[0]).join(''), w[0]];
  const second = w[1] && !/^(&|AND|BIN|BINTI|BT|AK|ANAK|A\/L|A\/P|@|SDN|BHD|ENTERPRISE)$/.test(w[1]) ? w[1] : '';
  if (w[0].length > 3 || !second) return [w[0]];
  return [w[0] + ' ' + second, ...(/S$/.test(second) && second.length > 4 ? [w[0] + ' ' + second.slice(0, -1)] : []), w[0]];
}
/** BTU-D-SF SL TO ZULKIPLI LOT 1800 RH PPRT — at most `max` characters; AT, then TO, then the extra address parts go first when it is too long */
export function autoShortTitle(o) { return tidyEnd(autoShortTitle0(o)); }
/** no OF / A / AT / TO / AND … left hanging at the end (after a cut) */
const tidyEnd = t => { let w = String(t).trim().split(' '); while (w.length > 1 && /^(OF|A|AN|AT|TO|AND|&|THE|DI|DAN|KE|-|,)$/i.test(w[w.length - 1].replace(/,$/, '') || ',')) w.pop(); return w.join(' ').replace(/[,\s-]+$/, ''); };
function autoShortTitle0({ prefix = '', code = '', name = '', address = '', units = 0, station = '', max = 40, plain = false }) { // plain (public lighting): no station at the end
  if (units > 1) return longhouseShort({ prefix, code, units, address, station, max });
  const head = prefix + (code ? (/-S[7F]$/.test(prefix) ? ' ' : '') + code : ''), { core, extra, town } = shortAddress(address), names = nameOptions(name);
  const join = (nm, to, at, parts) => { const tail = [to && nm && code ? 'TO' : '', nm, at && parts.length ? 'AT' : '', ...parts].filter(Boolean).join(' ');
    return !tail ? head : !head ? tail : head + (/-$/.test(head) ? '' : ' ') + tail; };
  // keep, in this order: LOT / BLK, the name (two words when the first is short), the first place name, TO, AT, the other address parts;
  // no station at the end (TO and AT come first)
  const tries = [], kmin = extra.length ? 1 : 0;
  const TA = [[1, 1], [1, 0], [0, 0]]; // TO and AT first; plain (public lighting) only drops the station
  for (const nm of names) {
    for (const [to, at] of TA) for (let k = extra.length; k >= kmin; k--) tries.push([nm, to, at, k]);
    if (kmin) for (const [to, at] of TA) tries.push([nm, to, at, 0]);
  }
  for (const [nm, to, at, k] of tries) { const s = join(nm, to, at, [...core, ...extra.slice(0, k)]); if (s.length <= max) {
    return s; } } // no station on any Short title: TO / AT come first
  let words = join(names[names.length - 1], 0, 0, core).split(' '); while (words.length > 1 && words.join(' ').length > max) words.pop();
  return words.join(' ').slice(0, max);
}
/** BTU-C-LTSC TO <FULL NAME> AT <FULL ADDRESS> — no length limit; a longhouse (several customers): TO 8 CUSTOMER OF LONGHOUSE AT <FULL ADDRESS> */
export function autoProjectTitle({ prefix = '', code = '', name = '', address = '', units = 0 }) {
  const ps = applicantsOf(name), who = (units > 1 ? units + ' CUSTOMER OF LONGHOUSE' : ps.length ? ps[0].name + ' & ' + (ps.length - 1) + ' OTHER' + (ps.length > 2 ? 'S' : '') : String(name).replace(/\s*\([^)]*\)\s*$/, '')).replace(/\s+/g, ' ').trim().toUpperCase();
  const addr = String(address).replace(/\s+/g, ' ').replace(/\s+,/g, ',').trim().toUpperCase();
  const head = prefix + (code ? (/-S[7F]$/.test(prefix) ? ' ' : '') + code : '');
  const tail = [code && who ? 'TO' : '', who, addr ? 'AT' : '', addr].filter(Boolean).join(' ');
  return !tail ? head : !head ? tail : head + (/-$/.test(head) ? '' : ' ') + tail;
}
/** station short forms for the Short title */
export const STATION_SHORT = { BINTULU: 'BTU', SAMALAJU: 'SJU', TATAU: 'TTU', SEBAUH: 'SBH', NYALAU: 'NYALAU', 'BINTULU MIRI': 'BTU-MYY', 'BINTULU TATAU': 'BTU-TTU' };
export const stationShort = st => { const k = String(st || '').toUpperCase().replace(/[-/_,]+/g, ' ').replace(/\s+/g, ' ').trim(); return STATION_SHORT[k] || k; };
/** a longhouse (several customers, one address): BTU-D-SL TO 8 CUST AT LONGHOUSE RH ENTI BTU, cut to 40.
 *  Always kept: the number + CUST, the RH name, the station; then LONGHOUSE (else LH); TO and AT are optional */
function longhouseShort({ prefix, code, units, address, station, max }) {
  const head = prefix + (code ? (/-S[7F]$/.test(prefix) ? ' ' : '') + code : '');
  const raw = String(address).toUpperCase().replace(/\s+/g, ' ').split(/[,;\n]/).map(x => x.trim()).filter(Boolean);
  const pc = raw.map(x => x.match(/^\d{5}\s+(.+)$/)).find(Boolean), st = stationShort(station || (pc ? pc[1] : ''));
  const { core, extra } = shortAddress(address), house = core.concat(extra).find(x => /^RH\b/.test(x)) || core[0] || '';
  const join = (lh, to, at, t) => { const tail = [to && code ? 'TO' : '', units + ' CUST', at ? 'AT' : '', lh, house, t && st && !house.split(' ').includes(st) ? st : ''].filter(Boolean).join(' ');
    return !head ? tail : head + (/-$/.test(head) ? '' : ' ') + tail; };
  for (const [to, at] of [[1, 1], [1, 0], [0, 1], [0, 0]]) for (const lh of ['LONGHOUSE', 'LH']) { const x = join(lh, to, at, 0); if (x.length <= max) return x; } // no station; TO / AT first
  let words = join('LH', 0, 0, 0).split(' '); while (words.length > 1 && words.join(' ').length > max) words.pop();
  return words.join(' ').slice(0, max);
}
