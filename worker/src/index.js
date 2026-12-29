// Shared server for the Safety signal explorer. It asks openFDA, and keeps the answers in D1 so repeats are quick.
//   GET /                      is it on, and is the database reachable
//   GET /analysis?drug=        counts for one drug
//   GET /trend?drug=&term=     reports by year for one drug and reaction
//   GET /popular               drugs looked up most often
// It holds public openFDA counts only. Notes and statuses never leave the visitor's browser.
import { analyse, trend, cleanDrug, cleanTerm } from '../../src/core.js';

const WEEK = 7 * 864e5;
const TABLES = [
  'CREATE TABLE IF NOT EXISTS cache (key TEXT PRIMARY KEY, body TEXT NOT NULL, saved_at INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS lookups (drug TEXT PRIMARY KEY, times INTEGER NOT NULL, last_at INTEGER NOT NULL)'];

// Creates the tables the first time they are needed, so there is no separate setup step.
async function db(env, run) {
  try { return await run(env.DB) } catch (e) {
    if (!/no such table/i.test(String(e))) throw e;
    await env.DB.batch(TABLES.map(t => env.DB.prepare(t)));
    return run(env.DB);
  }
}

const getter = env => async url => {
  const r = await fetch(env.OPENFDA_KEY ? url.replace('?', '?api_key=' + encodeURIComponent(env.OPENFDA_KEY) + '&') : url, { signal: AbortSignal.timeout(25000) });
  if (r.status === 404) { await r.body?.cancel(); return null }
  if (!r.ok) { await r.body?.cancel(); throw Object.assign(new Error('openFDA ' + r.status), { status: r.status }) }
  return r.json();
};

// Fresh copy from D1 if under a week old; otherwise ask openFDA, and fall back to the old copy if that fails.
async function cached(env, ctx, key, make, worth) {
  const old = await db(env, d => d.prepare('SELECT body, saved_at FROM cache WHERE key = ?').bind(key).first()).catch(e => { console.error(JSON.stringify({ at: 'cache read', error: String(e) })); return null });
  if (old && Date.now() - old.saved_at < WEEK) return JSON.parse(old.body);
  try {
    const v = await make();
    if (worth(v)) ctx.waitUntil(db(env, d => d.prepare('INSERT INTO cache (key, body, saved_at) VALUES (?1, ?2, ?3) ON CONFLICT(key) DO UPDATE SET body = ?2, saved_at = ?3').bind(key, JSON.stringify(v), Date.now()).run())
      .catch(e => console.error(JSON.stringify({ at: 'cache write', error: String(e) }))));
    return v;
  } catch (e) { if (old) return JSON.parse(old.body); throw e }
}

export default {
  async fetch(req, env, ctx) {
    const u = new URL(req.url), h = { 'access-control-allow-origin': env.ORIGIN, vary: 'Origin', 'content-type': 'application/json', 'cache-control': 'no-store' };
    const send = (b, status = 200) => new Response(JSON.stringify(b), { status, headers: h });
    if (req.method !== 'GET') return send({ error: 'method' }, 405);
    if (u.pathname === '/') {
      const ok = await db(env, d => d.prepare('SELECT COUNT(*) AS n FROM cache').first()).then(() => true, () => false);
      return send({ ok: true, database: ok, openfda_key: !!env.OPENFDA_KEY });
    }
    if (req.headers.get('origin') !== env.ORIGIN) return send({ error: 'origin' }, 403);
    const { success } = await env.LIMIT.limit({ key: req.headers.get('cf-connecting-ip') || 'none' });
    if (!success) return send({ error: 'busy' }, 429);
    const get = getter(env), drug = cleanDrug(u.searchParams.get('drug'));
    try {
      if (u.pathname === '/popular') {
        const r = await db(env, d => d.prepare('SELECT drug FROM lookups ORDER BY times DESC, last_at DESC LIMIT 8').all());
        return send({ drugs: r.results.map(x => x.drug) });
      }
      if (drug.length < 3) return send({ error: 'drug' }, 400);
      if (u.pathname === '/analysis') {
        const v = await cached(env, ctx, 'analysis:' + drug, () => analyse(drug, get), v => v.n > 0);
        // Only names with plenty of reports are listed, so odd searches never show up for other people.
        if (v.n >= 500) ctx.waitUntil(db(env, d => d.prepare('INSERT INTO lookups (drug, times, last_at) VALUES (?1, 1, ?2) ON CONFLICT(drug) DO UPDATE SET times = times + 1, last_at = ?2').bind(drug, Date.now()).run())
          .catch(e => console.error(JSON.stringify({ at: 'lookups', error: String(e) }))));
        return send(v);
      }
      if (u.pathname === '/trend') {
        const term = cleanTerm(u.searchParams.get('term'));
        if (!term) return send({ error: 'term' }, 400);
        return send(await cached(env, ctx, 'trend:' + drug + ':' + term, () => trend(drug, term, get), v => Object.keys(v).length > 0));
      }
      return send({ error: 'path' }, 404);
    } catch (e) {
      console.error(JSON.stringify({ at: u.pathname, error: String(e) }));
      return send({ error: e.status === 429 ? 'limit' : 'source' }, 502);
    }
  }
};
