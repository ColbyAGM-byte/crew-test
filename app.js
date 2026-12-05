// AGM Crew - phone test (12/4/2026). Saves on the phone first, sends in the background,
// and finishes anything left the next time the app is opened. Nothing is dropped until
// Google confirms it.
'use strict';

const VERSION = 'test 3';
const P = new URLSearchParams(location.search);
const KEY = P.get('k') || '';
const DEPLOY = P.get('a') || '';
const API = 'https://script.google.com/macros/s/' + DEPLOY + '/exec';
const TEST_JOB = { id: 'TEST', title: 'TEST - practice job (not on the calendar)', start: '', end: '', where: '', info: [] };

const $ = s => document.querySelector(s);
const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const sleep = ms => new Promise(r => setTimeout(r, ms));
// Phone numbers in the job notes become tap-to-call links.
const withCalls = text => esc(text).replace(/(\+?1[\s.-]?)?\(?(\d{3})\)?[\s.-]?(\d{3})[\s.-]?(\d{4})\b/g,
  (m, c, a, b, d) => '<a class="tel" href="tel:+1' + a + b + d + '">' + m + '</a>');
const hhmm = d => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

// ---------- phone storage (IndexedDB) ----------
let dbp = null;
function db() {
  if (!dbp) dbp = new Promise((res, rej) => {
    const r = indexedDB.open('agm-crew-test', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('q', { keyPath: 'id' }); r.result.createObjectStore('kv'); };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}
async function tx(store, mode, fn) {
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction(store, mode);
    const s = t.objectStore(store);
    let out;
    Promise.resolve(fn(s)).then(v => { out = v; });
    t.oncomplete = () => res(out);
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error);
  });
}
const req2p = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const qPut = it => tx('q', 'readwrite', s => { s.put(it); });
const qDel = id => tx('q', 'readwrite', s => { s.delete(id); });
const qAll = () => tx('q', 'readonly', s => req2p(s.getAll()));
const kvGet = k => tx('kv', 'readonly', s => req2p(s.get(k)));
const kvSet = (k, v) => tx('kv', 'readwrite', s => { s.put(v, k); });

// ---------- talking to Google ----------
async function api(action, body, ms) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms || 30000);
  try {
    const r = await fetch(API, {
      method: 'POST',
      body: JSON.stringify(Object.assign({}, body, { a: action, k: KEY })),
      redirect: 'follow',
      signal: ctl.signal
    });
    const j = await r.json();
    if (!j.ok) throw new Error(j.error || 'Google said no');
    return j;
  } finally {
    clearTimeout(timer);
  }
}

// ---------- the day ----------
let DAY = { date: '', jobs: [], at: 0 };
async function loadDay() {
  const t0 = performance.now();
  try {
    const j = await api('day', {}, 20000);
    DAY = { date: j.date, jobs: j.jobs, at: Date.now() };
    await kvSet('day', DAY);
    $('#sub').textContent = 'Calendar updated ' + hhmm(new Date()) + ' (' + ((performance.now() - t0) / 1000).toFixed(1) + ' s)';
  } catch (e) {
    $('#sub').textContent = DAY.at ? 'No signal - showing the calendar from ' + hhmm(new Date(DAY.at)) : 'No signal - calendar not loaded yet';
  }
  renderJobs();
}

function renderJobs() {
  const jobs = (DAY.jobs || []).concat([TEST_JOB]);
  $('#jobs').innerHTML = jobs.map((j, i) => `
    <div class="card" data-i="${i}">
      <h2>${esc(j.title)}</h2>
      ${j.start ? `<div class="when">${esc(j.start)} - ${esc(j.end)}</div>` : ''}
      ${j.where ? `<a class="where" href="https://maps.apple.com/?q=${encodeURIComponent(j.where)}">${esc(j.where)}</a>` : ''}
      ${j.info && j.info.length ? `<div class="info">${withCalls(j.info.join('\n'))}</div>` : ''}
      <div class="btns">
        <button data-act="in">Time in</button>
        <button data-act="out">Time out</button>
        <button data-act="close" class="alt">Close-out</button>
        <label class="btn alt">Add photos<input type="file" accept="image/*" multiple data-act="photos"></label>
      </div>
      <div class="done" id="done-${i}"></div>
    </div>`).join('');
  JOBS = jobs;
}
let JOBS = [];

