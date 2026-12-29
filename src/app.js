const SERVER = 'https://safety-signal-explorer.nagendra-analytics.workers.dev'; // The Cloudflare Worker's address. Set to '' and the page asks openFDA itself.
const SAMPLE = JSON.parse(document.getElementById('sample').textContent);
const $ = s => document.querySelector(s), esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const fmt = n => n.toLocaleString('en-US'), dec = x => x >= 1000 ? fmt(Math.round(x)) : x >= 100 ? x.toFixed(0) : x >= 10 ? x.toFixed(1) : x.toFixed(2);
const KEEP = /^(COVID-19|QT|ECG|HIV|DNA|AIDS)\b/;
const nice = t => { t = t.replace(/\^/g, "’"); if (KEEP.test(t)) return t; t = t.replace(/’S\b/g, '’s'); return t[0] + t.slice(1).toLowerCase().replace(/covid-19/, 'COVID-19') };
const cap = d => d[0].toUpperCase() + d.slice(1);
const pct = x => (x >= .1 ? x.toFixed(2) : x.toPrecision(2)) + '%';
const day = s => s ? new Date(s + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) : 'an unknown date';

/* ---------- data ---------- */
const direct = async u => {
  let r; try { r = await fetch(u) } catch { throw { code: 'offline' } }
  if (r.status === 404) return null;
  if (!r.ok) throw { code: r.status === 429 ? 'limit' : 'source' };
  return r.json();
};
async function server(path) {
  if (!SERVER) return undefined;
  try { const r = await fetch(SERVER + path, { signal: AbortSignal.timeout(40000) }); return r.ok ? await r.json() : undefined } catch { return undefined }
}
const memo = new Map();
async function load(name) {
  const d = cleanDrug(name);
  if (d.length < 3) throw { code: 'short' };
  if (memo.has(d)) return memo.get(d);
  let v = await server('/analysis?drug=' + encodeURIComponent(d));
  if (!v) try { v = await analyse(d, direct) } catch (e) { if (SAMPLE[d]) return { ...SAMPLE[d], saved: true }; throw e }
  if (!v.n) throw { code: 'none', drug: d };
  memo.set(d, v); return v;
}

/* ---------- signal log: this browser only ---------- */
const STATES = ['New', 'Under review', 'Closed'];
let log = {}; try { log = JSON.parse(localStorage.getItem('signal-log')) || {} } catch { }
const store = () => { try { localStorage.setItem('signal-log', JSON.stringify(log)); return true } catch { return false } };

/* ---------- state ---------- */
let sets = [], view = 'signals', only = true, hideUse = true, find = '', sort = 'strength', shown = 25, open = '';
const scored = () => {
  const m = new Map();
  sets.forEach((s, i) => s.rows.forEach(([t, a, tot]) => { const x = score(a, s.n, tot, s.N); if (x) { if (!m.has(t)) m.set(t, []); m.get(t)[i] = x } }));
  return [...m].map(([t, x]) => ({ t, x }));
};
const best = (r, k) => Math.max(...r.x.filter(Boolean).map(x => x[k]));
function list() {
  let r = scored();
  if (hideUse) r = r.filter(q => !isUse(q.t));
  if (only) r = r.filter(q => q.x.some(x => x?.signal));
  if (find) r = r.filter(q => nice(q.t).toLowerCase().includes(find.toLowerCase()));
  const gap = q => q.x[0] && q.x[1] ? Math.abs(Math.log(q.x[0].ror / q.x[1].ror)) : -1;
  return r.sort((p, q) => sort === 'reports' ? best(q, 'a') - best(p, 'a') : sort === 'gap' ? gap(q) - gap(p) : sort === 'name' ? p.t.localeCompare(q.t) : best(q, 'lo') - best(p, 'lo'));
}

