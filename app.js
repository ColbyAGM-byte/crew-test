// AGM Crew App v1.0 (12/5/2026) - the phone page.
// Every tap is saved on the phone first and sent in the background. Anything not sent yet is
// finished the next time the app is opened. An item leaves the phone only after Google confirms it.
'use strict';

const VERSION = '1.9';
const PAPER = ['Road copy', 'Measure sheet'];   // paperwork buttons above the rooms (CA16)
const P = new URLSearchParams(location.search);
let KEY = P.get('k') || '', DEPLOY = P.get('a') || '';
try {
  if (KEY && DEPLOY) localStorage.setItem('agm-link', JSON.stringify({ k: KEY, a: DEPLOY }));
  else { const s = JSON.parse(localStorage.getItem('agm-link') || 'null'); if (s) { KEY = s.k; DEPLOY = s.a; } }
} catch (e) { /* private mode */ }
const API = 'https://script.google.com/macros/s/' + DEPLOY + '/exec';
const IMG_WAIT = window.__agmImgWait || 20000;
const IS_APPLE = /iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent);
if (/iPhone|iPad|iPod/.test(navigator.userAgent) && navigator.standalone) document.documentElement.classList.add('ios-app');

/* ---------- small helpers ---------- */
const $ = s => document.querySelector(s);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
const pad = n => String(n).padStart(2, '0');
const ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const today = () => ymd(new Date());
const hhmmNow = () => { const d = new Date(); return pad(d.getHours()) + ':' + pad(d.getMinutes()); };
const toDate = s => { const p = String(s).split('-').map(Number); return new Date(p[0], p[1] - 1, p[2], 12); };
const shiftDay = (s, n) => { const d = toDate(s); d.setDate(d.getDate() + n); return ymd(d); };
const dayLabel = s => toDate(s).toLocaleDateString('en-US', { weekday: 'short', month: 'numeric', day: 'numeric' });
const t12 = hm => { const m = /^(\d{1,2}):(\d{2})/.exec(hm || ''); if (!m) return ''; let h = Number(m[1]); const ap = h >= 12 ? 'PM' : 'AM'; h = h % 12 || 12; return h + ':' + m[2] + ' ' + ap; };
const clock = ms => new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
// Phone numbers in the job lines become tap-to-call links.
const withCalls = text => esc(text).replace(/(\+?1[\s.-]?)?\(?\b(\d{3})\)?[\s.-]?(\d{3})[\s.-]?(\d{4})\b/g,
  (m, c, a, b, d) => '<a class="tel" href="tel:+1' + a + b + d + '">' + m + '</a>');
const mapsLink = where => 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(where);   // Google Maps for everyone (Colby 12/5)

function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toast.h); toast.h = setTimeout(() => { t.hidden = true; }, 3500);
}

/* ---------- phone storage (IndexedDB): q = items waiting, b = photo bytes, kv = day copies, log ---------- */
let dbp = null;
function db() {
  if (!dbp) dbp = new Promise((res, rej) => {
    const r = indexedDB.open('agm-crew', 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore('q', { keyPath: 'id' });
      r.result.createObjectStore('b');
      r.result.createObjectStore('kv');
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}
async function tx(stores, mode, fn) {
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction(stores, mode);
    let out;
    Promise.resolve(fn(t)).then(v => { out = v; });
    t.oncomplete = () => res(out);
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error || new Error('phone storage refused'));
  });
}
const req2p = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const qPut = it => tx('q', 'readwrite', t => { t.objectStore('q').put(it); });
const qAll = () => tx('q', 'readonly', t => req2p(t.objectStore('q').getAll()));
const qDel = id => tx(['q', 'b'], 'readwrite', t => { t.objectStore('q').delete(id); t.objectStore('b').delete(id); });
const photoPut = (it, buf) => tx(['q', 'b'], 'readwrite', t => { t.objectStore('b').put(buf, it.id); t.objectStore('q').put(it); });
const bGet = id => tx('b', 'readonly', t => req2p(t.objectStore('b').get(id)));
const kvGet = k => tx('kv', 'readonly', t => req2p(t.objectStore('kv').get(k)));
const kvSet = (k, v) => tx('kv', 'readwrite', t => { t.objectStore('kv').put(v, k); });

/* ---------- state ---------- */
const S = {
  day: today(), data: null, at: 0, loading: false, err: '', blocked: false,
  meta: { user: '', owner: false, minDay: '', maxDay: '', rooms: [], reasons: [], needs: [], crews: [] },
  as: '', vw: null,   // the owner looking at a man's app (read only) - Colby 12/5
  q: [], sheet: null, lastErr: '', lastConfirm: 0, log: [], batches: {}, pc: {}
};
async function refreshQ() { S.q = await qAll(); }
/** Where a day is kept on the phone: his own days as before; the owner's crew tabs apart. */
const dk = (day, as) => 'day:' + (as ? 'as:' + as + ':' : '') + day;
const READ_ONLY_OK = ['day', 'photos', 'counts', 'thumbs'];
/** Told to Google with each day load so the owner can see what this phone last did. */
function phoneState() {
  const ph = S.q.filter(i => i.type === 'photo').length;
  return { pv: VERSION, wq: S.q.length - ph, wp: ph };
}

/* ---------- talking to Google ---------- */
async function api(action, body, ms) {
  const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = setTimeout(() => ctl && ctl.abort(), ms || 30000);
  try {
    const r = await fetch(API, {
      method: 'POST',
      body: JSON.stringify(Object.assign(S.as && READ_ONLY_OK.indexOf(action) >= 0 ? { as: S.as } : {}, body, { a: action, k: KEY })),
      redirect: 'follow', signal: ctl ? ctl.signal : undefined
    });
    let j;
    try { j = await r.json(); } catch (e) { throw new Error('Google sent no answer'); }
    if (j.error === 'not allowed') { S.blocked = true; throw new Error('not allowed'); }
    if (!j.ok) throw new Error(j.error || 'Google said no');
    S.blocked = false;
    return j;
  } catch (e) {
    if (e && e.name === 'AbortError') throw new Error('Google took too long');
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

/* ---------- the day ---------- */
let loadSeq = 0;
async function loadDay(day, prefetch) {
  const asked = Date.now(), seq = ++loadSeq, as = S.as;
  if (!prefetch) { S.loading = true; renderHead(); }
  try {
    const j = await api('day', as ? { date: day, as } : Object.assign({ date: day }, phoneState()), 20000);
    S.meta = { user: j.user, owner: j.owner, minDay: j.minDay, maxDay: j.maxDay, rooms: j.rooms || [], reasons: j.reasons || [], needs: j.needs || [], crews: j.crews || [] };
    await kvSet('meta', S.meta);
    await kvSet(dk(j.day, as), { data: j, at: Date.now() });
    if (S.as === as) {
      if (as) S.vw = j.view || null;
      if (!prefetch && j.day !== day && S.day === day) S.day = j.day;   // Google kept the day inside his range
      if (j.day === S.day) { S.data = j; S.at = Date.now(); S.err = ''; }
      refreshCounts(j, as);
    }
    if (asked < S.lastConfirm && !prefetch && !as) setTimeout(() => loadDay(S.day, true).then(() => showCached()), 300);
  } catch (e) {
    const msg = String(e.message || e);
    if (as && /crew tab is turned off/i.test(msg) && S.as === as) { S.as = ''; S.vw = null; toast(msg); S.loading = false; return goDay(S.day); }
    if (!prefetch && S.as === as) S.err = msg;
  }
  if (!prefetch && seq === loadSeq) S.loading = false;
  render();
}
/** Photo counts for the day's jobs (quietly, after the day loads); remembered on the phone. */
async function refreshCounts(j, as) {
  const ids = (j.events || []).filter(e => e.job && e.hasFolder).map(e => e.id);
  if (!ids.length) return;
  try {
    const r = await api('counts', as ? { eventIds: ids, as } : { eventIds: ids }, 45000);
    Object.keys(r.counts || {}).forEach(id => { if (r.counts[id] != null) S.pc[id] = r.counts[id]; });
    kvSet('pc', S.pc);
    render();
  } catch (e) { /* keeps the counts it had */ }
}
async function showCached() {
  const c = await kvGet(dk(S.day, S.as));
  if (c) { S.data = c.data; S.at = c.at; }
  render();
}
async function goDay(day) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day || '')) return;
  if (S.meta.minDay && day < S.meta.minDay) day = S.meta.minDay;
  if (S.meta.maxDay && day > S.meta.maxDay) day = S.meta.maxDay;
  S.day = day; S.data = null; S.at = 0; S.err = '';
  const as = S.as;
  const c = await kvGet(dk(day, as));
  if (c && S.day === day && S.as === as) { S.data = c.data; S.at = c.at; if (as) S.vw = c.data.view || S.vw; }
  render();
  loadDay(day);
}

