// AGM Crew App v2.16 (12/30/2026) - the phone page. v2.15 12/30/2026, v2.14 12/30/2026, v2.13 12/29/2026, v2.12 12/28/2026, v2.11 12/27/2026, v2.10 12/26/2026, v2.9 12/24/2026, v2.8 12/23/2026, v2.7 12/23/2026, v2.6 12/22/2026, v2.5 12/21/2026, v2.4.1 12/16/2026, v2.4 12/15/2026, v2.3.1 12/15/2026, v2.3 12/14/2026, v2.2 12/12/2026, v2.1 12/9/2026, v2.0 12/7/2026, v1.0 12/5/2026.
// Every tap is saved on the phone first and sent in the background. Anything not sent yet is
// finished the next time the app is opened. An item leaves the phone only after Google confirms it.
'use strict';

const VERSION = '2.16';
const DOCS = ['Measure sheet', 'Road copy', 'Other'];   // what a scan is (v2.0 - replaces the paperwork photo buttons)
const UNDO_MS = window.__agmUndo || 5000;   // Undo window: a tap waits this long on the phone before it is sent (Colby 12/7)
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

// v2.1 (Colby 12/9): messages show at the top and taps go straight through them - nothing ever covers a button.
// Undo is no longer in this message: it sits on the Time in / Time out button, or in a line at the top of the screen.
function toast(msg) {
  noteTap('App said: ' + msg);
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toast.h); toast.h = setTimeout(() => { t.hidden = true; }, 3000);
}
/* ---------- Undo (v2.1, Colby 12/9): never in the way of the next tap ---------- */
const hrsLabel = h => h < 1 ? Math.round(h * 60) + ' min' : h + ' hr' + (h === 1 ? '' : 's');
const HRS = [0.5, 0.75].concat(Array.from({ length: 19 }, (x, i) => 1 + i * 0.5));   // 30 min, 45 min, 1 hr, 1.5 ... 10 (Colby 12/9)
function undoFor(evId, which) { return (S.undos || []).find(u => u.inline && u.evId === evId && u.which === which && u.until > Date.now()); }
/** The latest Undo as a line at the top. On the main screen a saved time shows it on its own button instead;
    on a sheet (e.g. "Close out now?" right after Time out) the line shows it too, so it is never hidden. */
function undoLine(inSheet) {
  const u = (S.undos || []).filter(x => (inSheet || !x.inline) && x.until > Date.now()).slice(-1)[0];
  return u ? `<div class="undoline" data-u="${esc(u.id)}">✓ ${esc(u.label)} saved <button data-a="undo" data-v="${esc(u.id)}">Undo</button></div>` : '';
}
/** When an Undo runs out: take it off the screen without redrawing it (a redraw would close the keyboard or a camera). */
function expireUndo(id) {
  const u = (S.undos || []).find(x => x.id === id);
  S.undos = (S.undos || []).filter(x => x.id !== id);
  document.querySelectorAll('.undoline').forEach(el => { if (el.dataset.u === id) el.remove(); });
  if (u && u.inline) document.querySelectorAll('button[data-a="undo"]').forEach(b => {
    if (b.dataset.v !== id) return;
    const ev = evById(u.evId);
    if (!ev) { b.remove(); return; }
    const box = document.createElement('div');
    box.innerHTML = timeBtn(ev, u.which, S.day === today());
    if (box.firstElementChild) b.replaceWith(box.firstElementChild);
  });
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
  q: [], sheet: null, lastErr: '', lastConfirm: 0, log: [], batches: {}, pc: {},
  open: null, listY: 0, herePos: null, hereAt: 0, hereNo: {}, urls: new Map()
};
async function refreshQ() { S.q = await qAll(); }
/** Where a day is kept on the phone: his own days as before; the owner's crew tabs apart. */
const dk = (day, as) => 'day:' + (as ? 'as:' + as + ':' : '') + day;
const READ_ONLY_OK = ['day', 'photos', 'counts', 'thumbs', 'find'];
/** Told to Google with each day load so the owner can see what this phone last did. */
function phoneState() {
  const ph = S.q.filter(i => i.type === 'photo').length;
  return { pv: VERSION, wq: S.q.length - ph, wp: ph };
}