/* ---------- drawing ---------- */
let lo = .1, hi = 100;
const at = v => (100 * (Math.log10(Math.min(hi, Math.max(lo, v))) - Math.log10(lo)) / (Math.log10(hi) - Math.log10(lo))).toFixed(2);
function scale(rows) {
  const x = rows.flatMap(r => r.x.filter(Boolean));
  lo = 10 ** Math.floor(Math.log10(Math.max(.01, Math.min(.9, ...x.map(q => q.lo)))));
  hi = 10 ** Math.ceil(Math.log10(Math.min(1e4, Math.max(11, ...x.map(q => q.hi)))));
}
const ticks = () => { const t = []; for (let v = lo; v <= hi * 1.001; v *= 10) t.push(+v.toPrecision(1)); return t };
const plot = r => `<span class="plot" aria-hidden="true">${ticks().map(v => `<i class="g${v === 1 ? ' one' : ''}" style="left:${at(v)}%"></i>`).join('')}${r.x.map((x, i) => x ? `<span class="iv s${i}${sets.length > 1 ? ' two' : ''}" data-tip="${esc(cap(sets[i].drug) + ': ratio ' + dec(x.ror) + ', 95% range ' + dec(x.lo) + ' to ' + dec(x.hi) + ', ' + fmt(x.a) + ' reports')}"><b style="left:${at(x.lo)}%;width:${(at(x.hi) - at(x.lo)).toFixed(2)}%"></b><em class="${x.signal ? '' : 'off'}" style="left:${at(x.ror)}%"></em></span>` : '').join('')}</span>`;
const flag = x => x.signal ? '<span class="flag yes">Signal</span>' : '<span class="flag">Below threshold</span>';