/** What a saved item does to the day (used for items waiting on the phone and for ones Google just confirmed). */
function applyItem(data, it, pending) {
  const ev = data && (data.events || []).find(e => e.id === it.eventId);
  if (!ev) return;
  ev.pend = ev.pend || {};
  if (it.type === 'photo') {
    if (pending) { ev.pend.photos = (ev.pend.photos || 0) + 1; if (!it.room && !it.hold) ev.pend.noRoom = (ev.pend.noRoom || 0) + 1; }
    else { ev.photos = (ev.photos || 0) + 1; if (!it.room) ev.noRoom = (ev.noRoom || 0) + 1; }
    return;
  }
  if (it.kind === 'time') {
    ev[it.which === 'out' ? 'tout' : 'tin'] = it.time;
    ev[it.which === 'out' ? 'toutE' : 'tinE'] = !!it.changed;
    if (pending) ev.pend[it.which] = true;
  } else if (it.kind === 'closeout') {
    ev.close = { result: it.result, why: it.why, needs: it.needs, hours: it.hours, men: it.men, note: it.note };
    if (it.fillOut && !ev.tout) { ev.tout = it.fillOut; if (pending) ev.pend.out = true; }
    if (pending) ev.pend.close = true;
  } else if (it.kind === 'note') {
    ev.notes = (ev.notes || 0) + 1;
    if (pending) ev.pend.notes = (ev.pend.notes || 0) + 1;
  } else if (it.kind === 'room') {
    if (!it.photoIds || !it.photoIds.length) ev.noRoom = 0; else ev.noRoom = Math.max(0, (ev.noRoom || 0) - it.photoIds.length);
  }
}
async function confirmItem(it) {
  S.lastConfirm = Date.now();
  const c = await kvGet('day:' + it.day);
  if (c) { applyItem(c.data, it, false); await kvSet('day:' + it.day, c); if (it.day === S.day) S.data = c.data; }
}
function view() {
  if (!S.data) return null;
  const v = JSON.parse(JSON.stringify(S.data));
  if (S.as) return v;   // a crew tab shows only what reached Google from his phone
  S.q.filter(i => i.day === S.day).sort((a, b) => (a.tapped < b.tapped ? -1 : 1)).forEach(i => applyItem(v, i, true));
  return v;
}

/* ---------- saving a tap ---------- */
function base(ev) { return { day: S.day, eventId: ev.id, ticket: ev.ticket || '', job: ev.title || '' }; }
async function addItem(ev, fields, msg) {
  const it = Object.assign({ id: uid(), type: 'op', tapped: new Date().toISOString(), tries: 0, next: 0 }, base(ev), fields);
  await qPut(it);
  await refreshQ();
  render();
  if (msg) toast(msg + ' - saved on the phone');
  pump();
}
const evById = id => { const v = view(); return v && v.events.find(e => e.id === id); };

/* ---------- photos ---------- */
function readBuf(blob) {
  if (blob.arrayBuffer) return blob.arrayBuffer();
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsArrayBuffer(blob); });
}
function shrink(file) {
  return new Promise((res, rej) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    const fail = why => { clearTimeout(wait); URL.revokeObjectURL(url); rej(new Error(why)); };
    const wait = setTimeout(() => fail('slow'), IMG_WAIT);
    img.onload = () => {
      clearTimeout(wait);
      try {
        const max = 1600, s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
        const c = document.createElement('canvas');
        c.width = Math.round(img.naturalWidth * s); c.height = Math.round(img.naturalHeight * s);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        const fromUrl = () => fetch(c.toDataURL('image/jpeg', 0.8)).then(r => r.arrayBuffer()).then(res, rej);
        if (c.toBlob) c.toBlob(b => (b ? readBuf(b).then(res, rej) : fromUrl()), 'image/jpeg', 0.8); else fromUrl();
      } catch (e) { URL.revokeObjectURL(url); rej(e); }
    };
    img.onerror = () => fail('unreadable');
    img.src = url;
  });
}
// The time taken (and the camera's other details) carried into the shrunk photo - from the old crew page.
function exifRead(buf) {
  const v = new DataView(buf); if (v.byteLength < 4 || v.getUint16(0) !== 0xFFD8) return {};
  let o = 2;
  while (o < v.byteLength - 4) {
    const m = v.getUint16(o); if ((m & 0xFF00) !== 0xFF00) break;
    const len = v.getUint16(o + 2);
    if (m === 0xFFE1 && v.getUint32(o + 4) === 0x45786966) { try { return tiff(v, o + 10, [o, o + 2 + len]); } catch (e) { return {}; } }
    if (m === 0xFFDA) break;
    o += 2 + len;
  }
  return {};
}
function tiff(v, t, seg) {
  const le = v.getUint16(t) === 0x4949; const g16 = p => v.getUint16(p, le), g32 = p => v.getUint32(p, le);
  const ifd = p => { const n = g16(p), tags = {}; for (let i = 0; i < n; i++) { const e = p + 2 + i * 12; tags[g16(e)] = { type: g16(e + 2), count: g32(e + 4), vo: e + 8 }; } return tags; };
  const at = tg => { const size = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8 }[tg.type] * tg.count; return size <= 4 ? tg.vo : t + g32(tg.vo); };
  const str = tg => { let s = ''; const p = at(tg); for (let i = 0; i < tg.count; i++) { const c = v.getUint8(p + i); if (!c) break; s += String.fromCharCode(c); } return s; };
  const out = { seg }; const i0 = ifd(t + g32(t + 4));
  if (i0[0x0112]) out.orientPos = i0[0x0112].vo;
  if (i0[0x8769]) { const ex = ifd(t + g32(i0[0x8769].vo)); if (ex[0x9003]) out.taken = str(ex[0x9003]); }
  return out;
}
function exifTime(d) { return d.getFullYear() + ':' + pad(d.getMonth() + 1) + ':' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds()); }
function exifBuild(taken) {
  const s = (taken + '\0').slice(0, 20); const b = new Uint8Array(64); const v = new DataView(b.buffer);
  b.set([0x4D, 0x4D]); v.setUint16(2, 42); v.setUint32(4, 8);
  v.setUint16(8, 1); v.setUint16(10, 0x8769); v.setUint16(12, 4); v.setUint32(14, 1); v.setUint32(18, 26); v.setUint32(22, 0);
  v.setUint16(26, 1); v.setUint16(28, 0x9003); v.setUint16(30, 2); v.setUint32(32, 20); v.setUint32(36, 44); v.setUint32(40, 0);
  for (let i = 0; i < 20; i++) b[44 + i] = s.charCodeAt(i) || 0;
  const seg = new Uint8Array(74); const sv = new DataView(seg.buffer); sv.setUint16(0, 0xFFE1); sv.setUint16(2, 72); seg.set([0x45, 0x78, 0x69, 0x66, 0, 0], 4); seg.set(b, 10); return seg;
}
function detailsSeg(orig, info, file) {
  if (info.seg && info.taken) {
    const seg = new Uint8Array(orig.slice(info.seg[0], info.seg[1]));
    if (info.orientPos != null) { const dv = new DataView(seg.buffer); const le = dv.getUint16(10) === 0x4949; dv.setUint16(info.orientPos - info.seg[0], 1, le); }   // already upright
    return { seg, taken: info.taken };
  }
  const t = file && file.lastModified && Math.abs(Date.now() - file.lastModified) < 30 * 864e5 ? new Date(file.lastModified) : new Date();
  const taken = exifTime(t);
  return { seg: exifBuild(taken), taken };
}
function insertSeg(seg, newBuf) {
  const nb = new Uint8Array(newBuf); const nv = new DataView(newBuf); let rest = 2;
  if (nv.byteLength > 6 && nv.getUint16(2) === 0xFFE0) rest = 4 + nv.getUint16(4);   // drop the canvas's own header
  const out = new Uint8Array(2 + seg.length + nb.length - rest); out.set([0xFF, 0xD8]); out.set(seg, 2); out.set(nb.subarray(rest), 2 + seg.length); return out.buffer;
}

