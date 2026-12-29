// Shared by the page and the Cloudflare Worker: openFDA queries and signal scores.
export const API = 'https://api.fda.gov/drug/event.json';
const EXACT = 'patient.reaction.reactionmeddrapt.exact', TEXT = 'patient.reaction.reactionmeddrapt';
// openFDA leaves its standard name fields empty for some drugs (semaglutide is one), so search all four.
const NAMES = ['patient.drug.openfda.generic_name', 'patient.drug.openfda.brand_name', 'patient.drug.activesubstance.activesubstancename', 'patient.drug.medicinalproduct'];
const TOP = 300, BATCH = 25, MAX = 999; // openFDA refuses 1,000 rows or more without a key.
// // The caps below keep one analysis under Cloudflare's 50 outside requests.
const quote = s => encodeURIComponent('"' + s + '"');

export const cleanDrug = s => String(s ?? '').toLowerCase().replace(/[^a-z0-9 \-]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
export const cleanTerm = s => { const t = String(s ?? '').toUpperCase().trim(); return /^[A-Z0-9][A-Z0-9 ,.^'()\/+%&\-]{1,119}$/.test(t) ? t : '' };
export const drugQuery = d => '(' + NAMES.map(f => f + ':' + quote(d)).join('+') + ')';
// openFDA rejects ^ (its stand-in for an apostrophe) in searches, so those terms go through the text field.
const special = t => /[^A-Z0-9 \-]/.test(t);
export const termQuery = t => special(t) ? TEXT + ':' + quote(t.replace(/[^A-Z0-9\-]+/g, ' ').trim()) : EXACT + ':' + quote(t);
const url = (search, count, limit) => API + '?' + (search ? 'search=' + search + '&' : '') + 'count=' + count + (limit ? '&limit=' + limit : '');

// get(url) must return parsed JSON, or null when openFDA has no matches.
const sum = j => (j?.results || []).reduce((s, r) => s + r.count, 0);
const years = j => { const y = {}; for (const r of j?.results || []) { const k = r.time.slice(0, 4); y[k] = (y[k] || 0) + r.count } return y };

export async function analyse(raw, get) {
  const drug = cleanDrug(raw), q = drugQuery(drug);
  if (drug.length < 3) throw Object.assign(new Error('short'), { code: 'short' });
  const mine = await get(url(q, 'serious'));
  if (!mine) return { drug, n: 0, rows: [] };
  const [all, reactions, background, days] = await Promise.all([
    get(url('', 'serious')), get(url(q, EXACT, TOP)), get(url('', EXACT, MAX)), get(url(q, 'receivedate'))]);
  const known = new Map((background?.results || []).map(r => [r.term, r.count]));
  const rows = (reactions?.results || []).filter(r => r.count >= 3).slice(0, TOP);
  const missing = rows.map(r => r.term).filter(t => !known.has(t));
  const plain = missing.filter(t => !special(t)), odd = missing.filter(special), jobs = [];
  for (let i = 0; i < plain.length; i += BATCH) {
    const part = plain.slice(i, i + BATCH);
    jobs.push(['(' + part.map(termQuery).join('+') + ')', part, MAX]);
  }
  for (const t of odd.slice(0, 12)) jobs.push([termQuery(t), [t], 100]);
  for (let i = 0; i < jobs.length; i += 6) await Promise.all(jobs.slice(i, i + 6).map(async ([s, part, lim]) => {
    const j = await get(url(s, EXACT, lim));
    for (const r of j?.results || []) if (part.includes(r.term)) known.set(r.term, r.count);
  }));
  // A rare reaction can fall outside a batch's rows. Ask for those one at a time.
  const left = plain.filter(t => !known.has(t));
  for (let i = 0; i < Math.min(left.length, 18); i += 6) await Promise.all(left.slice(i, i + 6).map(async t => {
    const n = sum(await get(url(termQuery(t), 'serious'))); if (n) known.set(t, n);
  }));
  return {
    drug, n: sum(mine), serious: mine.results.find(r => +r.term === 1)?.count || 0, N: sum(all), asOf: mine.meta?.last_updated || '',
    years: years(days), skipped: rows.filter(r => !known.has(r.term)).length, rows: rows.filter(r => known.has(r.term)).map(r => [r.term, r.count, known.get(r.term)])
  };
}

export const trend = async (drug, term, get) => years(await get(url(drugQuery(cleanDrug(drug)) + '+AND+' + termQuery(term), 'receivedate')));

// a: this drug with this reaction. n: this drug. m: this reaction. N: every report.
export function score(a, n, m, N) {
  let b = n - a, c = m - a, d = N - n - c;
  const cells = { a, b, c, d };
  if (Math.min(a, b, c, d) < 0) return null;
  const chi = N * Math.max(0, Math.abs(a * d - b * c) - N / 2) ** 2 / (n * (N - n) * m * (N - m));
  let A = a; if (!a || !b || !c || !d) { A += .5; b += .5; c += .5; d += .5 }
  const prr = (A / (A + b)) / (c / (c + d)), ror = (A * d) / (b * c), se = Math.sqrt(1 / A + 1 / b + 1 / c + 1 / d);
  const lo = Math.exp(Math.log(ror) - 1.96 * se), hi = Math.exp(Math.log(ror) + 1.96 * se);
  return { ...cells, prr, ror, lo, hi, chi, signal: a >= 3 && prr >= 2 && chi >= 4 && lo > 1 };
}

// Terms about how a product was used or made, not about what happened to the patient.
export const isUse = t => /^(OFF LABEL USE|DRUG INEFFECTIVE|NO ADVERSE EVENT|ADVERSE EVENT|ILLNESS|TREATMENT FAILURE|THERAPY )|PRODUCT|DEVICE|WRONG |INCORRECT |INAPPROPRIATE SCHEDULE|DOSE OMISSION|MEDICATION ERROR|UNDERDOSE|EXTRA DOSE|UNAPPROVED|PRESCRIBED|DISPENSING/.test(t);