// ---------- saving ----------
async function addOp(job, kind, value, note) {
  const it = { id: uid(), type: 'op', kind, job: job.id, jobTitle: job.title, value, note: note || '', tapped: new Date().toISOString(), tries: 0, next: 0 };
  await qPut(it);
  flash(job, kind + (value ? ': ' + value : '') + ' saved on the phone');
  refreshBar();
  pump();
}

function flash(job, text) {
  const i = JOBS.indexOf(job);
  const el = document.getElementById('done-' + i);
  if (el) el.textContent = '✓ ' + text + ' ' + hhmm(new Date());
}

async function shrink(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = url; });
    const max = 1600;
    let w = img.naturalWidth, h = img.naturalHeight;
    if (Math.max(w, h) > max) { const s = max / Math.max(w, h); w = Math.round(w * s); h = Math.round(h * s); }
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    c.getContext('2d').drawImage(img, 0, 0, w, h);
    return await new Promise(res => c.toBlob(res, 'image/jpeg', 0.8));
  } finally {
    URL.revokeObjectURL(url);
  }
}

function readBuf(blob) {
  if (blob.arrayBuffer) return blob.arrayBuffer();
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsArrayBuffer(blob); });
}

// Photos saved by test 1 were kept as Blobs; turn them into bytes, or drop ones the phone can no longer read.
async function upgradeOld() {
  for (const it of await qAll()) {
    if (it.type !== 'photo' || it.buf || !it.blob) continue;
    try {
      it.buf = await readBuf(it.blob);
      it.size = it.buf.byteLength;
      delete it.blob;
      it.url = ''; it.started = false; it.linkN = (it.linkN || 0) + 1; it.tries = 0; it.next = 0;
      await qPut(it);
    } catch (e) {
      await qDel(it.id);
      dropped++;
    }
  }
}
let dropped = 0;

async function addPhotos(job, files) {
  const list = Array.from(files || []);
  if (!list.length) return;
  const picked = new Date().toISOString();
  const stamp = new Date();
  const day = (stamp.getMonth() + 1) + '-' + stamp.getDate() + '-' + String(stamp.getFullYear()).slice(2);
  const base = (job.id === 'TEST' ? 'TEST' : (job.title.match(/^\d{4,7}/) || ['JOB'])[0]) + ' - ' + day + ' - ' + String(stamp.getHours()).padStart(2, '0') + String(stamp.getMinutes()).padStart(2, '0') + ' - ';
  for (let n = 0; n < list.length; n++) {
    flash(job, 'Preparing photo ' + (n + 1) + ' of ' + list.length + '...');
    const blob = await shrink(list[n]);
    const buf = await readBuf(blob);
    await qPut({ id: uid(), type: 'photo', job: job.id, jobTitle: job.title, name: base + String(n + 1).padStart(2, '0') + '.jpg',
      buf, size: buf.byteLength, tapped: picked, tries: 0, next: 0, url: '', fileId: '' });
    refreshBar();
  }
  flash(job, list.length + ' photo' + (list.length > 1 ? 's' : '') + ' saved on the phone');
  pump();
}

// ---------- sending (one runner; retries forever; resumes after a restart) ----------
let running = false, again = false, lastErr = '';
async function pump() {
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
  } finally {
    running = false;
  }
  const left = await qAll();
  refreshBar(left);
  if (left.length && document.visibilityState === 'visible') {
    const soonest = Math.min.apply(null, left.map(i => i.next || 0));
    setTimeout(pump, Math.max(1000, soonest - Date.now()));
  }
}