async function addPhotos(ev, files) {
  const list = Array.from(files || []);
  if (!list.length) return;
  const batch = uid(), ids = list.map(() => uid()), b = base(ev), tapped = new Date().toISOString();
  S.batches[batch] = { room: null, ready: 0, total: list.length, ids, bad: 0 };
  openSheet({ type: 'room', evId: ev.id, title: ev.title, batch, later: false });
  setTimeout(() => releaseBatch(batch, ''), 180000);   // no answer in 3 minutes -> send with no room
  for (let n = 0; n < list.length; n++) {
    const f = list[n];
    let out, taken = '';
    try {
      const orig = await readBuf(f);
      try {
        const small = await shrink(f);
        const d = detailsSeg(orig, exifRead(orig), f);
        out = insertSeg(d.seg, small); taken = d.taken;
      } catch (e) {
        out = orig;   // could not shrink it here: send the photo as it is
        taken = exifRead(orig).taken || exifTime(f.lastModified ? new Date(f.lastModified) : new Date());
      }
      const room = S.batches[batch].room;
      const it = Object.assign({ id: ids[n], type: 'photo', batch, room: room || '', hold: room == null, taken,
        size: out.byteLength, kb: Math.round(out.byteLength / 1024), tapped, tries: 0, next: 0, url: '', fileId: '', linkN: 0, started: false }, b);
      await photoPut(it, out);
    } catch (e) {
      S.batches[batch].bad++;
    }
    S.batches[batch].ready = n + 1;
    progress(batch);
    await refreshQ(); render();
    if (S.batches[batch].room != null) pump();
  }
  if (S.batches[batch].bad) toast(plural(S.batches[batch].bad, 'photo') + ' could not be read - please pick ' + (S.batches[batch].bad === 1 ? 'it' : 'them') + ' again');
  else toast(plural(list.length - S.batches[batch].bad, 'photo') + ' saved on the phone');
  pump();
}
function progress(batch) {
  const B = S.batches[batch], el = $('#prog');
  if (!el || !S.sheet || S.sheet.batch !== batch) return;
  el.textContent = B.ready < B.total ? 'Getting photos ready: ' + B.ready + ' of ' + B.total + '…' : plural(B.total, 'photo') + ' ready.';
}
/** Room picked (or Skip = ''): applies to the batch's photos that have no upload link yet. */
async function releaseBatch(batch, room) {
  const B = S.batches[batch];
  if (!B || B.room != null) return;
  B.room = room;
  await refreshQ();
  for (const it of S.q.filter(i => i.type === 'photo' && i.batch === batch && !i.url && !i.fileId)) { it.room = room; it.hold = false; await qPut(it); }
  await refreshQ(); render(); pump();
}
/** Adding a room later: photos still on the phone get it directly; photos already sent are renamed by Google. */
async function roomLater(evId, room) {
  await refreshQ();
  let sentAlready = false;
  for (const it of S.q.filter(i => i.type === 'photo' && i.day === S.day && i.eventId === evId && !i.room && !i.hold)) {
    if (!it.url && !it.fileId) { it.room = room; await qPut(it); } else sentAlready = true;
  }
  const ev = evById(evId);
  if (ev && ((S.data && (S.data.events.find(e => e.id === evId) || {}).noRoom) || sentAlready)) await addItem(ev, { kind: 'room', room, photoIds: [] });
  await refreshQ(); render(); pump();
}

/* ---------- sending: one runner, retries forever, picks up after a restart ---------- */
let running = false, again = false, wake = null;
async function pump() {
  if (!KEY || !DEPLOY) return;
  if (running) { again = true; return; }
  running = true;
  try {
    do {
      again = false;
      await sendOps();
      await getLinks();
      await sendPhotos();
      await reportPhotos();
    } while (again);
  } catch (e) {
    S.lastErr = String(e.message || e);
  } finally {
    running = false;
  }
  await refreshQ();
  render();
  clearTimeout(wake);
  if (S.q.length && document.visibilityState !== 'hidden') {
    const ready = S.q.filter(i => !i.hold);
    if (ready.length) {
      const soonest = Math.min.apply(null, ready.map(i => i.next || 0));
      wake = setTimeout(pump, Math.max(1000, soonest - Date.now()));
    }
  }
}
function backoff(it, err, step) {
  it.tries = (it.tries || 0) + 1;
  it.next = Date.now() + [2, 5, 10, 20, 30][Math.min(it.tries - 1, 4)] * 1000;
  it.err = String((err && err.message) || err || '');
  S.lastErr = (step ? step + ': ' : '') + it.err;
}
async function logSent(it) {
  const waited = Math.max(0, Math.round((Date.now() - Date.parse(it.tapped)) / 1000));
  let what;
  if (it.type === 'photo') what = 'Photo ' + (it.name || '');
  else if (it.kind === 'time') what = 'Time ' + it.which + ' ' + t12(it.time);
  else if (it.kind === 'closeout') what = 'Close-out: ' + it.result;
  else if (it.kind === 'note') what = 'Note to the office';
  else what = 'Room ' + it.room + ' on photos';
  S.log.unshift({ t: Date.now(), d: what + ' - ' + String(it.job || '').slice(0, 40) + ' (' + waited + ' s)' });
  S.log = S.log.slice(0, 200);
  await kvSet('log', S.log);
}

async function sendOps() {
  const all = await qAll();
  const busy = new Set(all.filter(i => i.type === 'photo').map(i => i.day + '|' + i.eventId));
  const ops = all.filter(i => i.type === 'op' && (i.next || 0) <= Date.now() && !(i.kind === 'room' && busy.has(i.day + '|' + i.eventId)))
    .sort((a, b) => (a.tapped < b.tapped ? -1 : 1)).slice(0, 25);
  if (!ops.length) return;
  try {
    const j = await api('save', { items: ops.map(o => { const c = Object.assign({}, o); delete c.tries; delete c.next; delete c.err; delete c.type; return c; }) });
    for (const id of j.saved || []) { const it = ops.find(o => o.id === id); await qDel(id); if (it) { await confirmItem(it); await logSent(it); } }
    for (const f of j.failed || []) { const it = ops.find(o => o.id === f.id); if (it) { backoff(it, f.error, 'saving'); await qPut(it); } }
    if (!(j.failed || []).length) S.lastErr = '';
    if ((j.saved || []).length === 25) again = true;
  } catch (e) {
    for (const it of ops) { backoff(it, e, 'saving'); await qPut(it); }
  }
}

async function getLinks() {
  const need = (await qAll()).filter(i => i.type === 'photo' && !i.hold && !i.url && !i.fileId && (i.next || 0) <= Date.now());
  if (!need.length) return;
  const groups = {};
  need.forEach(p => { const k = p.day + '|' + p.eventId; (groups[k] = groups[k] || []).push(p); });
  for (const k of Object.keys(groups)) {
    const g = groups[k].sort((a, b) => (a.tapped + a.id < b.tapped + b.id ? -1 : 1)).slice(0, 20);
    try {
      const j = await api('links', {
        day: g[0].day, eventId: g[0].eventId, ticket: g[0].ticket, job: g[0].job, origin: location.origin,
        photos: g.map(p => ({ id: p.id, size: p.size, room: p.room, taken: p.taken, kb: p.kb, fresh: !!p.fresh, tapped: p.tapped }))
      });
      for (const l of j.links || []) {
        const it = g.find(p => p.id === l.id);
        if (!it) continue;
        if (l.state === 'saved') { await qDel(it.id); it.name = l.name; await confirmItem(it); await logSent(it); continue; }
        if (l.state === 'send' && l.url) { it.url = l.url; it.name = l.name; it.fresh = false; it.started = false; it.next = 0; it.err = ''; }
        else backoff(it, l.error || 'no link', 'photo link');
        await qPut(it);
      }
      again = true;
    } catch (e) {
      for (const it of g) { backoff(it, e, 'photo link'); await qPut(it); }
    }
  }
}

function expired(it) { it.url = ''; it.started = false; it.fresh = true; it.linkN = (it.linkN || 0) + 1; }
async function putOne(it) {
  const buf = await bGet(it.id);
  if (!buf) throw new Error('photo missing on the phone');
  if (it.started) {   // a send was cut short: ask Drive how much it already has
    const s = await fetch(it.url, { method: 'PUT', headers: { 'Content-Range': 'bytes */' + it.size } });
    if (s.status === 200 || s.status === 201) return (await s.json()).id;
    if (s.status === 404 || s.status === 410) { expired(it); throw new Error('link expired'); }
    const range = s.headers.get('Range');
    if (s.status === 308 && range) {
      const from = Number(range.split('-')[1]) + 1;
      const r = await fetch(it.url, { method: 'PUT', headers: { 'Content-Range': 'bytes ' + from + '-' + (it.size - 1) + '/' + it.size }, body: new Uint8Array(buf.slice(from)) });
      if (r.ok) return (await r.json()).id;
      if (r.status === 404 || r.status === 410) expired(it);
      throw new Error('Drive said ' + r.status);
    }
  }
  const r = await fetch(it.url, { method: 'PUT', headers: { 'Content-Type': 'image/jpeg' }, body: new Uint8Array(buf) });
  if (r.ok) return (await r.json()).id;
  if (r.status === 404 || r.status === 410) expired(it);
  throw new Error('Drive said ' + r.status);
}
async function sendPhotos() {
  const ready = (await qAll()).filter(i => i.type === 'photo' && i.url && !i.fileId && (i.next || 0) <= Date.now());
  let k = 0;
  async function lane() {
    while (k < ready.length) {
      const it = ready[k++];
      try {
        it.started = true; await qPut(it);
        it.fileId = await putOne(it);
        it.next = 0; it.err = '';
      } catch (e) {
        backoff(it, e, 'photo upload');
      }
      await qPut(it);
      await refreshQ(); renderBar();
    }
  }
  await Promise.all([lane(), lane(), lane()]);
}
async function reportPhotos() {
  const up = (await qAll()).filter(i => i.type === 'photo' && i.fileId);
  if (!up.length) return;
  try {
    const j = await api('done', { photos: up.map(p => ({ id: p.id, fileId: p.fileId, tapped: p.tapped })) });
    for (const id of j.saved || []) { const it = up.find(p => p.id === id); await qDel(id); if (it) { await confirmItem(it); await logSent(it); } }
  } catch (e) {
    S.lastErr = 'photo report: ' + String(e.message || e);
  }
}

