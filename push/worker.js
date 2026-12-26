// Keeps the price each device asked for, checks prices every ten minutes, and sends a phone notification.
// It stores no names or emails: only the push address the browser made, the games and their target prices.
const enc = new TextEncoder();
const b64 = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const raw = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const cat = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };
const CUR = { USD: [1, ''], AED: [3.6725, 'درهم'], SAR: [3.75, 'ريال'], JOD: [.709, 'دينار'], QAR: [3.64, 'ريال'], BHD: [.376, 'دينار'], OMR: [.3845, 'ريال'] };
const money = (p, c) => c === 'USD' ? '$' + p.toFixed(2) : (p * CUR[c][0]).toFixed(2) + ' ' + CUR[c][1];
const PUSH_HOSTS = /^(web\.push\.apple\.com|fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.notify\.windows\.com)$/;
const EC = { name: 'ECDSA', namedCurve: 'P-256' }, DH = { name: 'ECDH', namedCurve: 'P-256' };
const PER_RUN = 20; // the free plan allows 50 outside requests in one run
const CENT = .005; // a target typed in another currency can round a hair below the price

let ready;
const setup = db => ready ??= db.batch([
  'CREATE TABLE IF NOT EXISTS settings (k TEXT PRIMARY KEY, v TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS devices (endpoint TEXT PRIMARY KEY, p256dh TEXT NOT NULL, auth TEXT NOT NULL, cur TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS watches (endpoint TEXT NOT NULL, app INTEGER NOT NULL, target REAL NOT NULL, sent INTEGER NOT NULL DEFAULT 0, tries INTEGER NOT NULL DEFAULT 0, checked INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (endpoint, app))',
  'CREATE TABLE IF NOT EXISTS visits (day TEXT NOT NULL, kind TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (day, kind))',
  'CREATE INDEX IF NOT EXISTS watches_app ON watches (app)',
].map(q => db.prepare(q))).catch(e => { ready = undefined; throw e; });

// the key pair that identifies this service to Apple and Google: made once, kept in the database
let vapid;
async function keys(db) {
  if (vapid) return vapid;
  const read = () => db.prepare("SELECT v FROM settings WHERE k = 'vapid'").first('v');
  let v = await read();
  if (!v) {
    const pair = await crypto.subtle.generateKey(EC, true, ['sign', 'verify']);
    await db.prepare("INSERT OR IGNORE INTO settings VALUES ('vapid', ?)").bind(JSON.stringify({ jwk: await crypto.subtle.exportKey('jwk', pair.privateKey), pub: b64(await crypto.subtle.exportKey('raw', pair.publicKey)) })).run();
    v = await read();
  }
  const { jwk, pub } = JSON.parse(v);
  return vapid = { pub, key: await crypto.subtle.importKey('jwk', jwk, EC, false, ['sign']) };
}

async function hkdf(salt, ikm, info, n) {
  const k = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, k, n * 8));
}

// message encryption for web push (RFC 8291)
async function seal(text, p256dh, auth) {
  const theirs = raw(p256dh), pair = await crypto.subtle.generateKey(DH, true, ['deriveBits']);
  const mine = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const secret = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: await crypto.subtle.importKey('raw', theirs, DH, false, []) }, pair.privateKey, 256));
  const ikm = await hkdf(raw(auth), secret, cat(enc.encode('WebPush: info\0'), theirs, mine), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['encrypt']);
  const iv = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, cat(enc.encode(text), new Uint8Array([2]))));
  return cat(salt, new Uint8Array([0, 0, 16, 0, mine.length]), mine, body);
}

async function send(env, d, message, tokens = {}) {
  const { pub, key } = await keys(env.DB), aud = new URL(d.endpoint).origin;
  tokens[aud] ??= await (async () => {
    const part = o => b64(enc.encode(JSON.stringify(o)));
    const head = part({ typ: 'JWT', alg: 'ES256' }) + '.' + part({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: env.SITE });
    return head + '.' + b64(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(head)));
  })();
  const r = await fetch(d.endpoint, {
    method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(10000),
    headers: { Authorization: `vapid t=${tokens[aud]}, k=${pub}`, 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '86400', Urgency: 'high' },
    body: await seal(JSON.stringify(message), d.p256dh, d.auth),
  });
  if (!r.ok) console.log('push refused', r.status, (await r.text()).slice(0, 200));
  return r.status;
}

const forget = (db, endpoint) => db.batch(['watches', 'devices'].map(t => db.prepare(`DELETE FROM ${t} WHERE endpoint = ?`).bind(endpoint)));

function valid(b, env) {
  let u;
  try { u = new URL(b.sub.endpoint); } catch { return false; }
  if (!(u.protocol === 'https:' && !u.port && PUSH_HOSTS.test(u.hostname)) && !(env.TEST_PUSH && u.origin === env.TEST_PUSH)) return false; // TEST_PUSH is set only on a developer's machine
  try { if (raw(b.sub.keys.p256dh).length !== 65 || raw(b.sub.keys.auth).length !== 16) return false; } catch { return false; }
  return b.sub.endpoint.length < 1000 && Object.hasOwn(CUR, b.cur) && Array.isArray(b.watches) && b.watches.length <= 100
    && b.watches.every(w => Array.isArray(w) && Number.isInteger(w[0]) && w[0] > 0 && w[1] > 0 && w[1] <= 10000 && (w[2] === 0 || w[2] === 1));
}