/* ---------- talking to Google ---------- */
async function api(action, body, ms, keep) {   // keep: the send may finish after the app is left (small bodies only)
  const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = setTimeout(() => ctl && ctl.abort(), ms || 30000);
  try {
    const r = await fetch(API, {
      method: 'POST',
      body: JSON.stringify(Object.assign(S.as && READ_ONLY_OK.indexOf(action) >= 0 ? { as: S.as } : {}, body, { a: action, k: KEY })),
      redirect: 'follow', keepalive: !!keep, signal: ctl ? ctl.signal : undefined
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
    // v2.3.1 (Colby 12/15): an answer with no day or no job list is never used - it blanked the day and
    // every tap then failed ("v.events.find"). The phone keeps what it had and asks again.
    if (!/^\d{4}-\d{2}-\d{2}$/.test(j.day || '') || !Array.isArray(j.events)) {
      S.odd = { at: Date.now(), keys: Object.keys(j).slice(0, 8).join(', ') };
      kvSet('odd', S.odd);
      const e = new Error('Google sent an incomplete answer'); e.odd = true; throw e;
    }
    S.oddTries = 0;
    S.meta ={ user: j.user, owner: j.owner, minDay: j.minDay, maxDay: j.maxDay, rooms: j.rooms || [], reasons: j.reasons || [], needs: j.needs || [], crews: j.crews || [], find: !!j.find, newq: !!j.newq, fix: !!j.fix, meas: !!j.meas, fuel: !!j.fuel, admin: !!j.admin };
    await kvSet('meta', S.meta);
    await kvSet(dk(j.day, as), { data: j, at: Date.now() });
    if (S.as === as) {
      if (as) S.vw = j.view || null;
      if (!prefetch && j.day !== day && S.day === day) S.day = j.day;   // Google kept the day inside his range
      if (j.day === S.day) { S.data = j; S.at = Date.now(); S.err = ''; }
      refreshCounts(j, as);
      if (!as && !prefetch) setTimeout(() => checkHere(), 500);
      if (!prefetch) setTimeout(() => { loadAdds(); loadFuel(); loadLooks(); }, 1500);   // the measuring list, ready before he loses signal
    }
    if (asked < S.lastConfirm && !prefetch && !as) setTimeout(() => loadDay(S.day, true).then(() => showCached()), 300);
  } catch (e) {
    const msg = String(e.message || e);
    if (as && /crew tab is turned off/i.test(msg) && S.as === as) { S.as = ''; S.vw = null; toast(msg); S.loading = false; return goDay(S.day); }
    if (e && e.odd) {   // quietly ask again (twice at most), still showing the calendar it had
      if (!prefetch && S.as === as && (S.oddTries = (S.oddTries || 0) + 1) <= 2) setTimeout(() => { if (!S.loading) loadDay(S.day); }, 4000);
    } else if (!prefetch && S.as === as) S.err = msg;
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
    if (it.nq) return;   // a new quote's photos are not this job's (v2.8)
    if (pending && it.tray) { ev.pend.tray = (ev.pend.tray || 0) + 1; return; }   // in the tray: not sent until Send (Colby 12/7)
    if (pending) { ev.pend.photos = (ev.pend.photos || 0) + 1; if (!it.room && !it.hold && !it.pdf) ev.pend.noRoom = (ev.pend.noRoom || 0) + 1; }
    else { ev.photos = (ev.photos || 0) + 1; if (!it.room && !it.pdf) ev.noRoom = (ev.noRoom || 0) + 1; ev.mine = (ev.mine || 0) + 1; }
    return;
  }
  if (it.kind === 'time') {
    ev[it.which === 'out' ? 'tout' : 'tin'] = it.clear ? '' : it.time;
    ev[it.which === 'out' ? 'toutE' : 'tinE'] = !!it.changed;
    ev[it.which === 'out' ? 'toutBy' : 'tinBy'] = it.clear ? '' : S.meta.user;
    if (pending) ev.pend[it.which] = true;
  } else if (it.kind === 'closeout' && it.result === 'Removed') {   // taken back (v2.0.1)
    ev.close = null;
    if (pending) ev.pend.close = false;
  } else if (it.kind === 'closeout') {
    ev.close = { result: it.result, kind: it.closeKind || '', why: it.why, needs: it.needs, hours: it.hours, men: it.men, note: it.note,
      reason: it.reason ? it.reason + (it.detail ? ' - ' + it.detail : '') : '', next: it.nextStep || '', asked: it.asked || '' };
    if (it.fillOut && !ev.tout && it.result !== 'Canceled') { ev.tout = it.fillOut; ev.toutBy = S.meta.user; if (pending) ev.pend.out = true; }
    if (pending) ev.pend.close = true;
    if (it.crewNote) { ev.jnotes = ev.jnotes || []; if (!ev.jnotes.some(n => n.id === it.id + ':job')) ev.jnotes.push({ text: it.crewNote, by: '', id: it.id + ':job', pend: pending }); }
  } else if (it.kind === 'note' && it.ntype === 'Job') {   // a job note: stays with the job, not emailed (Colby 12/7)
    ev.jnotes = ev.jnotes || [];
    if (!ev.jnotes.some(n => n.id === it.id)) ev.jnotes.push({ text: it.note, by: '', id: it.id, pend: pending });
  } else if (it.kind === 'note') {
    ev.notes = (ev.notes || 0) + 1;
    if (pending) ev.pend.notes = (ev.pend.notes || 0) + 1;
  } else if (it.kind === 'newquote') {
    ev.newq = ev.newq || [];
    if (!ev.newq.some(q => q.what.toLowerCase() === it.what.toLowerCase())) ev.newq.push({ what: it.what, measured: it.measured === 'yes' ? 'All measured' : 'Needs a measure visit', pend: pending });
  } else if (it.kind === 'fix') {   // sent by mistake (v2.10): off this job, and onto the right one
    const less = (e, k, n) => { e[k] = Math.max(0, (e[k] || 0) - n); };
    const to = it.to && data.events.find(e => e.id === it.to), n = it.photoIds.length;
    less(ev, 'photos', n); less(ev, 'mine', n); less(ev, 'noRoom', it.noRoom || 0);
    if (to) { to.photos = (to.photos || 0) + n; to.mine = (to.mine || 0) + n; to.noRoom = (to.noRoom || 0) + (it.noRoom || 0); }
    if (pending) ev.pend.fix = (ev.pend.fix || 0) + n;
  } else if (it.kind === 'room') {
    if (!it.photoIds || !it.photoIds.length) ev.noRoom = 0; else ev.noRoom = Math.max(0, (ev.noRoom || 0) - it.photoIds.length);
  }
}
async function confirmItem(it, res) {
  S.lastConfirm = Date.now();
  if (res && res.fixed) return;   // Colby already fixed it: his stays, and findAnswer says so (v2.16)
  const c = await kvGet('day:' + it.day);
  if (c) { applyItem(c.data, it, false); await kvSet('day:' + it.day, c); if (it.day === S.day) S.data = c.data; }
}
function view() {
  if (!S.data || !Array.isArray(S.data.events)) return null;   // v2.3.1: never a day without its job list
  const v = JSON.parse(JSON.stringify(S.data));
  if (S.as) return v;   // a crew tab shows only what reached Google from his phone
  S.q.filter(i => i.day === S.day).sort((a, b) => (a.tapped < b.tapped ? -1 : 1)).forEach(i => applyItem(v, i, true));
  return v;
}

/* ---------- saving a tap ---------- */
function base(ev) { return { day: S.day, eventId: ev.id, ticket: ev.ticket || '', job: ev.title || '' }; }
async function addItem(ev, fields, msg, noUndo) {
  const it = Object.assign({ id: uid(), type: 'op', tapped: new Date().toISOString(), tries: 0, next: noUndo ? 0 : Date.now() + UNDO_MS }, base(ev), fields);
  await qPut(it);
  await refreshQ();
  render();
  if (msg && noUndo) toast(msg + ' - saved on the phone');
  else if (msg) {   // v2.1: the Undo goes on the button (times) or in a line at the top - never over the screen
    S.undos = (S.undos || []).filter(u => u.until > Date.now());
    S.undos.push({ id: it.id, evId: ev.id, which: fields.kind === 'time' ? fields.which : '', inline: fields.kind === 'time' && !!fields.time, label: msg, until: Date.now() + UNDO_MS });
    setTimeout(() => expireUndo(it.id), UNDO_MS + 150);
    renderMain(); if (S.sheet) renderSheet();
  }
  pump();
  return it;
}
/** Undo (Colby 12/7): the tap waits UNDO_MS on the phone before it is sent, so Undo just takes it back. */
async function undo(id) {
  const all = await qAll();
  const it = all.find(i => i.id === id);
  const u = (S.undos || []).find(x => x.id === id);
  S.undos = (S.undos || []).filter(x => x.id !== id);
  if (!it || it.left || flying.has(id)) { toast('Already sent - use Change to fix it'); render(); return; }   // v2.2: sent when he left the app
  await qDel(id);
  if (it.kind === 'fuel') { S.fuelDraft = { at: Date.now(), truck: it.truck, other: !fuelTruck(it.truck), where: it.where, wherePicked: true, miles: String(it.miles), start: String(it.start), end: String(it.end), gallons: it.where === 'shop' ? '' : String(it.gallons), note: it.note, late: it.day + it.time < today() + '00:00', day: it.day, time: it.time }; kvSet('fuelDraft', S.fuelDraft).catch(() => {}); await receiptBack(id); }   // back on the form, to fix a number
  // a Time out or close-out taken back: the "Close out now?" / "Next stop" screen that followed it goes too
  if (S.sheet && u && S.sheet.evId === u.evId && /^(askclose|next|order)$/.test(S.sheet.type)) closeSheet();
  await refreshQ(); render(); if (S.sheet) renderSheet();
  toast('Undone');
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

/* Photos go into a tray first (Colby 12/7): pick a room for each one, remove any, add more, then Send.
   Nothing uploads until Send. A tray left unsent stays on the phone and shows on the job. */
async function addPhotos(ev, files, nq) {   // nq: the new quote they are for (v2.8), else the job's own tray
  const list = Array.from(files || []);
  if (!list.length) return;
  const b = base(ev), tapped = new Date().toISOString();
  let s = S.sheet && S.sheet.type === (nq ? 'nq' : 'tray') && S.sheet.evId === ev.id ? S.sheet : null;
  if (nq && !s) s = openNewQuote(ev);
  if (!s) { s = { type: 'tray', evId: ev.id, title: ev.title, day: S.day, sel: new Set(), ready: 0, total: 0 }; openSheet(s); }
  s.total += list.length;
  const draw = () => { if (nq) nqPhotosDraw(s); else renderSheet(); };   // the form keeps the keyboard up while photos get ready
  draw();
  let bad = 0;
  for (let n = 0; n < list.length; n++) {
    const f = list[n];
    try {
      const orig = await readBuf(f);
      let out, taken;
      try {
        const small = await shrink(f);
        const d = detailsSeg(orig, exifRead(orig), f);
        out = insertSeg(d.seg, small); taken = d.taken;
      } catch (e) {
        out = orig;   // could not shrink it here: send the photo as it is
        taken = exifRead(orig).taken || exifTime(f.lastModified ? new Date(f.lastModified) : new Date());
      }
      const it = Object.assign({ id: uid(), type: 'photo', room: '', hold: true, tray: true, taken,
        size: out.byteLength, kb: Math.round(out.byteLength / 1024), tapped, tries: 0, next: 0, url: '', fileId: '', linkN: 0, started: false }, b, nq ? { nq } : {});
      await photoPut(it, out);
      if (!nq) s.sel.add(it.id);
    } catch (e) { bad++; }
    s.ready++;
    await refreshQ();
    if (S.sheet === s) draw(); else render();
  }
  if (bad) toast(plural(bad, 'photo') + ' could not be read - please pick ' + (bad === 1 ? 'it' : 'them') + ' again');
}
/** Job visits only: he can say which photos are for a measure, so they go in the Measure folder (v2.12, Colby 12/28). */
const canMark = ev => !!(S.meta.meas && ev && ev.kind !== 'Measure');
const trayItems = (evId, day) => S.q.filter(i => i.type === 'photo' && i.tray && !i.nq && i.eventId === evId && i.day === (day || S.day));
async function trayUrl(id) {
  if (S.urls.has(id)) return S.urls.get(id);
  const buf = await bGet(id);
  if (!buf || typeof Blob === 'undefined' || !URL.createObjectURL) return '';
  const u = URL.createObjectURL(new Blob([buf], { type: 'image/jpeg' }));
  S.urls.set(id, u);
  return u;
}
function dropUrl(id) { const u = S.urls.get(id); if (u) { try { URL.revokeObjectURL(u); } catch (e) { /* fine */ } S.urls.delete(id); } }
function trayHtml(s) {
  const items = trayItems(s.evId, s.day);
  [...s.sel].forEach(id => { if (!items.some(i => i.id === id)) s.sel.delete(id); });
  const rooms = S.meta.rooms.concat((S.myRooms || []).filter(r => !S.meta.rooms.includes(r)));
  let h = `<h3>Photos - ${plural(items.length, 'photo')}</h3><div class="sub">${esc(s.title)}</div>`;
  if (s.ready < s.total) h += `<div class="prog">Getting photos ready: ${s.ready} of ${s.total}…</div>`;
  h += `<div class="meta">Tap photos to pick them, then tap a room. Nothing is sent until you tap Send.</div>`;
  h += `<div class="seg"><button data-a="tsel" data-v="all">Pick all</button><button data-a="tsel" data-v="none">Pick none</button></div>`;
  h += '<div class="tray">' + items.map(i => `<div class="ti${s.sel.has(i.id) ? ' on' : ''}"><button class="tpick" data-a="tpick" data-v="${esc(i.id)}"><img data-u="${esc(i.id)}" alt="" src="${esc(S.urls.get(i.id) || '')}"><span class="troom">${i.meas ? '📐 ' : ''}${esc(i.room || (i.meas ? 'Measure' : 'No room'))}</span>${s.sel.has(i.id) ? '<span class="tchk">✓</span>' : ''}</button><button class="tdel" data-a="tdel" data-v="${esc(i.id)}" aria-label="Remove">✕</button></div>`).join('') + '</div>';
  const nSel = items.filter(i => s.sel.has(i.id)).length;
  const ev = evById(s.evId);
  if (canMark(ev)) {
    const on = m => nSel && items.every(i => !s.sel.has(i.id) || !!i.meas === m);
    h += `<label class="lb">Job or measure?${nSel ? ' For the ' + (nSel === items.length ? 'photos' : plural(nSel, 'picked photo')) : ''}</label>`;
    if (/\b(re-?)?measure\b/i.test((ev.lines || [])[0] || '')) h += '<div class="meta">The notes say something gets measured on this visit. Mark those as Measure photos.</div>';
    h += `<div class="pick two">${[['', 'Job photos'], ['1', 'Measure photos']].map(([v, l]) => `<button data-a="tmeas" data-v="${v}" aria-pressed="${!!on(!!v)}"${nSel ? '' : ' disabled'}>${l}</button>`).join('')}</div>`;
  }
  h += `<label class="lb">${nSel ? 'Room for the ' + (nSel === items.length ? 'photos' : plural(nSel, 'picked photo')) : 'Tap photos above to pick them, then a room'}</label>`;
  h += `<div class="pick">${rooms.map(r => `<button data-a="troom" data-v="${esc(r)}"${nSel ? '' : ' disabled'}>${esc(r)}</button>`).join('')}<button data-a="troom" data-v=""${nSel ? '' : ' disabled'}>No room</button></div>`;
  h += `<div class="typed"><input type="text" id="roomTxt" placeholder="Other room" maxlength="30" autocomplete="off"><button data-a="troomtyped"${nSel ? '' : ' disabled'}>Use</button></div>`;
  h += `<div class="btns two"><label class="btn alt">📷 Take more<input type="file" accept="image/*" capture="environment" data-ev="${esc(s.evId)}"></label><label class="btn alt">🖼️ Add more<input type="file" accept="image/*" multiple data-ev="${esc(s.evId)}"></label></div>`;
  if (S.meta.newq && items.length && s.ready >= s.total) h += `<button class="link" data-a="nqfromtray" data-ev="${esc(s.evId)}">Not for this job? Move ${nSel && nSel < items.length ? 'the ' + plural(nSel, 'picked photo') : items.length === 1 ? 'it' : 'them'} to a New quote</button>`;
  h += `<div class="actions"><button class="alt" data-a="cancel">Later</button><button data-a="tsend"${items.length && s.ready >= s.total ? '' : ' disabled'}>Send ${items.length ? plural(items.length, 'photo') : ''}</button></div>`;
  setTimeout(() => items.forEach(i => { if (!S.urls.has(i.id)) trayUrl(i.id).then(u => { const im = document.querySelector('#sheet img[data-u="' + i.id + '"]'); if (im && u) im.src = u; }); }), 0);
  return h;
}
async function traySend(s) {
  await refreshQ();
  const items = trayItems(s.evId, s.day);
  if (S.sheet === s) closeSheet();
  for (const it of items) { it.tray = false; it.hold = false; await qPut(it); dropUrl(it.id); }
  await refreshQ(); render();
  toast(plural(items.length, 'photo') + ' sending - safe to leave the app');
  pump();
}
/** Adding a room later: photos still on the phone get it directly; photos already sent are renamed by Google. */
async function roomLater(evId, room) {
  await refreshQ();
  let sentAlready = false;
  for (const it of S.q.filter(i => i.type === 'photo' && i.day === S.day && i.eventId === evId && !i.room && !i.hold && !i.nq)) {
    if (!it.url && !it.fileId) { it.room = room; await qPut(it); } else sentAlready = true;
  }
  const ev = evById(evId);
  if (ev && ((S.data && ((S.data.events || []).find(e => e.id === evId) || {}).noRoom) || sentAlready)) await addItem(ev, { kind: 'room', room, photoIds: [] });
  await refreshQ(); render(); pump();
}

/* ---------- New quote (v2.8, Colby 12/23) ----------
   On a scheduled job the customer asks for something else to be priced. Its photos and scans are kept apart from the
   job's own (they carry nq), Google puts them in their own NEW QUOTE folder, and Colby gets an email. What he typed is
   kept on the phone as a draft until Send, so a call or a closed app loses nothing. */
const NQ_ASKED = ['Customer on the ticket', 'Homeowner or tenant', 'Someone else'];
const cleanName = v => String(v || '').replace(/[\/\\:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 30).trim();   // the same rule as Google's side
const nqItems = id => S.q.filter(i => i.type === 'photo' && i.tray && i.nq === id);
const nqKey = (evId, day) => (day || S.day) + '|' + evId;
/** The unsent new quote on a job, if there is one (also when only its photos are left on the phone). */
function nqDraft(evId, day) {
  const d = (S.nqd || {})[nqKey(evId, day)];
  if (d && (d.what || d.note || d.who || d.measured || d.asked || nqItems(d.id).length)) return d;
  const p = S.q.find(i => i.type === 'photo' && i.tray && i.nq && i.eventId === evId && i.day === (day || S.day));
  return p ? { id: p.nq } : null;
}
function nqKeep(s) {
  S.nqd = S.nqd || {};
  S.nqd[nqKey(s.evId, s.day)] = { id: s.id, what: s.what, measured: s.measured, asked: s.asked, who: s.who, note: s.note };
  return kvSet('nqd', S.nqd).catch(() => {});
}
function nqDrop(s) { if (S.nqd) delete S.nqd[nqKey(s.evId, s.day)]; return kvSet('nqd', S.nqd || {}).catch(() => {}); }
function openNewQuote(ev) {
  const d = nqDraft(ev.id) || {};
  const s = { type: 'nq', evId: ev.id, title: ev.title, day: S.day, id: d.id || uid(), what: d.what || '', measured: d.measured || '', asked: d.asked || '', who: d.who || '', note: d.note || '',
    sent: (ev.newq || []).map(q => q.what), ready: 0, total: 0 };
  openSheet(s);
  return s;
}
function nqPhotosHtml(s) {
  const items = nqItems(s.id);
  let h = s.ready < s.total ? `<div class="prog">Getting photos ready: ${s.ready} of ${s.total}…</div>` : '';
  if (items.length) h += '<div class="tray">' + items.map(i => `<div class="ti">${i.pdf ? `<span class="tpick nqdoc">📄<span class="troom">${esc(i.room)}</span></span>` : `<span class="tpick"><img data-u="${esc(i.id)}" alt="" src="${esc(S.urls.get(i.id) || '')}"></span>`}<button class="tdel" data-a="nqdel" data-v="${esc(i.id)}" aria-label="Remove">✕</button></div>`).join('') + '</div>';
  setTimeout(() => items.forEach(i => { if (!i.pdf && !S.urls.has(i.id)) trayUrl(i.id).then(u => { const im = document.querySelector('#sheet img[data-u="' + i.id + '"]'); if (im && u) im.src = u; }); }), 0);
  return h;
}
/** Only the photos are redrawn, so the keyboard stays up while he types. */
function nqPhotosDraw(s) {
  if (S.sheet !== s) return;
  if (picking()) { S.dirtySheet = true; return; }
  const box = $('#nqph'), send = $('#nqsend');
  if (!box) return renderSheet();
  box.innerHTML = nqPhotosHtml(s);
  if (send) send.disabled = s.ready < s.total;
}
function nqHtml(s) {
  const other = s.asked && s.asked !== NQ_ASKED[0], press = (list, v, act) => list.map(([k, w]) => `<button data-a="${act}" data-v="${esc(k)}" aria-pressed="${v === k}">${esc(w)}</button>`).join('');
  return `<h3>➕ New quote</h3><div class="sub">Asked for while on: ${esc(s.title)}<br>For something that is <b>not on this ticket</b>. The photos stay apart from this job and Colby gets an email. Close out this job as usual.</div>
    <label class="lb" for="nqwhat">What is it for?</label><input type="text" id="nqwhat" placeholder="e.g. Front porch, Guest bath mirror" maxlength="30" value="${esc(s.what)}" autocomplete="off" autocapitalize="sentences">
    ${s.sent.length ? `<div class="hint">Already sent from this job - tap to add to it:</div><div class="pick">${s.sent.map(w => `<button data-a="nqname" data-v="${esc(w)}" aria-pressed="${s.what === w}">${esc(w)}</button>`).join('')}</div>` : ''}
    <label class="lb">Photos and measure sheet</label>
    <div class="btns two nqb"><label class="btn alt cam">📷 Take photo<input type="file" accept="image/*" capture="environment" data-ev="${esc(s.evId)}" data-nq="${esc(s.id)}"></label><label class="btn alt">🖼️ Add photos<input type="file" accept="image/*" multiple data-ev="${esc(s.evId)}" data-nq="${esc(s.id)}"></label>
    <button class="alt wide" data-a="nqscan">📄 Scan the measure sheet</button></div>
    <div id="nqph">${nqPhotosHtml(s)}</div>
    <label class="lb">Is it measured?</label><div class="pick two">${press([['yes', 'All measured'], ['visit', 'Needs a measure visit']], s.measured, 'nqmeas')}</div>
    <label class="lb">Who asked for it?</label><div class="pick">${press(NQ_ASKED.map(a => [a, a]), s.asked, 'nqask')}</div>
    ${other ? `<input type="text" id="nqwho" placeholder="Name and phone number" maxlength="120" value="${esc(s.who)}" autocomplete="off">` : ''}
    <label class="lb" for="txt">Notes <span class="pl">(sizes, glass type, what they want - no prices)</span></label><textarea id="txt" class="short" maxlength="2000">${esc(s.note)}</textarea>${TALK}
    <div class="actions"><button class="alt" data-a="nqlater">Later</button><button id="nqsend" data-a="nqsend"${s.ready < s.total ? ' disabled' : ''}>Send</button></div>
    ${nqDraft(s.evId, s.day) ? '<button class="link danger" data-a="nqdiscard">Throw this new quote away</button>' : ''}`;
}
async function nqSend(s) {
  if (s.ready < s.total) return;
  let what = cleanName(s.what);
  if (!what) { toast('Type what the new quote is for'); return; }
  what = s.sent.find(w => w.toLowerCase() === what.toLowerCase()) || what.charAt(0).toUpperCase() + what.slice(1);
  if (!s.measured) { toast('Tap All measured or Needs a measure visit'); return; }
  if (!s.asked) { toast('Tap who asked for it'); return; }
  const other = s.asked !== NQ_ASKED[0];
  if (other && !s.who.trim()) { toast('Type their name and phone number'); return; }
  await refreshQ();
  const items = nqItems(s.id), ev = evById(s.evId);
  if (s.measured === 'yes' && !items.length && !s.note.trim()) { toast('Add the measure sheet, or type the sizes in the notes'); return; }
  if (!ev || S.day !== s.day || S.sheet !== s) return;
  const scans = items.filter(i => i.pdf).length;
  const op = Object.assign({ id: s.id, type: 'op', kind: 'newquote', what, measured: s.measured, asked: s.asked, who: other ? s.who.trim() : '', note: s.note.trim(),
    photos: items.length - scans, scans, tapped: new Date().toISOString(), tries: 0, next: 0 }, base(ev));
  closeSheet();
  await tx('q', 'readwrite', t => {   // all together: the phone never holds half of it
    const q = t.objectStore('q'); q.put(op);
    items.forEach(i => q.put(Object.assign(i, { tray: false, hold: false, nqWhat: what })));
  });
  await nqDrop(s);
  items.forEach(i => dropUrl(i.id));
  await refreshQ(); render();
  toast('New quote saved' + (navigator.onLine === false ? ' - it sends when you have signal' : ' - sending to Colby'));
  pump();
}
async function nqDiscard(s) {
  for (const i of nqItems(s.id)) { await qDel(i.id); dropUrl(i.id); }
  await nqDrop(s);
  if (S.sheet === s) closeSheet();
  await refreshQ(); render();
}
/** Photos taken with the job's own button that belong to a new quote: the picked ones, or all of them. */
async function nqFromTray(ev, s) {
  const all = trayItems(ev.id), some = all.filter(i => s.sel.has(i.id)), id = (nqDraft(ev.id) || {}).id || uid();
  for (const i of some.length ? some : all) { i.nq = id; i.room = ''; i.meas = false; await qPut(i); }
  S.nqd = S.nqd || {};
  if (!S.nqd[nqKey(ev.id)]) S.nqd[nqKey(ev.id)] = { id };
  await refreshQ(); render();
  openNewQuote(ev);
}

/* ---------- Scan (Colby 12/7): the camera, then crop, straighten and clean like a scanner -> one PDF ---------- */
/** Width and height from a JPEG's frame header (null if not found). */
function jpegSize(buf) {
  const v = new DataView(buf);
  if (v.byteLength < 4 || v.getUint16(0) !== 0xFFD8) return null;
  let o = 2;
  while (o < v.byteLength - 9) {
    const m = v.getUint16(o);
    if ((m & 0xFF00) !== 0xFF00) break;
    if (m >= 0xFFC0 && m <= 0xFFCF && m !== 0xFFC4 && m !== 0xFFC8 && m !== 0xFFCC) return { h: v.getUint16(o + 5), w: v.getUint16(o + 7) };
    o += 2 + v.getUint16(o + 2);
  }
  return null;
}
/** A PDF with one JPEG per page, each fitted to a letter page. pages: [{buf: ArrayBuffer (JPEG), w, h}] */
function pdfFromJpegs(pages) {
  const enc = t => { const b = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) b[i] = t.charCodeAt(i) & 255; return b; };   // PDF text is plain ASCII
  const parts = [], offs = [];
  let len = 0;
  const push = b => { parts.push(b); len += b.length; };
  push(enc('%PDF-1.4\n%âãÏÓ\n'));
  const n = pages.length, objs = 2 + n * 3;
  const obj = (k, body) => { offs[k] = len; push(enc(k + ' 0 obj\n')); body.forEach(push); push(enc('\nendobj\n')); };
  obj(1, [enc('<< /Type /Catalog /Pages 2 0 R >>')]);
  obj(2, [enc('<< /Type /Pages /Count ' + n + ' /Kids [' + pages.map((p, i) => (3 + i * 3) + ' 0 R').join(' ') + '] >>')]);
  pages.forEach((p, i) => {
    const pg = 3 + i * 3, ct = pg + 1, im = pg + 2;
    const W = 612, H = 792, m = 18;
    const sc = Math.min((W - 2 * m) / p.w, (H - 2 * m) / p.h);
    const dw = (p.w * sc).toFixed(2), dh = (p.h * sc).toFixed(2), x = ((W - p.w * sc) / 2).toFixed(2), y = ((H - p.h * sc) / 2).toFixed(2);
    obj(pg, [enc('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + W + ' ' + H + '] /Resources << /XObject << /Im' + i + ' ' + im + ' 0 R >> >> /Contents ' + ct + ' 0 R >>')]);
    const cs = 'q ' + dw + ' 0 0 ' + dh + ' ' + x + ' ' + y + ' cm /Im' + i + ' Do Q';
    obj(ct, [enc('<< /Length ' + cs.length + ' >>\nstream\n' + cs + '\nendstream')]);
    const bytes = new Uint8Array(p.buf);
    obj(im, [enc('<< /Type /XObject /Subtype /Image /Width ' + p.w + ' /Height ' + p.h + ' /ColorSpace /' + (p.gray ? 'DeviceGray' : 'DeviceRGB') + ' /BitsPerComponent 8 /Filter /DCTDecode /Length ' + bytes.length + ' >>\nstream\n'), bytes, enc('\nendstream')]);
  });
  const xref = len;
  let x = 'xref\n0 ' + (objs + 1) + '\n0000000000 65535 f \n';
  for (let k = 1; k <= objs; k++) x += String(offs[k]).padStart(10, '0') + ' 00000 n \n';
  push(enc(x + 'trailer\n<< /Size ' + (objs + 1) + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n'));
  const out = new Uint8Array(len);
  let o = 0;
  parts.forEach(b => { out.set(b, o); o += b.length; });
  return out.buffer;
}
function loadImg(url) {
  return new Promise((res, rej) => {
    const img = new Image();
    const t = setTimeout(() => rej(new Error('slow')), IMG_WAIT);
    img.onload = () => { clearTimeout(t); res(img); };
    img.onerror = () => { clearTimeout(t); rej(new Error('unreadable')); };
    img.src = url;
  });
}
const canDraw = () => { try { const c = document.createElement('canvas'); return !!(c.getContext && c.getContext('2d')); } catch (e) { return false; } };
/** Where the sheet of paper is: the largest bright area (paper is lighter than what it lies on). Corners as 0-1. */
function findPaper(img) {
  const inset = [[0.05, 0.05], [0.95, 0.05], [0.95, 0.95], [0.05, 0.95]];
  try {
    const S0 = 200, sc = S0 / Math.max(img.naturalWidth, img.naturalHeight);
    const w = Math.max(8, Math.round(img.naturalWidth * sc)), h = Math.max(8, Math.round(img.naturalHeight * sc));
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d'); g.drawImage(img, 0, 0, w, h);
    const d = g.getImageData(0, 0, w, h).data;
    const gray = new Float32Array(w * h), hist = new Array(256).fill(0);
    for (let i = 0; i < w * h; i++) { const v = (d[i * 4] * 0.299 + d[i * 4 + 1] * 0.587 + d[i * 4 + 2] * 0.114) | 0; gray[i] = v; hist[v]++; }
    let sum = 0, sumB = 0, wB = 0, best = 0, th = 128;   // Otsu
    for (let i = 0; i < 256; i++) sum += i * hist[i];
    for (let i = 0; i < 256; i++) {
      wB += hist[i]; if (!wB) continue;
      const wF = w * h - wB; if (!wF) break;
      sumB += i * hist[i];
      const mB = sumB / wB, mF = (sum - sumB) / wF, between = wB * wF * (mB - mF) * (mB - mF);
      if (between > best) { best = between; th = i; }
    }
    const lab = new Int32Array(w * h).fill(-1);
    let bestN = 0, bestId = -1, id = 0;
    const qx = new Int32Array(w * h);
    for (let i = 0; i < w * h; i++) {
      if (lab[i] >= 0 || gray[i] <= th) continue;
      let head = 0, tail = 0, n = 0; qx[tail++] = i; lab[i] = id;
      while (head < tail) {
        const k = qx[head++]; n++;
        const x = k % w, y = (k / w) | 0;
        const nb = [x > 0 ? k - 1 : -1, x < w - 1 ? k + 1 : -1, y > 0 ? k - w : -1, y < h - 1 ? k + w : -1];
        for (const j of nb) if (j >= 0 && lab[j] < 0 && gray[j] > th) { lab[j] = id; qx[tail++] = j; }
      }
      if (n > bestN) { bestN = n; bestId = id; }
      id++;
    }
    if (bestN < w * h * 0.15 || bestN > w * h * 0.97) return inset;
    let tl = [0, 0, 1e9], tr = [0, 0, -1e9], br = [0, 0, -1e9], bl = [0, 0, 1e9];
    for (let i = 0; i < w * h; i++) {
      if (lab[i] !== bestId) continue;
      const x = i % w, y = (i / w) | 0;
      if (x + y < tl[2]) tl = [x, y, x + y];
      if (x + y > br[2]) br = [x, y, x + y];
      if (x - y > tr[2]) tr = [x, y, x - y];
      if (x - y < bl[2]) bl = [x, y, x - y];
    }
    return [tl, tr, br, bl].map(p => [Math.min(1, Math.max(0, p[0] / (w - 1))), Math.min(1, Math.max(0, p[1] / (h - 1)))]);
  } catch (e) { return inset; }
}
/** 3x3 homography that maps the unit square's corners (0,0)(1,0)(1,1)(0,1) to the four points. */
function squareTo(q) {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q;
  const dx1 = x1 - x2, dx2 = x3 - x2, dy1 = y1 - y2, dy2 = y3 - y2, sx = x0 - x1 + x2 - x3, sy = y0 - y1 + y2 - y3;
  let g = 0, hh = 0;
  if (sx || sy) { const den = dx1 * dy2 - dx2 * dy1; g = (sx * dy2 - dx2 * sy) / den; hh = (dx1 * sy - sx * dy1) / den; }
  return [x1 - x0 + g * x1, x3 - x0 + hh * x3, x0, y1 - y0 + g * y1, y3 - y0 + hh * y3, y0, g, hh];
}
/** Straighten the page inside the corners and clean it up (white paper, dark ink). Returns {buf (JPEG), w, h, gray}. */
async function scanPage(img, corners) {
  const MAXS = 2200, ss = Math.min(1, MAXS / Math.max(img.naturalWidth, img.naturalHeight));
  const sw = Math.round(img.naturalWidth * ss), sh = Math.round(img.naturalHeight * ss);
  const src = document.createElement('canvas'); src.width = sw; src.height = sh;
  const sg = src.getContext('2d'); sg.drawImage(img, 0, 0, sw, sh);
  const sd = sg.getImageData(0, 0, sw, sh).data;
  const q = corners.map(p => [p[0] * (sw - 1), p[1] * (sh - 1)]);
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  let W = (dist(q[0], q[1]) + dist(q[3], q[2])) / 2, H = (dist(q[0], q[3]) + dist(q[1], q[2])) / 2;
  const k = Math.min(1, 1700 / Math.max(W, H)); W = Math.max(50, Math.round(W * k)); H = Math.max(50, Math.round(H * k));
  const M = squareTo(q);
  const gray = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    const v = y / (H - 1);
    for (let x = 0; x < W; x++) {
      const u = x / (W - 1), den = M[6] * u + M[7] * v + 1;
      const px = (M[0] * u + M[1] * v + M[2]) / den, py = (M[3] * u + M[4] * v + M[5]) / den;
      const ix = Math.min(sw - 1, Math.max(0, Math.round(px))), iy = Math.min(sh - 1, Math.max(0, Math.round(py)));
      const o = (iy * sw + ix) * 4;
      gray[y * W + x] = sd[o] * 0.299 + sd[o + 1] * 0.587 + sd[o + 2] * 0.114;
    }
  }
  // paper brightness around each point (a coarse, blurred copy) - dividing by it removes shadows and uneven light
  const bs = 24, bw = Math.ceil(W / bs), bh = Math.ceil(H / bs), bg = new Float32Array(bw * bh);
  for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
    let mx = 0; const vals = [];
    for (let y = by * bs; y < Math.min(H, by * bs + bs); y += 3) for (let x = bx * bs; x < Math.min(W, bx * bs + bs); x += 3) vals.push(gray[y * W + x]);
    vals.sort((a, b) => a - b); mx = vals[Math.floor(vals.length * 0.9)] || 255;
    bg[by * bw + bx] = Math.max(60, mx);
  }
  const out = document.createElement('canvas'); out.width = W; out.height = H;
  const og = out.getContext('2d'), od = og.createImageData(W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const fx = Math.min(bw - 1.001, Math.max(0, x / bs - 0.5)), fy = Math.min(bh - 1.001, Math.max(0, y / bs - 0.5));
    const x0 = Math.floor(fx), y0 = Math.floor(fy), ax = fx - x0, ay = fy - y0;
    const x1 = Math.min(bw - 1, x0 + 1), y1 = Math.min(bh - 1, y0 + 1);
    const b = bg[y0 * bw + x0] * (1 - ax) * (1 - ay) + bg[y0 * bw + x1] * ax * (1 - ay) + bg[y1 * bw + x0] * (1 - ax) * ay + bg[y1 * bw + x1] * ax * ay;
    let v = gray[y * W + x] / b * 255;
    v = (v - 70) * 255 / (235 - 70);
    v = v < 0 ? 0 : v > 255 ? 255 : v;
    const o = (y * W + x) * 4; od.data[o] = od.data[o + 1] = od.data[o + 2] = v; od.data[o + 3] = 255;
  }
  og.putImageData(od, 0, 0);
  const blob = await new Promise(r => out.toBlob(r, 'image/jpeg', 0.72));
  if (!blob) throw new Error('could not save the page');
  return { buf: await readBuf(blob), w: W, h: H, gray: false };
}
async function openScan(ev, nq) {
  const J = (() => { try { return parseJob(ev.lines || [], {}); } catch (e) { return null; } })();
  const measure = ev.kind === 'Measure' || (J && /MEASURE|ASSESS|ESTIMATE/.test(J.type || ''));
  openSheet({ type: 'scan', evId: ev.id, title: ev.title, day: S.day, pages: [], step: 'list', nq: nq || '', doc: nq || measure ? 'Measure sheet' : 'Road copy', other: '', measure, busy: false });
}
/** A picture for the scan: find the paper, then let the man move the corners. */
async function scanShot(s, file) {
  s.busy = true; renderSheet();
  let url = '';
  try { url = URL.createObjectURL(file); } catch (e) { url = ''; }
  let img = null;
  try { img = url && canDraw() ? await loadImg(url) : null; } catch (e) { img = null; }
  s.cur = { file, url, img, corners: img ? findPaper(img) : null };
  s.step = img ? 'crop' : 'list';
  s.busy = false;
  if (!img) await scanUse(s);   // this phone cannot straighten it here: keep the picture as it is (fallback)
  else renderSheet();
}
async function scanUse(s) {
  const c = s.cur; if (!c) return;
  s.busy = true; renderSheet();
  let page = null;
  try { if (c.img) page = await scanPage(c.img, c.corners); } catch (e) { page = null; }
  if (!page) {   // plain photo of the page (the fallback)
    try {
      const orig = await readBuf(c.file);
      let buf = orig;
      try { buf = await shrink(c.file); } catch (e) { buf = orig; }
      const sz = jpegSize(buf) || { w: 1200, h: 1600 };
      page = { buf, w: sz.w, h: sz.h, gray: false, plain: true };
    } catch (e) { toast('Could not read that picture - try again'); }
  }
  try { URL.revokeObjectURL(c.url); } catch (e) { /* fine */ }
  if (page) { page.id = uid(); s.pages.push(page); }
  s.cur = null; s.step = 'list'; s.busy = false;
  renderSheet();
}
function scanHtml(s) {
  let h = `<h3>📄 Scan</h3><div class="sub">${esc(s.title)}</div>`;
  if (s.busy) return h + '<div class="msg">Working on the page…</div>';
  if (s.step === 'crop' && s.cur) {
    const pts = s.cur.corners;
    h += '<div class="meta">Drag the 4 dots to the corners of the paper.</div>';
    h += `<div class="crop" id="crop"><img src="${esc(s.cur.url)}" alt=""><svg viewBox="0 0 100 100" preserveAspectRatio="none"><polygon id="cpoly" points="${pts.map(p => p[0] * 100 + ',' + p[1] * 100).join(' ')}"/></svg>${pts.map((p, i) => `<span class="hdl" data-i="${i}" style="left:${p[0] * 100}%;top:${p[1] * 100}%"></span>`).join('')}</div>`;
    return h + `<div class="actions"><button class="alt" data-a="scanredo">Retake</button><button data-a="scanuse">Use this page</button></div>`;
  }
  if (!s.pages.length) h += '<div class="meta">Lay the paper on a darker surface and take the picture from straight above.</div>';
  else h += `<div class="tray">${s.pages.map((p, i) => `<div class="ti on"><span class="tpick"><img data-pg="${esc(p.id)}" alt=""><span class="troom">Page ${i + 1}${p.plain ? ' (photo)' : ''}</span></span><button class="tdel" data-a="scandel" data-v="${esc(p.id)}" aria-label="Remove">✕</button></div>`).join('')}</div>`;
  h += `<div class="btns two"><label class="btn${s.pages.length ? ' alt' : ''}">📷 ${s.pages.length ? 'Add a page' : 'Take the picture'}<input type="file" accept="image/*" capture="environment" data-scan="${esc(s.evId)}"></label><label class="btn alt">🖼️ From photos<input type="file" accept="image/*" data-scan="${esc(s.evId)}"></label></div>`;
  if (s.pages.length) {
    h += `<label class="lb">What is it?</label><div class="pick">${DOCS.filter(d => !s.nq || d !== 'Road copy').map(d => `<button data-a="scandoc" data-v="${esc(d)}" aria-pressed="${s.doc === d}">${esc(d)}</button>`).join('')}</div>`;
    if (s.doc === 'Other') h += `<input type="text" id="docTxt" placeholder="What is it? e.g. HOA approval" maxlength="30" value="${esc(s.other)}" autocomplete="off">`;
  }
  h += `<div class="actions"><button class="alt" data-a="${s.nq ? 'nqback' : 'cancel'}">${s.nq ? 'Back' : 'Cancel'}</button><button data-a="scansend"${s.pages.length ? '' : ' disabled'}>${s.nq ? 'Add to the new quote' : 'Send'} ${s.pages.length ? plural(s.pages.length, 'page') : ''}</button></div>`;
  setTimeout(() => s.pages.forEach(p => {
    const im = document.querySelector('#sheet img[data-pg="' + p.id + '"]');
    if (im && !im.src && typeof Blob !== 'undefined' && URL.createObjectURL) { p.url = p.url || URL.createObjectURL(new Blob([p.buf], { type: 'image/jpeg' })); im.src = p.url; }
  }), 0);
  return h;
}
async function scanSend(s) {
  const doc = s.doc === 'Other' ? String(s.other || '').trim().replace(/[\/\\:*?"<>|]/g, ' ').replace(/\s+/g, ' ').slice(0, 30) : s.doc;
  if (!doc) { toast('Type what it is first'); return; }
  const ev = evById(s.evId);
  if (!ev) { closeSheet(); return; }
  const pdf = pdfFromJpegs(s.pages);
  const it = Object.assign({ id: uid(), type: 'photo', pdf: true, mime: 'application/pdf', room: doc, hold: !!s.nq, tray: !!s.nq, taken: exifTime(new Date()),
    size: pdf.byteLength, kb: Math.round(pdf.byteLength / 1024), tapped: new Date().toISOString(), tries: 0, next: 0, url: '', fileId: '', linkN: 0, started: false }, base(ev), s.nq ? { nq: s.nq } : {});
  if (S.sheet === s) closeSheet();
  await photoPut(it, pdf);
  s.pages.forEach(p => { if (p.url) try { URL.revokeObjectURL(p.url); } catch (e) { /* fine */ } });
  await refreshQ(); render();
  if (s.nq) { const e2 = evById(s.evId); if (e2) openNewQuote(e2); return; }   // back to the form; nothing goes until Send
  toast(doc + ' scan (' + plural(s.pages.length, 'page') + ') sending - safe to leave the app');
  pump();
}
// dragging a corner of the crop
let drag = null;
document.addEventListener('pointerdown', e => {
  const hd = e.target.closest && e.target.closest('.hdl');
  if (!hd || !S.sheet || S.sheet.type !== 'scan' || !S.sheet.cur) return;
  e.preventDefault();
  drag = { i: Number(hd.dataset.i), el: hd };
  try { hd.setPointerCapture(e.pointerId); } catch (err) { /* fine */ }
});
document.addEventListener('pointermove', e => {
  if (!drag || !S.sheet || !S.sheet.cur) return;
  const box = $('#crop'); if (!box) return;
  const r = box.getBoundingClientRect();
  const x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
  S.sheet.cur.corners[drag.i] = [x, y];
  drag.el.style.left = x * 100 + '%'; drag.el.style.top = y * 100 + '%';
  const poly = $('#cpoly'); if (poly) poly.setAttribute('points', S.sheet.cur.corners.map(p => p[0] * 100 + ',' + p[1] * 100).join(' '));
});
document.addEventListener('pointerup', () => { drag = null; });

/* ---------- sending: one runner, retries forever, picks up after a restart ---------- */
let running = false, again = false, wake = null;
async function pump() {
  if (!KEY || !DEPLOY) return;
  sendReports();   // on its own, so a report about stuck items is never stuck behind them
  if (running) { again = true; return; }
  running = true;
  try {
    do {
      again = false;
      await sendOps();
      await getLinks();
      await sendPhotos();
      await reportPhotos();
      await sendReceipts();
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
    const ready = S.q.filter(i => !i.hold && !(i.type === 'report' && flying.has(i.id)));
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
/** What a saved item is, in words (the Sent today list and the problem report). */
function itemName(it) {
  if (it.type === 'report') return 'App problem report to Colby';
  if (it.type === 'receipt') return 'Fuel receipt photo: truck ' + it.truck;
  if (it.type === 'photo') return ((it.pdf ? 'Scan ' : 'Photo ') + (it.name || '')).trim();
  if (it.kind === 'time') return 'Time ' + it.which + ' ' + (it.clear ? 'cleared' : t12(it.time));
  if (it.kind === 'closeout') return 'Close-out: ' + closeLabel(it.result, it.closeKind);
  if (it.kind === 'note') return it.ntype === 'Job' ? 'Job note' : it.ntype === 'Ticket' ? 'Ticket info is wrong' : 'Note to Colby';
  if (it.kind === 'call') return 'Call: ' + (CALLS.find(c => c.v === it.result) || {}).label;
  if (it.kind === 'moveback') return 'Undo the move to today';
  if (it.kind === 'newquote') return 'New quote: ' + it.what;
  if (it.kind === 'fix') return fixLabel(it);
  if (it.kind === 'fuel') return 'Fuel: truck ' + it.truck + ', ' + fuelNum(it.gallons) + ' gal';
  if (it.kind === 'fuelremove') return 'Fuel fill-up taken back';
  return 'Room ' + it.room + ' on photos';
}
async function logSent(it, res) {
  const waited = Math.max(0, Math.round((Date.now() - Date.parse(it.tapped)) / 1000));
  S.log.unshift({ t: Date.now(), d: (res && res.fixed ? 'NOT used: ' : '') + itemName(it) + (it.job ? ' - ' + String(it.job).slice(0, 40) : '') + ' (' + waited + ' s)' });
  S.log = S.log.slice(0, 200);
  await kvSet('log', S.log);
}

/** What Google gets for each waiting tap (the phone's own bookkeeping stays on the phone). */
const opItems = ops => ops.map(o => { const c = Object.assign({}, o); delete c.tries; delete c.next; delete c.err; delete c.type; delete c.left; return c; });
async function sendOps() {
  const all = await qAll();
  const busy = new Set(all.filter(i => i.type === 'photo').map(i => i.day + '|' + i.eventId));
  const ops = all.filter(i => i.type === 'op' && !flying.has(i.id) && (i.next || 0) <= Date.now() && !(i.kind === 'room' && busy.has(i.day + '|' + i.eventId)))
    .sort((a, b) => (a.tapped < b.tapped ? -1 : 1)).slice(0, 25);
  if (!ops.length) return;
  try {
    const j = await api('save', { items: opItems(ops) });
    for (const id of j.saved || []) { const it = ops.find(o => o.id === id); await qDel(id); if (it) { const res = (j.results || {})[id]; await confirmItem(it, res); await logSent(it, res); await findAnswer(it, res); } }
    for (const f of j.failed || []) { const it = ops.find(o => o.id === f.id); if (it) { backoff(it, f.error, 'saving'); await qPut(it); } }
    if (!(j.failed || []).length) S.lastErr = '';
    if ((j.saved || []).length === 25) again = true;
  } catch (e) {
    for (const it of ops) { backoff(it, e, 'saving'); await qPut(it); }
  }
}

/* ---------- leaving the app (v2.2, Colby 12/12): send what is waiting at once ----------
   A tap waits UNDO_MS on the phone for Undo, but a phone stops a page once it is in the background, so a man
   who taps Time out and goes straight to a call left the time on his phone until he opened the app again.
   Leaving the app now ends the Undo wait: every waiting time / close-out / note goes at once, as a send the
   phone lets finish after the page is hidden (keepalive - small items only, 64 KB in flight at most).
   Photos and scans are too big for that: they go while the app is open, as before. Each item keeps its own
   ID and Google skips one it already has, so a second send on reopen does no harm. */
const KEEPALIVE_MAX = 60000;   // bytes; the phone's limit for sends that outlive the page is 64 KB in all
const flying = new Set();      // items sent on the way out, not answered yet
let flyingBytes = 0;
const opBody = ops => JSON.stringify({ items: opItems(ops), a: 'save', k: KEY });
const byteLen = s => new Blob([s]).size;
function sendOnLeave() {
  if (!KEY || !DEPLOY || S.as) return;
  if (S.picking) return;   // the camera / photo picker is part of the app - he has not left
  const busy = new Set(S.q.filter(i => i.type === 'photo').map(i => i.day + '|' + i.eventId));
  const ops = S.q.filter(i => i.type === 'op' && !flying.has(i.id) && !(i.kind === 'room' && busy.has(i.day + '|' + i.eventId)))
    .sort((a, b) => (a.tapped < b.tapped ? -1 : 1));
  // He has moved on: nothing to undo any more, and nothing waits for an Undo (what doesn't fit goes on reopen at once).
  (S.undos || []).map(u => u.id).forEach(id => expireUndo(id));
  S.undos = [];
  for (const it of ops) if (!it.left) { it.left = true; if ((it.next || 0) > Date.now() && !it.tries) it.next = 0; qPut(it).catch(() => {}); }
  const batch = [];
  for (const it of ops) {
    if (byteLen(opBody(batch.concat(it))) + flyingBytes > KEEPALIVE_MAX) break;   // the rest go on reopen, as before
    batch.push(it);
  }
  if (!batch.length) return;
  const body = opBody(batch), bytes = byteLen(body);
  for (const it of batch) flying.add(it.id);
  flyingBytes += bytes;
  let p;
  try { p = fetch(API, { method: 'POST', body, redirect: 'follow', keepalive: true }); } catch (e) { p = Promise.reject(e); }
  p.then(r => r.json())
    .then(async j => {
      if (!j || !j.ok) throw new Error((j && j.error) || 'Google said no');
      for (const id of j.saved || []) { const it = batch.find(o => o.id === id); await qDel(id); if (it) { const res = (j.results || {})[id]; await confirmItem(it, res); await logSent(it, res); await findAnswer(it, res); } }
      // a failed item stays on the phone; the usual sender retries it
    })
    .catch(() => { /* still on the phone - sent when the app is open again */ })
    .finally(() => {
      batch.forEach(it => flying.delete(it.id));
      flyingBytes = Math.max(0, flyingBytes - bytes);
      refreshQ().then(() => render()).catch(() => {});
    });
}

/* ---------- Report an app problem (v2.5, agreed 12/21/2026; named so it is not taken for a job problem, Colby 12/22) ----------
   The man types what happened; Colby gets an email with the app version, the last taps, what is still waiting on
   the phone and the signal. Saved on the phone first like every tap, so it also works with no signal. */
const TAPS_KEPT = 20;
/** The last taps and the messages the app showed; kept on the phone so they survive the app being closed. Never what he typed. */
function noteTap(d) {
  S.taps = (S.taps || []).concat({ t: Date.now(), d: String(d).replace(/\s+/g, ' ').trim().slice(0, 160) }).slice(-TAPS_KEPT);
  kvSet('taps', S.taps).catch(() => {});
}
const whenText = ms => { const d = new Date(ms); return (ymd(d) === today() ? '' : (d.getMonth() + 1) + '/' + d.getDate() + ' ') + clock(ms); };
const titleOf = id => ((S.data && S.data.events || []).find(e => e.id === id) || {}).title || '';
/** Puts a tap in words: the button's own text and the job it was on. */
function tapWords(t) {
  const el = t && t.closest && t.closest('[data-a], label.btn, a.tel, a.btn, a[data-map], summary');
  if (!el || el.disabled || el.dataset.a === 'report' || (S.sheet && S.sheet.type === 'report')) return '';
  const job = titleOf(el.dataset.ev || (S.sheet && S.sheet.evId) || S.open) || findTitle(el.dataset.ev);
  let w;
  if (/^(open|goto)$/.test(el.dataset.a || '')) w = 'Open job';
  else if (el.dataset.map) w = el.classList.contains('keyb') ? 'Key directions' : 'Directions';
  else if (/^tel:/.test(el.getAttribute('href') || '')) w = 'Call the customer';
  else w = el.getAttribute('aria-label') || (el.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 50) || el.dataset.a;
  return w + (job ? ' - ' + job.slice(0, 80) : '');
}
/** What is still on the phone, one line per kind (photos picked together count as one line). */
function waitingLines(items) {
  const lines = new Map();
  items.filter(i => i.type !== 'report').sort((a, b) => (a.tapped < b.tapped ? -1 : 1)).forEach(i => {
    const bits = ['tapped ' + whenText(Date.parse(i.tapped))];
    if (i.tray) bits.push('Send not tapped yet');
    if (i.tries) bits.push('tried ' + i.tries + 'x');
    if (i.err) bits.push(i.err);
    const k = (i.type === 'photo' ? (i.pdf ? 'Scan' : 'Photo') : itemName(i)) + ' - ' + String(i.job || '').slice(0, 80) + ' (' + bits.join(', ') + ')';
    lines.set(k, (lines.get(k) || 0) + 1);
  });
  const out = [...lines].map(([k, n]) => (n > 1 ? n + ' x ' : '') + k);
  return out.length > 20 ? out.slice(0, 20).concat('and ' + (out.length - 20) + ' more') : out;
}
function signalText() {
  const c = navigator.connection || {}, bits = [navigator.onLine === false ? 'No signal' : 'Phone says it has signal'];
  if (c.type && c.type !== 'unknown') bits.push(c.type);
  if (c.effectiveType) bits.push('speed like ' + c.effectiveType);   // Android only; an iPhone does not tell
  bits.push(S.at ? 'calendar last loaded ' + whenText(S.at) : 'calendar not loaded');
  if (S.err) bits.push('last load failed: ' + S.err);
  if (S.q.length && S.lastErr) bits.push('last send error: ' + S.lastErr);
  return bits.join(', ');
}
async function saveReport(text) {
  const items = await qAll();
  const it = {
    id: uid(), type: 'report', day: '', eventId: '', job: S.open ? titleOf(S.open) : '', tapped: new Date().toISOString(), tries: 0, next: 0,
    text: text.slice(0, 2000), pv: VERSION, taps: (S.taps || []).slice(-12).map(x => whenText(x.t) + ' - ' + x.d), waiting: waitingLines(items), signal: signalText(),
    screen: (S.as ? 'Viewing ' + crewLabel() + "'s tab, " : '') + dayLabel(S.day) + (S.open ? ', job: ' + titleOf(S.open) : ', job list') + (S.bigText ? ', Large text' : ''),
    phone: navigator.userAgent.slice(0, 250)
  };
  await qPut(it);
  await refreshQ(); render();
  pump();
}
async function sendReports() {
  let sent = false;
  try {
    for (const it of (await qAll()).filter(i => i.type === 'report' && !flying.has(i.id) && (i.next || 0) <= Date.now())) {
      if (flying.has(it.id)) continue;
      const body = { id: it.id, tapped: it.tapped, text: it.text, pv: it.pv, taps: it.taps, waiting: it.waiting, signal: it.signal, screen: it.screen, phone: it.phone };
      const bytes = byteLen(JSON.stringify(body)) + 200;
      flying.add(it.id); flyingBytes += bytes; sent = true;
      try {
        await api('problem', body, 30000, true);
        await qDel(it.id); await logSent(it);
      } catch (e) {
        backoff(it, e, 'problem report'); await qPut(it);
      } finally {
        flying.delete(it.id); flyingBytes = Math.max(0, flyingBytes - bytes);
      }
    }
  } catch (e) { S.lastErr = String(e.message || e); }
  if (sent) { await refreshQ().catch(() => {}); render(); pump(); }   // sets the next try, if one is needed
}

async function getLinks() {
  const need = (await qAll()).filter(i => i.type === 'photo' && !i.hold && !i.url && !i.fileId && (i.next || 0) <= Date.now());
  if (!need.length) return;
  const groups = {};
  need.forEach(p => { const k = p.day + '|' + p.eventId + '|' + (p.nqWhat || ''); (groups[k] = groups[k] || []).push(p); });
  for (const k of Object.keys(groups)) {
    const g = groups[k].sort((a, b) => (a.tapped + a.id < b.tapped + b.id ? -1 : 1)).slice(0, 20);
    try {
      const j = await api('links', {
        day: g[0].day, eventId: g[0].eventId, ticket: g[0].ticket, job: g[0].job, newq: g[0].nqWhat || undefined, origin: location.origin,
        photos: g.map(p => ({ id: p.id, size: p.size, room: p.room, taken: p.taken, kb: p.kb, fresh: !!p.fresh, tapped: p.tapped, pdf: !!p.pdf, meas: !!p.meas }))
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
  const r = await fetch(it.url, { method: 'PUT', headers: { 'Content-Type': it.mime || 'image/jpeg' }, body: new Uint8Array(buf) });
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
    bar.innerHTML = `<div>Viewing ${esc(crewLabel())}'s app - ${S.meta.admin ? 'tap Fix on a job to change it' : 'read only'}${mine}</div><div class="vsub">${esc(S.vw ? seenLine(S.vw.seen) : 'Loading…')}</div>`;
    return;
  }
  if (!KEY || !DEPLOY) { bar.className = 'bad'; bar.textContent = 'This link is missing its key. Open the link Colby sent you.'; return; }
  if (S.blocked) { bar.className = 'bad'; bar.textContent = 'This link is turned off. Nothing is lost - ask Colby for a new link.'; return; }
  const left = S.q.filter(i => !i.tray), tray = S.q.length - left.length;
  if (!left.length && tray) { bar.className = 'wait'; bar.textContent = plural(tray, 'photo') + ' not sent yet - open the job and tap Send.'; return; }
  if (!left.length) { bar.className = 'ok'; bar.textContent = 'All sent ✓'; return; }
  const ph = left.filter(i => i.type === 'photo'), held = ph.filter(i => i.hold).length, ops = left.length - ph.length;
  const parts = [];
  if (ops) parts.push(plural(ops, 'item'));
  if (ph.length) parts.push(plural(ph.length, 'photo'));
  const off = navigator.onLine === false;
  bar.className = off ? 'bad' : 'wait';
  bar.textContent = (off ? 'No signal - waiting: ' : 'Sending ') + parts.join(' + ') + '. Safe to leave the app.' +
    (held === ph.length && !ops ? ' (Waiting for Send.)' : '') + (tray ? ' ' + plural(tray, 'photo') + ' not sent yet (tap Send on the job).' : '') +
    (!off && S.lastErr && left.some(i => i.tries > 1) ? ' (' + S.lastErr + ')' : '');
}
/** " by Cody" after a time: the men on a job share one Time in and one Time out (v2.9, Colby 12/24). Blank on older times. */
const byName = name => name ? ' by ' + esc(String(name).trim().split(/\s+/)[0]) : '';
/** Why a typed time looks wrong, or '' (v2.15, Colby 12/30: a Time in saved as 9:05 PM made a job run minus 325 minutes). */
function oddTime(ev, which, val, day) {
  const tin = which === 'in' ? val : ev.tin, tout = which === 'out' ? val : ev.tout;
  if (tin && tout && minsOf(tout) < minsOf(tin)) return `Time out ${t12(tout)} is before Time in ${t12(tin)}.`;
  if (day === today() && minsOf(val) > minsOf(hhmmNow())) return `${t12(val)} is later than it is now.`;
  return '';
}
function timeBtn(ev, which, canTap) {
  const v = which === 'in' ? ev.tin : ev.tout, label = which === 'in' ? 'Time in' : 'Time out';
  const by = byName(which === 'in' ? ev.tinBy : ev.toutBy).trim(), fx = heldFix(ev, which === 'in' ? 'Time in' : 'Time out');
  const u = !S.as && undoFor(ev.id, which);
  if (v && u) return `<button class="set undo" data-a="undo" data-v="${esc(u.id)}">${which === 'in' ? 'In' : 'Out'} ${esc(t12(v))} ✓<br><small>Undo</small></button>`;
  if (v) return `<button class="set" data-a="tedit" data-v="${which}" data-ev="${esc(ev.id)}">${which === 'in' ? 'In' : 'Out'} ${esc(t12(v))}${ev.pend && ev.pend[which] ? ' …' : ' ✓'}<br><small>${fx ? 'changed by ' + esc(fx.by) : (by ? by + ' · ' : '') + 'Change'}</small></button>`;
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
/** v2.4 (Colby 12/15): the customer contact sits right under the address, near the top, for a quick call. */
function contactBox(ev) {
  let J;
  try { J = typeof parseJob === 'function' ? parseJob(ev.lines || [], { callAhead: ev.callAhead || [] }) : null; } catch (e) { J = null; }
  if (!J || (!J.type && !J.main)) return '';   // not in the usual shape: the lines show it as written
  let h = '';
  if (J.main) {
    const m = J.main;
    h += `<div class="contact ctop"><div class="clabel">Contact</div><div class="cname">${esc(m.name)}${m.org ? ` <span class="corg">${esc(m.org)}</span>` : ''}${m.label && !m.phones.length ? ` <span class="corg">(${esc(m.label)})</span>` : ''}${m.tagged && m.note && m.phones.length ? ` <span class="corg">(${esc(m.note)})</span>` : ''}</div>`;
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
  return h;
}
function unitBadge(ev) {
  let u = null;
  try { u = typeof unitOf === 'function' ? unitOf(ev.where, ev.lines, ev.title) : null; } catch (e) { u = null; }
  return u ? `<div class="unit"><span class="ubadge">${esc(u.label)}</span>${u.place ? ` <span class="uplace">${esc(u.place)}</span>` : ''}</div>` : '';
}
/** Crew tab: what he entered, shown without buttons (read only - Colby 12/5). */
function roLine(ev) {
  const c = ev.close;
  let h = `<div class="ro"><span><b>In</b> ${ev.tin ? esc(t12(ev.tin)) + byName(ev.tinBy) : '—'}</span><span><b>Out</b> ${ev.tout ? esc(t12(ev.tout)) + byName(ev.toutBy) : '—'}</span>`;
  if (c) {
    const bits = [closeLabel(c.result, c.kind)];
    if (c.reason) bits.push(c.reason);
    if (c.next) bits.push('next: ' + c.next + (c.asked ? ' (' + c.asked + ')' : ''));
    if (c.why && c.why.length) bits.push(c.why.join(', '));
    if (c.needs && c.needs.length) bits.push('needs ' + c.needs.join(', '));
    if (c.hours != null || c.men != null) bits.push([c.hours != null ? hrsLabel(Number(c.hours)) : '', c.men != null ? c.men + ' men' : ''].filter(String).join(', '));
    if (c.note) bits.push(c.note);
    if (bits.length) h += `<div class="ronote"><b>Close-out:</b> ${esc(bits.join(' · '))}</div>`;
  }
  return h + '</div>';
}
/** What a close-out says on the screen (v2.0: by job type - Colby 12/7). */
function closeLabel(result, kind) {
  if (result === 'Canceled') return 'Canceled / rescheduled';
  if (result === 'Done') return kind === 'Install on measure' ? 'Install complete' : kind === 'Measure' ? 'Measure complete' : kind === 'Job' ? 'Job complete' : 'Done';
  if (result === 'Partly') return 'Partly done';
  return result || '';
}
const chipClass = c => (c.result === 'Done' ? 'g' : c.result === 'Partly' ? 'y' : c.result === 'Canceled' ? 'gr' : 'r');
/** The town from an address: the part just before the state / ZIP ("..., Myrtle Beach, SC 29577" -> Myrtle Beach). */
const townOf = where => {
  const p = String(where || '').split(',').map(x => x.trim()).filter(String);
  const ST = /\b(SC|NC|South Carolina|North Carolina)\b|\b\d{5}\b/i;
  const i = p.findIndex((x, k) => k > 0 && ST.test(x));
  if (i < 0) return p.length > 1 ? p[p.length - 1] : '';
  const own = p[i].replace(/\s*\b(SC|NC|South Carolina|North Carolina)\b.*$/i, '').replace(/\s*\b\d{5}.*$/, '').trim();
  return own || p[i - 1];
};
const isMeasureEv = ev => { if (ev.kind === 'Measure') return true; try { return /MEASURE|ASSESS|ESTIMATE/.test(parseJob(ev.lines || [], {}).type || ''); } catch (e) { return false; } };
/** The day's list: one row per job, in schedule order (Colby 12/7). Tap a row to open the job. */
function jobRow(ev) {
  const c = ev.close, p = ev.pend || {};
  const marks = [];
  if (ev.tin) marks.push(`<span class="mk g">In ${esc(t12(ev.tin))}${byName(ev.tinBy)}</span>`);
  if (ev.tout) marks.push(`<span class="mk g">Out ${esc(t12(ev.tout))}${byName(ev.toutBy)}</span>`);
  if (c) marks.push(`<span class="mk ${chipClass(c)}">${esc(closeLabel(c.result, c.kind))}${p.close ? ' …' : ''}</span>`);
  else if (ev.tout) marks.push('<span class="mk y">Needs a close-out</span>');
  const nph = (ev.photos || 0) + (p.photos || 0);
  if (nph) marks.push(`<span class="mk">📷 ${nph}</span>`);
  if (p.tray) marks.push(`<span class="mk y">${plural(p.tray, 'photo')} not sent yet</span>`);
  const nj = (ev.jnotes || []).length + crewNotesOf(ev).length;
  if (nj) marks.push(`<span class="mk">📝 ${nj}</span>`);
  if (ev.movedFrom) marks.push(`<span class="mk">Moved up from ${esc(dayLabel(ev.movedFrom))}</span>`);
  const town = townOf(ev.where);
  let un = null;
  try { un = typeof unitOf === 'function' ? unitOf(ev.where, ev.lines, ev.title) : null; } catch (e) { un = null; }
  return `<button class="jrow${c ? ' closed' : ev.tout ? ' needs' : ''}" data-a="open" data-ev="${esc(ev.id)}" id="r-${esc(ev.id)}">
    <span class="stop">${ev.stop}</span>
    <span class="jr"><span class="jrt">${esc(t12(ev.start))}${ev.end ? ' – ' + esc(t12(ev.end)) : ''}${town ? ' · ' + esc(town) : ''}</span>
    <span class="jrn">${esc(ev.title)}</span>${un ? `<span class="jru">${esc(un.label)}${un.place ? ' · ' + esc(un.place) : ''}</span>` : ''}
    ${marks.length ? `<span class="mks">${marks.join('')}</span>` : ''}</span><span class="chev">›</span></button>`;
}
function crewNotesOf(ev) { try { return parseJob(ev.lines || [], {}).crewNotes || []; } catch (e) { return []; } }
/** Crew notes: the CREW NOTE lines on the event (copied there by the evening run) and today's notes from the app. */
function crewNotesBox(ev) {
  const fromEvent = crewNotesOf(ev);
  const today2 = (ev.jnotes || []).filter(n => !fromEvent.some(l => l.indexOf(n.text) >= 0));
  if (!fromEvent.length && !today2.length) return '';
  const rows = today2.slice().reverse().map(n => `<div class="cn"><b>${n.by ? esc(n.by.split(' ')[0]) : 'You'}, today${n.pend ? ' …' : ''}:</b> ${withCalls(n.text)}</div>`)
    .concat(fromEvent.slice().reverse().map(l => `<div class="cn">${withCalls(l)}</div>`));
  return `<div class="crewnotes"><div class="alabel">📝 Crew notes</div>${rows.join('')}</div>`;
}
/* ---------- key pickup (v2.7, Colby 12/23) ----------
   Some keys are at another address. The KEY PICKUP line on the event gives directions there first; the job site
   stays the event's own address, which Time in and the distances use. */
const keyFor = lines => { try { return keyOf(lines || []); } catch (e) { return null; } };
const keyMap = (k, words) => k.map ? `<a class="btn keyb" data-map="${esc(k.map)}" href="${esc(mapsLink(k.map))}" target="_blank" rel="noopener">${words}</a>` : '';
function keyBox(lines) {
  const k = keyFor(lines);
  if (!k) return '';
  return `<div class="keybox"><div class="alabel">🔑 Key first</div>${k.place ? `<div class="keyp">${withCalls(k.place)}</div>` : ''}${k.notes.map(n => `<div>${withCalls(n)}</div>`).join('')}
    ${k.map ? '' : '<div><b>No address for the key yet - call before you go.</b></div>'}${keyMap(k, '🔑 Directions to the key')}${k.back ? '<div>Return the key when you are done.</div>' : ''}</div>`;
}
/** After a close-out, only when the line says "return key". */
function keyBack(ev) {
  const k = ev && ev.close ? keyFor(ev.lines) : null;
  if (!k || !k.back) return '';
  return `<div class="keybox"><div class="alabel">🔑 Return the key${ev.close.result === 'Canceled' ? ' if you picked it up' : ''}</div>${k.place ? `<div class="keyp">${withCalls(k.place)}</div>` : ''}${k.notes.map(n => `<div>${withCalls(n)}</div>`).join('')}${keyMap(k, '🔑 Directions to return it')}</div>`;
}
function card(ev, isToday, isPast) {
  const c = ev.close, p = ev.pend || {};
  const needs = ev.tout && !c;
  const chips = [];
  if (c) chips.push(`<span class="chip ${chipClass(c)}">${esc(closeLabel(c.result, c.kind))}${p.close ? ' …' : ''}</span>`);
  if (needs) chips.push('<span class="chip y">Needs a close-out</span>');
  const nph = (ev.photos || 0) + (p.photos || 0);
  if (nph) chips.push(`<span class="chip">${plural(nph, 'photo')}${p.photos ? ' (' + p.photos + ' sending)' : ''}</span>`);
  if (ev.notes) chips.push(`<span class="chip">${plural(ev.notes, 'note')} sent${p.notes ? ' …' : ''}</span>`);
  if (!ev.hasFolder) chips.push('<span class="chip">No photo folder</span>');
  (ev.newq || []).forEach(q => chips.push(`<span class="chip">New quote: ${esc(q.what)}${q.pend ? ' …' : ' ✓'}</span>`));
  const nqd = S.as ? null : nqDraft(ev.id);
  const noRoom = (ev.noRoom || 0) + (p.noRoom || 0);
  const future = !isToday && !isPast;
  const fileBtns = `<label class="btn alt cam">📷 Take photo<input type="file" accept="image/*" capture="environment" data-ev="${esc(ev.id)}"></label>
      <label class="btn alt">🖼️ Add photos<input type="file" accept="image/*" multiple data-ev="${esc(ev.id)}"></label>
      <button class="alt" data-a="scan" data-ev="${esc(ev.id)}">📄 Scan</button>`;
  return `<div class="card${c ? ' closed' : needs ? ' needs' : ''}" id="c-${esc(ev.id)}">
    <div class="top"><span class="stop">${ev.stop}</span><div><div class="when">${esc(t12(ev.start))}${ev.end ? ' – ' + esc(t12(ev.end)) : ''}</div><h2>${esc(ev.title)}</h2>${unitBadge(ev)}</div></div>
    ${keyBack(ev) || keyBox(ev.lines)}
    ${ev.where ? `<a class="where" data-map="${esc(ev.where)}" href="${esc(mapsLink(ev.where))}" target="_blank" rel="noopener">📍 ${esc(ev.where)}</a>` : ''}
    ${contactBox(ev)}
    ${crewNotesBox(ev)}
    ${p.tray && !S.as ? `<button class="traynote" data-a="tray" data-ev="${esc(ev.id)}">📤 ${plural(p.tray, 'photo')} not sent yet - tap to finish and Send</button>` : ''}
    ${nqd ? `<button class="traynote" data-a="newq" data-ev="${esc(ev.id)}">➕ New quote${nqd.what ? ' "' + esc(nqd.what) + '"' : ''} not sent yet - tap to finish and Send</button>` : ''}
    ${chips.length ? `<div class="chips">${chips.join('')}</div>` : ''}
    ${S.as ? (future ? '' : roLine(ev) + fixBtns(ev)) : `<div class="btns">
      ${future ? '' : timeBtn(ev, 'in', isToday) + timeBtn(ev, 'out', isToday)}
      ${future ? '' : `<button class="wide${c ? ' set' : ''}" data-a="close" data-ev="${esc(ev.id)}">${c ? 'Close-out ✓ ' + esc(closeLabel(c.result, c.kind)) + '<br><small>' + (heldFix(ev, 'Close-out') ? 'changed by ' + esc(heldFix(ev, 'Close-out').by) : 'Change') + '</small>' : 'Close-out'}</button>`}
      ${fileBtns}
      <button class="alt" data-a="jnote" data-ev="${esc(ev.id)}">📝 Job note</button>
      <button class="alt" data-a="note" data-ev="${esc(ev.id)}">✉️ Note to Colby</button>
      <button class="alt" data-a="tfix" data-ev="${esc(ev.id)}">⚠️ Ticket info is wrong</button>
      ${S.meta.newq ? `<button class="alt wide" data-a="newq" data-ev="${esc(ev.id)}">➕ New quote<br><small>they want something else priced</small></button>` : ''}
    </div>`}
    ${noRoom && !S.as ? `<button class="link" data-a="roomlater" data-ev="${esc(ev.id)}">${plural(noRoom, 'photo')} ${noRoom === 1 ? 'has' : 'have'} no room - add one</button>` : ''}
    ${p.fix && !S.as ? `<div class="meta">Fixing ${plural(p.fix, 'file')} sent by mistake…</div>` : ''}
    ${S.meta.fix && ev.mine && !S.as ? `<button class="link" data-a="fix" data-ev="${esc(ev.id)}">Sent a photo or scan by mistake?</button>` : ''}
    ${ev.movedFrom && isToday && !S.as && !ev.tin && !ev.close ? `<button class="link" data-a="fback" data-ev="${esc(ev.id)}">Moved up from ${esc(dayLabel(ev.movedFrom))} - undo the move</button>` : ''}
    ${fixesBox(ev)}
    ${jobBody(ev)}
  </div>`;
}
/** "At Kona? Tap for Time in" - only while the app is open, location stays on the phone (Colby 12/7). */
function hereBanner(v) {
  if (!S.herePos || S.as || S.day !== today()) return '';
  const ev = herePick(v.events, S.herePos);
  if (!ev || S.hereNo[ev.id]) return '';
  return `<div class="here"><button data-a="tin" data-ev="${esc(ev.id)}">📍 At ${esc(hereName(ev))}? Tap for Time in</button><button class="x" data-a="hereno" data-ev="${esc(ev.id)}" aria-label="Not now">✕</button></div>`;
}
/** The whole job name without the ticket number, so two units at one resort don't read the same (v2.8.1). */
const hereName = ev => ev.title.replace(/^\d{4,7}(-\d+)?(\s*\(\d+\))?\s*-\s*/, '');
/** The one stop to offer Time in for, or null (v2.8.1, RH 12/23: five units at one address). Units share a map point, so
    the first one still open in stop order is offered, and none while he is timed in on a job at this same place. */
function herePick(events, me) {
  const near = (events || []).filter(e => e.job && e.lat != null).map(e => ({ e, d: miles(me, e) })).filter(x => x.d <= 0.06);   // about 300 ft
  if (near.some(x => x.e.tin && !x.e.tout && !x.e.close)) return null;
  const open = near.filter(x => !x.e.tin && !x.e.close);
  if (!open.length) return null;
  const closest = Math.min(...open.map(x => x.d));
  return open.find(x => x.d <= closest + 0.01).e;   // within about 50 ft of the closest counts as the same place
}
/* ---------- camera / photo picker open (v2.1, Colby 12/9) ----------
   While the camera or the photo library is open, nothing on the screen is redrawn: a redraw replaced the
   Take photo / Add photos button before the phone handed over the photo, so the first pick was lost. */
const picking = () => S.picking && Date.now() - S.picking < 180000;
function startPick() { S.picking = Date.now(); S.pickBack = 0; }
function endPick() {
  if (!S.picking) return;
  S.picking = 0;
  if (S.dirtyMain) { S.dirtyMain = false; renderMain(); }
  if (S.dirtySheet) { S.dirtySheet = false; renderSheet(); }
}
/** Each file button hands its photos over itself, so even a button taken off the screen cannot drop them. */
function bindFiles(root) {
  (root || document).querySelectorAll('input[type=file]').forEach(i => { i.onchange = () => onFiles(i); });
}
function onFiles(inp) {
  endPick();
  const files = Array.from(inp.files || []);
  try { inp.value = ''; } catch (e) { /* fine */ }
  snapX();
  if (!files.length) return;
  if (inp.dataset.fuel) { fuelPhoto(files[0]).catch(err => toast('Problem with the photo: ' + (err.message || err))); return; }
  if (inp.dataset.scan) {
    if (S.sheet && S.sheet.type === 'scan') scanShot(S.sheet, files[0]).catch(err => toast('Problem with the scan: ' + (err.message || err)));
    return;
  }
  const ev = evById(inp.dataset.ev);
  if (ev) addPhotos(ev, files, inp.dataset.nq).catch(err => toast('Problem with photos: ' + (err.message || err)));
}
/** v2.1 (Colby 12/9): the screen sometimes sat shifted to the left - it always snaps back to the left edge. */
function snapX() { if (window.scrollX) { try { window.scrollTo(0, window.scrollY); } catch (e) { /* fine */ } } }
function renderMain() {
  if (picking()) { S.dirtyMain = true; return; }
  const m = $('#main');
  const v = view();
  const t = today(), isToday = S.day === t, isPast = S.day < t;
  if (!KEY || !DEPLOY) { m.innerHTML = '<div class="msg">This link is missing its key.<br>Open the link Colby sent you, then add it to your home screen.</div>'; return; }
  const ev = S.open && v ? v.events.find(e => e.id === S.open && e.job) : null;
  if (S.open && v && !ev) S.open = null;   // the job left this day
  let h = '';
  if (ev) {   // one job on its own screen (Colby 12/7)
    h += `<div class="jtop"><button class="back" data-a="back">‹ All jobs</button><span class="dayname">${esc(dayLabel(S.day))}${isToday ? ' - Today' : ''}</span></div>`;
    h += undoLine();
    h += hereBanner(v);
    if (S.err) h += `<div class="flag">No signal - showing the calendar from ${esc(clock(S.at))}.</div>`;
    h += card(ev, isToday, isPast) + ADDS_BTN;
    m.innerHTML = h; bindFiles(m); snapX();
    return;
  }
  h = `<div class="dayname">${esc(dayLabel(S.day))}${isToday ? ' - Today' : ''}</div>` + undoLine();
  if (S.meta.fuel && !S.as) h += fuelBtn();
  if (S.meta.owner && !S.as) h += '<button class="nearbyB" data-a="nearby">📍 Nearby measures</button>';
  if (S.meta.admin && !S.as) h += looksBtn();
  if (!v) {
    h += `<div class="msg">${S.err ? 'No signal - this day has not been loaded on this phone yet.<br><small>' + esc(S.err) + '</small>' : 'Loading the calendar…'}</div>`;
  } else {
    h += hereBanner(v);
    if (S.err) h += `<div class="flag">No signal - showing the calendar from ${esc(clock(S.at))}.</div>`;
    if (S.as && S.vw) {
      if (S.vw.maxDay && S.day > S.vw.maxDay) h += `<div class="flag gray">${esc(crewLabel())} can't see this day yet - his app shows through ${esc(dayLabel(S.vw.maxDay))}.</div>`;
      else if (S.vw.minDay && S.day < S.vw.minDay) h += `<div class="flag gray">${esc(crewLabel())} can't see this day - more than 60 days back.</div>`;
    }
    const jobs = v.events.filter(e => e.job);
    const needs = jobs.filter(e => e.tout && !e.close);
    if (needs.length) h += `<div class="flag">Needs a close-out:${needs.map(e => `<button data-a="goto" data-ev="${esc(e.id)}">Stop ${e.stop} - ${esc(e.title)}</button>`).join('')}</div>`;
    if (isToday && !S.as) h += findFlags();
    if (!v.events.length) h += '<div class="msg">Nothing on the calendar this day.</div>';
    v.events.forEach(e => {
      h += e.job ? jobRow(e)
        : `<div class="row"><b>${esc(t12(e.start))}${e.end ? ' – ' + esc(t12(e.end)) : ''}</b> ${esc(e.title)}${e.where ? ' · <a data-map="' + esc(e.where) + '" href="' + esc(mapsLink(e.where)) + '" target="_blank" rel="noopener">' + esc(e.where) + '</a>' : ''}</div>`;
    });
  }
  if (S.as && S.meta.admin && v) h += fillsBox(v.fills || []);
  if (isToday && v && S.meta.find) h += '<button class="nearbyB findB" data-a="find">🔎 Find more work</button>';
  h += ADDS_BTN;
  const sentToday = S.log.filter(l => ymd(new Date(l.t)) === t);
  if (!S.as) h += `<details class="sent"${S.openLog ? ' open' : ''}><summary>Sent today: ${sentToday.length} ✓</summary>${sentToday.length ? sentToday.map(l => `<div>${esc(clock(l.t))} - ${esc(l.d)}</div>`).join('') : '<div>Nothing sent yet today.</div>'}</details>`;
  h += `<button class="bigt" data-a="bigtext">Aa Large text: ${S.bigText ? 'On' : 'Off'}</button>`;
  h += `<p class="ver">AGM Crew App ${VERSION}${navigator.standalone || matchMedia('(display-mode: standalone)').matches ? '' : ' - open it from the home-screen icon, not the browser'}</p>`;
  // v2.3.1: for Colby only - the last odd answer from Google, so the cause can be found from a screenshot
  if (S.meta.owner && S.odd && ymd(new Date(S.odd.at)) === t) h += `<p class="ver">Odd answer from Google at ${esc(clock(S.odd.at))} (${esc(S.odd.keys || 'empty')}) - skipped</p>`;
  m.innerHTML = h; bindFiles(m); snapX();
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
async function loadThumbs(s, more) {
  const need = s.files.map(f => f.id).filter(id => !S.thumbs.has(id));
  for (let i = 0; i < need.length; i += 12) {
    if (S.sheet !== s) return;
    try {
      const j = await api('thumbs', { eventId: s.evId, ids: need.slice(i, i + 12), size: 400, ...more }, 60000);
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
    if (S.sheet === s && s.view === i) { const im = $('#gbig'); if (im) im.src = t.data; zoomSrc(s); }
  } catch (e) { /* the small picture stays */ }
}
function galleryHtml(s) {
  let h = `<div class="actions top"><button class="alt" data-a="cancel">Close</button></div><h3>Job photos</h3><div class="sub">${esc(s.title)}</div>`;
  if (!s.files) return h + `<div class="msg">${s.err ? esc(s.err) : 'Loading the photos…'}</div>`;
  if (!s.files.length) return h + '<div class="msg">No photos in this job\'s folder yet.</div>';
  if (s.view != null) {
    const f = s.files[s.view];
    return h + `<div class="gv" data-a="gzoom"><img id="gbig" alt="" src="${S.big.get(f.id) || S.thumbs.get(f.id) || ''}"><span class="gzh">Tap to zoom</span></div>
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

/* ---------- Sent by mistake? (v2.10, Colby 12/24 and 12/26) ----------
   His own photos and scans sent today from this job: he ticks the wrong ones, then moves them to the right job or takes
   them off. Nothing is deleted: files taken off wait in the job's "Removed" folder. Needs signal to show the list. */
const fixWaiting = () => S.q.filter(i => i.kind === 'fix');
const whatFiles = (n, scans) => !scans ? plural(n, 'photo') : scans === n ? plural(n, 'scan') : plural(n, 'file');
const fixLabel = it => whatFiles(it.photoIds.length, it.scans) + (it.to ? ' moved to ' + it.toJob : ' taken off');
async function openFix(ev) {
  const s = { type: 'fix', evId: ev.id, day: S.day, title: ev.title, files: null, err: '', sel: new Set(), to: null };
  openSheet(s);
  try {
    const j = await api('mysent', { eventId: ev.id, date: s.day }, 45000);
    if (S.sheet !== s) return;
    const gone = new Set(fixWaiting().flatMap(i => i.photoIds));   // already fixed, still on its way to Google
    s.files = (j.files || []).filter(f => !gone.has(f.pid));
    if (s.files.length === 1) s.sel.add(s.files[0].pid);
    renderSheet();
    loadThumbs(s, { mine: true, date: s.day });
  } catch (e) {
    if (S.sheet !== s) return;
    s.err = navigator.onLine === false ? 'No signal - this needs signal to show what you sent.' : 'Could not load what you sent (' + (e.message || e) + '). Try again in a moment.';
    renderSheet();
  }
}
function fixHtml(s) {
  let h = `<h3>Sent by mistake?</h3><div class="sub">${esc(s.title)}</div>`;
  const close = '<div class="actions"><button class="alt" data-a="cancel">Close</button></div>';
  if (!s.files) return h + `<div class="msg">${s.err ? esc(s.err) : 'Loading what you sent…'}</div>` + close;
  if (!s.files.length) return h + '<div class="msg">Nothing you sent today is on this job. For anything older, tell the office.</div>' + close;
  const sel = s.files.filter(f => s.sel.has(f.pid)), what = whatFiles(sel.length, sel.filter(f => f.pdf).length);
  h += `<div class="meta">Tap the wrong ones. These are the photos and scans you sent today.</div><div class="tray fix">` + s.files.map(f => {
    const on = s.sel.has(f.pid);
    return `<div class="ti${on ? ' on' : ''}"><button class="tpick" data-a="fixpick" data-v="${esc(f.pid)}" aria-pressed="${on}" aria-label="${esc(f.name)}"><img data-id="${esc(f.id)}" alt="" src="${S.thumbs.get(f.id) || ''}">
      ${on ? '<span class="tchk">✓</span>' : ''}<span class="troom">${f.pdf ? '📄 ' : ''}${esc(f.room || 'No room')} · ${esc(clock(f.t))}</span></button></div>`;
  }).join('') + '</div>';
  const v = view(), jobs = v ? v.events.filter(e => e.job && e.id !== s.evId) : [];
  h += `<div class="alabel">Where should ${sel.length === 1 ? 'it' : 'they'} go?</div><div class="fixto">
    ${jobs.map(e => `<button data-a="fixto" data-v="${esc(e.id)}" aria-pressed="${s.to === e.id}"><small>Move to stop ${e.stop}</small>${esc(e.title)}</button>`).join('')}
    <button data-a="fixto" data-v="" aria-pressed="${s.to === ''}"><small>Wrong paper or photo</small>Take ${sel.length === 1 ? 'it' : 'them'} off this job</button></div>`;
  if (s.to === '') h += '<div class="meta">The office can still get it back. If it belongs to a job that is not listed here, take it off and send it again from the right job.</div>';
  const ready = sel.length && s.to != null;
  return h + `<div class="actions"><button class="alt" data-a="cancel">Cancel</button><button data-a="fixgo"${ready ? '' : ' disabled'}>${!sel.length ? 'Tap the wrong ones' : s.to == null ? 'Pick where' : s.to ? 'Move ' + what : 'Take off ' + what}</button></div>`;
}
async function fixGo(s) {
  const ev = evById(s.evId), to = s.to ? evById(s.to) : null, sel = (s.files || []).filter(f => s.sel.has(f.pid));
  if (!sel.length || s.to == null) return;
  if (!ev || (s.to && !to) || S.day !== s.day) { closeSheet(); toast('That job is no longer on this day - nothing was changed'); return; }
  closeSheet();
  const it = { kind: 'fix', photoIds: sel.map(f => f.pid), to: s.to, toJob: to ? to.title : '', scans: sel.filter(f => f.pdf).length, noRoom: sel.filter(f => !f.room && !f.pdf).length };
  return addItem(ev, it, to ? 'Move' : 'Take off');
}
async function fixAnswer(it, res) {
  if (res && res.n && !res.msg) toast(fixLabel(it).slice(0, 70));
  else {
    const msg = (it.to ? 'NOT moved. ' : 'NOT taken off. ') + ((res && res.msg) || 'Google gave no reason. Tell the office.');
    S.fwNo = (S.fwNo || []).filter(x => x.id !== it.id).concat({ id: it.id, d: today(), job: it.job, msg: res && res.n ? res.msg : msg }).slice(-5);
    await kvSet('fwNo', S.fwNo);
  }
  setTimeout(() => { if (S.day === it.day && !S.as) loadDay(S.day); }, 200);   // the true counts for both jobs
}

/* ---------- full-screen photo zoom (v2.3, Colby 12/14: pinching the photo zoomed the whole page and the sheet broke up)
   Tap the photo: it opens on its own black screen. Pinch or double-tap to zoom, drag to look around,
   swipe left / right (not zoomed) for the next photo. Only the photo zooms - the page never does. ---------- */
const Z = { on: false, s: 1, x: 0, y: 0, pts: new Map(), pinch: null, drag: null, tap: 0, swipe: null, down: null, multi: false };
function zoomEl() {
  let el = $('#zv');
  if (!el) {
    el = document.createElement('div'); el.id = 'zv'; el.hidden = true;
    el.innerHTML = '<div class="zbar"><button class="alt" data-a="zclose">Close</button><span id="zn"></span></div><div class="zbox"><img id="zimg" alt="" draggable="false"></div>' +
      '<div class="zbar zbot"><button class="alt" data-a="zprev">‹ Prev</button><span class="zh">Pinch or double-tap to zoom</span><button class="alt" data-a="znext">Next ›</button></div>';
    document.body.appendChild(el);
    const box = el.querySelector('.zbox');
    box.addEventListener('pointerdown', zDown); box.addEventListener('pointermove', zMove);
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(t => box.addEventListener(t, zUp));
    el.querySelector('#zimg').addEventListener('load', () => zReset());
  }
  return el;
}
function zoomOpen(s) {
  if (!s || s.view == null) return;
  Z.on = true; Z.s = 1; Z.x = 0; Z.y = 0; Z.pts.clear(); Z.pinch = Z.drag = Z.swipe = null;
  zoomEl().hidden = false; document.documentElement.classList.add('zooming');
  zoomSrc(s);
}
function zoomClose() {
  if (!Z.on) return;
  Z.on = false; const el = $('#zv'); if (el) el.hidden = true;
  document.documentElement.classList.remove('zooming');
}
function zoomSrc(s) {
  if (!Z.on || !s || s.view == null) return;
  const f = s.files[s.view], im = $('#zimg'), src = S.big.get(f.id) || S.thumbs.get(f.id) || '';
  if (im.getAttribute('src') !== src) { im.setAttribute('src', src); if (!src) zReset(); }
  $('#zn').textContent = (s.view + 1) + ' of ' + s.files.length;
  $('#zv [data-a="zprev"]').disabled = !s.view;
  $('#zv [data-a="znext"]').disabled = s.view >= s.files.length - 1;
}
function zoomStep(d) {
  const s = S.sheet; if (!s || s.type !== 'gallery' || s.view == null) return;
  const n = Math.min(s.files.length - 1, Math.max(0, s.view + d)); if (n === s.view) return;
  s.view = n; renderSheet(); zReset(); zoomSrc(s); loadBig(s, n); if (d > 0) loadBig(s, n + 1);
}
/** the picture's own size on the screen at zoom 1 (it is fitted inside the box) */
function zFit() {
  const box = $('#zv .zbox'), im = $('#zimg'), W = box.clientWidth, H = box.clientHeight;
  const nw = im.naturalWidth || W, nh = im.naturalHeight || H, k = Math.min(W / nw, H / nh);
  return { W, H, cw: nw * k, ch: nh * k };
}
function zApply() {
  const { W, H, cw, ch } = zFit(), s = Z.s;
  // keep the picture on the screen: centred while it is smaller than the screen, edges never pulled past the sides
  const ox = (W - cw) / 2, oy = (H - ch) / 2;
  if (cw * s <= W) Z.x = W / 2 - (ox + cw / 2) * s; else Z.x = Math.min(-ox * s, Math.max(W - (ox + cw) * s, Z.x));
  if (ch * s <= H) Z.y = H / 2 - (oy + ch / 2) * s; else Z.y = Math.min(-oy * s, Math.max(H - (oy + ch) * s, Z.y));
  $('#zimg').style.transform = `translate(${Z.x}px,${Z.y}px) scale(${s})`;
}
function zReset() { Z.s = 1; Z.x = 0; Z.y = 0; if (Z.on) zApply(); }
/** zoom to `ns`, keeping the point (px, py) on the box under the fingers */
function zZoomAt(ns, px, py, s0, x0, y0) {
  ns = Math.min(6, Math.max(1, ns));
  Z.x = px - (px - x0) * (ns / s0); Z.y = py - (py - y0) * (ns / s0); Z.s = ns; zApply();
}
const zPt = e => { const r = $('#zv .zbox').getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
function zPinchStart() {
  const [a, b] = [...Z.pts.values()];
  Z.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, s: Z.s, x: Z.x, y: Z.y };
  Z.drag = Z.swipe = null;
}
function zDown(e) {
  e.preventDefault();
  try { e.currentTarget.setPointerCapture(e.pointerId); } catch (er) { /* fine */ }
  Z.pts.set(e.pointerId, zPt(e));
  if (Z.pts.size >= 2) { Z.multi = true; Z.tap = 0; return zPinchStart(); }
  if (Z.pts.size === 1) {
    const p = zPt(e);
    Z.down = { x: p.x, y: p.y, t: Date.now() };
    Z.drag = { px: p.x, py: p.y, x: Z.x, y: Z.y };
    Z.swipe = Z.s === 1 ? { x: p.x, y: p.y, t: Date.now() } : null;
  }
}
function zMove(e) {
  if (!Z.pts.has(e.pointerId)) return;
  e.preventDefault();
  Z.pts.set(e.pointerId, zPt(e));
  if (Z.pinch && Z.pts.size >= 2) {
    const [a, b] = [...Z.pts.values()], P0 = Z.pinch;
    const d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    zZoomAt(P0.s * d / P0.d, P0.mx, P0.my, P0.s, P0.x, P0.y);
    Z.x += mx - P0.mx; Z.y += my - P0.my; zApply();   // two fingers moving together also move the picture
  } else if (Z.drag && Z.s > 1) {
    const p = zPt(e); Z.x = Z.drag.x + p.x - Z.drag.px; Z.y = Z.drag.y + p.y - Z.drag.py; zApply();
  }
}
function zUp(e) {
  if (!Z.pts.has(e.pointerId)) return;
  const p = zPt(e); Z.pts.delete(e.pointerId);
  if (Z.pinch) {
    if (Z.pts.size < 2) Z.pinch = null;
    if (Z.pts.size === 1) { const q = [...Z.pts.values()][0]; Z.drag = { px: q.x, py: q.y, x: Z.x, y: Z.y }; }
  }
  if (Z.pts.size) return;
  const sw = Z.swipe, dn = Z.down, multi = Z.multi; Z.swipe = Z.drag = Z.down = null; Z.multi = false;
  // only a quick, still, one-finger touch counts as a tap; anything after a pinch or a drag does not
  if (e.type !== 'pointerup' || multi || !dn) { Z.tap = 0; return; }
  if (sw) {
    const dx = p.x - sw.x, dy = p.y - sw.y;
    if (Math.abs(dx) >= 50 && Math.abs(dx) >= Math.abs(dy) * 1.5 && Date.now() - sw.t < 800) { Z.tap = 0; return zoomStep(dx < 0 ? 1 : -1); }
  }
  if (Math.abs(p.x - dn.x) > 10 || Math.abs(p.y - dn.y) > 10 || Date.now() - dn.t > 400) { Z.tap = 0; return; }
  // double-tap: zoom in to 2.5x on that spot, or back out
  const now = Date.now();
  if (Z.tap && now - Z.tap < 350) { Z.tap = 0; if (Z.s > 1) zReset(); else zZoomAt(2.5, p.x, p.y, Z.s, Z.x, Z.y); }
  else Z.tap = now;
}
// iPhone: stop the page itself from zooming while the photo is open (and when a pinch starts on the small photo)
document.addEventListener('gesturestart', e => { if (Z.on || (e.target.closest && e.target.closest('.gv'))) e.preventDefault(); });
document.addEventListener('touchstart', e => {
  if (e.touches.length === 2 && !Z.on && e.target.closest && e.target.closest('.gv') && S.sheet && S.sheet.type === 'gallery') { e.preventDefault(); zoomOpen(S.sheet); }
}, { passive: false });
window.addEventListener('resize', () => { if (Z.on) zApply(); });

/* ---------- Nearby measures (owner - Colby 12/5: who to call when running early) ---------- */
function miles(a, b) {
  const R = 3958.8, r = x => x * Math.PI / 180;
  const dLat = r(b.lat - a.lat), dLng = r(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
const daysSince = d => d ? Math.max(0, Math.round((toDate(today()) - toDate(d)) / 864e5)) : null;
/** "You're here" (Colby 12/7): while the app is open on today, every 2 minutes, is the phone within ~300 ft of a stop
    with no Time in? Map points come with the day from Google; the phone's location never leaves the phone. */
function checkHere(force) {
  if (S.as || S.day !== today() || !view() || !navigator.geolocation || document.visibilityState === 'hidden') return;
  if (!view().events.some(e => e.job && e.lat != null && !e.tin && !e.close)) { S.herePos = null; return; }
  if (!force && Date.now() - S.hereAt < 120000) return;
  S.hereAt = Date.now();
  navigator.geolocation.getCurrentPosition(p => {
    const v = view(), was = v && hereBanner(v);
    S.herePos = { lat: p.coords.latitude, lng: p.coords.longitude };
    if (v && hereBanner(v) !== was) render();
  }, () => { /* location off: no banner */ }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
}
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

/* ---------- Find more work (v2.6, Colby 12/15): move a future job into today ----------
   Nearest jobs first, of his own calendar plus jobs marked for any crew. He calls the customer and taps the result;
   Google writes it in the job's notes and only Confirmed moves the job to today. Warnings only, nothing is blocked. */
const FIND_FIRST = 8;
const CALLS = [
  { v: 'confirmed', label: 'Confirmed via phone' }, { v: 'message', label: 'Left message' },
  { v: 'nomessage', label: 'Called - no message' }, { v: 'refused', label: 'Customer refused' }];
const findTitle = id => ((((S.sheet && S.sheet.type === 'find' && S.sheet.data) || {}).jobs || []).find(j => j.id === id) || {}).title || '';
const minsOf = hm => { const p = String(hm || '').split(':'); return Number(p[0]) * 60 + Number(p[1]); };
/** Half an hour from now, on the next quarter hour. */
function soon() { const d = new Date(), m = Math.min(23 * 60, Math.ceil((d.getHours() * 60 + d.getMinutes() + 30) / 15) * 15); return pad(Math.floor(m / 60)) + ':' + pad(m % 60); }
const lengthText = m => m < 60 ? m + ' min' : Math.floor(m / 60) + ' hr' + (m % 60 ? ' ' + m % 60 + ' min' : '');
const milesText = d => (d < 10 ? d.toFixed(1) : Math.round(d)) + ' mi';
const callsWaiting = () => S.q.filter(i => i.kind === 'call');

async function openFind() {
  const as = S.as, key = 'find:' + as, s = { type: 'find', data: null, err: '', q: '', show: FIND_FIRST, pos: null, posNote: '', loading: true, as };
  const c = await kvGet(key);
  if (c) s.data = c;
  openSheet(s);
  if (navigator.geolocation && !as) {
    navigator.geolocation.getCurrentPosition(p => { s.pos = { lat: p.coords.latitude, lng: p.coords.longitude }; if (S.sheet === s) renderSheet(); },
      () => { s.posNote = 'Location is off'; if (S.sheet === s) renderSheet(); }, { enableHighAccuracy: false, timeout: 12000, maximumAge: 120000 });
  } else s.posNote = as ? 'Crew location not known here' : 'No location on this phone';
  return loadFind(s, key);
}
async function loadFind(s, key) {
  try {
    const j = await api('find', {}, 60000);
    if (!Array.isArray(j.jobs)) throw new Error('Google sent an incomplete answer');
    s.data = { jobs: j.jobs, shop: j.shop, unread: j.unread || [], testing: !!j.testing, at: j.at || Date.now() }; s.err = '';
    kvSet(key || 'find:' + s.as, s.data);
  } catch (e) { s.err = navigator.onLine === false ? 'No signal' : String(e.message || e); }
  s.loading = false;
  if (S.sheet === s) renderSheet();
}
/** Where "nearest" is measured from: the phone, else the stop he is on or did last today, else the shop. */
function findFrom(s) {
  if (s.pos) return { at: s.pos, note: '' };
  const v = S.day === today() ? view() : null;
  const stops = v ? v.events.filter(e => e.job && e.lat != null && e.tin).sort((a, b) => (a.tin < b.tin ? 1 : -1)) : [];
  const pre = s.posNote ? s.posNote + ' - measured' : 'Finding where you are - for now measured';
  if (stops.length) return { at: stops[0], note: pre + ' from your last stop.' };
  return s.data && s.data.shop ? { at: s.data.shop, note: pre + ' from the shop.' } : { at: null, note: '' };
}
function findHtml(s) {
  return `<div class="actions top"><button class="alt" data-a="cancel">Close</button></div><h3>Find more work</h3>
    <div class="sub">Time left today? Call the customer. If they say yes, the job moves to today.</div>
    <input type="text" id="fwq" placeholder="Search name, street, town, job number" autocomplete="off" autocorrect="off" value="${esc(s.q)}">
    <div id="fwbody">${findBody(s)}</div>`;
}
function findBody(s) {
  const d = s.data;
  let h = '';
  if (s.err) h += `<div class="flag">${esc(s.err)}${d ? ' - showing the list from ' + esc(whenText(d.at)) : ''}.</div>`;
  if (!d) return h + `<div class="msg">${s.err ? 'Find more work needs signal the first time.' : 'Loading the coming jobs…'}</div>`;
  const from = findFrom(s), moving = new Set(callsWaiting().filter(i => i.result === 'confirmed').map(i => i.eventId));
  const words = s.q.toLowerCase().split(/\s+/).filter(Boolean), t = today();
  const have = new Set(((S.day === t && S.data && S.data.events) || []).map(e => e.id));
  let list = d.jobs.filter(j => j.date > t && !moving.has(j.id) && !have.has(j.id)).map(j => Object.assign({}, j, { mi: from.at && j.lat != null ? miles(from.at, j) : null }));
  const notIn = list.filter(j => !j.ready.ok).length;
  if (words.length) list = list.filter(j => { const hay = [j.title, j.where, j.crew].concat(j.lines).join(' ').toLowerCase(); return words.every(w => hay.includes(w)); });
  else list = list.filter(j => j.ready.ok);
  list.sort((a, b) => (a.mi == null) - (b.mi == null) || a.mi - b.mi || (a.date < b.date ? -1 : 1));
  if (d.testing && !s.as) h += '<div class="flag">Test mode: only jobs that start with TEST can be moved. Search "test" to find them.</div>';
  if (from.note) h += `<div class="meta">${esc(from.note)}</div>`;
  if ((d.unread || []).length) h += `<div class="flag">Google could not read: ${esc(d.unread.join(', '))}. Some jobs may be missing.</div>`;
  h += `<div class="meta">${words.length ? plural(list.length, 'job') + ' found' : 'Nearest first · ' + plural(list.length, 'job') + ' ready'}${!words.length && notIn ? ` · ${notIn} waiting on materials (search to see them)` : ''} · straight-line miles${s.loading ? ' · updating…' : ''}</div>`;
  if (!list.length) return h + `<div class="msg">${words.length ? 'No coming job matches that.' : 'No coming jobs are ready to move up.'}</div>`;
  h += list.slice(0, s.show).map(j => findCard(j, d)).join('');
  if (list.length > s.show) h += `<button class="alt nearbyB" data-a="fmore">Show more (${list.length - s.show} left)</button>`;
  return h;
}
function jobOf(j) { try { return parseJob(j.lines || [], {}); } catch (e) { return null; } }
/** Moving a job up is no use if nobody is there with the key. */
function keyWarn(lines) {
  const k = keyFor(lines);
  return k ? `<div class="fwwarn">🔑 Key pickup needed${k.place ? ': ' + withCalls(k.place) : ''}${k.notes.map(n => ' - ' + withCalls(n)).join('')}. Make sure you can get the key today before you move this job.</div>` : '';
}
function findCard(j, d) {
  const J = jobOf(j), type = (J && J.type) || (j.kind === 'Measure' ? 'MEASURE' : '');
  let u = null;
  try { u = unitOf(j.where, j.lines, j.title); } catch (e) { u = null; }
  const shop = /INSTALL/.test(type) && d.shop && j.lat != null ? miles(d.shop, j) : null;
  const wait = callsWaiting().find(i => i.eventId === j.id);
  return `<div class="nb" id="fw-${esc(j.id)}">
    <div class="nbtop"><span class="nbmi">${j.mi == null ? 'no map point' : milesText(j.mi)}</span>${shop == null ? '' : `<span class="nbwhen">${milesText(shop)} from the shop</span>`}<span class="nbtime">${j.mins ? lengthText(j.mins) : 'time not given'}${j.men ? ' · ' + plural(j.men, 'man').replace('mans', 'men') : ''}</span></div>
    <div class="nbtitle">${esc(j.title)}</div>
    <div class="nbwhen">Booked ${esc(dayLabel(j.date))} ${esc(t12(j.start))}${j.crew ? ' for ' + esc(j.crew) : ''}${j.any ? ' · <b>any crew can take it</b>' : ''}</div>
    ${u ? `<div class="unit"><span class="ubadge">${esc(u.label)}</span>${u.place ? ` <span class="uplace">${esc(u.place)}</span>` : ''}</div>` : ''}
    <div class="nbscope">${type ? `<span class="jtype ${TYPE_CLASS[type] || ''}">${esc(type)}</span> ` : ''}${J && J.scope ? withCalls(J.scope) : ''}</div>
    ${j.ready.ok ? '' : `<div class="fwwarn">⚠ Not ready: ${esc(j.ready.why)}</div>`}
    ${keyWarn(j.lines)}
    ${j.warns.map(w => `<div class="fwwarn">⚠ ${esc(w)}</div>`).join('')}
    ${j.asks.req.length || j.asks.avail.length ? `<div class="nbask"><div class="alabel">⚠ The customer asked for certain days or is away</div>${j.asks.req.concat(j.asks.avail).map(l => `<div class="nbnote">${esc(l)}</div>`).join('')}</div>` : ''}
    ${j.told ? `<div class="fwinfo">Customer was told ${esc(j.told.trim())}</div>` : ''}
    ${j.calls.map(l => `<div class="fwinfo">📞 ${esc(l)}</div>`).join('')}
    ${wait ? `<div class="fwinfo">📞 ${esc((CALLS.find(c => c.v === wait.result) || {}).label)} - waiting to send</div>` : ''}
    ${j.where ? `<a class="where" data-map="${esc(j.where)}" href="${esc(mapsLink(j.where))}" target="_blank" rel="noopener">📍 ${esc(j.where)}</a>` : ''}
    ${J && J.main ? `<div class="nbc"><b>${esc(J.main.name)}</b> ${J.main.phones.map(callLink).join(' ')}</div>` : ''}
    ${fold('fw:' + j.id, 'All job details', `<div class="lines">${crewLines(j.lines).map(l => '<div>' + withCalls(l) + '</div>').join('')}</div>`)}
    ${S.as || (d.testing && !j.test) ? '' : `<button class="fwcall" data-a="fcall" data-ev="${esc(j.id)}">I called - tap the result</button>`}
  </div>`;
}
/** Today's stops still open that the new time runs into. */
function overlapHtml(s) {
  if (s.pick !== 'confirmed' || !/^\d\d:\d\d$/.test(s.time)) return '';
  const a = minsOf(s.time), b = a + (s.job.mins || 60), v = S.day === today() ? view() : null;
  const hit = v ? v.events.filter(e => e.job && !e.close && !e.tout && e.end && minsOf(e.start) < b && minsOf(e.end) > a) : [];
  return hit.length ? `<div class="fwwarn">⚠ Runs into ${hit.map(e => esc(t12(e.start) + '–' + t12(e.end) + ' ' + e.title)).join(' and ')}</div>` : '';
}
function callHtml(s) {
  const j = s.job, J = jobOf(j), phones = J && J.main ? J.main.phones : [];
  let h = `<h3>How did the call go?</h3><div class="sub">${esc(j.title)}<br>Booked ${esc(dayLabel(j.date))} ${esc(t12(j.start))}</div>`;
  if (J && J.main) h += `<div class="fwphone">${esc(J.main.name)} ${phones.map(callLink).join(' ')}</div>`;
  h += `<div class="pick calls">${CALLS.map(c => `<button data-a="fpick" data-v="${c.v}" aria-pressed="${s.pick === c.v}">${c.label}</button>`).join('')}</div>`;
  if (s.pick === 'confirmed') h += `<div class="q">What time today did you tell them?</div><input type="time" id="ftime" value="${esc(s.time)}"><div id="foverlap">${overlapHtml(s)}</div>`;
  if (s.pick) h += `<div class="q">Anything to add? (optional)</div><textarea id="txt" class="short" maxlength="500" placeholder="What the customer said">${esc(s.note)}</textarea>`;
  h += `<div class="actions"><button class="alt" data-a="fcancel">Back</button><button data-a="fsend"${s.pick ? '' : ' disabled'}>${s.pick === 'confirmed' ? 'Move to today' : 'Save'}</button></div>`;
  if (s.pick && s.pick !== 'confirmed') h += `<div class="hint">The job stays on ${esc(dayLabel(j.date))}. The result goes in its notes.</div>`;
  return h;
}
function backToFind(f) {
  openSheet(f);
  const p = $('#sheet .pane'); if (p) p.scrollTop = f.y || 0;
}
async function sendCall(s) {
  if (!s.pick) return;
  const want = s.pick === 'confirmed';
  if (want && !/^\d\d:\d\d$/.test(s.time)) { toast('Pick the time first'); return; }
  if (s.sent) return;   // a second tap on the same button
  s.sent = true;
  const it = { id: uid(), type: 'op', kind: 'call', tapped: new Date().toISOString(), tries: 0, next: 0, day: today(), eventId: s.job.id, ticket: s.job.ticket || '', job: s.job.title,
    result: s.pick, time: want ? s.time : '', note: s.note.trim() };
  await qPut(it); await refreshQ();
  if (want) { closeSheet(); if (S.day !== today()) await goDay(today()); } else backToFind(s.from);
  render();
  toast(navigator.onLine === false ? 'Saved on the phone - goes when you have signal' : want ? 'Moving the job to today…' : 'Saved in the job notes');
  pump();
}
function backHtml(s) {
  return `<h3>Undo the move?</h3><div class="sub">${esc(s.title)}<br>The job goes back to ${esc(dayLabel(s.from))}, same time as before.</div>
    <div class="q">Does the customer need a call about it?</div>
    <div class="pick"><button data-a="fbackgo" data-v="ok">No - they know, or were never called</button><button data-a="fbackgo" data-v="tell">Yes - someone still has to call</button></div>
    <div class="actions"><button class="alt" data-a="cancel">Keep it on today</button></div>`;
}
/** Google's answer to a call result or an Undo. A job that could not be moved stays on the list until he taps OK. */
async function findAnswer(it, res) {
  if (res && res.fixed) {   // it stays on the list until he taps OK
    S.fwNo = (S.fwNo || []).filter(x => x.id !== it.id).concat({ id: it.id, d: today(), job: it.job || 'Fuel', msg: res.msg }).slice(-5);
    await kvSet('fwNo', S.fwNo);
    setTimeout(() => { if (S.day === it.day && !S.as) loadDay(S.day); if (/^fuel/.test(it.kind)) loadFuel(true); }, 200);
    return;
  }
  if (it.kind === 'fix') return fixAnswer(it, res);
  if (/^fuel/.test(it.kind)) return loadFuel(true);
  if (it.kind !== 'call' && it.kind !== 'moveback') return;
  const ok = res && (it.kind === 'moveback' ? res.undone : it.result !== 'confirmed' ? !res.msg : res.moved);
  if (!ok) {
    S.fwNo = (S.fwNo || []).concat({ id: it.id, d: today(), job: it.job, msg: (it.kind === 'moveback' ? 'NOT undone. ' : it.result === 'confirmed' ? 'NOT moved to today. ' : 'Call not noted. ') + ((res && res.msg) || 'Google gave no reason. Tell Colby.') }).slice(-5);
    await kvSet('fwNo', S.fwNo);
  } else if (it.kind === 'moveback') toast('The job is back on its old day');
  else if (it.result === 'confirmed') toast('Moved to today - ' + it.job.slice(0, 50));
  if (it.kind === 'moveback' || it.result === 'confirmed') setTimeout(() => { if (S.day === today()) loadDay(S.day); }, 200);
  if (S.sheet && S.sheet.type === 'find') { const s = S.sheet; setTimeout(() => loadFind(s), 200); }
}
/** On today's list: moves still waiting to reach Google, and ones Google could not make. */
function findFlags() {
  return callsWaiting().filter(i => i.result === 'confirmed').map(i => `<div class="flag">Moving to today: ${esc(i.job)} at ${esc(t12(i.time))}${i.tries || navigator.onLine === false ? ' - waiting for signal' : '…'}</div>`).join('')
    + S.q.filter(i => i.kind === 'moveback').map(i => `<div class="flag">Going back to its old day: ${esc(i.job)}…</div>`).join('')
    + (S.fwNo || []).filter(x => x.d === today()).map(x => `<div class="flag">${esc(x.job)}: ${esc(x.msg)}<button data-a="fclear" data-v="${esc(x.id)}">OK</button></div>`).join('');
}

/* ---------- measuring adds and deducts (v2.11, Colby 12/27) ----------
   The numbers are in the office's sheet, never in this public file. The phone keeps the last list it got, so it works
   with no signal. S.adds = { list, unknown, pages, bad?, at }. */
const ADD_TABS = [['store', 'Storefront'], ['curtain', 'Curtain wall'], ['patio', 'Patio doors'], ['window', 'Windows'], ['door', 'Store doors'], ['shower', 'Showers'], ['how', 'How to measure']];
const ADDS_FRESH = 36e5;   // asked for again after an hour when the day loads, and every time the list is opened
let addsAsking = false;
async function addsSaved() { if (!S.adds) S.adds = await kvGet('adds') || null; return S.adds; }
/** Gets the newest list. A failed or odd answer never replaces the one on the phone. */
async function loadAdds(force) {
  await addsSaved();
  if (addsAsking || S.blocked || (!force && S.adds && Date.now() - S.adds.at < ADDS_FRESH)) return;
  addsAsking = true; S.addsErr = '';
  try {
    const j = await api('adds', {}, 20000);
    if (!Array.isArray(j.list) || !j.list.length || !Array.isArray(j.unknown) || !j.pages) throw new Error('Google sent an incomplete answer');
    S.adds = { list: j.list, unknown: j.unknown, pages: j.pages, bad: j.bad || [], at: Date.now() };
    await kvSet('adds', S.adds);
  } catch (e) { S.addsErr = String(e.message || e); }
  addsAsking = false;
  if (S.sheet && S.sheet.type === 'adds' && $('#adbody')) $('#adbody').innerHTML = addsBody(S.sheet);
}
const ADDS_BTN = '<button class="nearbyB findB" data-a="adds">📐 Measuring adds</button>';
const inNum = x => { const m = /^(?:(\d+)-)?(\d+)(?:\/(\d+))?$/.exec(x); return m ? Number(m[1] || 0) + Number(m[2]) / Number(m[3] || 1) : 0; };
const addTab = id => (ADD_TABS.find(t => t[0] === id) || [])[1] || '';
/** What the search box looks through. Inch marks are dropped, so 1/4" and 1/4 find the same things. */
const addWords = s => s.toLowerCase().replace(/["\u201d\u2033]/g, ' ').split(/[\s,]+/).filter(Boolean);
const ADD_ALSO = { store: 'store front frame framing', curtain: 'curtainwall', patio: 'sliding glass door slider sgd', window: 'house home residential', door: 'entrance commercial transom storefront' };
const addHay = x => ' ' + addWords([x.m, x.n, addTab(x.t), ADD_ALSO[x.t] || '', (x.s || []).concat(x.gt || []).join(' '), x.d || '', x.g || '', x.k || '', x.m === 'Efco' ? 'apogee' : '', x.ssg ? 'ssg' : ''].join(' ')).join(' ') + ' ';
/** Impact or not. A system whose maker doesn't say stays in both, marked not confirmed, so a filter never hides it. */
const ADD_IMP = { yes: 'Impact', no: 'Not impact', both: 'Impact and not impact, same number' };
const impFits = (x, want) => !want || !x.i || x.i === 'both' || x.i === want;
/** "impact", "non-impact" or "not impact" typed in the search box works like the buttons. */
function addAsk(q) {
  let imp = '';
  const rest = q.replace(/\b(?:non|not)[\s-]*impact\b/gi, () => { imp = 'no'; return ' '; }).replace(/\bimpact\b/gi, () => { imp = imp || 'yes'; return ' '; });
  return { imp, words: addWords(rest) };
}
/** Letters can match inside a word; a number has to be the start of one, so "50" does not find 1500. One digit is a size: "2" does not find 2-1/4. */
const addHit = (hay, w) => hay.includes(/^\d$/.test(w) ? ` ${w} ` : /^\d/.test(w) ? ' ' + w : w);
async function openAdds() {
  await addsSaved().catch(() => {});
  openSheet({ type: 'adds', q: '', tab: S.addTab || ADD_TABS[0][0], imp: '', gt: '', sl: '' });
  loadAdds(true);
}
function addsHtml(s) {
  return `<div class="actions top"><button class="alt" data-a="cancel">Close</button></div><h3>Measuring adds</h3>
    <input type="text" id="adq" placeholder="Search maker, system or size: Efco 402" autocomplete="off" autocorrect="off" value="${esc(s.q)}">
    <div id="adbody">${addsBody(s)}</div>`;
}
function addsBody(s) {
  if (!S.adds) return addsAsking || !S.addsErr ? '<div class="msg">Getting the list\u2026</div>'
    : '<div class="msg">The list isn\u2019t on this phone yet. Open this once where you have signal, and after that it works without any. Until then, write down the DLO, maker, series and sightline, and ask the office.</div>';
  const { imp, words } = addAsk(s.q);
  if (words.length || imp) {
    const hits = S.adds.list.filter(x => { if (!impFits(x, imp)) return false; const hay = addHay(x); return words.every(w => addHit(hay, w)); });
    return `<div class="meta">${plural(hits.length, 'match').replace(/matchs$/, 'matches')} in all tabs</div>`
      + (hits.length ? hits.map(x => addCard(x, true)).join('') : '<div class="msg">Not on the list. Write down the DLO, the maker, the series and the sightline, and ask the office before anyone figures a glass size.</div>');
  }
  let h = `<div class="pick adtabs">${ADD_TABS.map(([id, w]) => `<button data-a="adtab" data-v="${id}" aria-pressed="${s.tab === id}">${esc(w)}</button>`).join('')}</div>`;
  if (S.adds.pages[s.tab]) return h + S.adds.pages[s.tab].map(([t, lines]) => `<div class="nb"><div class="nbtitle">${esc(t)}</div><ul class="adul">${lines.map(l => `<li>${esc(l)}</li>`).join('')}</ul></div>`).join('') + addsFoot();
  const all = S.adds.list.filter(x => x.t === s.tab && impFits(x, s.imp)), uniq = k => [...new Set([].concat(...all.map(x => x[k] || [])))];
  const chips = (label, act, list, on, name) => list.length < 2 ? '' : `<div class="adf"><span class="alabel">${label}</span>${[''].concat(list).map(v => `<button data-a="${act}" data-v="${esc(v)}" aria-pressed="${on === v}">${v ? esc(name(v)) : 'Any'}</button>`).join('')}</div>`;
  h += chips('Impact', 'adimp', ['yes', 'no'], s.imp, v => ADD_IMP[v]);
  h += chips('Glass', 'adgt', uniq('gt').filter(v => v !== 'impact'), s.gt, v => v + '"');
  h += chips('Sightline', 'adsl', uniq('s').sort((a, b) => inNum(a) - inNum(b)), s.sl, v => v + '"');
  // a system whose sightline or glass is not on the maker's sheet stays in the list, so a filter never hides a possible match
  const list = all.filter(x => (!s.gt || !(x.gt || []).length || x.gt.includes(s.gt)) && (!s.sl || !(x.s || []).length || x.s.includes(s.sl)));
  h += s.tab === 'door' ? '<div class="meta"><b>Take off</b> the glass opening, metal to metal with the stops off.</div>' : '<div class="meta"><b>Add</b> to the DLO, the glass you can see. Totals for width and height, not per side.</div>';
  h += addUnknown(s, list);
  [...new Set(list.map(x => x.m))].forEach(m => { h += `<div class="gh">${esc(m)}</div>` + list.filter(x => x.m === m).map(x => addCard(x)).join(''); });
  if (!list.length) h += '<div class="msg">Nothing on the list fits. Check the buttons you picked, or ask the office.</div>';
  return h + addsFoot();
}
const addsFoot = () => `<p class="ver">List saved on this phone ${esc(new Date(S.adds.at).toLocaleString('en-US', { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' }))}. Wrong or missing? Tell Colby.</p>`
  + ((S.adds.bad || []).length ? `<div class="flag">Measuring adds sheet: the app can\u2019t read row ${esc([...new Set(S.adds.bad)].join(', '))}. Only you see this.</div>` : '');
/** Maker not known: AGM's safe rule, then every different add for what is showing, smallest first. No average - an average fits nobody's metal. */
function addUnknown(s, list) {
  // the closest rule: impact first, then the glass
  const u = S.adds.unknown.filter(x => x.t === s.tab && (!x.i || x.i === s.imp) && (!x.g || x.g === s.gt)).sort((a, b) => (b.i ? 2 : 0) + (b.g ? 1 : 0) - (a.i ? 2 : 0) - (a.g ? 1 : 0))[0]; if (!u) return '';
  const rule = !!u.safe, say = u.say;
  const by = new Map();
  list.filter(x => x.add && !x.ssg && (!s.imp || x.i)).sort((a, b) => inNum(a.add) - inNum(b.add)).forEach(x => { if (!by.has(x.add)) by.set(x.add, new Map()); const g = by.get(x.add); g.set(x.m, (g.get(x.m) || []).concat(x.n + (x.i === 'yes' && !/impact/i.test(x.n) ? ' (impact)' : ''))); });
  const open = S.addUnk ? ' open' : '';
  return `<div class="adunk${rule ? ' rule' : ''}"><div class="alabel">Don\u2019t know who made it?</div><div class="adsay">${esc(say)}</div>`
    + (by.size > 1 ? `<details data-adunk${open}><summary>See how the makers differ: <span class="nw">${[...by.keys()].slice(0, 1)}"</span> to <span class="nw">${[...by.keys()].pop()}"</span></summary>${[...by].map(([a, ms]) => `<div class="adrow"><b>${esc(a)}"</b><span>${[...ms].map(([m, ns]) => esc(m) + ' <small>' + esc(ns.join('; ')) + '</small>').join('<br>')}</span></div>`).join('')}</details>` : '') + '</div>';
}
/** Inches in a sentence, kept on one line: 2-1/2" never breaks after the 2-. */
const adInches = t => esc(t).replace(/(\d)-(\d+\/)/g, '$1\u2011$2');
function addCard(x, withTab) {
  const sg = x.less ? '\u2212' : '+', bits = [(x.s || []).length ? (x.s.length > 1 ? x.s.map(v => v + '"').join(', ') : x.s[0] + '"') + (x.d ? ' x ' + x.d : '') : '', x.g || ''].filter(Boolean);
  const big = x.add ? `<div class="adnum">${sg}${esc(x.add)}"</div>` : x.w ? '' : `<div class="adnum ask">${x.old ? 'Measure<br>old glass' : 'Ask the<br>office'}</div>`;
  return `<div class="nb ad"><div class="adl">${withTab ? `<div class="alabel">${esc(addTab(x.t))}</div>` : ''}<div class="nbtitle">${withTab ? esc(x.m) + ' ' : ''}${esc(x.n)}</div><div class="adimp${x.i === 'yes' ? ' yes' : x.i ? '' : ' unk'}">${ADD_IMP[x.i] || 'Impact not confirmed. Read the glass stamp.'}</div>${bits.length ? `<div class="meta">${esc(bits.join(' \u00b7 '))}</div>` : ''}`
    + (x.w ? `<div class="adwh"><b>Width ${sg}</b> ${adInches(x.w)}<br><b>Height ${sg}</b> ${adInches(x.h)}</div>` : '')
    + (x.how === 'bite' ? '<div class="adwarn">Worked out from the maker\u2019s drawing. Measure the old glass before ordering.</div>' : '')
    + (x.note ? `<div class="adnote">${adInches(x.note)}</div>` : '')
    + (x.says ? `<div class="meta">Maker\u2019s number is ${esc(x.says)}". AGM\u2019s 1/8" is already off.</div>` : '') + `</div>${big}</div>`;
}

/* ---------- the pop-up sheets ---------- */
/* ---------- Fuel (v2.14, Colby 12/30): replaces the paper form at the shop tank ----------
   The meter on the tank only goes up, so a fill-up starts where the last one ended. The man reads the start himself (one tap when
   it matches), because a difference is how a fill-up nobody logged is found. What he has typed is kept on the phone: he puts in the
   start, pumps, and the phone may have gone to sleep before he gets to the end. S.fuel = { trucks, last, mine, far, at }. */
const FUEL_FRESH = 6e5, FUEL_DRAFT_MS = 12 * 36e5;
const FUEL_BOXES = { futruck: 'truck', fumiles: 'miles', fustart: 'start', fuend: 'end', fugal: 'gallons', funote: 'note', fuday: 'day', futime: 'time' };
const fuelNum = x => Number(x).toLocaleString('en-US', { maximumFractionDigits: 1 });
const fuelVal = t => { const x = String(t || '').replace(/[,\s]/g, ''); return /^\d+(\.\d*)?$|^\.\d+$/.test(x) ? Math.round(Number(x) * 10) / 10 : null; };
const fuelTruckNo = t => String(t || '').trim().toUpperCase().replace(/^(TRUCK\b)?[\s#]*/, '').slice(0, 14);
let fuelAsking = false;
async function loadFuel(force) {
  if (!S.meta.fuel || fuelAsking || S.blocked || (!force && S.fuel && Date.now() - S.fuel.at < FUEL_FRESH)) return;
  fuelAsking = true;
  try {
    const j = await api('fuel', {}, 20000);
    if (!Array.isArray(j.trucks) || !j.trucks.length) throw new Error('Google sent an incomplete answer');
    S.fuel = { trucks: j.trucks, last: j.last || null, mine: j.mine || [], far: j.far || 3000, url: j.url || '', at: Date.now() };
    await kvSet('fuel', S.fuel);
  } catch (e) { /* the numbers it had stay */ }
  fuelAsking = false;
  const s = S.sheet;
  if (s && s.type === 'fuel') { const a = document.activeElement; if (a && /^(INPUT|TEXTAREA)$/.test(a.tagName) && a.closest('#sheet')) fuelChanged(s, false); else renderSheet(); }
}
/** The latest numbers, with this phone's own fill-ups that are still waiting to send. */
function fuelNow() {
  const f = S.fuel || { trucks: [], last: null, mine: [], far: 3000 }, gone = S.q.filter(i => i.kind === 'fuelremove').map(i => i.of);
  const wait = S.q.filter(i => i.kind === 'fuel' && !gone.includes(i.id) && !f.mine.some(m => m.id === i.id)).sort((a, b) => (a.day + a.time < b.day + b.time ? -1 : 1));
  const miles = {};
  let last = f.last;
  f.trucks.forEach(t => { miles[t.n] = t.miles; });
  wait.forEach(i => {
    if (i.where === 'shop' && (!last || last.day + last.time <= i.day + i.time)) last = { end: i.end, truck: i.truck, by: 'you', day: i.day, time: i.time };
    miles[i.truck] = i.miles;
  });
  return { trucks: f.trucks, last, miles, far: f.far, url: f.url, mine: f.mine.filter(m => !gone.includes(m.id)).concat(wait.map(i => ({ id: i.id, truck: i.truck, gal: i.gallons, day: i.day, time: i.time, wait: true }))) };
}
const fuelTruck = n => ((S.fuel || {}).trucks || []).find(t => t.n === fuelTruckNo(n));
const fuelDraft = () => { const d = S.fuelDraft; return d && Date.now() - d.at < FUEL_DRAFT_MS && (d.truck || d.miles || d.start || d.end || d.gallons || d.pic) ? d : null; };
const fuelBtn = () => { const d = fuelDraft(); return `<button class="nearbyB findB${d ? ' fuelgo' : ''}" data-a="fuel">⛽ ${d ? 'Finish your fill-up' + (d.truck ? ' - truck ' + esc(fuelTruckNo(d.truck)) : '') : 'Fuel'}</button>`; };
async function openFuel() {
  if (S.as) { toast('Crew tabs are read only'); return; }
  if (!fuelDraft()) dropReceipt(); else if (!S.fuelPic) S.fuelPic = (await kvGet('fuelPic').catch(() => null)) || null;
  openSheet(Object.assign({ truck: '', other: false, where: 'shop', wherePicked: false, miles: '', start: '', end: '', gallons: '', note: '', late: false, day: '', time: '', pic: false }, fuelDraft() || {}, { type: 'fuel', sure: '', sent: false }));
  loadFuel(true);
}
/** Keeps what he has typed. all: draw the form again (a button); else only the lines that depend on what he typed, so the keyboard stays up. */
function fuelChanged(s, all) {
  const d = Object.assign({}, s, { at: Date.now() }); delete d.type; delete d.sure; delete d.sent;
  S.fuelDraft = d; kvSet('fuelDraft', d).catch(() => {});
  s.sure = '';
  renderMain();
  if (all) return renderSheet();
  const i = $('#fuinfo'), b = $('#fusend'), l = $('#fulast'), m = $('#fumlast');
  if (i) i.innerHTML = fuelInfo(s); if (b) b.textContent = 'Send'; if (l) l.innerHTML = fuelLast(s); if (m) m.innerHTML = fuelMilesLast(s);
}
const fuelGal = s => { if (s.where !== 'shop') return fuelVal(s.gallons); const a = fuelVal(s.start), b = fuelVal(s.end); return a == null || b == null ? null : Math.round((b - a) * 10) / 10; };
const NO_RECEIPT = 'No photo of the receipt yet. Take one, or send without it.';
/** What looks wrong. It never stops him: he can send it anyway, and the sheet marks it for Colby. */
function fuelOdd(s) {
  const f = fuelNow(), t = fuelTruck(s.truck), out = s.sure && s.where !== 'shop' && !S.fuelPic ? [NO_RECEIPT] : [], gal = fuelGal(s), start = fuelVal(s.start), miles = fuelVal(s.miles), was = f.miles[fuelTruckNo(s.truck)];
  if (s.late) return out.concat(gal > ((t && t.max) || 45) ? [`${fuelNum(gal)} gallons is more than this truck should hold.`] : []);   // an older fill-up is not next in line
  if (s.where === 'shop' && start != null && f.last && start < f.last.end) out.push(`The meter only goes up. The last fill-up ended at ${fuelNum(f.last.end)}, so the start should not be lower.`);
  if (s.where === 'shop' && start != null && f.last && start > f.last.end + 300) out.push(`The start is a long way past the last number (${fuelNum(f.last.end)}). Check the decimal point.`);
  if (gal > ((t && t.max) || 45)) out.push(`${fuelNum(gal)} gallons is more than this truck should hold.`);
  if (miles != null && was != null && miles < was) out.push(`Truck ${fuelTruckNo(s.truck)} had ${fuelNum(was)} miles last time, so ${fuelNum(miles)} is too low. Right truck?`);
  if (miles != null && was != null && miles > was + f.far) out.push(`Truck ${fuelTruckNo(s.truck)} had ${fuelNum(was)} miles last time. ${fuelNum(miles)} is a big jump.`);
  return out;
}
function fuelInfo(s) {
  const f = fuelNow(), gal = fuelGal(s), start = fuelVal(s.start), odd = fuelOdd(s);
  let h = '';
  if (gal != null && gal > 0) h += s.where === 'shop' ? `<div class="fugal">${fuelNum(gal)} gallons</div>` : '';
  else if (gal != null && s.where === 'shop' && String(s.end).length >= String(s.start).length) h += '<div class="flag">The end number has to be higher than the start.</div>';
  const gap = s.where === 'shop' && !s.late && start != null && f.last ? Math.round((start - f.last.end) * 10) / 10 : 0;
  if (gap >= 1 && gap <= 300) h += `<div class="fwwarn">${fuelNum(gap)} gallons went out since the last fill-up that was logged. Start with what the meter shows. If you know who filled up, put it in the note.</div>`;
  return h + odd.map(x => `<div class="fwwarn">${esc(x)}</div>`).join('');
}
function fuelLast(s) {
  const l = fuelNow().last;
  if (!l || s.late) return '';
  const same = fuelVal(s.start) === l.end;
  return `<button class="${same ? 'set' : 'alt'} fusame" data-a="fusame" data-v="${esc(l.end)}">${same ? '✓ ' : ''}Meter shows ${esc(fuelNum(l.end))}</button>
    <div class="hint">That is where the last fill-up ended (${l.by === 'you' ? 'you' : esc(String(l.by).split(/\s+/)[0])}, truck ${esc(l.truck)}, ${esc(dayLabel(l.day))} ${esc(t12(l.time))}). If the meter shows something else, type what it shows.</div>`;
}
function fuelMilesLast(s) { const was = fuelNow().miles[fuelTruckNo(s.truck)]; return s.truck && was != null ? 'Last time: ' + fuelNum(was) : ''; }
function fuelHtml(s) {
  const f = fuelNow(), box = (id, v, ph, mode) => `<input type="text" inputmode="${mode || 'decimal'}" id="${id}" value="${esc(v)}" placeholder="${ph}" maxlength="${id === 'futruck' ? 14 : 12}" autocomplete="off">`;
  const n = fuelTruckNo(s.truck);
  let h = `<h3>⛽ Fuel</h3><div class="sub">Your name, the date and the time are filled in for you.</div>
    <label class="lb">Truck #</label><div class="pick">${f.trucks.map(t => `<button data-a="futruck" data-v="${esc(t.n)}" aria-pressed="${!s.other && n === t.n}">${esc(t.n)}</button>`).join('')}<button data-a="fuother" aria-pressed="${s.other}">Other</button></div>
    ${s.other ? box('futruck', s.truck, 'Truck number or name', 'text') : ''}
    <label class="lb">Where</label><div class="pick two"><button data-a="fuwhere" data-v="shop" aria-pressed="${s.where === 'shop'}">Shop tank</button><button data-a="fuwhere" data-v="station" aria-pressed="${s.where !== 'shop'}">Gas station</button></div>
    <label class="lb" for="fumiles">Miles on the truck <span class="pl" id="fumlast">${fuelMilesLast(s)}</span></label>${box('fumiles', s.miles, 'From the dash', 'numeric')}`;
  if (s.where === 'shop') h += `<label class="lb" for="fustart">Meter number before you start</label><div id="fulast">${fuelLast(s)}</div>${box('fustart', s.start, 'Total gallons, before')}
    <label class="lb" for="fuend">Meter number when you are done</label>${box('fuend', s.end, 'Total gallons, after')}`;
  else {
    h += `<label class="lb" for="fugal">Gallons</label>${box('fugal', s.gallons, 'From the pump or the receipt')}<label class="lb">Receipt</label>`;
    const file = (words, cam) => `<label class="btn alt">${words}<input type="file" accept="image/*"${cam ? ' capture="environment"' : ''} data-fuel="1"></label>`;
    h += S.fuelPic ? `<img class="fupic" alt="Your receipt photo" src="${receiptUrl()}"><div class="btns two">${file('📷 Take it again', true)}<button class="alt" data-a="funopic">Remove</button></div>`
      : `<div class="btns two nqb">${file('📷 Photo of the receipt', true)}${file('🖼️ From my photos')}</div>`;
  }
  h += `<div id="fuinfo">${fuelInfo(s)}</div>
    <label class="lb" for="funote">Note <span class="pl">(optional)</span></label><input type="text" id="funote" maxlength="300" value="${esc(s.note)}" autocomplete="off">`;
  h += s.late ? `<label class="lb">When you filled up</label><div class="fuwhen"><input type="date" id="fuday" max="${today()}" value="${esc(s.day)}"><input type="time" id="futime" value="${esc(s.time)}"></div>`
    : '<button class="link" data-a="fuwhen">Filled up earlier? Change the day or time</button>';
  h += `<div class="actions"><button class="alt" data-a="cancel">Close</button><button id="fusend" data-a="fusend">${s.sure ? 'Send anyway' : 'Send'}</button></div>`;
  if (fuelDraft()) h += '<div class="hint">What you typed stays here if you close this or the phone goes to sleep.</div><button class="link danger" data-a="fuclear">Clear this and start over</button>';
  if (f.mine.length) h += `<label class="lb">Your fill-ups sent today</label>${f.mine.map(m => `<div class="furow"><span>Truck ${esc(m.truck)}, ${esc(fuelNum(m.gal))} gal, ${m.day === today() ? '' : esc(dayLabel(m.day)) + ' '}${esc(t12(m.time))}${m.wait ? ' (sending)' : ''}</span><button class="link" data-a="furemove" data-v="${esc(m.id)}">Take back</button></div>`).join('')}`;
  if (f.url) h += `<p class="ver"><a href="${esc(f.url)}" target="_blank" rel="noopener">Open the fuel log</a> (only you see this)</p>`;
  return h;
}
async function fuelSend(s) {
  if (s.sent) return;
  const truck = fuelTruckNo(s.truck), miles = fuelVal(s.miles), gal = fuelGal(s), shop = s.where === 'shop', start = fuelVal(s.start), end = fuelVal(s.end);
  const miss = !truck ? 'Pick the truck first' : miles == null ? 'Put in the miles' : shop && start == null ? 'Put in the meter number before you start' : shop && end == null ? 'Put in the meter number when you are done'
    : gal == null ? 'Put in the gallons' : gal <= 0 ? (shop ? 'The end number has to be higher than the start' : 'Put in the gallons') : '';
  if (miss) { toast(miss); return; }
  const day = s.late ? s.day : today(), time = s.late ? String(s.time).slice(0, 5) : hhmmNow();
  if (!/^\d{4}-\d\d-\d\d$/.test(day) || !/^\d\d:\d\d$/.test(time)) { toast('Pick the day and time'); return; }
  if (day + time > today() + hhmmNow()) { toast('That time has not come yet'); return; }
  if (!shop && !S.fuelPic && !s.sure) s.sure = 'x';   // no receipt photo: asked once, when he taps Send
  const odd = fuelOdd(s).join('|');
  if (odd && s.sure !== odd) { s.sure = odd; renderSheet(); toast('Check the yellow box, then tap Send anyway'); const w = $('#fuinfo'); if (w && w.scrollIntoView) w.scrollIntoView({ block: 'center' }); return; }
  s.sent = true;
  const pic = !shop && S.fuelPic;
  const it = await addItem({ id: '', title: '' }, { kind: 'fuel', day, time, truck, where: shop ? 'shop' : 'station', miles: Math.round(miles), start: shop ? start : '', end: shop ? end : '', gallons: gal, note: s.note.trim() }, 'Fuel: truck ' + truck + ', ' + fuelNum(gal) + ' gal');
  if (pic) await photoPut({ id: uid(), type: 'receipt', of: it.id, truck, day, eventId: '', job: '', tapped: new Date().toISOString(), tries: 0, next: 0 }, pic);
  S.fuelDraft = null; await kvSet('fuelDraft', null).catch(() => {}); dropReceipt();
  await refreshQ(); closeSheet(); render();
}
/* The receipt photo: with the form until Send, then its own item, sent once Google has the fill-up it belongs to. */
let fuPicUrl = '';
function receiptUrl() { if (!fuPicUrl && S.fuelPic) fuPicUrl = URL.createObjectURL(new Blob([S.fuelPic], { type: 'image/jpeg' })); return fuPicUrl; }
function setReceipt(buf) { if (fuPicUrl) { URL.revokeObjectURL(fuPicUrl); fuPicUrl = ''; } S.fuelPic = buf || null; return kvSet('fuelPic', S.fuelPic).catch(() => {}); }
function dropReceipt() { if (S.fuelPic || fuPicUrl) setReceipt(null); else kvSet('fuelPic', null).catch(() => {}); }
async function fuelPhoto(file) {
  let buf;
  try { buf = await shrink(file); } catch (e) { toast('That photo could not be read - please take it again'); return; }
  await setReceipt(buf);
  const s = S.sheet;
  if (s && s.type === 'fuel') { s.pic = true; fuelChanged(s, true); }
}
/** Undo on a fill-up puts its receipt photo back on the form. */
async function receiptBack(of) {
  const r = (await qAll()).find(i => i.type === 'receipt' && i.of === of);
  if (!r) return;
  await setReceipt(await bGet(r.id)); await qDel(r.id);
  S.fuelDraft.pic = true;
}
async function sendReceipts() {
  const all = await qAll();
  for (const it of all.filter(i => i.type === 'receipt' && (i.next || 0) <= Date.now())) {
    if (all.some(i => i.id === it.of)) { it.next = Date.now() + 3000; await qPut(it); continue; }   // its fill-up goes first
    try {
      const buf = await bGet(it.id);
      if (buf) {
        const b = new Uint8Array(buf); let t = '';
        for (let i = 0; i < b.length; i += 32768) t += String.fromCharCode.apply(null, b.subarray(i, i + 32768));
        await api('receipt', { of: it.of, tapped: it.tapped, data: btoa(t) }, 60000);
      }
      await qDel(it.id); await logSent(it);
    } catch (e) { backoff(it, e, 'receipt photo'); await qPut(it); }
  }
}
/** Take back a fill-up: one still on the phone just goes; one that was sent is marked in the sheet. */
async function fuelRemove(id, el) {
  if (el.dataset.sure !== '1') { el.dataset.sure = '1'; el.textContent = 'Tap again to take it back'; return; }
  const it = S.q.find(i => i.id === id);
  if (it && !it.tries && !it.left && !flying.has(id) && (it.next || 0) > Date.now()) { await undo(id); S.fuelDraft = null; dropReceipt(); await kvSet('fuelDraft', null).catch(() => {}); render(); renderSheet(); return; }
  await addItem({ id: '', title: '' }, { kind: 'fuelremove', day: today(), of: id }, 'Fill-up taken back', true);
  renderSheet();
}

/* ---------- Colby's fixes (v2.16, Colby 12/30) ----------
   On a crew tab Colby can change what the man entered, on any day; "Needs a look" lists what seems wrong in the last week.
   A fix goes straight to Google and needs signal, so he sees at once that it went through: nothing waits on his phone.
   Google keeps the old value for Undo and doesn't let the man's phone write over a fix. */
/** Colby's fix of a time or close-out that is still set. After he cleared one, the man enters it again as usual. */
const heldFix = (ev, what) => (ev.fixes || []).filter(f => f.what === what).slice(-1).filter(f => !f.empty)[0] || null;
/** On the job, for the man and for Colby: what was changed. Only Colby gets Undo. */
function fixesBox(ev) {
  const list = ev.fixes || [];
  if (!list.length) return '';
  const own = S.as && S.meta.admin;
  return `<div class="fixes"><div class="alabel">✏️ Changed by ${esc(list[list.length - 1].by)}</div>${list.map(f => `<div class="furow"><span>${esc(f.text)}</span>${own ? `<button class="link" data-a="aUndo" data-v="${esc(f.id)}" data-day="${esc(S.day)}">Undo</button>` : ''}</div>`).join('')}</div>`;
}
function fixBtns(ev) {
  if (!S.meta.admin) return '';
  return `<div class="btns"><button data-a="aTime" data-ev="${esc(ev.id)}">✏️ Fix times</button><button data-a="aCloseOpen" data-ev="${esc(ev.id)}">✏️ ${ev.close ? 'Fix close-out' : 'Close it out'}</button>
    ${ev.photos ? `<button class="wide" data-a="aPhotos" data-ev="${esc(ev.id)}">✏️ Fix photos and scans</button>` : ''}</div>`;
}
function fillsBox(list) {
  if (!list.length) return '';
  return `<div class="card fills"><b>⛽ Fuel he logged</b>${list.map((f, i) => `<div class="furow"><span>${esc(fillText(f))}${f.check ? `<br><small>${esc(f.check)}</small>` : ''}</span><button class="link" data-a="aFuel" data-v="${i}">Fix</button></div>`).join('')}</div>`;
}
const fillText = f => `${t12(f.time)}, truck ${f.truck}, ${fuelNum(f.gal || 0)} gal, ${f.miles == null ? 'no' : fuelNum(f.miles)} miles` + (f.shop ? `, meter ${f.start == null ? '?' : fuelNum(f.start)} to ${f.end == null ? '?' : fuelNum(f.end)}` : ', gas station');

/** Sends one fix. The same tap sent again keeps its id, so it is never done twice; anything changed gets a new one. */
async function adminSend(s, body, msg) {
  if (s.busy) return;
  const sig = JSON.stringify(body);
  if (s.sig !== sig) { s.sig = sig; s.sendId = uid(); }
  s.busy = true; s.err = ''; if (S.sheet === s) renderSheet();
  try {
    const j = await api('admin', Object.assign({ id: s.sendId }, body), 60000);
    s.busy = false; s.sig = '';
    if (S.sheet === s && s.type !== 'looks') { if (s.back) { S.sheet = s.back; renderSheet(); } else closeSheet(); }
    toast(j.msg || msg);
    loadLooks(true); loadFuel(true);
    if (S.as || body.do === 'undo') loadDay(S.day);
    return true;
  } catch (e) {
    s.busy = false;
    s.err = navigator.onLine === false ? 'No signal. A fix needs signal, so nothing was changed.' : /too long|no answer|fetch|network|load failed/i.test(e.message || '') ? 'No answer from Google. Tap Save again: it is never done twice.' : String(e.message || e);
    if (S.sheet === s) renderSheet(); else toast(s.err);
    return false;
  }
}
const admErr = s => s.err ? `<div class="flag">${esc(s.err)}</div>` : '';
function admFoot(s, act, off) {
  const a = act === 'aclose' ? 'aCloseSave' : act;
  return admErr(s) + `<div class="actions"><button class="alt" data-a="aBack">Cancel</button><button data-a="${a}"${off || s.busy ? ' disabled' : ''}>${s.busy ? 'Saving…' : s.sure ? 'Save anyway' : 'Save'}</button></div>` +
    (act === 'aclose' && s.had ? `<button class="link danger" data-a="aReopen"${s.busy ? ' disabled' : ''}>Take the close-out off, so he closes it out again</button>` : '') +
    '<div class="hint">He sees that you changed it. No email goes out, and the old one is kept for Undo.</div>';
}
/** The job a fix is for: j has {who, crew, day, eventId, title, ticket, tin, tout, close, closeId}, from a crew tab or from the list. */
const admJob = ev => ({ who: S.as, crew: crewLabel(), day: S.day, eventId: ev.id, title: ev.title, ticket: ev.ticket || '', tin: ev.tin || '', tout: ev.tout || '', close: ev.close || null, closeId: (ev.close || {}).id || '', measure: isMeasureEv(ev) });
const admBase = j => ({ who: j.who, day: j.day, eventId: j.eventId, ticket: j.ticket, job: j.title });
function openAtime(j, back) { openSheet({ type: 'atime', j, back, in: j.tin, out: j.tout, sure: '' }); }
function atimeHtml(s) {
  const box = (id, k, label, was) => `<label class="lb" for="${id}">${label} <span class="pl">${was ? 'now ' + esc(t12(was)) : 'nothing entered'}</span></label><div class="typed"><input type="time" id="${id}" value="${esc(s[k])}"><button class="alt" data-a="aClear" data-v="${k}"${s[k] ? '' : ' disabled'}>Clear</button></div>`;
  return `<h3>Fix times</h3><div class="sub">${esc(s.j.title)}<br>${esc(s.j.crew)}, ${esc(dayLabel(s.j.day))}</div>${box('atin', 'in', 'Time in', s.j.tin)}${box('atout', 'out', 'Time out', s.j.tout)}
    ${s.sure ? `<div class="nudge">${esc(s.sure)} Check AM and PM.</div>` : ''}${admFoot(s, 'aTimeSave')}`;
}
function openAclose(j, back) {
  const c = j.close || {}, r0 = /^(.*?)(?: - (.*))?$/.exec(c.reason || '') || [], measure = !!j.measure || c.kind === 'Measure' || c.kind === 'Install on measure' || /\bmeasure\b/i.test(j.title);
  openSheet({ type: 'close', adm: j, back, day: j.day, title: j.title, measure, pick: pickOf(c, measure), why: (c.why || []).slice(), needs: (c.needs || []).slice(), hours: c.hours || 1, men: c.men || 2, note: c.note || '',
    invoice: '', crewNote: '', reason: r0[1] || '', detail: r0[2] || '', next: c.next || '', asked: c.asked || '', photos: 1, had: !!j.close });
}
function acloseSave(s) {
  const P0 = PICKS[s.pick]; if (!P0) return;
  const plain = P0.result === 'Done' || P0.result === 'Canceled', cancel = P0.result === 'Canceled';
  return adminSend(s, Object.assign(admBase(s.adm), { do: 'close', was: s.adm.closeId, result: P0.result, closeKind: P0.kind || (s.measure ? 'Measure' : 'Job'), why: plain ? [] : s.why, needs: plain ? [] : s.needs,
    hours: plain ? null : s.hours, men: plain ? null : s.men, note: s.note.trim(), reason: cancel ? s.reason : '', detail: cancel ? s.detail.trim() : '', nextStep: cancel ? s.next : '', asked: cancel && s.next === 'Customer gave a new date' ? s.asked.trim() : '' }), 'Close-out fixed');
}

/* Photos and scans: any man's, any day, to any crew's job on any day, or off the job. */
async function openAphotos(j) {
  const s = { type: 'aphotos', j, files: null, sel: new Set(), to: null, toWho: j.who, toDay: j.day, jobs: null, err: '', loadErr: '' };
  openSheet(s); aphotosJobs(s);
  try {
    s.files = (await api('admin', { do: 'files', day: j.day, eventId: j.eventId }, 45000)).files || [];
    if (S.sheet !== s) return;
    renderSheet();
    const need = s.files.map(f => f.id).filter(id => !S.thumbs.has(id));
    for (let i = 0; i < need.length && S.sheet === s; i += 12) {
      try {
        const r = await api('admin', { do: 'thumbs', day: j.day, eventId: j.eventId, ids: need.slice(i, i + 12), size: 400 }, 60000);
        (r.thumbs || []).forEach(t => { if (!t.data) return; S.thumbs.set(t.id, t.data); const im = document.querySelector('#sheet img[data-id="' + t.id + '"]'); if (im) im.src = t.data; });
      } catch (e) { /* the rest stay grey */ }
    }
  } catch (e) { if (S.sheet === s) { s.loadErr = 'Could not load them (' + (e.message || e) + '). Try again in a moment.'; renderSheet(); } }
}
/** The jobs he can move them to: the picked crew's on the picked day. */
async function aphotosJobs(s) {
  const who = s.toWho, day = s.toDay;
  s.to = s.to === '' ? '' : null; s.jobs = null; s.jobErr = ''; renderSheet();
  let jobs = null;
  try { jobs = ((await api('day', { date: day, as: who }, 30000)).events || []).filter(e => e.job && !(e.id === s.j.eventId)).map(e => ({ id: e.id, title: e.title, stop: e.stop })); } catch (e) { s.jobErr = 'Could not load that day. Pick it again.'; }
  if (S.sheet !== s || s.toWho !== who || s.toDay !== day) return;
  s.jobs = jobs; renderSheet();
}
function aphotosHtml(s) {
  let h = `<h3>Fix photos and scans</h3><div class="sub">${esc(s.j.title)}<br>${esc(s.j.crew)}, ${esc(dayLabel(s.j.day))}</div>`;
  const close = '<div class="actions"><button class="alt" data-a="cancel">Close</button></div>';
  if (!s.files) return h + `<div class="msg">${esc(s.loadErr || 'Loading what was sent…')}</div>` + close;
  if (!s.files.length) return h + '<div class="msg">Nothing was sent from this visit.</div>' + close;
  const sel = s.files.filter(f => s.sel.has(f.pid)), what = whatFiles(sel.length, sel.filter(f => f.pdf).length);
  h += '<div class="meta">Tap the ones that are wrong.</div><div class="tray fix">' + s.files.map(f => {
    const on = s.sel.has(f.pid);
    return `<div class="ti${on ? ' on' : ''}"><button class="tpick" data-a="aPick" data-v="${esc(f.pid)}" aria-pressed="${on}" aria-label="${esc(f.name)}"><img data-id="${esc(f.id)}" alt="" src="${S.thumbs.get(f.id) || ''}">${on ? '<span class="tchk">✓</span>' : ''}<span class="troom">${f.pdf ? '📄 ' : ''}${esc(f.room || 'No room')} · ${esc(f.by)} ${esc(clock(f.t))}</span></button></div>`;
  }).join('') + '</div>';
  h += `<div class="fixto"><button data-a="aTo" data-v="" aria-pressed="${s.to === ''}"><small>Wrong paper or photo</small>Take ${sel.length === 1 ? 'it' : 'them'} off this job</button></div>
    <label class="lb">Or move to a job of</label><div class="pick">${(S.meta.crews || []).map(c => `<button data-a="aWho" data-v="${esc(c.id)}" aria-pressed="${s.toWho === c.id}">${esc(c.label)}</button>`).join('')}</div>
    <div class="fuwhen apday"><input type="date" id="apday" aria-label="Day of the job" value="${esc(s.toDay)}"></div><div class="fixto">` +
    (s.jobErr ? `<div class="meta">${esc(s.jobErr)}</div>` : !s.jobs ? '<div class="meta">Loading that day…</div>' : !s.jobs.length ? '<div class="meta">No other jobs that day.</div>'
      : s.jobs.map(e => `<button data-a="aTo" data-v="${esc(e.id)}" aria-pressed="${s.to === e.id}"><small>Stop ${e.stop}</small>${esc(e.title)}</button>`).join('')) + '</div>';
  const ready = sel.length && s.to != null;
  return h + admErr(s) + `<div class="actions"><button class="alt" data-a="cancel">Cancel</button><button data-a="aPhotosSave"${ready && !s.busy ? '' : ' disabled'}>${s.busy ? 'Saving…' : !sel.length ? 'Tap the wrong ones' : s.to == null ? 'Pick where' : s.to ? 'Move ' + what : 'Take off ' + what}</button></div><div class="hint">Nothing is deleted. You can undo it.</div>`;
}
function aphotosSave(s) {
  const job = s.to ? (s.jobs || []).find(e => e.id === s.to) : null;
  if (!s.sel.size || s.to == null || (s.to && !job)) return;
  return adminSend(s, Object.assign(admBase(s.j), { do: 'photos', photoIds: [...s.sel], to: s.to, toWho: s.toWho, toDay: s.toDay, toJob: job ? job.title : '' }), job ? 'Moved' : 'Taken off');
}

/* Fuel */
const AF_BOXES = { aftruck: 'truck', afmiles: 'miles', afstart: 'start', afend: 'end', afgals: 'gallons' };
function openAfuel(f, crew, back) { const t = x => x == null ? '' : String(x); openSheet({ type: 'afuel', f, crew, back, truck: f.truck, miles: t(f.miles), start: t(f.start), end: t(f.end), gallons: t(f.gal) }); }
function afGal(s) { const a = fuelVal(s.start), b = fuelVal(s.end); return !s.f.shop ? '' : a == null || b == null ? '' : b > a ? fuelNum(Math.round((b - a) * 10) / 10) + ' gallons' : 'The end has to be higher than the start'; }
function afuelHtml(s) {
  const box = (id, label) => `<label class="lb" for="${id}">${label}</label><input type="text" id="${id}" inputmode="${id === 'aftruck' ? 'text' : 'decimal'}" maxlength="14" autocomplete="off" value="${esc(s[AF_BOXES[id]])}">`;
  return `<h3>Fix a fill-up</h3><div class="sub">${esc(s.crew)}, ${esc(dayLabel(s.f.day))}<br>${esc(fillText(s.f))}${s.f.note ? '<br>Note: ' + esc(s.f.note) : ''}</div>${box('aftruck', 'Truck #')}${box('afmiles', 'Miles')}
    ${s.f.shop ? box('afstart', 'Meter before') + box('afend', 'Meter after') + `<div class="fugal" id="afgal">${esc(afGal(s))}</div>` : box('afgals', 'Gallons')}${admErr(s)}
    <div class="actions"><button class="alt" data-a="aBack">Cancel</button><button data-a="aFuelSave"${s.busy ? ' disabled' : ''}>${s.busy ? 'Saving…' : 'Save'}</button></div>
    <button class="link danger" data-a="aFuelOut"${s.busy ? ' disabled' : ''}>Take this fill-up out of the log</button><div class="hint">The old numbers are kept for Undo, and the fuel log works itself out again.</div>`;
}

/* Needs a look */
let looksAsking = false;
async function loadLooks(force) {
  if (!S.meta.admin || S.blocked || looksAsking && !force || (!force && S.looks && Date.now() - S.looks.at < 6e5)) return;
  const seq = S.looksSeq = (S.looksSeq || 0) + 1;
  looksAsking = true; S.looksErr = '';
  try {
    const j = await api('admin', { do: 'looks' }, 60000);
    if (seq !== S.looksSeq) return;
    S.looks = { looks: j.looks || [], recent: j.recent || [], unread: j.unread || [], at: Date.now() };
  } catch (e) { if (seq !== S.looksSeq) return; S.looksErr = navigator.onLine === false ? 'No signal - this list needs signal.' : 'Could not load the list (' + (e.message || e) + ').'; }
  looksAsking = false;
  renderMain();
  if (S.sheet && S.sheet.type === 'looks') renderSheet();
}
const looksBtn = () => { const n = S.looks ? S.looks.looks.length : null; return `<button class="nearbyB${n ? ' fuelgo' : ''}" data-a="aLooks">👀 Needs a look${n == null ? '' : n ? ': ' + n : ' - nothing'}</button>`; };
function looksHtml(s) {
  const L = S.looks;
  let h = '<div class="actions top"><button class="alt" data-a="aRefresh">↻ Refresh</button><button class="alt" data-a="cancel">Close</button></div><h3>👀 Needs a look</h3><div class="sub">All crews, the last 7 days. A line goes away when you fix it or tap It\'s fine.</div>' + admErr(s);
  if (S.looksErr) h += `<div class="flag">${esc(S.looksErr)}</div>`;
  if (!L) return h + (S.looksErr ? '' : '<div class="msg">Checking every crew…</div>');
  if (L.unread.length) h += `<div class="flag">Could not read the calendar of ${esc(L.unread.join(', '))}, so some jobs may be missing here.</div>`;
  if (!L.looks.length) h += '<div class="msg">Nothing needs a look.</div>';
  let day = '';
  L.looks.forEach((x, i) => {
    if (x.day !== day) h += `<div class="gh">${esc(dayLabel(day = x.day))}${day === today() ? ' - Today' : ''}</div>`;
    h += `<div class="nb look"><div class="nbtop"><span class="lkcrew">${esc(x.crew)}</span><span class="nbtitle">${esc(x.title)}</span></div>${x.says.map(t => `<div class="lksay">${esc(t)}</div>`).join('')}${x.fill ? `<div class="nbwhen">${esc(fillText(x.fill))}</div>` : x.close && x.close.result ? `<div class="nbwhen">${esc(closeLabel(x.close.result, x.close.kind))}</div>` : ''}
      <div class="lkb">${x.fill ? `<button data-a="aLook" data-v="fuel:${i}">Fix</button>` : `<button data-a="aLook" data-v="time:${i}">Fix times</button><button data-a="aLook" data-v="close:${i}">${x.close ? 'Fix close-out' : 'Close it out'}</button>`}<button class="alt" data-a="aFine" data-v="${i}"${s.busy ? ' disabled' : ''}>It's fine</button></div></div>`;
  });
  if (L.recent.length) h += '<div class="gh">What you changed lately</div>' + L.recent.map(f => `<div class="furow"><span><b>${esc(f.crew)}</b>, ${esc(dayLabel(f.day))}, ${esc(f.title)}<br>${esc(f.text)}</span><button class="link" data-a="aUndo" data-v="${esc(f.id)}" data-day="${esc(f.day)}">Undo</button></div>`).join('');
  return h;
}
function onAdmin(a, v, ev, el, s) {
  if (!S.meta.admin) return;
  switch (a) {
    case 'aTime': if (ev) openAtime(admJob(ev)); return;
    case 'aClear': s[v] = ''; s.sure = ''; return renderSheet();
    case 'aTimeSave': {
      if (s.in === s.j.tin && s.out === s.j.tout) { toast('Nothing was changed'); return; }
      const odd = (s.out && oddTime({ tin: s.in, tout: s.out }, 'out', s.out, s.j.day)) || (s.in && oddTime({ tin: s.in, tout: s.out }, 'in', s.in, s.j.day)) || '';
      if (odd && s.sure !== odd) { s.sure = odd; return renderSheet(); }
      return adminSend(s, Object.assign(admBase(s.j), { do: 'time', in: s.in, out: s.out, wasIn: s.j.tin, wasOut: s.j.tout }), 'Times fixed');
    }
    case 'aCloseOpen': if (ev) openAclose(admJob(ev)); return;
    case 'aCloseSave': return acloseSave(s);
    case 'aReopen': return adminSend(s, Object.assign(admBase(s.adm), { do: 'close', was: s.adm.closeId, reopen: true }), 'Close-out taken off');
    case 'aPhotos': if (ev) openAphotos(admJob(ev)); return;
    case 'aPick': if (s.sel.has(v)) s.sel.delete(v); else s.sel.add(v); return renderSheet();
    case 'aTo': s.to = v; return renderSheet();
    case 'aWho': s.toWho = v; return aphotosJobs(s);
    case 'aPhotosSave': return aphotosSave(s);
    case 'aFuel': { const f = ((S.data || {}).fills || [])[Number(v)]; if (f) openAfuel(f, crewLabel()); return; }
    case 'aFuelSave': return adminSend(s, { do: 'fuel', day: s.f.day, key: s.f.key, was: s.f.sig, truck: s.truck, miles: s.miles, start: s.start, end: s.end, gallons: s.gallons }, 'Fill-up fixed');
    case 'aFuelOut':
      if (el.dataset.sure !== '1') { el.dataset.sure = '1'; el.textContent = 'Tap again to take it out'; return; }
      return adminSend(s, { do: 'fuel', day: s.f.day, key: s.f.key, was: s.f.sig, remove: true }, 'Taken out');
    case 'aLooks': openSheet({ type: 'looks' }); return loadLooks(!S.looks || Date.now() - S.looks.at > 60000);
    case 'aRefresh': S.looks = null; loadLooks(true); return renderSheet();
    case 'aLook': {
      const [k, i] = v.split(':'), x = S.looks && S.looks.looks[Number(i)];
      if (!x) return;
      s.err = '';
      if (k === 'fuel') return openAfuel(x.fill, x.crew, s);
      return k === 'time' ? openAtime(x, s) : openAclose(x, s);
    }
    case 'aFine': {
      const x = S.looks && S.looks.looks[Number(v)];
      if (x) return adminSend(s, Object.assign(admBase(x), { do: 'fine', key: x.key, text: x.says.join('; ') }), 'Marked fine').then(ok => { if (ok && S.looks) { S.looks.looks = S.looks.looks.filter(y => y.key !== x.key); render(); if (S.sheet === s) renderSheet(); } });
      return;
    }
    case 'aUndo':
      if (el.dataset.sure !== '1') { el.dataset.sure = '1'; el.textContent = 'Tap again to undo'; return; }
      return adminSend(s && s.type === 'looks' ? s : {}, { do: 'undo', fix: v, day: el.dataset.day }, 'Undone');
    case 'aBack': if (s && s.back) { S.sheet = s.back; return renderSheet(); } return closeSheet();
  }
}

function openSheet(s) { S.sheet = s; renderSheet(); }
/** v2.4.1 (Colby 12/16): while a sheet is open the page behind it is locked, so a swipe always moves the sheet. */
function sheetLock(on) { document.documentElement.classList.toggle('sheeton', !!on); }
function closeSheet() {
  zoomClose();
  S.sheet = null; $('#sheet').hidden = true; $('#sheet').innerHTML = ''; sheetLock(false);
}
function pickBtns(list, chosen, act) {
  return list.map(r => `<button data-a="${act}" data-v="${esc(r)}" aria-pressed="${chosen.includes(r)}">${esc(r)}</button>`).join('');
}
/** Ticket info is wrong (v2.13, Colby 12/29) */
const TICKET_WRONG = ['Address or unit', 'Name or phone', 'Gate code or key', 'Size or glass', 'Work to do', 'Other'];
const TALK = '<div class="hint">Tip: tap 🎤 on your keyboard to talk instead of typing.</div>';
/** Close-out choices by job type (Colby 12/7): measures say Measure complete / Install complete, the rest Job complete. */
const PICKS = {
  'Measure complete': { result: 'Done', kind: 'Measure' }, 'Install complete': { result: 'Done', kind: 'Install on measure' },
  'Job complete': { result: 'Done', kind: 'Job' }, 'Partly': { result: 'Partly' }, 'Not done': { result: 'Not done' },
  'Customer canceled / rescheduled': { result: 'Canceled', kind: 'Canceled' }
};
function pickOf(c, measure) {
  if (!c || !c.result) return '';
  if (c.result === 'Canceled') return 'Customer canceled / rescheduled';
  if (c.result === 'Done') return c.kind === 'Install on measure' ? 'Install complete' : measure ? 'Measure complete' : 'Job complete';
  return c.result;
}
function closeHtml(s) {
  const picks = s.measure ? ['Measure complete', 'Install complete', 'Partly', 'Not done', 'Customer canceled / rescheduled'] : ['Job complete', 'Partly', 'Not done', 'Customer canceled / rescheduled'];
  const P0 = PICKS[s.pick] || {};
  const adm = s.adm;   // Colby fixing it: no emails go out, and nothing else is sent with it
  let h = `<h3>${adm ? 'Fix the close-out' : 'Close-out'}</h3><div class="sub">${esc(s.title)}${adm ? '<br>' + esc(adm.crew) + ', ' + esc(dayLabel(s.day)) : ''}</div>
    <div class="pick big">${picks.map(r => `<button data-a="result" data-v="${esc(r)}" data-r="${esc((PICKS[r] || {}).result || '')}" aria-pressed="${s.pick === r}">${r === 'Not done' ? 'Not done<br><small>our side</small>' : esc(r)}</button>`).join('')}</div>`;
  if (!s.pick) return h + (adm ? admFoot(s, 'aclose', true) : `<div class="actions"><button class="alt" data-a="cancel">Cancel</button><button data-a="sendclose" disabled>Send</button></div>`);
  if (P0.result === 'Canceled') {
    h += `<label class="lb">Why? (no work done)</label><div class="pick">${pickBtns(S.meta.cancelReasons && S.meta.cancelReasons.length ? S.meta.cancelReasons : ["Couldn't reach customer", 'Customer canceled', 'Customer asked to reschedule', 'Other'], [s.reason], 'creason')}</div>
      <input type="text" id="cdetail" placeholder="What happened? e.g. knocked and called twice, no answer" maxlength="300" value="${esc(s.detail)}" autocomplete="off">
      <label class="lb">What's next?</label><div class="pick">${pickBtns(S.meta.nextSteps && S.meta.nextSteps.length ? S.meta.nextSteps : ['Customer gave a new date', 'Customer will call the office', 'Customer canceled the job', "Don't know"], [s.next], 'cnext')}</div>
      ${s.next === 'Customer gave a new date' ? `<input type="text" id="casked" placeholder="The day / time they asked for" maxlength="120" value="${esc(s.asked)}" autocomplete="off">` : ''}
      <div class="meta">${adm ? '' : 'Colby gets an email right away. '}${s.next === 'Customer gave a new date' ? 'The schedule books the day they asked for if it fits, or Colby picks one.' : s.next === 'Customer will call the office' ? 'It goes on hold until the customer calls.' : s.next === 'Customer canceled the job' ? 'The job comes off the schedule (void).' : 'The schedule rebooks it at the next opening.'}</div>
      <label class="lb" for="txt">Notes (optional)</label><textarea id="txt" placeholder="Anything about rescheduling">${esc(s.note)}</textarea>${adm ? '' : TALK}`;
    if (adm) return h + admFoot(s, 'aclose', !s.reason);
    if (s.had) h += `<button class="link danger" data-a="closeremove">Remove this close-out (sent on the wrong job)</button>`;
    return h + `<div class="actions"><button class="alt" data-a="cancel">Cancel</button><button data-a="sendclose"${s.reason ? '' : ' disabled'}>Send</button></div>`;
  }
  if (P0.result === 'Partly' || P0.result === 'Not done') {
    h += `<label class="lb">Why</label><div class="pick">${pickBtns(S.meta.reasons, s.why, 'why')}</div>
      <label class="lb">Return trip needs</label><div class="pick">${pickBtns(S.meta.needs, s.needs, 'needs')}</div>
      <label class="lb">About how long</label><div class="step"><button class="alt" data-a="hrs" data-v="-1">−</button><span class="v">${esc(hrsLabel(s.hours))}</span><button class="alt" data-a="hrs" data-v="1">+</button></div>
      <label class="lb">How many men</label><div class="step"><button class="alt" data-a="men" data-v="-1">−</button><span class="v">${s.men}</span><button class="alt" data-a="men" data-v="1">+</button></div>`;
  }
  if (P0.result === 'Done' && P0.kind !== 'Measure' && !s.photos && !adm) {   // a nudge, never forced (Colby 12/7)
    h += `<div class="nudge">No photos yet - take finished photos? <label class="btn alt cam">📷 Take photo<input type="file" accept="image/*" capture="environment" data-ev="${esc(s.evId)}"></label></div>`;
  }
  h += `<label class="lb" for="txt">Close-out notes</label><textarea id="txt" placeholder="What was done, what is left">${esc(s.note)}</textarea>`;
  if (adm) return h + (P0.kind === 'Install on measure' ? '<div class="meta">The photos of that visit move to Completed. The office does not get the "installed on the measure" email, so tell them.</div>' : '') + admFoot(s, 'aclose');
  if (P0.result === 'Partly' || (P0.result === 'Done' && P0.kind !== 'Measure')) {
    h += `<label class="lb" for="inv">For the invoice <span class="pl">(emailed to the office)</span></label><textarea id="inv" class="short" placeholder="Parts used, sizes, extra work - no prices">${esc(s.invoice)}</textarea>`;
  }
  h += `<label class="lb" for="cnote">Notes for the next crew <span class="pl">(stays with the job, not emailed)</span></label><textarea id="cnote" class="short" placeholder="e.g. gate sticks, lift it to open">${esc(s.crewNote)}</textarea>${TALK}`;
  if (P0.kind === 'Install on measure') h += '<div class="meta">The office gets an email that it was installed on this visit. Today\'s photos move to Completed.</div>';
  if (s.noInWarn) h += `<div class="nudge">No Time in on this job - is this the right job? Tap Send again to close it out anyway.</div>`;
  if (s.had) h += `<button class="link danger" data-a="closeremove">Remove this close-out (sent on the wrong job)</button>`;
  return h + `<div class="actions"><button class="alt" data-a="cancel">Cancel</button><button data-a="sendclose">${s.noInWarn ? 'Send anyway' : 'Send'}</button></div>`;
}
/** After a close-out: where to next (Colby 12/7). */
function nextHtml(s) {
  const v = view();
  const jobs = v ? v.events.filter(e => e.job) : [];
  const i = jobs.findIndex(e => e.id === s.evId);
  const nx = jobs.slice(i + 1).find(e => !e.close) || jobs.find(e => !e.close && e.id !== s.evId);
  let h = '<h3>Close-out saved ✓</h3>' + keyBack(jobs[i]);
  if (!nx) return h + `<div class="msg">That was the last open stop today.</div><div class="actions"><button data-a="back">Back to the list</button></div>`;
  let J = null;
  try { J = parseJob(nx.lines || [], { callAhead: nx.callAhead || [] }); } catch (e) { J = null; }
  const ph = J && J.main && J.main.phones[0];
  h += `<div class="sub">Next: Stop ${nx.stop} · ${esc(t12(nx.start))}</div><div class="nxt">${esc(nx.title)}</div>${unitBadge(nx)}`;
  const skipped = jobs.filter(e => !e.close && e.id !== s.evId && e.id !== nx.id && e.stop < nx.stop);   // Colby 12/7: stops done out of order
  if (skipped.length) h += `<div class="nudge">Still open earlier: ${skipped.map(e => `<button class="link" data-a="open" data-ev="${esc(e.id)}">Stop ${e.stop} - ${esc(e.title.replace(/^\d{4,7}\s*-\s*/, '').split(' - ')[0])}</button>`).join(' ')}</div>`;
  if (J && J.callAhead.length) h += `<div class="access"><div class="alabel">Call ahead</div>${J.callAhead.map(x => `<div>${withCalls(x)}</div>`).join('')}</div>`;
  const key = keyBox(nx.lines);
  h += key + '<div class="btns two">' + (nx.where ? `<a class="btn" data-map="${esc(nx.where)}" href="${esc(mapsLink(nx.where))}" target="_blank" rel="noopener">📍 ${key ? 'Job site' : 'Directions'}</a>` : '') +
    (ph ? `<a class="btn" href="tel:+1${esc(ph.digits)}">📞 Call ${esc(J.main.name.split(' ')[0])}</a>` : '') + '</div>';
  return h + `<div class="actions"><button class="alt" data-a="back">Back to the list</button><button class="alt" data-a="open" data-ev="${esc(nx.id)}">Open stop ${nx.stop}</button></div>`;
}
function renderSheet() {
  if (picking() && S.sheet) { S.dirtySheet = true; return; }
  const s = S.sheet, el = $('#sheet');
  if (s && s.type === 'find' && !el.hidden && el.dataset.t === 'find' && $('#fwbody')) { $('#fwbody').innerHTML = findBody(s); return; }   // the search box keeps its place while he types
  if (s && s.type === 'adds' && !el.hidden && el.dataset.t === 'adds' && $('#adbody')) { $('#adbody').innerHTML = addsBody(s); return; }
  if (!s) { el.hidden = true; el.innerHTML = ''; sheetLock(false); return; }
  let h = '';
  if (s.type === 'close') h = closeHtml(s);
  else if (s.type === 'note' || s.type === 'jnote' || s.type === 'tfix') {
    h = s.type === 'note'
      ? `<h3>✉️ Note to Colby</h3><div class="sub">${esc(s.title)}<br>Emailed to Colby only, right away. For a problem on this job he should know about today.</div>`
      : s.type === 'tfix'
      ? `<h3>⚠️ Ticket info is wrong</h3><div class="sub">${esc(s.title)}<br>Emailed to Colby, Doris and Pam so the ticket gets fixed.</div>
      <label class="lb">What is wrong?</label><div class="pick">${pickBtns(TICKET_WRONG, s.wrong, 'twrong')}</div><label class="lb" for="txt">What should it say?</label>`
      : `<h3>📝 Job note</h3><div class="sub">${esc(s.title)}<br>Stays with the job - the next crew sees it. Not emailed.</div>`;
    h += `<textarea id="txt" placeholder="${s.type === 'tfix' ? 'The right address, number, size...' : 'Type the note'}">${esc(s.note)}</textarea>${TALK}
      <div class="actions"><button class="alt" data-a="cancel">Cancel</button><button data-a="sendnote">Send</button></div>`;
  } else if (s.type === 'report') {
    h = `<h3>Report an app problem</h3><div class="sub"><b>Only for trouble with this app.</b> For a problem on a job, use Note to Colby on that job.<br>Goes to Colby only. Your last taps, anything still waiting to send, the app version and your signal are added for you.</div>
      <textarea id="txt" maxlength="2000" placeholder="What did the app do wrong? What did you tap?">${esc(s.note)}</textarea>${TALK}
      <div class="actions"><button class="alt" data-a="cancel">Cancel</button><button data-a="sendreport">Send</button></div>`;
  } else if (s.type === 'time') {
    h = `<h3>${s.which === 'in' ? 'Time in' : 'Time out'}</h3><div class="sub">${esc(s.title)}<br>${esc(dayLabel(s.day))}</div>
      <input type="time" id="tval" value="${esc(s.value)}">
      ${s.odd ? `<div class="nudge">${esc(s.odd)} Check AM and PM. To keep it anyway, tap Save again.</div>` : ''}
      <div class="actions"><button class="alt" data-a="cancel">Cancel</button><button data-a="savetime">Save</button></div>
      ${s.had ? `<button class="link danger" data-a="cleartime">Clear this ${s.which === 'in' ? 'Time in' : 'Time out'} (tapped on the wrong job)</button>` : ''}`;
  } else if (s.type === 'askclose') {
    h = `<h3>Time out ${esc(t12(s.time))} saved</h3><div class="sub">${esc(s.title)}</div><div class="meta">Close out the job now?</div>
      <div class="actions"><button class="alt" data-a="cancel">Later</button><button data-a="close" data-ev="${esc(s.evId)}">Close out</button></div>`;
  } else if (s.type === 'order') {   // the tap itself is saved; the other time is the wrong one (v2.15)
    h = `<h3>Check the Time in</h3><div class="sub">${esc(s.title)}</div><div class="nudge">Time out ${esc(t12(s.time))} is saved, but the Time in says ${esc(t12(s.tin))}, which is later. Is it AM or PM?</div>
      <div class="actions"><button class="alt" data-a="cancel">Leave it</button><button data-a="tedit" data-v="in" data-ev="${esc(s.evId)}">Fix the Time in</button></div>`;
  } else if (s.type === 'far') {
    h = `<h3>You're not at this address</h3><div class="sub">${esc(s.title)}</div><div class="meta">The phone is more than about 1/4 mile from this job. Is this the job you're at?</div>
      <div class="actions"><button class="alt" data-a="cancel">Cancel</button><button data-a="herego" data-ev="${esc(s.evId)}">Time in anyway</button></div>`;
  } else if (s.type === 'next') h = nextHtml(s);
  else if (s.type === 'nearby') h = nearbyHtml(s);
  else if (s.type === 'find') h = findHtml(s);
  else if (s.type === 'adds') h = addsHtml(s);
  else if (s.type === 'fuel') h = fuelHtml(s);
  else if (s.type === 'fcall') h = callHtml(s);
  else if (s.type === 'fback') h = backHtml(s);
  else if (s.type === 'gallery') h = galleryHtml(s);
  else if (s.type === 'tray') h = trayHtml(s);
  else if (s.type === 'scan') h = scanHtml(s);
  else if (s.type === 'nq') h = nqHtml(s);
  else if (s.type === 'fix') h = fixHtml(s);
  else if (s.type === 'looks') h = looksHtml(s);
  else if (s.type === 'atime') h = atimeHtml(s);
  else if (s.type === 'aphotos') h = aphotosHtml(s);
  else if (s.type === 'afuel') h = afuelHtml(s);
  else if (s.type === 'room') {   // a room for photos already sent with no room
    const rooms = S.meta.rooms.concat((S.myRooms || []).filter(r => !S.meta.rooms.includes(r)));
    h = `<h3>Which room?</h3><div class="sub">${esc(s.title)}<br>For the photos that have no room.</div>
      <div class="pick">${rooms.map(r => `<button data-a="room" data-v="${esc(r)}">${esc(r)}</button>`).join('')}</div>
      <div class="typed"><input type="text" id="roomTxt" placeholder="Other room" maxlength="30" autocomplete="off"><button data-a="roomtyped">Use</button></div>
      <div class="actions"><button class="alt" data-a="cancel">Cancel</button></div>`;
  }
  /* v2.4.1 (Colby 12/16): the scrolling box itself is kept and only its inside is re-drawn. Swapping the whole box
     on a tap sometimes left the iPhone unable to scroll it, so a swipe moved the page behind instead. */
  const full = s.type === 'gallery' || s.type === 'nearby' || s.type === 'find' || s.type === 'adds' || s.type === 'looks', same = el.dataset.t === s.type && !el.hidden;
  let pane = el.querySelector('.pane');
  if (!pane || el.children.length !== 1) { el.innerHTML = '<div class="pane" role="dialog"></div>'; pane = el.firstChild; }
  const top = pane.scrollTop;
  pane.className = 'pane' + (full ? ' full' : '');
  pane.innerHTML = (full ? '' : undoLine(true)) + h;
  el.dataset.t = s.type;
  pane.scrollTop = same ? top : 0;   // a re-draw keeps the place in a long sheet; a new sheet starts at its top
  el.hidden = false; sheetLock(true);
  bindFiles(el); snapX();
}
function openJob(id) {
  if (!S.open) { S.listY = window.scrollY || 0; try { history.pushState({ job: id }, ''); } catch (e) { /* fine */ } }
  S.open = id; closeSheet(); render();
  try { window.scrollTo(0, 0); } catch (e) { /* fine */ }
}
function backToList() {
  if (!S.open) { closeSheet(); return; }
  S.open = null; closeSheet(); render();
  try { window.scrollTo(0, S.listY || 0); } catch (e) { /* fine */ }
}
window.addEventListener('popstate', () => { if (S.open) backToList(); });

/* ---------- taps ---------- */
async function onTap(a, v, evId, el) {
  const ev = evId ? evById(evId) : null;
  const s = S.sheet;
  if (S.as && /^(tin|tout|tedit|close|note|jnote|tfix|roomlater|scan|tray|newq|fix)$/.test(a)) { toast('Crew tabs are read only'); return; }
  const fx0 = !S.as && ev && !S.meta.owner && (a === 'tedit' ? heldFix(ev, v === 'out' ? 'Time out' : 'Time in') : a === 'close' ? heldFix(ev, 'Close-out') : null);
  if (fx0) { toast(fx0.by + ' set this. If it is wrong, tell ' + fx0.by); return; }
  if (/^a[A-Z]/.test(a)) return onAdmin(a, v, ev, el, s);
  switch (a) {
    case 'prev': S.open = null; return goDay(shiftDay(S.day, -1));
    case 'next': S.open = null; return goDay(shiftDay(S.day, 1));
    case 'today': S.open = null; return goDay(today());
    case 'refresh': return loadDay(S.day);
    case 'nearby': return openNearby();
    case 'find': return openFind();
    case 'adds': return openAdds();
    case 'fuel': return openFuel();
    case 'fuwhere': s.where = v; s.wherePicked = true; return fuelChanged(s, true);
    case 'futruck': s.truck = v; s.other = false; if (!s.wherePicked) s.where = (fuelTruck(v) || {}).fuel === 'Diesel' ? 'station' : 'shop'; return fuelChanged(s, true);
    case 'fuother': s.truck = ''; s.other = true; fuelChanged(s, true); { const b = $('#futruck'); if (b) b.focus(); } return;
    case 'fusame': s.start = v; return fuelChanged(s, true);
    case 'fuwhen': s.late = true; s.day = today(); s.time = hhmmNow(); return fuelChanged(s, true);
    case 'funopic': dropReceipt(); s.pic = false; return fuelChanged(s, true);
    case 'fuclear': S.fuelDraft = null; dropReceipt(); kvSet('fuelDraft', null).catch(() => {}); closeSheet(); renderMain(); return;
    case 'fusend': return fuelSend(s);
    case 'furemove': return fuelRemove(v, el);
    case 'adtab': s.tab = S.addTab = v; s.imp = s.gt = s.sl = ''; renderSheet(); $('#sheet .pane').scrollTop = 0; return;
    case 'adimp': s.imp = v; s.gt = s.sl = ''; return renderSheet();
    case 'adgt': s.gt = v; return renderSheet();
    case 'adsl': s.sl = v; return renderSheet();
    case 'fmore': { if (s && s.type === 'find') { s.show += 12; renderSheet(); } return; }
    case 'fcall': {
      const j = s && s.type === 'find' && (s.data.jobs || []).find(x => x.id === evId);
      if (!j || S.as) return;
      s.y = ($('#sheet .pane') || {}).scrollTop || 0;
      return openSheet({ type: 'fcall', job: j, from: s, pick: '', time: soon(), note: '' });
    }
    case 'fpick': s.pick = v; return renderSheet();
    case 'fcancel': return backToFind(s.from);
    case 'fsend': return sendCall(s);
    case 'fback': if (ev) openSheet({ type: 'fback', evId: ev.id, title: ev.title, from: ev.movedFrom }); return;
    case 'fbackgo': {
      const e2 = evById(s.evId); closeSheet();
      if (e2) return addItem(e2, { kind: 'moveback', tell: v === 'tell' }, 'Undo the move', true);
      return;
    }
    case 'fclear': { S.fwNo = (S.fwNo || []).filter(x => x.id !== v); kvSet('fwNo', S.fwNo); return render(); }
    case 'nsort': { if (s && s.type === 'nearby') { s.sort = v; renderSheet(); } return; }
    case 'nscope': { if (s && s.type === 'nearby') { s.scope = v; kvSet('nbScope', v); renderSheet(); } return; }
    case 'tab': {
      if ((v || '') === S.as) return;
      S.as = v || ''; S.vw = null; S.pc = S.pc || {}; S.open = null;
      window.scrollTo && window.scrollTo(0, 0);
      return goDay(S.day);
    }
    case 'open': if (evId) openJob(evId); return;
    case 'back': return backToList();
    case 'goto': if (evId) openJob(evId); return;
    case 'undo': $('#toast').hidden = true; return undo(v);
    case 'bigtext': S.bigText = !S.bigText; document.documentElement.classList.toggle('big', S.bigText); kvSet('big', S.bigText); return render();
    case 'hereno': S.hereNo[evId] = 1; return render();
    case 'tin': case 'tout': {
      if (!ev) return;
      const which = a === 'tin' ? 'in' : 'out', now = hhmmNow();
      // Colby 12/7: a Time in tapped far from the job's address asks first (location stays on the phone; no answer = no question)
      if (which === 'in' && ev.lat != null && navigator.geolocation && !(S.hereOk && S.hereOk[ev.id]) && S.day === today()) {
        const pos = await new Promise(res => { let done = false; const t = setTimeout(() => { if (!done) { done = true; res(null); } }, 4000);
          try { navigator.geolocation.getCurrentPosition(p => { if (!done) { done = true; clearTimeout(t); res(p); } }, () => { if (!done) { done = true; clearTimeout(t); res(null); } }, { enableHighAccuracy: true, timeout: 4000, maximumAge: 60000 }); } catch (e) { done = true; clearTimeout(t); res(null); } });
        if (pos && miles({ lat: pos.coords.latitude, lng: pos.coords.longitude }, ev) > 0.25) { openSheet({ type: 'far', evId: ev.id, title: ev.title }); return; }
      }
      await addItem(ev, { kind: 'time', which, time: now, changed: false }, (which === 'in' ? 'Time in ' : 'Time out ') + t12(now));
      if (which === 'out' && ev.tin && minsOf(now) < minsOf(ev.tin)) openSheet({ type: 'order', evId: ev.id, title: ev.title, time: now, tin: ev.tin });
      else if (which === 'out' && !ev.close) openSheet({ type: 'askclose', evId: ev.id, title: ev.title, time: now });   // Colby 12/7
      return;
    }
    case 'tedit': if (ev) openSheet({ type: 'time', closeAsk: s && s.type === 'order' ? s.time : '', evId: ev.id, title: ev.title, which: v, day: S.day, value: (v === 'in' ? ev.tin : ev.tout) || hhmmNow(), had: !!(v === 'in' ? ev.tin : ev.tout) }); return;
    case 'cleartime': {   // Colby 12/7: fix a wrong tap after the Undo is gone
      const e2 = evById(s.evId), keep = s; closeSheet();
      if (e2 && keep.day === S.day) return addItem(e2, { kind: 'time', which: keep.which, time: '', clear: true, changed: true }, (keep.which === 'in' ? 'Time in' : 'Time out') + ' cleared');
      return;
    }
    case 'closeremove': {
      const e2 = evById(s.evId); closeSheet();
      if (e2) return addItem(e2, { kind: 'closeout', result: 'Removed' }, 'Close-out removed');
      return;
    }
    case 'herego': { const k = s; closeSheet(); const e2 = evById(k.evId); if (!e2) return; S.hereOk = S.hereOk || {}; S.hereOk[e2.id] = 1; return onTap('tin', '', e2.id); }
    case 'savetime': {
      const val = ($('#tval') || {}).value || '';
      if (!/^\d{1,2}:\d{2}/.test(val)) { toast('Pick a time first'); return; }
      const e2 = evById(s.evId); const keep = s;
      const odd = e2 && s.oddVal !== val ? oddTime(e2, s.which, val, s.day) : '';
      if (odd) { s.value = s.oddVal = val; s.odd = odd; return renderSheet(); }   // asks once for each time typed, never blocks
      closeSheet();
      if (e2 && keep.day === S.day) await addItem(e2, { kind: 'time', which: keep.which, time: val.slice(0, 5), changed: true }, (keep.which === 'in' ? 'Time in ' : 'Time out ') + t12(val));
      if (e2 && keep.closeAsk && !e2.close && keep.day === S.day) openSheet({ type: 'askclose', evId: e2.id, title: e2.title, time: keep.closeAsk });   // back to where the Time out left off
      return;
    }
    case 'close': {
      if (!ev) return;
      const c = ev.close || {};
      const measure = isMeasureEv(ev);
      const r0 = /^(.*?)(?: - (.*))?$/.exec(c.reason || '') || [];
      return openSheet({ type: 'close', evId: ev.id, title: ev.title, measure, pick: pickOf(c, measure), why: (c.why || []).slice(), needs: (c.needs || []).slice(),
        hours: c.hours || 1, men: c.men || 2, note: c.note || '', invoice: '', crewNote: '', reason: r0[1] || '', detail: r0[2] || '', next: c.next || '', asked: c.asked || '',
        photos: (ev.photos || 0) + ((ev.pend || {}).photos || 0) + ((ev.pend || {}).tray || 0) + (S.pc[ev.id] || 0), had: !!ev.close });
    }
    case 'result': s.pick = v; return renderSheet();
    case 'creason': s.reason = v; return renderSheet();
    case 'cnext': s.next = v; return renderSheet();
    case 'why': case 'needs': { const L = s[a]; const i = L.indexOf(v); if (i >= 0) L.splice(i, 1); else L.push(v); return renderSheet(); }
    case 'hrs': {   // 30 min, 45 min, 1 hr, then half hours (Colby 12/9)
      let i = HRS.indexOf(s.hours); if (i < 0) i = HRS.findIndex(x => x >= s.hours); if (i < 0) i = HRS.length - 1;
      s.hours = HRS[Math.min(HRS.length - 1, Math.max(0, i + Number(v)))]; return renderSheet();
    }
    case 'men': s.men = Math.min(6, Math.max(1, s.men + Number(v))); return renderSheet();
    case 'sendclose': {
      const P0 = PICKS[s.pick];
      if (!P0) return;
      if (P0.result === 'Canceled' && !s.reason) { toast('Pick why first'); return; }
      const e0 = evById(s.evId);
      if (P0.result !== 'Canceled' && e0 && !e0.tin && S.day === today() && !s.noInOk) { s.noInOk = true; s.noInWarn = true; return renderSheet(); }   // Colby 12/7: right job?
      const e2 = e0; const k = s;
      closeSheet();
      if (!e2) return;
      const plain = P0.result === 'Done' || P0.result === 'Canceled';
      const fill = P0.result !== 'Canceled' && S.day === today() && !e2.tout ? hhmmNow() : null;   // closing out today with no Time out: now is the Time out
      const cancel = P0.result === 'Canceled';
      await addItem(e2, { kind: 'closeout', result: P0.result, closeKind: P0.kind || (P0.result === 'Done' ? '' : (k.measure ? 'Measure' : 'Job')),
        why: plain ? [] : k.why, needs: plain ? [] : k.needs, hours: plain ? null : k.hours, men: plain ? null : k.men, note: k.note.trim(), fillOut: fill,
        invoice: P0.result === 'Partly' || (P0.result === 'Done' && P0.kind !== 'Measure') ? k.invoice.trim() : '', crewNote: k.crewNote.trim(),
        reason: cancel ? k.reason : '', detail: cancel ? k.detail.trim() : '', nextStep: cancel ? k.next : '', asked: cancel && k.next === 'Customer gave a new date' ? k.asked.trim() : '' },
        'Close-out (' + closeLabel(P0.result, P0.kind) + ')');
      if (fill && e2.tin && minsOf(fill) < minsOf(e2.tin)) openSheet({ type: 'order', evId: e2.id, title: e2.title, time: fill, tin: e2.tin });
      else if (S.day === today() && !S.as) openSheet({ type: 'next', evId: e2.id });   // Colby 12/7: where to next
      return;
    }
    case 'note': if (ev) openSheet({ type: 'note', evId: ev.id, title: ev.title, note: '' }); return;
    case 'jnote': if (ev) openSheet({ type: 'jnote', evId: ev.id, title: ev.title, note: '' }); return;
    case 'tfix': if (ev) openSheet({ type: 'tfix', evId: ev.id, title: ev.title, wrong: [], note: '' }); return;
    case 'twrong': { const i = s.wrong.indexOf(v); if (i >= 0) s.wrong.splice(i, 1); else s.wrong.push(v); return renderSheet(); }
    case 'sendnote': {
      const text = s.note.trim();
      if (s.type === 'tfix') {
        if (!s.wrong.length) { toast('Pick what is wrong first'); return; }
        if (!text) { toast('Type what it should say'); return; }
        const e3 = evById(s.evId); closeSheet();
        if (e3) return addItem(e3, { kind: 'note', ntype: 'Ticket', note: 'Ticket info wrong (' + s.wrong.join(', ') + '): ' + text }, 'Ticket info is wrong');
        return;
      }
      if (!text) { toast('Type the note first'); return; }
      const e2 = evById(s.evId), job = s.type === 'jnote'; closeSheet();
      if (e2) return addItem(e2, { kind: 'note', ntype: job ? 'Job' : 'Office', note: text }, job ? 'Job note' : 'Note');
      return;
    }
    case 'report':
      if (!KEY || !DEPLOY) { toast('This link is missing its key - call or text Colby'); return; }
      return openSheet({ type: 'report', note: S.reportDraft || '' });
    case 'sendreport': {
      const text = s.note.trim();
      if (!text) { toast('Type what happened first'); return; }
      closeSheet();
      await saveReport(text);
      S.reportDraft = '';
      toast('Thanks - the report is saved and goes to Colby' + (navigator.onLine === false ? ' when you have signal' : ''));
      return;
    }
    case 'tray': if (ev) { openSheet({ type: 'tray', evId: ev.id, title: ev.title, day: S.day, sel: new Set(trayItems(ev.id).map(i => i.id)), ready: 0, total: 0 }); } return;
    case 'tpick': { if (s.sel.has(v)) s.sel.delete(v); else s.sel.add(v); return renderSheet(); }
    case 'tsel': { s.sel = new Set(v === 'all' ? trayItems(s.evId, s.day).map(i => i.id) : []); return renderSheet(); }
    case 'tdel': { await qDel(v); dropUrl(v); s.sel.delete(v); await refreshQ(); renderSheet(); render(); return; }
    case 'tmeas': {   // the picked photos stay picked: a room usually comes next
      for (const it of trayItems(s.evId, s.day).filter(i => s.sel.has(i.id))) { it.meas = !!v; await qPut(it); }
      await refreshQ(); return renderSheet();
    }
    case 'troom': case 'troomtyped': {
      const room = a === 'troom' ? v : (($('#roomTxt') || {}).value || '').trim().replace(/[\/\\:*?"<>|]/g, ' ').replace(/\s+/g, ' ').slice(0, 30);
      if (a === 'troomtyped' && !room) { toast('Type the room first'); return; }
      if (a === 'troomtyped') { S.myRooms = [room].concat((S.myRooms || []).filter(r => r !== room)).slice(0, 12); kvSet('myRooms', S.myRooms); }
      for (const it of trayItems(s.evId, s.day).filter(i => s.sel.has(i.id))) { it.room = room; await qPut(it); }
      s.sel = new Set();   // done with those - pick the next ones
      await refreshQ(); return renderSheet();
    }
    case 'tsend': return traySend(s);
    case 'scan': if (ev) return openScan(ev); return;
    case 'newq': if (ev) openNewQuote(ev); return;
    case 'fix': if (ev) return openFix(ev); return;
    case 'fixpick': { if (s.sel.has(v)) s.sel.delete(v); else s.sel.add(v); return renderSheet(); }
    case 'fixto': s.to = v; return renderSheet();
    case 'fixgo': return fixGo(s);
    case 'nqfromtray': if (ev) return nqFromTray(ev, s); return;
    case 'nqname': s.what = v; nqKeep(s); return renderSheet();
    case 'nqmeas': s.measured = v; nqKeep(s); return renderSheet();
    case 'nqask': s.asked = v; nqKeep(s); return renderSheet();
    case 'nqdel': { await qDel(v); dropUrl(v); await refreshQ(); render(); return nqPhotosDraw(s); }
    case 'nqscan': { const e2 = evById(s.evId); if (e2) return openScan(e2, s.id); return; }
    case 'nqback': { const e2 = evById(s.evId); closeSheet(); if (e2) openNewQuote(e2); return; }
    case 'nqlater': closeSheet(); render(); return;
    case 'nqsend': return nqSend(s);
    case 'nqdiscard': {
      if (!s.sure) { s.sure = true; el.textContent = 'Tap again to throw it away' + (nqItems(s.id).length ? ', photos too' : ''); return; }
      return nqDiscard(s);
    }
    case 'scanuse': return scanUse(s);
    case 'scanredo': { if (s.cur) try { URL.revokeObjectURL(s.cur.url); } catch (e) { /* fine */ } s.cur = null; s.step = 'list'; return renderSheet(); }
    case 'scandel': { s.pages = s.pages.filter(p => p.id !== v); return renderSheet(); }
    case 'scandoc': s.doc = v; return renderSheet();
    case 'scansend': return scanSend(s);
    case 'room': case 'roomtyped': {
      const room = a === 'room' ? v : (($('#roomTxt') || {}).value || '').trim().replace(/[\/\\:*?"<>|]/g, ' ').replace(/\s+/g, ' ').slice(0, 30);
      if (!room) { toast('Type the room first'); return; }
      if (a === 'roomtyped') { S.myRooms = [room].concat((S.myRooms || []).filter(r => r !== room)).slice(0, 12); kvSet('myRooms', S.myRooms); }
      const k = s; closeSheet();
      return roomLater(k.evId, room);
    }
    case 'cancel': closeSheet(); return;
    case 'roomlater': if (ev) openSheet({ type: 'room', evId: ev.id, title: ev.title, later: true }); return;
    case 'gallery': if (ev) return openGallery(ev); return;
    case 'gview': s.view = Number(v); renderSheet(); return loadBig(s, s.view);
    case 'gzoom': return zoomOpen(s);
    case 'zclose': return zoomClose();
    case 'zprev': case 'znext': return zoomStep(a === 'znext' ? 1 : -1);
    case 'gprev': case 'gnext': {
      s.view = Math.min(s.files.length - 1, Math.max(0, s.view + (a === 'gnext' ? 1 : -1)));
      renderSheet(); loadBig(s, s.view); if (a === 'gnext') loadBig(s, s.view + 1); return;
    }
    case 'gback': s.view = null; renderSheet(); return;
  }
}
// v2.5: remembered for a problem report, before the tap changes the screen
document.addEventListener('click', e => { try { const w = tapWords(e.target); if (w) noteTap(w); } catch (er) { /* never blocks a tap */ } }, true);
window.addEventListener('error', e => { if (e.message) noteTap('Error: ' + e.message + (e.lineno ? ' (line ' + e.lineno + ')' : '')); });
window.addEventListener('unhandledrejection', e => noteTap('Error: ' + ((e.reason && e.reason.message) || e.reason)));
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
  if (e.target.id === 'sheet') { const nq = S.sheet && (S.sheet.type === 'nq' || S.sheet.nq); closeSheet(); if (nq) render(); return; }   // tapped outside the pane
  const el = e.target.closest('[data-a]');
  if (!el || el.disabled) return;
  if (el.tagName === 'SUMMARY') return;
  e.preventDefault();
  onTap(el.dataset.a, el.dataset.v, el.dataset.ev, el).catch(err => toast('Problem: ' + (err.message || err)));
});
document.addEventListener('input', e => {
  const s = S.sheet; if (!s) return;
  const id = e.target.id, val = e.target.value;
  if (id === 'fwq') { s.q = val; s.show = FIND_FIRST; $('#fwbody').innerHTML = findBody(s); return; }
  if (id === 'adq') { s.q = val; $('#adbody').innerHTML = addsBody(s); return; }
  if (s.type === 'fuel' && FUEL_BOXES[id]) { s[FUEL_BOXES[id]] = val; return fuelChanged(s, false); }
  if (s.type === 'atime' && (id === 'atin' || id === 'atout')) { s[id === 'atin' ? 'in' : 'out'] = val.slice(0, 5); s.sure = ''; const w = $('#sheet .nudge'), b = $('#sheet [data-a=aTimeSave]'); if (w) w.remove(); if (b) b.textContent = 'Save'; return; }
  if (s.type === 'afuel' && AF_BOXES[id]) { s[AF_BOXES[id]] = val; const g = $('#afgal'); if (g) g.textContent = afGal(s); return; }
  if (id === 'ftime') { s.time = val.slice(0, 5); const o = $('#foverlap'); if (o) o.innerHTML = overlapHtml(s); return; }
  if (id === 'txt') { s.note = val; if (s.type === 'report') S.reportDraft = val; }   // a report closed by accident keeps its words
  else if (id === 'inv') s.invoice = val; else if (id === 'cnote') s.crewNote = val;
  else if (id === 'cdetail') s.detail = val; else if (id === 'casked') s.asked = val; else if (id === 'docTxt') s.other = val;
  else if (id === 'nqwhat') s.what = val; else if (id === 'nqwho') s.who = val;
  if (s.type === 'nq') nqKeep(s);
});
document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'roomTxt') { e.preventDefault(); onTap(S.sheet && S.sheet.type === 'tray' ? 'troomtyped' : 'roomtyped'); } });
document.addEventListener('toggle', e => {
  const t = e.target;
  if (!t.classList) return;
  if (t.classList.contains('sent')) S.openLog = t.open;
  if (t.dataset && 'adunk' in t.dataset) S.addUnk = t.open;
  if (t.dataset && t.dataset.k) { S.openDet = S.openDet || new Set(); if (t.open) S.openDet.add(t.dataset.k); else S.openDet.delete(t.dataset.k); }
}, true);
document.addEventListener('change', e => {
  if (e.target.id === 'dayIn') { S.open = null; goDay(e.target.value); return; }
  if (e.target.id === 'apday' && S.sheet && S.sheet.type === 'aphotos' && e.target.value) { S.sheet.toDay = e.target.value; aphotosJobs(S.sheet); return; }
  // photo, camera and scan buttons hand over their files themselves (bindFiles - v2.1)
});
// v2.1: a tap on a camera / photo button holds every redraw until the photos are in; any other tap ends the hold.
document.addEventListener('click', e => {
  const t = e.target;
  const lab = t && t.closest && t.closest('label');
  if ((t && t.matches && t.matches('input[type=file]')) || (lab && lab.querySelector('input[type=file]'))) startPick();
  else if (S.picking) endPick();
}, true);
document.addEventListener('cancel', e => { if (e.target && e.target.matches && e.target.matches('input[type=file]')) endPick(); }, true);   // closed the picker with nothing picked
window.addEventListener('scroll', snapX, { passive: true });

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

// Leaving the app (another app, the home screen, the phone locked): send what is waiting now (v2.2).
// Pick up where it left off whenever the app comes back.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') { sendOnLeave(); return; }
  if (document.visibilityState !== 'visible') return;
  snapX();
  // back from the camera / photos: give the phone a moment to hand over the photos, then end the hold if none came
  if (S.picking) { const at = S.picking; setTimeout(() => { if (S.picking === at) endPick(); }, 4000); }
  pump();
  const t = today();
  if (S.lastToday && S.lastToday !== t && S.day === S.lastToday) { S.lastToday = t; goDay(t); return; }   // the app sat open overnight
  S.lastToday = t;
  if (Date.now() - S.at > 30000) loadDay(S.day);
});
window.addEventListener('online', () => { renderBar(); loadDay(S.day); pump(); });
window.addEventListener('offline', () => renderBar());
window.addEventListener('pageshow', () => pump());
window.addEventListener('pagehide', () => sendOnLeave());   // the app closed or swiped away (v2.2)
setInterval(() => { if (document.visibilityState === 'visible' && !S.loading && Date.now() - S.at > 110000) loadDay(S.day); }, 30000);
setInterval(() => checkHere(), 30000);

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
    S.odd = (await kvGet('odd')) || null;
    S.fwNo = (await kvGet('fwNo')) || [];
    S.nqd = (await kvGet('nqd')) || {};
    S.fuel = (await kvGet('fuel')) || null;
    S.fuelDraft = (await kvGet('fuelDraft')) || null;
    S.taps = ((await kvGet('taps')) || []).concat(S.taps || []).slice(-TAPS_KEPT);
    const c = await kvGet('day:' + S.day);
    if (c) { S.data = c.data; S.at = c.at; }
    // photos held by an older version (room question) go with no room; tray photos wait for Send (v2.0)
    for (const it of await qAll()) if (it.type === 'photo' && it.hold && !it.tray) { it.hold = false; await qPut(it); }
    S.bigText = !!(await kvGet('big'));
    document.documentElement.classList.toggle('big', S.bigText);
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