/* ---------- drawing the screen ---------- */
function renderHead() {
  $('#who').textContent = S.meta.user ? 'AGM Crew - ' + S.meta.user : 'AGM Crew';
  const st = $('#stamp');
  st.textContent = S.loading ? 'Updating…' : S.at ? '↻ ' + clock(S.at) : '';
  const din = $('#dayIn');
  if (document.activeElement !== din) din.value = S.day;
  din.min = S.meta.minDay || ''; din.max = S.meta.maxDay || '';
  $('#prevB').disabled = !!(S.meta.minDay && S.day <= S.meta.minDay);
  $('#nextB').disabled = !!(S.meta.maxDay && S.day >= S.meta.maxDay);
  const tabs = $('#tabs'), crews = S.meta.owner ? (S.meta.crews || []) : [];
  if (tabs) {
    tabs.hidden = !crews.length;
    const h = crews.length ? [`<button data-a="tab" data-v="" class="${S.as ? '' : 'on'}">Me</button>`]
      .concat(crews.map(c => `<button data-a="tab" data-v="${esc(c.id)}" class="${S.as === c.id ? 'on' : ''}">${esc(c.label)}</button>`)).join('') : '';
    if (tabs.innerHTML !== h) tabs.innerHTML = h;
  }
}
function crewLabel() { const c = (S.meta.crews || []).find(x => x.id === S.as); return (S.vw && S.vw.label) || (c && c.label) || S.as; }
/** "Last opened 2:14 PM · v1.5 · all sent" - what his phone last told Google (Colby 12/5). */
function seenLine(seen) {
  if (!seen || !seen.t) return 'His phone has not opened the app since tabs were added.';
  const d = new Date(seen.t), when = ymd(d) === today() ? clock(seen.t) : dayLabel(ymd(d)).replace(/,? \d{4}$/, '') + ' ' + clock(seen.t);
  const parts = ['Last opened ' + when];
  if (seen.pv) parts.push('v' + seen.pv + (seen.pv !== VERSION ? ' (older - updates on his next open with signal)' : ''));
  const w = [];
  if (seen.wq) w.push(plural(seen.wq, 'item'));
  if (seen.wp) w.push(plural(seen.wp, 'photo'));
  parts.push(w.length ? w.join(' + ') + ' waiting on his phone' : 'nothing waiting on his phone');
  return parts.join(' · ');
}
function renderBar() {
  const bar = $('#bar');
  if (S.as && KEY && DEPLOY) {
    const mine = S.q.length ? ` <span class="vmine">(yours: sending ${plural(S.q.length, 'item')})</span>` : '';
    bar.className = 'view';
    bar.innerHTML = `<div>Viewing ${esc(crewLabel())}'s app - read only${mine}</div><div class="vsub">${esc(S.vw ? seenLine(S.vw.seen) : 'Loading…')}</div>`;
    return;
  }
  if (!KEY || !DEPLOY) { bar.className = 'bad'; bar.textContent = 'This link is missing its key. Open the link Colby sent you.'; return; }
  if (S.blocked) { bar.className = 'bad'; bar.textContent = 'This link is turned off. Nothing is lost - ask Colby for a new link.'; return; }
  const left = S.q;
  if (!left.length) { bar.className = 'ok'; bar.textContent = 'All sent ✓'; return; }
  const ph = left.filter(i => i.type === 'photo'), held = ph.filter(i => i.hold).length, ops = left.length - ph.length;
  const parts = [];
  if (ops) parts.push(plural(ops, 'item'));
  if (ph.length) parts.push(plural(ph.length, 'photo'));
  const off = navigator.onLine === false;
  bar.className = off ? 'bad' : 'wait';
  bar.textContent = (off ? 'No signal - waiting: ' : 'Sending ') + parts.join(' + ') + '. Safe to leave the app.' +
    (held === ph.length && !ops ? ' (Pick a room or Skip to send.)' : '') +
    (!off && S.lastErr && left.some(i => i.tries > 1) ? ' (' + S.lastErr + ')' : '');
}
function timeBtn(ev, which, canTap) {
  const v = which === 'in' ? ev.tin : ev.tout, label = which === 'in' ? 'Time in' : 'Time out';
  if (v) return `<button class="set" data-a="tedit" data-v="${which}" data-ev="${esc(ev.id)}">${which === 'in' ? 'In' : 'Out'} ${esc(t12(v))}${ev.pend && ev.pend[which] ? ' …' : ' ✓'}<br><small>Change</small></button>`;
  if (canTap) return `<button data-a="t${which}" data-ev="${esc(ev.id)}">${label}<br><small>tap = now</small></button>`;
  return `<button class="alt" data-a="tedit" data-v="${which}" data-ev="${esc(ev.id)}">${label}<br><small>type a time</small></button>`;
}
/* ---------- the job's details, sorted for the crew (job.js) ---------- */
const TYPE_CLASS = { INSTALL: 'ti', MEASURE: 'tm', 'RE MEASURE': 'tm', REMEASURE: 'tm', ASSESS: 'tm', ASSESSMENT: 'tm', ESTIMATE: 'tm', 'SERVICE CALL': 'ts', REPAIR: 'ts' };
const callLink = p => `<a class="tel" href="tel:+1${p.digits}">${esc(p.show)}</a>${p.label && p.label !== 'bus' ? ` <span class="pl">${esc(p.label)}</span>` : ''}`;
function fold(key, summary, inner, cls) {
  return `<details class="${cls || 'fold'}" data-k="${esc(key)}"${S.openDet && S.openDet.has(key) ? ' open' : ''}><summary>${summary}</summary>${inner}</details>`;
}
function jobBody(ev) {
  const lines = ev.lines || [];
  let J;
  try { J = typeof parseJob === 'function' ? parseJob(lines, { callAhead: ev.callAhead || [] }) : null; } catch (e) { J = null; }
  // shown only when the folder holds something (Colby 12/5); counts come from Google's side after the day loads
  const nPhotos = Math.max(S.pc[ev.id] || 0, (ev.photos || 0) + ((ev.pend || {}).photos ? 0 : 0));
  const photosBtn = ev.hasFolder && nPhotos > 0 ? `<button class="jp${J && /INSTALL/.test(J.type) ? ' prime' : ''}" data-a="gallery" data-ev="${esc(ev.id)}">📷 Job photos (${nPhotos})</button>` : '';
  if (!J || (!J.type && !J.main)) {   // not in the usual shape: show it as written
    const shown = typeof crewLines === 'function' ? crewLines(lines) : lines;
    return (shown.length ? `<div class="lines">${shown.map(l => '<div>' + withCalls(l) + '</div>').join('')}</div>` : '') + photosBtn;
  }
  let h = '<div class="job">';
  if (J.type) h += `<span class="jtype ${TYPE_CLASS[J.type] || ''}">${esc(J.type)}</span>`;
  h += `<div class="scope">${withCalls(J.scope)}</div>`;
  let un = null;
  try { un = typeof unitOf === 'function' ? unitOf(ev.where, ev.lines, ev.title) : null; } catch (e) { un = null; }
  J.details.forEach(d => {
    if (un && d.length < 60 && d.toUpperCase().includes(un.label.split(' ').slice(1).join(' '))) return;   // already in the unit badge
    h += `<div class="detail">${withCalls(d)}</div>`;
  });
  const realMats = J.materials.filter(m => !/^materials?:\s*none\.?$/i.test(m));
  if (J.est) h += `<div class="meta">${esc(J.est)}</div>`;
  h += photosBtn;
  if (J.main) {
    const m = J.main;
    h += `<div class="contact"><div class="clabel">Contact</div><div class="cname">${esc(m.name)}${m.org ? ` <span class="corg">${esc(m.org)}</span>` : ''}${m.label && !m.phones.length ? ` <span class="corg">(${esc(m.label)})</span>` : ''}${m.tagged && m.note && m.phones.length ? ` <span class="corg">(${esc(m.note)})</span>` : ''}</div>`;
    if (m.phones.length) h += `<div class="cphones">${m.phones.map(callLink).join('<span class="sep">·</span>')}</div>`;
    else if (m.note) h += `<div class="meta">${esc(m.note)}</div>`;
    if (J.others.length) {
      const allSame = J.others.every(o => o.same);
      const names = J.others.map(o => o.name.split(' ')[0]).slice(0, 3).join(', ');
      const sum = `${plural(J.others.length, 'other contact')}${allSame ? ` (${esc(names)} - same number)` : ''}`;
      const rows = J.others.map(o => `<div class="orow"><span class="oname">${esc(o.name)}</span>${o.label && o.label !== 'contacts' ? ` <span class="corg">(${esc(o.label)})</span>` : ''} ${o.phones.length ? o.phones.map(callLink).join(' ') : `<span class="pl">${esc(o.note || 'no number')}</span>`}${o.same ? ' <span class="pl">same number</span>' : ''}</div>`).join('');
      h += fold(ev.id + ':others', sum, rows, 'fold others');
    }
    h += '</div>';
  }
  if (J.access.length || J.callAhead.length) {
    h += '<div class="access">';
    if (J.access.length) h += `<div class="alabel">Access</div>${J.access.map(a => `<div>${withCalls(a)}</div>`).join('')}`;
    if (J.callAhead.length) h += `<div class="alabel">Call ahead</div>${J.callAhead.map(a => `<div>${withCalls(a)}</div>`).join('')}`;
    h += '</div>';
  }
  if (realMats.length) h += fold(ev.id + ':mats', 'Materials and orders (' + realMats.length + ')', realMats.map(x => `<div class="detail">${esc(x)}</div>`).join(''));
  const shown = typeof crewLines === 'function' ? crewLines(lines) : lines;   // OFFICE: lines never shown (CA2)
  h += fold(ev.id + ':all', 'All job details', `<div class="lines">${shown.map(l => '<div>' + withCalls(l) + '</div>').join('')}</div>`);
  return h + '</div>';
}
function unitBadge(ev) {
  let u = null;
  try { u = typeof unitOf === 'function' ? unitOf(ev.where, ev.lines, ev.title) : null; } catch (e) { u = null; }
  return u ? `<div class="unit"><span class="ubadge">${esc(u.label)}</span>${u.place ? ` <span class="uplace">${esc(u.place)}</span>` : ''}</div>` : '';
}
/** Crew tab: what he entered, shown without buttons (read only - Colby 12/5). */
function roLine(ev) {
  const c = ev.close;
  let h = `<div class="ro"><span><b>In</b> ${ev.tin ? esc(t12(ev.tin)) : '—'}</span><span><b>Out</b> ${ev.tout ? esc(t12(ev.tout)) : '—'}</span>`;
  if (c) {
    const bits = [];
    if (c.why && c.why.length) bits.push(c.why.join(', '));
    if (c.needs && c.needs.length) bits.push('needs ' + c.needs.join(', '));
    if (c.hours != null || c.men != null) bits.push([c.hours != null ? c.hours + ' h' : '', c.men != null ? c.men + ' men' : ''].filter(String).join(', '));
    if (c.note) bits.push(c.note);
    if (bits.length) h += `<div class="ronote"><b>Close-out:</b> ${esc(bits.join(' · '))}</div>`;
  }
  return h + '</div>';
}
function card(ev, isToday, isPast) {
  const c = ev.close, p = ev.pend || {};
  const needs = ev.tout && !c;
  const chips = [];
  if (c) chips.push(`<span class="chip ${c.result === 'Done' ? 'g' : c.result === 'Partly' ? 'y' : 'r'}">${esc(c.result === 'Partly' ? 'Partly done' : c.result)}${p.close ? ' …' : ''}</span>`);
  if (needs) chips.push('<span class="chip y">Needs a close-out</span>');
  const nph = (ev.photos || 0) + (p.photos || 0);
  if (nph) chips.push(`<span class="chip">${plural(nph, 'photo')}${p.photos ? ' (' + p.photos + ' sending)' : ''}</span>`);
  if (ev.notes) chips.push(`<span class="chip">${plural(ev.notes, 'note')}${p.notes ? ' …' : ''}</span>`);
  if (!ev.hasFolder) chips.push('<span class="chip">No photo folder</span>');
  const noRoom = (ev.noRoom || 0) + (p.noRoom || 0);
  const future = !isToday && !isPast;
  return `<div class="card${c ? ' closed' : needs ? ' needs' : ''}" id="c-${esc(ev.id)}">
    <div class="top"><span class="stop">${ev.stop}</span><div><div class="when">${esc(t12(ev.start))}${ev.end ? ' – ' + esc(t12(ev.end)) : ''}</div><h2>${esc(ev.title)}</h2>${unitBadge(ev)}</div></div>
    ${ev.where ? `<a class="where" data-map="${esc(ev.where)}" href="${esc(mapsLink(ev.where))}" target="_blank" rel="noopener">📍 ${esc(ev.where)}</a>` : ''}
    ${jobBody(ev)}
    ${chips.length ? `<div class="chips">${chips.join('')}</div>` : ''}
    ${S.as ? (future ? '' : roLine(ev)) : `<div class="btns">
      ${future ? '' : timeBtn(ev, 'in', isToday) + timeBtn(ev, 'out', isToday)}
      ${future ? '' : `<button class="${c ? 'set' : ''}" data-a="close" data-ev="${esc(ev.id)}">${c ? 'Close-out ✓<br><small>Change</small>' : 'Close-out'}</button>`}
      ${future ? '' : `<button class="alt" data-a="note" data-ev="${esc(ev.id)}">Note for the office</button>`}
      <label class="btn alt cam">📷 Take photo<input type="file" accept="image/*" capture="environment" data-ev="${esc(ev.id)}"></label>
      <label class="btn alt">🖼️ Add photos<input type="file" accept="image/*" multiple data-ev="${esc(ev.id)}"></label>
      ${future ? `<button class="alt wide" data-a="note" data-ev="${esc(ev.id)}">Note for the office</button>` : ''}
    </div>`}
    ${noRoom && !S.as ? `<button class="link" data-a="roomlater" data-ev="${esc(ev.id)}">${plural(noRoom, 'photo')} ${noRoom === 1 ? 'has' : 'have'} no room - add one</button>` : ''}
  </div>`;
}
function renderMain() {
  const m = $('#main');
  const v = view();
  const t = today(), isToday = S.day === t, isPast = S.day < t;
  let h = `<div class="dayname">${esc(dayLabel(S.day))}${isToday ? ' - Today' : ''}</div>`;
  if (S.meta.owner && !S.as && KEY && DEPLOY) h += '<button class="nearbyB" data-a="nearby">📍 Nearby measures</button>';
  if (!KEY || !DEPLOY) { m.innerHTML = '<div class="msg">This link is missing its key.<br>Open the link Colby sent you, then add it to your home screen.</div>'; return; }
  if (!v) {
    h += `<div class="msg">${S.err ? 'No signal - this day has not been loaded on this phone yet.<br><small>' + esc(S.err) + '</small>' : 'Loading the calendar…'}</div>`;
  } else {
    if (S.err) h += `<div class="flag">No signal - showing the calendar from ${esc(clock(S.at))}.</div>`;
    if (S.as && S.vw) {
      if (S.vw.maxDay && S.day > S.vw.maxDay) h += `<div class="flag gray">${esc(crewLabel())} can't see this day yet - his app shows through ${esc(dayLabel(S.vw.maxDay))}.</div>`;
      else if (S.vw.minDay && S.day < S.vw.minDay) h += `<div class="flag gray">${esc(crewLabel())} can't see this day - more than 60 days back.</div>`;
    }
    const jobs = v.events.filter(e => e.job);
    const needs = jobs.filter(e => e.tout && !e.close);
    if (needs.length) h += `<div class="flag">Needs a close-out:${needs.map(e => `<button data-a="goto" data-ev="${esc(e.id)}">Stop ${e.stop} - ${esc(e.title)}</button>`).join('')}</div>`;
    if (!v.events.length) h += '<div class="msg">Nothing on the calendar this day.</div>';
    v.events.forEach(e => {
      h += e.job ? card(e, isToday, isPast)
        : `<div class="row"><b>${esc(t12(e.start))}${e.end ? ' – ' + esc(t12(e.end)) : ''}</b> ${esc(e.title)}${e.where ? ' · <a data-map="' + esc(e.where) + '" href="' + esc(mapsLink(e.where)) + '" target="_blank" rel="noopener">' + esc(e.where) + '</a>' : ''}</div>`;
    });
  }
  const sentToday = S.log.filter(l => ymd(new Date(l.t)) === t);
  if (!S.as) h += `<details class="sent"${S.openLog ? ' open' : ''}><summary>Sent today: ${sentToday.length} ✓</summary>${sentToday.length ? sentToday.map(l => `<div>${esc(clock(l.t))} - ${esc(l.d)}</div>`).join('') : '<div>Nothing sent yet today.</div>'}</details>`;
  h += `<p class="ver">AGM Crew App ${VERSION}${navigator.standalone || matchMedia('(display-mode: standalone)').matches ? '' : ' - open it from the home-screen icon, not the browser'}</p>`;
  m.innerHTML = h;
}
function render() { renderHead(); renderBar(); renderMain(); }