function backoff(it, err, step) {
  it.tries = (it.tries || 0) + 1;
  it.next = Date.now() + [2, 5, 10, 20, 30][Math.min(it.tries - 1, 4)] * 1000;
  lastErr = (step ? step + ': ' : '') + String(err && err.message || err || '');
}

async function sendOps() {
  const ops = (await qAll()).filter(i => i.type === 'op' && (i.next || 0) <= Date.now());
  if (!ops.length) return;
  try {
    const j = await api('save', { items: ops.map(({ id, kind, job, jobTitle, value, note, tapped }) => ({ id, kind, job, jobTitle, value, note, tapped })) });
    for (const id of j.saved) { const it = ops.find(o => o.id === id); await qDel(id); if (it) logSent(it); }
    lastErr = '';
  } catch (e) {
    for (const it of ops) { backoff(it, e, 'saving'); await qPut(it); }
  }
}

async function getLinks() {
  const need = (await qAll()).filter(i => i.type === 'photo' && !i.url && !i.fileId && (i.next || 0) <= Date.now()).slice(0, 20);
  if (!need.length) return;
  try {
    const j = await api('links', { origin: location.origin, photos: need.map(p => ({ id: p.id, key: p.id + '_' + (p.linkN || 0), name: p.name, size: p.size })) });
    for (const l of j.links) {
      const it = need.find(p => p.id === l.id);
      if (!it) continue;
      if (l.url) { it.url = l.url; it.next = 0; } else backoff(it, l.error, 'photo link');
      await qPut(it);
    }
    again = true;
  } catch (e) {
    for (const it of need) { backoff(it, e, 'photo link'); await qPut(it); }
  }
}

async function putOne(it) {
  // Ask Drive how much it already has (a restart may have cut a send short).
  if (it.started) {
    const s = await fetch(it.url, { method: 'PUT', headers: { 'Content-Range': 'bytes */' + it.size } });
    if (s.status === 200 || s.status === 201) return (await s.json()).id;
    if (s.status === 404 || s.status === 410) { it.url = ''; it.started = false; it.linkN = (it.linkN || 0) + 1; throw new Error('link expired'); }
    const range = s.headers.get('Range');
    if (s.status === 308 && range) {
      const from = Number(range.split('-')[1]) + 1;
      const r = await fetch(it.url, { method: 'PUT', headers: { 'Content-Range': 'bytes ' + from + '-' + (it.size - 1) + '/' + it.size }, body: new Uint8Array(it.buf.slice(from)) });
      if (r.ok) return (await r.json()).id;
      throw new Error('photo ' + r.status);
    }
  }
  const r = await fetch(it.url, { method: 'PUT', headers: { 'Content-Type': 'image/jpeg' }, body: new Uint8Array(it.buf) });
  if (r.ok) return (await r.json()).id;
  if (r.status === 404 || r.status === 410) { it.url = ''; it.started = false; it.linkN = (it.linkN || 0) + 1; }
  throw new Error('photo ' + r.status);
}

async function sendPhotos() {
  const ready = (await qAll()).filter(i => i.type === 'photo' && i.url && !i.fileId && (i.next || 0) <= Date.now());
  let k = 0;
  async function lane() {
    while (k < ready.length) {
      const it = ready[k++];
      try {
        it.started = true;
        await qPut(it);
        it.fileId = await putOne(it);
        it.next = 0;
      } catch (e) {
        backoff(it, e, 'photo upload');
      }
      await qPut(it);
      refreshBar();
    }
  }
  await Promise.all([lane(), lane()]);
}

async function reportPhotos() {
  const up = (await qAll()).filter(i => i.type === 'photo' && i.fileId);
  if (!up.length) return;
  try {
    const j = await api('done', { photos: up.map(p => ({ id: p.id, job: p.job, jobTitle: p.jobTitle, name: p.name, fileId: p.fileId, kb: Math.round(p.size / 1024), tapped: p.tapped })) });
    for (const id of j.saved) { const it = up.find(p => p.id === id); await qDel(id); if (it) logSent(it); }
  } catch (e) {
    lastErr = 'photo report: ' + String(e && e.message || e);
  }
}