// replaces everything this device asked for
async function sync(b, env) {
  const { endpoint, keys: k } = b.sub, db = env.DB;
  const known = await db.prepare('SELECT 1 FROM devices WHERE endpoint = ?').bind(endpoint).first();
  const list = JSON.stringify(b.watches);
  await db.batch([
    db.prepare('INSERT INTO devices VALUES (?, ?, ?, ?) ON CONFLICT (endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth, cur = excluded.cur').bind(endpoint, k.p256dh, k.auth, b.cur),
    db.prepare("DELETE FROM watches WHERE endpoint = ? AND app NOT IN (SELECT json_extract(value, '$[0]') FROM json_each(?))").bind(endpoint, list),
    // a price the person has already seen reached in the app needs no notification
    db.prepare(`INSERT INTO watches (endpoint, app, target, sent) SELECT ?, json_extract(value, '$[0]'), json_extract(value, '$[1]'), json_extract(value, '$[2]') FROM json_each(?) WHERE true
      ON CONFLICT (endpoint, app) DO UPDATE SET sent = CASE WHEN watches.target = excluded.target THEN max(watches.sent, excluded.sent) ELSE excluded.sent END, tries = 0, target = excluded.target`).bind(endpoint, list),
  ]);
  if (known) return 200;
  const s = await send(env, { endpoint, ...k }, { title: 'صياد العروض', body: 'تم تفعيل الإشعارات. سنرسل لك تنبيهًا عندما تصل لعبة إلى سعرك.', url: './' });
  if (s === 404 || s === 410) await forget(db, endpoint);
  return s >= 200 && s < 300 ? 200 : 502;
}

async function check(env) {
  const db = env.DB, r = await fetch(env.SITE + 'prices.json', { cf: { cacheTtl: 0 } });
  if (!r.ok) throw Error('prices ' + r.status);
  const games = (await r.json()).games.map(g => [+g.id, g.price, g.name]);
  // games people found by searching are not in that file: ask for the ones checked longest ago
  const { results: more } = await db.prepare("SELECT app FROM watches WHERE app NOT IN (SELECT json_extract(value, '$[0]') FROM json_each(?)) GROUP BY app ORDER BY min(checked) LIMIT 40").bind(JSON.stringify(games)).all();
  if (more.length) {
    const ids = more.map(m => m.app);
    try {
      const x = await fetch('https://www.cheapshark.com/api/1.0/deals?storeID=1&pageSize=60&steamAppID=' + ids, { headers: { 'User-Agent': 'PriceCheckClient/1.0' }, signal: AbortSignal.timeout(15000) });
      if (!x.ok) throw Error(x.status);
      const seen = new Set();
      for (const d of await x.json()) if (d.steamAppID && +d.salePrice >= 0 && !seen.has(d.steamAppID)) { seen.add(d.steamAppID); games.push([+d.steamAppID, +d.salePrice, d.title]); }
    } catch (e) { console.log('search prices skipped:', e.message); }
    await db.prepare('UPDATE watches SET checked = ? WHERE app IN (SELECT value FROM json_each(?))').bind(Date.now(), JSON.stringify(ids)).run();
  }
  const list = JSON.stringify(games), P = "(SELECT json_extract(value, '$[0]') app, json_extract(value, '$[1]') price, json_extract(value, '$[2]') name FROM json_each(?)) p";
  // once the price goes back up, the same alert can fire again next time
  await db.prepare(`UPDATE watches SET sent = 0, tries = 0 FROM ${P} WHERE watches.app = p.app AND watches.sent = 1 AND p.price > watches.target + ${CENT}`).bind(list).run();
  const { results: due } = await db.prepare(`SELECT w.endpoint, w.app, w.target, p.price, p.name, d.p256dh, d.auth, d.cur FROM ${P} CROSS JOIN watches w ON w.app = p.app JOIN devices d ON d.endpoint = w.endpoint
    WHERE w.sent = 0 AND w.tries < 10 AND p.price <= w.target + ${CENT} ORDER BY w.tries LIMIT ${PER_RUN}`).bind(list).all();
  if (!due.length) return;
  // marked before sending: if the run is cut short, nobody gets the same alert twice
  const mark = (rows, set) => rows.length && db.batch(rows.map(w => db.prepare(`UPDATE watches SET ${set} WHERE endpoint = ? AND app = ?`).bind(w.endpoint, w.app)));
  await mark(due, 'sent = 1');
  const tokens = {}, failed = [];
  for (const w of due) {
    const s = await send(env, w, { title: w.name, body: `وصلت إلى سعرك: ${money(w.price, w.cur)}`, url: './?g=' + w.app, tag: 'g' + w.app }, tokens).catch(() => 0);
    if (s === 404 || s === 410) await forget(db, w.endpoint);
    else if (s < 200 || s > 299) failed.push(w);
  }
  await mark(failed, 'sent = 0, tries = tries + 1');
  console.log('alerts', due.length, 'failed', failed.length);
}