/* ---------- job photos viewer (Colby 12/5: see the job's photos before an install) ---------- */
S.thumbs = new Map(); S.big = new Map();
async function openGallery(ev) {
  const s = { type: 'gallery', evId: ev.id, title: ev.title, files: null, err: '', view: null };
  openSheet(s);
  try {
    const j = await api('photos', { eventId: ev.id }, 45000);
    if (S.sheet !== s) return;
    s.files = j.files || [];
    renderSheet();
    loadThumbs(s);
  } catch (e) {
    if (S.sheet !== s) return;
    s.err = navigator.onLine === false ? 'No signal - job photos need signal to load.' : 'Could not load the photos (' + (e.message || e) + '). Try again in a moment.';
    renderSheet();
  }
}
async function loadThumbs(s) {
  const need = s.files.map(f => f.id).filter(id => !S.thumbs.has(id));
  for (let i = 0; i < need.length; i += 12) {
    if (S.sheet !== s) return;
    try {
      const j = await api('thumbs', { eventId: s.evId, ids: need.slice(i, i + 12), size: 400 }, 60000);
      (j.thumbs || []).forEach(t => {
        if (!t.data) return;
        S.thumbs.set(t.id, t.data);
        const im = document.querySelector('#sheet img[data-id="' + t.id + '"]');
        if (im) im.src = t.data;
      });
    } catch (e) { /* the rest stay grey; reopening tries again */ }
  }
}
async function loadBig(s, i) {
  const f = s.files[i];
  if (!f || S.big.has(f.id)) return;
  try {
    const j = await api('thumbs', { eventId: s.evId, ids: [f.id], size: 1600 }, 60000);
    const t = (j.thumbs || [])[0];
    if (!t || !t.data) return;
    S.big.set(f.id, t.data);
    while (S.big.size > 10) S.big.delete(S.big.keys().next().value);   // keep the phone's memory small
    if (S.sheet === s && s.view === i) { const im = $('#gbig'); if (im) im.src = t.data; }
  } catch (e) { /* the small picture stays */ }
}
function galleryHtml(s) {
  let h = `<div class="actions top"><button class="alt" data-a="cancel">Close</button></div><h3>Job photos</h3><div class="sub">${esc(s.title)}</div>`;
  if (!s.files) return h + `<div class="msg">${s.err ? esc(s.err) : 'Loading the photos…'}</div>`;
  if (!s.files.length) return h + '<div class="msg">No photos in this job\'s folder yet.</div>';
  if (s.view != null) {
    const f = s.files[s.view];
    return h + `<div class="gv"><img id="gbig" alt="" src="${S.big.get(f.id) || S.thumbs.get(f.id) || ''}"></div>
      <div class="gname">${esc(f.where || 'Job folder')} · ${esc(f.name)}${f.pdf ? ' (scan, first page)' : ''} - ${s.view + 1} of ${s.files.length}</div>
      <div class="actions"><button class="alt" data-a="gprev" ${s.view ? '' : 'disabled'}>‹ Prev</button><button class="alt" data-a="gback">All photos</button><button class="alt" data-a="gnext" ${s.view < s.files.length - 1 ? '' : 'disabled'}>Next ›</button></div>`;
  }
  let last = null, grid = '';
  s.files.forEach((f, i) => {
    const w = f.where || 'Job folder';
    if (w !== last) { grid += (last == null ? '' : '</div>') + `<div class="gh">${esc(w)}</div><div class="gal">`; last = w; }
    grid += `<button class="gi" data-a="gview" data-v="${i}"><img data-id="${esc(f.id)}" alt="" src="${S.thumbs.get(f.id) || ''}">${f.pdf ? '<span>Scan</span>' : ''}</button>`;
  });
  return h + `<div class="meta">${plural(s.files.length, 'photo')} · tap one to see it full size</div>` + grid + '</div>';
}