// ---------- the status bar and the sent list ----------
async function refreshBar(list) {
  const left = list || await qAll();
  const bar = $('#bar');
  if (!left.length) { bar.className = 'ok'; bar.textContent = 'All sent ✓'; return; }
  const ph = left.filter(i => i.type === 'photo').length, ops = left.length - ph;
  const parts = [];
  if (ops) parts.push(ops + ' item' + (ops > 1 ? 's' : ''));
  if (ph) parts.push(ph + ' photo' + (ph > 1 ? 's' : ''));
  bar.className = navigator.onLine ? 'wait' : 'bad';
  bar.textContent = (navigator.onLine ? 'Sending ' : 'No signal - waiting: ') + parts.join(' + ') +
    '. Safe to leave the app - it finishes next time you open it.' + (lastErr && navigator.onLine ? ' (' + lastErr + ')' : '');
}

async function logSent(it) {
  const log = (await kvGet('log')) || [];
  const waited = Math.round((Date.now() - Date.parse(it.tapped)) / 1000);
  log.unshift(hhmm(new Date()) + ' - ' + (it.type === 'photo' ? 'photo ' + it.name : it.kind + (it.value ? ' ' + it.value : '')) +
    ' - ' + (it.jobTitle || '').slice(0, 40) + ' - reached Google after ' + waited + ' s');
  await kvSet('log', log.slice(0, 60));
  showLog(log);
}
async function showLog(log) {
  log = log || (await kvGet('log')) || [];
  $('#log').innerHTML = log.length ? log.map(l => '<div>' + esc(l) + '</div>').join('') : '<div>Nothing yet.</div>';
}

// ---------- taps ----------
let closeJob = null;
document.addEventListener('click', e => {
  const b = e.target.closest('button[data-act]');
  if (!b) return;
  const job = JOBS[Number(b.closest('.card').dataset.i)];
  if (b.dataset.act === 'in') addOp(job, 'Time in', hhmm(new Date()));
  if (b.dataset.act === 'out') addOp(job, 'Time out', hhmm(new Date()));
  if (b.dataset.act === 'close') { closeJob = job; $('#closeTitle').textContent = 'Close-out: ' + job.title; $('#closeNote').value = ''; $('#closeDlg').showModal(); }
});
document.addEventListener('change', e => {
  const inp = e.target.closest('input[data-act="photos"]');
  if (!inp) return;
  const job = JOBS[Number(inp.closest('.card').dataset.i)];
  addPhotos(job, inp.files).finally(() => { inp.value = ''; });
});
$('#closeDlg').addEventListener('click', e => {
  const r = e.target.closest('button[data-r]');
  if (!r || !closeJob) return;
  addOp(closeJob, 'Close-out', r.dataset.r, $('#closeNote').value.trim());
  $('#closeDlg').close();
});
$('#closeCancel').addEventListener('click', () => $('#closeDlg').close());

// Pick up where we left off whenever the app comes back.
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { pump(); if (Date.now() - DAY.at > 60000) loadDay(); } });
window.addEventListener('online', () => { refreshBar(); pump(); });
window.addEventListener('offline', () => refreshBar());
window.addEventListener('pageshow', () => pump());

// ---------- start ----------
(async function start() {
  $('#ver').textContent = 'AGM Crew phone test - ' + VERSION + (navigator.standalone ? ' - home-screen app' : ' - browser');
  if (!KEY || !DEPLOY) { $('#bar').className = 'bad'; $('#bar').textContent = 'This link is missing its key. Open the link Claude sent.'; return; }
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  DAY = (await kvGet('day')) || DAY;
  renderJobs();
  showLog();
  await upgradeOld();
  if (dropped) $('#log').insertAdjacentHTML('afterbegin', '<div>' + dropped + ' photos from the first test could not be read on this phone - please pick them again.</div>');
  refreshBar();
  pump();
  loadDay();
})();