function rowHTML(r) {
  const on = open === r.t, id = 'd' + r.t.replace(/\W/g, '');
  const nums = sets.map((s, i) => { const x = r.x[i]; return `<span class="num"><i class="key s${i}"></i>${x ? `<strong>${dec(x.ror)}</strong> <small>${fmt(x.a)} reports</small>` : '<small>Not in its top 300</small>'}</span>` }).join('');
  const saved = sets.some(s => log[s.drug + '|' + r.t]);
  return `<li class="${on ? 'on' : ''}"><button class="row" aria-expanded="${on}" aria-controls="${id}" data-term="${esc(r.t)}"><span class="name">${esc(nice(r.t))}${saved ? '<span class="mark">In log</span>' : ''}</span><span class="nums">${nums}</span>${plot(r)}</button>${on ? `<div class="detail" id="${id}">${detail(r)}</div>` : ''}</li>`;
}
function detail(r) {
  return sets.map((s, i) => {
    const x = r.x[i]; if (!x) return `<section><h3>${esc(cap(s.drug))}</h3><p>${esc(nice(r.t))} is not among this drug’s 300 most reported reactions${s.saved ? ' in the saved example' : ''}, so there is no score.</p></section>`;
    const e = log[s.drug + '|' + r.t], key = esc(s.drug + '|' + r.t);
    return `<section><h3>${esc(cap(s.drug))} ${flag(x)}</h3>
<p>${esc(nice(r.t))} appears in <strong>${pct(100 * x.a / s.n)}</strong> of ${esc(s.drug)} reports and <strong>${pct(100 * x.c / (x.c + x.d))}</strong> of all other reports.</p>
<div class="pair"><table><caption>Scores</caption><tbody>
<tr><th>Reporting odds ratio</th><td>${dec(x.ror)} <small>(${dec(x.lo)} to ${dec(x.hi)})</small></td></tr>
<tr><th>Proportional reporting ratio</th><td>${dec(x.prr)}</td></tr>
<tr><th>Chi-squared</th><td>${dec(x.chi)}</td></tr></tbody></table>
<table><caption>Report counts</caption><thead><tr><td></td><th>This reaction</th><th>Other reactions</th></tr></thead><tbody>
<tr><th>${esc(cap(s.drug))}</th><td>${fmt(x.a)}</td><td>${fmt(x.b)}</td></tr><tr><th>Other drugs</th><td>${fmt(x.c)}</td><td>${fmt(x.d)}</td></tr></tbody></table></div>
<div class="trend" data-i="${i}" data-term="${esc(r.t)}"><p class="quiet">Loading reports by year…</p></div>
<form class="note" data-key="${key}"><label>Status<select name="state"><option value="">Not in log</option>${STATES.map(v => `<option${e?.state === v ? ' selected' : ''}>${v}</option>`).join('')}</select></label><label class="grow">Note<textarea name="note" rows="2" maxlength="1000" placeholder="What you checked, and what comes next">${esc(e?.note || '')}</textarea></label><button>Save to log</button><span role="status"></span></form></section>`;
  }).join('');
}
function bars(y, asOf, i, label) {
  const last = +(asOf || '').slice(0, 4) || Math.max(...Object.keys(y)), ks = []; for (let k = Math.max(last - 11, Math.min(...Object.keys(y))); k <= last; k++) ks.push(k);
  const top = Math.max(...ks.map(k => y[k] || 0), 1);
  return `<figure class="bars"><figcaption>${label}</figcaption><div class="cols" role="img" aria-label="${esc(ks.map(k => k + ': ' + fmt(y[k] || 0)).join(', '))}">${ks.map(k => { const v = y[k] || 0, m = v === top, part = k === last && !/-12-3/.test(asOf); return `<div class="col" data-tip="${k}${part ? ' so far' : ''}: ${fmt(v)} reports"><span>${m || k === last ? fmt(v) : ''}</span><b class="s${i}${part ? ' part' : ''}" style="height:${Math.max(v ? 1 : 0, 72 * v / top).toFixed(1)}px"></b><small>${"’" + String(k).slice(2)}</small></div>` }).join('')}</div></figure>`;
}
const trends = new Map();
async function fillTrends() {
  for (const el of document.querySelectorAll('.trend')) {
    const s = sets[el.dataset.i], t = el.dataset.term, k = s.drug + '|' + t;
    try {
      if (s.saved) throw 0;
      if (!trends.has(k)) trends.set(k, await server('/trend?drug=' + encodeURIComponent(s.drug) + '&term=' + encodeURIComponent(t)) || await trend(s.drug, t, direct));
      const y = trends.get(k);
      if (el.isConnected) el.innerHTML = Object.keys(y).length ? bars(y, s.asOf, el.dataset.i, 'Reports of this reaction by year received') : '<p class="quiet">openFDA has no dates for these reports.</p>';
    } catch { if (el.isConnected) el.innerHTML = `<p class="quiet">${s.saved ? 'Yearly counts for a single reaction need live data. This is the saved example.' : 'Yearly counts could not be loaded. Close and reopen this reaction to try again.'}</p>` }
  }
}
function draw() {
  $('#signals').hidden = view !== 'signals'; $('#log').hidden = view !== 'log'; $('#method').hidden = view !== 'method';
  document.querySelectorAll('nav button').forEach(b => b.setAttribute('aria-current', b.dataset.view === view ? 'page' : 'false'));
  const n = Object.keys(log).length; $('#count').textContent = n ? ` (${n})` : '';
  if (view === 'log') return drawLog();
  if (view !== 'signals' || !sets.length) return;
  const all = scored().filter(q => !hideUse || !isUse(q.t));
  $('#head').innerHTML = sets.map((s, i) => {
    const sig = all.filter(q => q.x[i]?.signal).length, tot = all.filter(q => q.x[i]).length;
    return `<article><h2><i class="key s${i}"></i>${esc(cap(s.drug))}</h2><p>${sig ? `<strong>${sig} of ${tot}</strong> reactions ${s.saved ? 'in this example' : 'checked'} cross the signal thresholds.` : `None of the ${tot} reactions ${s.saved ? 'in this example' : 'checked'} cross the signal thresholds.`} ${fmt(s.n)} reports name this drug, and ${Math.round(100 * s.serious / s.n)}% are marked serious.</p>${bars(s.years, s.asOf, i, 'All reports by year received')}</article>`;
  }).join('');
  $('#head').className = sets.length > 1 ? 'two' : '';
  $('#sheet').className = sets.length > 1 ? 'cmp' : '';
  $('#source').innerHTML = `${sets.some(s => s.saved) ? '<strong>Saved example with a selection of common reactions, not live data.</strong> ' : ''}openFDA data to ${day(sets[0].asOf)}.${sets.map(s => s.skipped ? ` ${s.skipped} less common ${esc(s.drug)} reactions could not be checked.` : '').join('')}`;
  $('#sort [value=gap]').hidden = sets.length < 2; if (sets.length < 2 && sort === 'gap') sort = 'strength'; $('#sort').value = sort;
  const r = list(); scale(r);
  $('#axis').innerHTML = ticks().map(v => `<span style="left:${at(v)}%">${v >= 1000 ? v / 1000 + 'k' : v}</span>`).join('');
  $('#rows').innerHTML = r.slice(0, shown).map(rowHTML).join('') || `<li class="empty">${find ? 'No reaction matches “' + esc(find) + '”. Clear the filter or show all reactions.' : 'Nothing crosses the thresholds. Turn off “Signals only” to see every reaction checked.'}</li>`;
  $('#more').hidden = r.length <= shown; $('#more').textContent = `Show ${Math.min(25, r.length - shown)} more of ${r.length}`;
  $('#axisrow').hidden = !r.length;
  if (open) fillTrends();
}
function drawLog() {
  const e = Object.entries(log).sort((a, b) => b[1].at.localeCompare(a[1].at));
  $('#logbody').innerHTML = e.length ? `<div class="wide"><table class="logt"><thead><tr><th>Drug</th><th>Reaction</th><th>Status</th><th>Odds ratio</th><th>Reports</th><th>Note</th><th>Saved</th><th></th></tr></thead><tbody>${e.map(([k, v]) => { const [d, t] = k.split('|'); return `<tr><td>${esc(cap(d))}</td><td>${esc(nice(t))}</td><td>${esc(v.state)}</td><td>${dec(v.ror)}</td><td>${fmt(v.a)}</td><td class="nt">${esc(v.note)}</td><td>${esc(v.at.slice(0, 10))}</td><td><button class="quietb" data-del="${esc(k)}">Remove</button></td></tr>` }).join('')}</tbody></table></div>` : '<p>Nothing saved yet. Open a reaction, choose a status and save it to the log.</p>';
  $('#csv').hidden = !e.length;
}
const cell = v => { v = String(v); if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"' };
function save(name, rows) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + rows.map(r => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv' }));
  a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

/* ---------- actions ---------- */
const WHY = {
  short: () => 'Type at least three letters of a drug name.',
  none: e => `openFDA has no reports for “${esc(e.drug)}”. Check the spelling, or try the generic name.`,
  limit: () => 'openFDA’s request limit has been reached for this connection. Try again in a minute, or tomorrow if it continues.',
  offline: () => 'This page could not reach openFDA. If you are viewing a preview, only the saved examples, semaglutide and empagliflozin, will open here.',
  source: () => 'openFDA did not answer properly. Try again in a minute.'
};
let run = 0;
async function go(a, b, quiet) {
  const me = ++run; $('#msg').innerHTML = 'Counting reports. A new drug can take several seconds…'; $('#go').disabled = true;
  try {
    const names = [a, b].map(cleanDrug).filter((x, i, l) => x && l.indexOf(x) === i);
    const got = await Promise.all((names.length ? names : ['']).map(load));
    if (me !== run) return;
    sets = got; open = ''; shown = 25; find = ''; $('#find').value = ''; view = 'signals'; $('#msg').textContent = '';
    if (!quiet) try { history.replaceState(null, '', '#' + names.map(encodeURIComponent).join('+')) } catch { }
    draw();
  } catch (e) { if (me === run) $('#msg').innerHTML = (WHY[e?.code] || WHY.source)(e) + (sets.length ? ` Still showing ${esc(sets.map(s => s.drug).join(' and '))}.` : '') }
  finally { if (me === run) $('#go').disabled = false }
}
$('#search').onsubmit = e => { e.preventDefault(); go($('#a').value, $('#b').value) };
document.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.view) { view = b.dataset.view; draw() }
  else if (b.dataset.try) { const [x, y] = b.dataset.try.split('|'); $('#a').value = x; $('#b').value = y || ''; go(x, y) }
  else if (b.dataset.term) { open = open === b.dataset.term ? '' : b.dataset.term; const t = b.dataset.term; draw(); document.querySelector(`.row[data-term="${CSS.escape(t)}"]`)?.focus({ preventScroll: true }) }
  else if (b.dataset.del) { delete log[b.dataset.del]; store(); draw() }
  else if (b.id === 'more') { shown += 25; draw() }
  else if (b.id === 'csv') save('signal-log.csv', [['Drug', 'Reaction', 'Status', 'Reporting odds ratio', 'Reports', 'Note', 'Saved'], ...Object.entries(log).map(([k, v]) => [...k.split('|').map((x, i) => i ? nice(x) : x), v.state, v.ror.toFixed(2), v.a, v.note, v.at])]);
  else if (b.id === 'dl') save(sets.map(s => s.drug).join('-') + '-signals.csv', [['Drug', 'Reaction', 'Reports', 'ROR', 'ROR low 95%', 'ROR high 95%', 'PRR', 'Chi-squared', 'Signal', 'openFDA data to'], ...list().flatMap(r => r.x.map((x, i) => x && [sets[i].drug, nice(r.t), x.a, x.ror.toFixed(3), x.lo.toFixed(3), x.hi.toFixed(3), x.prr.toFixed(3), x.chi.toFixed(1), x.signal ? 'Yes' : 'No', sets[i].asOf]).filter(Boolean))]);
});
document.addEventListener('submit', e => {
  const f = e.target.closest('.note'); if (!f) return; e.preventDefault();
  const k = f.dataset.key, [d, t] = k.split('|'), i = sets.findIndex(s => s.drug === d), x = scored().find(r => r.t === t).x[i];
  if (f.state.value) log[k] = { state: f.state.value, note: f.note.value.trim(), ror: x.ror, a: x.a, at: new Date().toISOString() }; else delete log[k];
  const ok = store(); f.querySelector('[role=status]').textContent = !ok ? 'Saved for this visit only, because this browser blocks storage.' : f.state.value ? 'Saved to log' : 'Not in log';
  const n = Object.keys(log).length; $('#count').textContent = n ? ` (${n})` : '';
});
$('#only').onchange = e => { only = e.target.checked; shown = 25; draw() };
$('#use').onchange = e => { hideUse = e.target.checked; shown = 25; draw() };
$('#sort').onchange = e => { sort = e.target.value; draw() };
$('#find').oninput = e => { find = e.target.value; shown = 25; draw() };
const tip = $('#tip');
document.addEventListener('pointermove', e => {
  const t = e.pointerType === 'mouse' && e.target.closest?.('[data-tip]'); tip.hidden = !t; if (!t) return;
  tip.textContent = t.dataset.tip; tip.style.left = Math.min(innerWidth - tip.offsetWidth - 8, e.clientX + 14) + 'px'; tip.style.top = Math.max(4, e.clientY - 40) + 'px';
});
(async () => {
  let h = ''; try { h = location.hash.slice(1) } catch { }
  const n = h.split('+').map(x => { try { return cleanDrug(decodeURIComponent(x)) } catch { return '' } }).filter(x => x.length > 2);
  sets = [{ ...SAMPLE.semaglutide, saved: true }]; $('#a').value = 'semaglutide'; draw();
  if (n.length) { $('#a').value = n[0]; $('#b').value = n[1] || ''; go(n[0], n[1], true) }
  const p = await server('/popular');
  if (p?.drugs?.length) $('#popular').innerHTML = 'Often looked up: ' + p.drugs.map(d => `<button data-try="${esc(d)}">${esc(d)}</button>`).join(' ');
})();
