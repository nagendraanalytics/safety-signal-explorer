// Run with: node --test
import test from 'node:test'; import assert from 'node:assert/strict';
import { score, analyse, trend, cleanDrug, cleanTerm, isUse, termQuery } from '../src/core.js';
const near = (a, b, t = 1e-6) => assert.ok(Math.abs(a - b) <= t * Math.abs(b), a + ' is not ' + b);

test('scores match a hand calculation', () => {
  const x = score(20, 100, 120, 10000); // a20 b80 c100 d9800
  near(x.prr, (20 / 100) / (100 / 9900)); near(x.ror, 20 * 9800 / (80 * 100));
  const se = Math.sqrt(1 / 20 + 1 / 80 + 1 / 100 + 1 / 9800);
  near(x.lo, 24.5 * Math.exp(-1.96 * se)); near(x.hi, 24.5 * Math.exp(1.96 * se));
  near(x.chi, 10000 * (20 * 9800 - 80 * 100 - 5000) ** 2 / (100 * 9900 * 120 * 9880)); assert.equal(x.signal, true);
});
test('thresholds', () => {
  assert.equal(score(2, 100, 3, 1e6).signal, false); // fewer than 3 reports
  assert.equal(score(10, 1000, 1000, 100000).signal, false); // no difference
  const z = score(5, 100, 5, 10000); assert.ok(Number.isFinite(z.ror) && z.signal); // reported with no other drug
  assert.equal(score(10, 5, 20, 100), null);
});
test('cleaning', () => {
  assert.equal(cleanDrug('  Ozempic"+OR+* '), 'ozempic or'); assert.equal(cleanTerm('nausea"'), '');
  assert.ok(!decodeURIComponent(termQuery('FOURNIER^S GANGRENE')).includes('^'));
  assert.ok(isUse('OFF LABEL USE') && isUse('PRODUCT DOSE OMISSION ISSUE') && !isUse('NAUSEA'));
});
test('analyse finds common, rare and apostrophe terms', async () => {
  const calls = [];
  const get = async u => {
    u = decodeURIComponent(u); calls.push(u);
    if (/count=receivedate/.test(u)) return { results: [{ time: '20240102', count: 3 }, { time: '20240501', count: 4 }, { time: '20250101', count: 1 }] };
    if (/search=.*VERY RARE.*count=serious/.test(u)) return { results: [{ term: 1, count: 9 }] };
    if (/search=.*generic_name.*count=serious/.test(u)) return { meta: { last_updated: '2026-10-28' }, results: [{ term: 1, count: 60 }, { term: 2, count: 40 }] };
    if (/\?count=serious/.test(u)) return { results: [{ term: 1, count: 10000 }] };
    if (/generic_name/.test(u)) return { results: [{ term: 'NAUSEA', count: 20 }, { term: 'FOURNIER^S GANGRENE', count: 5 }, { term: 'ODD', count: 4 }, { term: 'VERY RARE', count: 3 }, { term: 'TINY', count: 2 }] };
    if (/\?count=/.test(u)) return { results: [{ term: 'NAUSEA', count: 120 }] };
    if (/FOURNIER S/.test(u)) return { results: [{ term: 'SEPSIS', count: 99 }, { term: 'FOURNIER^S GANGRENE', count: 8 }] };
    if (/"ODD"/.test(u)) return { results: [{ term: 'ODD', count: 7 }, { term: 'NAUSEA', count: 1 }] };
    throw new Error('unexpected ' + u);
  };
  const v = await analyse('Testdrug', get);
  assert.deepEqual(v.rows, [['NAUSEA', 20, 120], ['FOURNIER^S GANGRENE', 5, 8], ['ODD', 4, 7], ['VERY RARE', 3, 9]]);
  assert.deepEqual([v.n, v.serious, v.N, v.skipped], [100, 60, 10000, 0]); assert.deepEqual(v.years, { 2024: 7, 2025: 1 });
  for (const u of calls) assert.ok(!(+(u.match(/limit=(\d+)/)?.[1] || 0) > 999), 'needs a key: ' + u);
  assert.deepEqual(await trend('testdrug', 'NAUSEA', get), { 2024: 7, 2025: 1 });
  assert.equal((await analyse('nothing', async () => null)).n, 0);
});