/* ---------- Nearby measures (owner - Colby 12/5: who to call when running early) ---------- */
function miles(a, b) {
  const R = 3958.8, r = x => x * Math.PI / 180;
  const dLat = r(b.lat - a.lat), dLng = r(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
const daysSince = d => d ? Math.max(0, Math.round((toDate(today()) - toDate(d)) / 864e5)) : null;
async function openNearby() {
  const s = { type: 'nearby', data: null, err: '', sort: 'near', pos: null, posErr: '', scope: (await kvGet('nbScope')) || 'mine' };
  const c = await kvGet('nearby');
  if (c) s.data = c;
  openSheet(s);
  if (navigator.geolocation) {
    navigator.geolocation.getCurrentPosition(p => { s.pos = { lat: p.coords.latitude, lng: p.coords.longitude }; if (S.sheet === s) renderSheet(); },
      e => { s.posErr = e && e.code === 1 ? 'Location is off for this app - sorted by waiting longest.' : 'Could not find where you are - sorted by waiting longest.'; if (!s.pos) s.sort = 'old'; if (S.sheet === s) renderSheet(); },
      { enableHighAccuracy: false, timeout: 12000, maximumAge: 120000 });
  } else { s.posErr = 'This phone does not share its location - sorted by waiting longest.'; s.sort = 'old'; }
  try {
    const j = await api('nearby', {}, 60000);
    s.data = { from: j.from, to: j.to, jobs: j.jobs || [], at: j.at || Date.now() };
    kvSet('nearby', s.data);
  } catch (e) {
    s.err = navigator.onLine === false ? 'No signal' : String(e.message || e);
  }
  if (S.sheet === s) renderSheet();
}
function nearbyHtml(s) {
  let h = `<div class="actions top"><button class="alt" data-a="cancel">Close</button></div><h3>Nearby measures</h3>`;
  const d = s.data;
  h += `<div class="sub">${s.scope === 'mine' ? 'Your calendar' : 'Every crew'} · ${d ? esc(dayLabel(d.from)) + ' - ' + esc(dayLabel(d.to)) : 'next 3 weeks'}</div>`;
  h += `<div class="seg"><button data-a="nscope" data-v="mine" aria-pressed="${s.scope === 'mine'}">Mine</button><button data-a="nscope" data-v="all" aria-pressed="${s.scope === 'all'}">All crews</button></div>`;
  h += `<div class="seg"><button data-a="nsort" data-v="near" aria-pressed="${s.sort === 'near'}"${s.pos ? '' : ' disabled'}>Nearest</button><button data-a="nsort" data-v="old" aria-pressed="${s.sort === 'old'}">Waiting longest</button></div>`;
  if (s.posErr && !s.pos) h += `<div class="meta">${esc(s.posErr)}</div>`;
  else if (!s.pos) h += '<div class="meta">Finding where you are…</div>';
  if (s.err) h += `<div class="flag">${esc(s.err)}${d ? ' - showing the list from ' + esc(clock(d.at)) : ''}.</div>`;
  if (!d) return h + `<div class="msg">${s.err ? 'Nearby needs signal the first time.' : 'Loading every crew\'s measures…'}</div>`;
  const list = d.jobs.filter(j => s.scope === 'all' || j.mine).map(j => {
    const waitFrom = j.received || j.booked;
    return Object.assign({}, j, { mi: s.pos && j.lat != null ? miles(s.pos, j) : null, wait: daysSince(waitFrom) });
  });
  if (s.sort === 'near' && s.pos) list.sort((a, b) => (a.mi == null) - (b.mi == null) || a.mi - b.mi || (b.wait || 0) - (a.wait || 0));
  else list.sort((a, b) => (b.wait == null ? -1 : b.wait) - (a.wait == null ? -1 : a.wait) || (a.date < b.date ? -1 : 1));
  if (!list.length) return h + `<div class="msg">No measures on ${s.scope === 'mine' ? 'your calendar' : 'any crew calendar'} in the next 3 weeks.</div>`;
  const nAsk = list.filter(j => j.asks && (j.asks.req.length || j.asks.avail.length)).length;
  h += `<div class="meta">${plural(list.length, 'measure')}${nAsk ? ` · <b class="askn">${nAsk} with a customer request</b>` : ''} · miles are straight-line, not drive time</div>`;
  list.forEach(j => {
    let J = null;
    try { J = typeof parseJob === 'function' ? parseJob(j.lines || [], {}) : null; } catch (e) { J = null; }
    let u = null;
    try { u = typeof unitOf === 'function' ? unitOf(j.where, j.lines, j.title) : null; } catch (e) { u = null; }
    const w = j.wait == null ? '' : j.received ? `Received ${esc(dayLabel(j.received))} · <b>${plural(j.wait, 'day')}</b>` : `Booked ${esc(dayLabel(j.booked))} · ${plural(j.wait, 'day')} <span class="pl">(no received date on the ticket)</span>`;
    h += `<div class="nb">
      <div class="nbtop"><span class="nbmi">${j.mi == null ? (j.lat == null ? 'no map point' : '-') : j.mi < 10 ? j.mi.toFixed(1) + ' mi' : Math.round(j.mi) + ' mi'}</span><span class="nbwhen">${esc(dayLabel(j.date))} ${esc(t12(j.start))} · ${esc(j.crews.join(' + '))}</span></div>
      <div class="nbtitle">${esc(j.title)}</div>
      ${u ? `<div class="unit"><span class="ubadge">${esc(u.label)}</span>${u.place ? ` <span class="uplace">${esc(u.place)}</span>` : ''}</div>` : ''}
      ${J && J.scope ? `<div class="nbscope">${withCalls(J.scope)}</div>` : ''}
      ${w ? `<div class="nbwait">${w}</div>` : ''}
      ${j.asks && (j.asks.req.length || j.asks.avail.length) ? `<div class="nbask"><div class="alabel">⚠ Customer asked for a day - check before calling</div>${j.asks.req.map(l => /^customer unavailable/i.test(l) ? `<div><b>Unavailable:</b> ${esc(l.replace(/^customer unavailable:?\s*/i, ''))}</div>` : `<div><b>Requested:</b> ${esc(l.replace(/^fixed\s*[–-]?\s*(customer requested)?:?\s*/i, '').replace(/^customer requested:?\s*/i, ''))}</div>`).join('')}${j.asks.avail.map(l => `<div class="nbnote">Note: ${esc(l)}</div>`).join('')}</div>` : ''}
      ${J && J.main ? `<div class="nbc"><b>${esc(J.main.name)}</b> ${J.main.phones.map(callLink).join(' ')}</div>` : ''}
      ${j.where ? `<a class="where" data-map="${esc(j.where)}" href="${esc(mapsLink(j.where))}" target="_blank" rel="noopener">📍 ${esc(j.where)}</a>` : ''}
      ${fold('nb:' + j.id, 'All job details', `<div class="lines">${(j.lines || []).map(l => '<div>' + withCalls(l) + '</div>').join('')}</div>`)}
    </div>`;
  });
  return h + '<div class="meta">To pull one into today, tell Claude in chat (one line is enough).</div>';
}

/* ---------- the pop-up sheets ---------- */
function openSheet(s) { S.sheet = s; renderSheet(); }
function closeSheet() {
  const s = S.sheet;
  S.sheet = null; $('#sheet').hidden = true; $('#sheet').innerHTML = '';
  if (s && s.type === 'room' && !s.later) releaseBatch(s.batch, '');   // closed without a room = Skip
}
function pickBtns(list, chosen, act) {
  return list.map(r => `<button data-a="${act}" data-v="${esc(r)}" aria-pressed="${chosen.includes(r)}">${esc(r)}</button>`).join('');
}
function renderSheet() {
  const s = S.sheet, el = $('#sheet');
  if (!s) { el.hidden = true; el.innerHTML = ''; return; }
  let h = '';
  if (s.type === 'close') {
    const notDone = s.result && s.result !== 'Done';
    h = `<h3>Close-out</h3><div class="sub">${esc(s.title)}</div>
      <div class="pick big">${['Done', 'Partly', 'Not done'].map(r => `<button data-a="result" data-v="${r}" aria-pressed="${s.result === r}">${r}</button>`).join('')}</div>
      ${notDone ? `<label class="lb">Why</label><div class="pick">${pickBtns(S.meta.reasons, s.why, 'why')}</div>
        <label class="lb">Return trip needs</label><div class="pick">${pickBtns(S.meta.needs, s.needs, 'needs')}</div>
        <label class="lb">About how long</label><div class="step"><button class="alt" data-a="hrs" data-v="-0.5">−</button><span class="v">${s.hours} hr${s.hours === 1 ? '' : 's'}</span><button class="alt" data-a="hrs" data-v="0.5">+</button></div>
        <label class="lb">How many men</label><div class="step"><button class="alt" data-a="men" data-v="-1">−</button><span class="v">${s.men}</span><button class="alt" data-a="men" data-v="1">+</button></div>` : ''}
      <label class="lb" for="txt">Notes</label><textarea id="txt" placeholder="What was done, what is left, anything the office should know">${esc(s.note)}</textarea>
      <div class="actions"><button class="alt" data-a="cancel">Cancel</button><button data-a="sendclose" ${s.result ? '' : 'disabled'}>Send</button></div>`;
  } else if (s.type === 'note') {
    h = `<h3>Note for the office</h3><div class="sub">${esc(s.title)}<br>Emailed to Colby, Doris and Pam.</div>
      <textarea id="txt" placeholder="Type the note">${esc(s.note)}</textarea>
      <div class="actions"><button class="alt" data-a="cancel">Cancel</button><button data-a="sendnote">Send</button></div>`;
  } else if (s.type === 'time') {
    h = `<h3>${s.which === 'in' ? 'Time in' : 'Time out'}</h3><div class="sub">${esc(s.title)}<br>${esc(dayLabel(s.day))}</div>
      <input type="time" id="tval" value="${esc(s.value)}">
      <div class="actions"><button class="alt" data-a="cancel">Cancel</button><button data-a="savetime">Save</button></div>`;
  } else if (s.type === 'nearby') {
    h = nearbyHtml(s);
  } else if (s.type === 'gallery') {
    h = galleryHtml(s);
  } else if (s.type === 'room') {
    // Paperwork first (CA16): a photo of the road copy or measure sheet is named "[ticket] - Road copy - [date] - 01"
    // and the evening wrap-up reads and files it like a scan.
    const isPaper = r => PAPER.some(p => p.toLowerCase() === String(r).toLowerCase());
    const rooms = S.meta.rooms.concat((S.myRooms || []).filter(r => !S.meta.rooms.includes(r))).filter(r => !isPaper(r));
    h = `<h3>Which room?</h3><div class="sub">${esc(s.title)}${s.later ? '<br>For the photos that have no room.' : ''}</div>
      <div class="pick paper">${PAPER.map(r => `<button data-a="room" data-v="${esc(r)}">📄 ${esc(r)}</button>`).join('')}</div>
      <div class="pick">${rooms.map(r => `<button data-a="room" data-v="${esc(r)}">${esc(r)}</button>`).join('')}</div>
      <div class="typed"><input type="text" id="roomTxt" placeholder="Other room" maxlength="30" autocomplete="off"><button data-a="roomtyped">Use</button></div>
      ${s.later ? '' : '<div class="prog" id="prog"></div>'}
      <div class="actions"><button class="alt" data-a="${s.later ? 'cancel' : 'skip'}">${s.later ? 'Cancel' : 'Skip'}</button></div>`;
  }
  el.innerHTML = '<div class="pane' + (s.type === 'gallery' || s.type === 'nearby' ? ' full' : '') + '" role="dialog">' + h + '</div>';
  el.hidden = false;
  if (s.type === 'room' && !s.later) progress(s.batch);
}

/* ---------- taps ---------- */
async function onTap(a, v, evId, el) {
  const ev = evId ? evById(evId) : null;
  const s = S.sheet;
  if (S.as && /^(tin|tout|tedit|close|note|roomlater)$/.test(a)) { toast('Crew tabs are read only'); return; }
  switch (a) {
    case 'prev': return goDay(shiftDay(S.day, -1));
    case 'next': return goDay(shiftDay(S.day, 1));
    case 'today': return goDay(today());
    case 'refresh': return loadDay(S.day);
    case 'nearby': return openNearby();
    case 'nsort': { if (s && s.type === 'nearby') { s.sort = v; renderSheet(); } return; }
    case 'nscope': { if (s && s.type === 'nearby') { s.scope = v; kvSet('nbScope', v); renderSheet(); } return; }
    case 'tab': {
      if ((v || '') === S.as) return;
      S.as = v || ''; S.vw = null; S.pc = S.pc || {};
      window.scrollTo && window.scrollTo(0, 0);
      return goDay(S.day);
    }
    case 'goto': { const c = document.getElementById('c-' + evId); if (c) c.scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
    case 'tin': case 'tout': {
      if (!ev) return;
      const which = a === 'tin' ? 'in' : 'out', now = hhmmNow();
      return addItem(ev, { kind: 'time', which, time: now, changed: false }, (which === 'in' ? 'Time in ' : 'Time out ') + t12(now));
    }
    case 'tedit': if (ev) openSheet({ type: 'time', evId: ev.id, title: ev.title, which: v, day: S.day, value: (v === 'in' ? ev.tin : ev.tout) || hhmmNow() }); return;
    case 'savetime': {
      const val = ($('#tval') || {}).value || '';
      if (!/^\d{1,2}:\d{2}/.test(val)) { toast('Pick a time first'); return; }
      const e2 = evById(s.evId); const keep = s;
      closeSheet();
      if (e2 && keep.day === S.day) return addItem(e2, { kind: 'time', which: keep.which, time: val.slice(0, 5), changed: true }, (keep.which === 'in' ? 'Time in ' : 'Time out ') + t12(val));
      return;
    }
    case 'close': {
      if (!ev) return;
      const c = ev.close || {};
      return openSheet({ type: 'close', evId: ev.id, title: ev.title, result: c.result || '', why: (c.why || []).slice(), needs: (c.needs || []).slice(),
        hours: c.hours || 1, men: c.men || 2, note: c.note || '' });
    }
    case 'result': s.result = v; return renderSheet();
    case 'why': case 'needs': { const L = s[a]; const i = L.indexOf(v); if (i >= 0) L.splice(i, 1); else L.push(v); return renderSheet(); }
    case 'hrs': s.hours = Math.min(10, Math.max(0.5, s.hours + Number(v))); return renderSheet();
    case 'men': s.men = Math.min(6, Math.max(1, s.men + Number(v))); return renderSheet();
    case 'sendclose': {
      if (!s.result) return;
      const e2 = evById(s.evId); const k = s;
      closeSheet();
      if (!e2) return;
      const done = k.result === 'Done';
      const fill = S.day === today() && !e2.tout ? hhmmNow() : null;   // closing out today with no Time out: now is the Time out
      return addItem(e2, { kind: 'closeout', result: k.result, why: done ? [] : k.why, needs: done ? [] : k.needs, hours: done ? null : k.hours,
        men: done ? null : k.men, note: k.note.trim(), fillOut: fill }, 'Close-out (' + k.result + ')');
    }
    case 'note': if (ev) openSheet({ type: 'note', evId: ev.id, title: ev.title, note: '' }); return;
    case 'sendnote': {
      const text = s.note.trim();
      if (!text) { toast('Type the note first'); return; }
      const e2 = evById(s.evId); closeSheet();
      if (e2) return addItem(e2, { kind: 'note', note: text }, 'Note');
      return;
    }
    case 'room': case 'roomtyped': {
      const room = a === 'room' ? v : (($('#roomTxt') || {}).value || '').trim().replace(/[\/\\:*?"<>|]/g, ' ').replace(/\s+/g, ' ').slice(0, 30);
      if (!room) { toast('Type the room first'); return; }
      if (a === 'roomtyped') { S.myRooms = [room].concat((S.myRooms || []).filter(r => r !== room)).slice(0, 12); kvSet('myRooms', S.myRooms); }
      const k = s; S.sheet = null; renderSheet();
      if (k.later) return roomLater(k.evId, room);
      toast('Room: ' + room);
      return releaseBatch(k.batch, room);
    }
    case 'skip': closeSheet(); return;
    case 'cancel': closeSheet(); return;
    case 'roomlater': if (ev) openSheet({ type: 'room', evId: ev.id, title: ev.title, later: true }); return;
    case 'gallery': if (ev) return openGallery(ev); return;
    case 'gview': s.view = Number(v); renderSheet(); return loadBig(s, s.view);
    case 'gprev': case 'gnext': {
      s.view = Math.min(s.files.length - 1, Math.max(0, s.view + (a === 'gnext' ? 1 : -1)));
      renderSheet(); loadBig(s, s.view); if (a === 'gnext') loadBig(s, s.view + 1); return;
    }
    case 'gback': s.view = null; renderSheet(); return;
  }
}
document.addEventListener('click', e => {
  // iPhone: open the Google Maps app itself (a web link from a home-screen app stays in the browser);
  // if the app is not installed, Google Maps opens in the browser after a moment.
  const map = e.target.closest('a[data-map]');
  if (map && /iPhone|iPad|iPod/.test(navigator.userAgent)) {
    e.preventDefault();
    const q = map.dataset.map;
    let left = false;
    const gone = () => { left = true; };
    document.addEventListener('visibilitychange', gone, { once: true });
    window.addEventListener('pagehide', gone, { once: true });
    location.href = 'comgooglemaps://?q=' + encodeURIComponent(q);
    setTimeout(() => { if (!left && document.visibilityState === 'visible') window.open(mapsLink(q), '_blank'); }, 1500);
    return;
  }
  if (e.target.id === 'sheet') { closeSheet(); return; }   // tapped outside the pane
  const el = e.target.closest('[data-a]');
  if (!el || el.disabled) return;
  if (el.tagName === 'SUMMARY') return;
  e.preventDefault();
  onTap(el.dataset.a, el.dataset.v, el.dataset.ev, el).catch(err => toast('Problem: ' + (err.message || err)));
});
document.addEventListener('input', e => { if (e.target.id === 'txt' && S.sheet) S.sheet.note = e.target.value; });
document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'roomTxt') { e.preventDefault(); onTap('roomtyped'); } });
document.addEventListener('toggle', e => {
  const t = e.target;
  if (!t.classList) return;
  if (t.classList.contains('sent')) S.openLog = t.open;
  if (t.dataset && t.dataset.k) { S.openDet = S.openDet || new Set(); if (t.open) S.openDet.add(t.dataset.k); else S.openDet.delete(t.dataset.k); }
}, true);
document.addEventListener('change', e => {
  if (e.target.id === 'dayIn') { goDay(e.target.value); return; }
  const inp = e.target.closest('input[type=file][data-ev]');
  if (!inp) return;
  const ev = evById(inp.dataset.ev);
  const files = Array.from(inp.files || []);
  inp.value = '';
  if (ev && files.length) addPhotos(ev, files).catch(err => toast('Problem with photos: ' + (err.message || err)));
});

// Swipe left / right on a full-size photo = Next / Prev (Colby 12/7); the buttons stay.
let swipe0 = null;
document.addEventListener('touchstart', e => {
  swipe0 = (e.touches.length === 1 && e.target.closest && e.target.closest('.gv')) ? { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() } : null;
}, { passive: true });
document.addEventListener('touchend', e => {
  const s0 = swipe0; swipe0 = null;
  if (!s0 || !e.changedTouches || !e.changedTouches.length) return;
  const dx = e.changedTouches[0].clientX - s0.x, dy = e.changedTouches[0].clientY - s0.y;
  if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.5 || Date.now() - s0.t > 800) return;
  const b = document.querySelector(`#sheet [data-a="${dx < 0 ? 'gnext' : 'gprev'}"]`);
  if (b && !b.disabled) b.click();
}, { passive: true });

// Pick up where it left off whenever the app comes back.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  pump();
  const t = today();
  if (S.lastToday && S.lastToday !== t && S.day === S.lastToday) { S.lastToday = t; goDay(t); return; }   // the app sat open overnight
  S.lastToday = t;
  if (Date.now() - S.at > 30000) loadDay(S.day);
});
window.addEventListener('online', () => { renderBar(); loadDay(S.day); pump(); });
window.addEventListener('offline', () => renderBar());
window.addEventListener('pageshow', () => pump());
setInterval(() => { if (document.visibilityState === 'visible' && !S.loading && Date.now() - S.at > 110000) loadDay(S.day); }, 30000);

/* ---------- start ---------- */
(async function start() {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  S.lastToday = today();
  try {
    S.meta = (await kvGet('meta')) || S.meta;
    S.log = (await kvGet('log')) || [];
    S.myRooms = (await kvGet('myRooms')) || [];
    S.pc = (await kvGet('pc')) || {};
    const c = await kvGet('day:' + S.day);
    if (c) { S.data = c.data; S.at = c.at; }
    // photos left waiting for a room when the app was closed go with no room (a room can be added after)
    for (const it of await qAll()) if (it.type === 'photo' && it.hold) { it.hold = false; await qPut(it); }
    await refreshQ();
  } catch (e) {
    S.err = 'Phone storage problem: ' + (e.message || e);
  }
  render();
  if (!KEY || !DEPLOY) return;
  pump();
  await loadDay(S.day);
  loadDay(shiftDay(S.day, 1), true);   // tomorrow ready on the phone too
})();