// daily totals only: each device says once a day that it was opened, with nothing that identifies it
const today = (t = Date.now()) => new Date(t).toLocaleDateString('en-CA', { timeZone: 'Asia/Amman' });
const KINDS = { open: 'فتحوا التطبيق', new: 'جدد', app: 'من أيقونة الشاشة' };
const OWNER = 'e1f3f56b1b9795889addd64b727ca3142240bb06350af1dfe24808d0afcf1676'; // SHA-256 of the key in the owner's private link
async function stats(env) {
  const { results } = await env.DB.prepare('SELECT day, kind, n FROM visits WHERE day >= ?').bind(today(Date.now() - 29 * 864e5)).all();
  const one = q => env.DB.prepare(q).first('n'), by = {};
  for (const r of results) (by[r.day] ??= {})[r.kind] = r.n;
  const [devices, watches, ever] = [await one('SELECT count(*) n FROM devices'), await one('SELECT count(*) n FROM watches'), await one("SELECT coalesce(sum(n), 0) n FROM visits WHERE kind = 'new'")];
  const rows = Array.from({ length: 30 }, (_, i) => today(Date.now() - i * 864e5)).filter((d, i) => i < 7 || by[d]).map(d => `<tr><td dir="ltr">${d}</td>${Object.keys(KINDS).map(k => `<td>${by[d]?.[k] || 0}</td>`).join('')}</tr>`).join('');
  return new Response(`<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>أرقام صياد العروض</title>
<style>body{margin:0 auto;max-width:560px;padding:24px 16px;background:#22111f;color:#fff6ee;font:16px/1.6 system-ui,Tahoma,sans-serif}h1{color:#ffd447;font-size:26px;margin:0 0 16px}dl{display:grid;grid-template-columns:1fr auto;gap:10px 16px;background:#331a2e;border-radius:14px;padding:16px 18px;margin:0 0 24px}dd{margin:0;font-weight:800;font-size:20px;line-height:1.3}table{width:100%;border-collapse:collapse}th,td{text-align:right;padding:9px 6px;border-bottom:1px solid #54324c;font-variant-numeric:tabular-nums}th{color:#cdb3c4;font-size:14px;font-weight:600}p{color:#cdb3c4;font-size:14px}</style>
<h1>أرقام صياد العروض</h1><dl><dt>أجهزة فتحت التطبيق منذ بدء العدّ</dt><dd>${ever}</dd><dt>أجهزة فعّلت الإشعارات</dt><dd>${devices}</dd><dt>ألعاب ينتظرون نزول سعرها</dt><dd>${watches}</dd></dl>
<table><tr><th>اليوم</th>${Object.values(KINDS).map(k => `<th>${k}</th>`).join('')}</tr>${rows}</table><p>كل جهاز يُحسب مرة واحدة في اليوم. الأرقام تقريبية.</p></html>`, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } });
}

export default {
  async fetch(q, env) {
    const h = { 'Access-Control-Allow-Origin': new URL(env.SITE).origin, 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400' };
    const say = (o, status = 200) => Response.json(o, { status, headers: h }), path = q.method + ' ' + new URL(q.url).pathname;
    if (q.method === 'OPTIONS') return new Response(null, { headers: h });
    try {
      await setup(env.DB);
      if (path === 'GET /key') return say({ key: (await keys(env.DB)).pub });
      if (path === 'POST /hit') {
        const sent = (await q.text()).slice(0, 40).split(','), kinds = Object.keys(KINDS).filter(k => k === 'open' || sent.includes(k));
        await env.DB.batch(kinds.map(k => env.DB.prepare('INSERT INTO visits VALUES (?, ?, 1) ON CONFLICT (day, kind) DO UPDATE SET n = n + 1').bind(today(), k)));
        return say({ ok: true });
      }
      if (path === 'GET /stats') {
        const h = await crypto.subtle.digest('SHA-256', enc.encode(new URL(q.url).searchParams.get('k') || ''));
        if ([...new Uint8Array(h)].map(x => x.toString(16).padStart(2, '0')).join('') !== OWNER) return say({ ok: false }, 404);
        return await stats(env);
      }
      if (path === 'POST /sync' || path === 'POST /stop') {
        const text = await q.text();
        let b;
        try { b = text.length < 20000 && JSON.parse(text); } catch {}
        if (path === 'POST /stop') { if (typeof b?.endpoint !== 'string') return say({ ok: false }, 400); await forget(env.DB, b.endpoint); return say({ ok: true }); }
        if (!b || !valid(b, env)) return say({ ok: false }, 400);
        const s = await sync(b, env);
        return say({ ok: s === 200 }, s);
      }
      return say({ ok: path === 'GET /' }, path === 'GET /' ? 200 : 404);
    } catch (e) { console.error(e); return say({ ok: false }, 500); }
  },
  async scheduled(_, env) { await setup(env.DB); await check(env); },
};
