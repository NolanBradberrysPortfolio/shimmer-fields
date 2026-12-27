/* Loading in sections, the farms, and what the game asks of the page (phone/Phone.gd: window.phone). */
(() => {
if (window.SHIMMER_GUEST) return;                            /* this device only looks and plays along: together.js */
const $ = id => document.getElementById(id), canvas = $('canvas'), log = [];
const note = (...a) => { const t = a.map(x => x && x.message || String(x)).join(' ').slice(0, 300); if (log[log.length - 1] !== t) log.push(t); if (log.length > 60) log.shift(); };
addEventListener('error', e => note('page:', e.message));
addEventListener('unhandledrejection', e => note('page:', e.reason));
let files, engine, started = false, broken = false; const times = {}, stamp = k => { times[k] ??= Math.round(performance.now()); };
function fail(why) {
  note('stopped:', why); if (broken) return; broken = true;
  const t = String(why && why.message || why);
  $('why').textContent = /memory|allocat|graphics lost/i.test(t) ? 'The phone ran short of memory' : /download|fetch|load/i.test(t) ? 'The download stopped' : 'Something went wrong';
  $('detail').textContent = log.slice(-10).join('\n'); $('broken').hidden = false; report();
}
window.PHONE = { module: null, turned: false, fail };       /* the engine's page code asks for these (tools/phone_build: engine_js) */

/* ---- a cupboard in the browser: packs by their check number, and farms. Everything still works when it is locked. */
const cupboard = new Promise(ok => {
  try {
    const r = indexedDB.open('shimmer-fields', 1);
    r.onupgradeneeded = () => { for (const s of ['packs', 'saves']) r.result.createObjectStore(s); };
    r.onsuccess = () => ok(r.result);
    r.onerror = r.onblocked = () => { note('no cupboard', r.error); ok(null); };
  } catch (e) { note('no cupboard', e); ok(null); }
});
const shelf = async (s, how, f) => {
  const db = await cupboard; if (!db) return undefined;
  return new Promise((ok, no) => { const t = db.transaction(s, how), q = f(t.objectStore(s)); t.oncomplete = () => ok(q && q.result); t.onerror = t.onabort = () => no(t.error); });
};
const box = {}, store = {                                   /* farms: also in memory, for a browser that keeps nothing */
  async get(n) { return box[n] ?? await shelf('saves', 'readonly', s => s.get(n)).catch(note); },
  async put(r) { box[r.name] = r; try { return await shelf('saves', 'readwrite', s => s.put(r, r.name)) !== undefined; } catch (e) { note(e); return false; } },      /* true = it really lies on the phone */
  async all() { for (const r of await shelf('saves', 'readonly', s => s.getAll()).catch(note) || []) box[r.name] ??= r; return Object.values(box); },
};

/* ---- fetching: pieces, tried again when the line breaks, kept for next time under their check number */
let got = 0, want = 1, waiting = null;
const size = f => f.parts.reduce((a, p) => a + p[1], 0);
/* the bar and the farmer who walks along it. go(k, ms): walk on to k (0 to 1) within ms. The browser moves her by itself, also while the engine is
   busy; she never gets further than the step that is really being done. */
function go(k, ms = 200) { for (const e of [$('fill'), $('farmer')]) e.style.transitionDuration = ms + 'ms'; $('fill').style.transform = `scaleX(${k})`; $('farmer').style.transform = `translateX(${k * 100}%)`; }
function show() {
  const k = Math.min(1, got / want);
  if (!started) { go(k * 0.6); $('say').textContent = `Packing the bag… ${Math.round(got / 1048576)} of ${Math.round(want / 1048576)} MB`; }
  else if (waiting) $('waitfill').style.width = (waiting.reading === undefined ? k * 50 : 50 + waiting.reading * 50).toFixed(1) + '%';
}
async function part(file, bytes) {
  for (let go = 1; ; go++) {
    let n = 0;
    try {
      const r = await fetch(file); if (!r.ok) throw new Error(`download of ${file}: ${r.status}`);
      const out = new Uint8Array(bytes);
      const add = v => { if (n + v.length > bytes) throw new Error('download too long: ' + file); out.set(v, n); n += v.length; got += v.length; show(); };
      if (r.body && r.body.getReader) { const rd = r.body.getReader(); for (;;) { const { done, value } = await rd.read(); if (done) break; add(value); } }
      else add(new Uint8Array(await r.arrayBuffer()));
      if (n !== bytes) throw new Error(`download of ${file}: ${n} of ${bytes}`);
      return out;
    } catch (e) {
      note(e); got -= n; if (go >= 4) throw new Error('download stopped: ' + file);
      await new Promise(r => setTimeout(r, 700 * go));
    }
  }
}
async function fetched(what) {                              /* {tag, gz, parts: [[file, bytes]]}: from the cupboard, or over the line and then into it */
  let all = await shelf('packs', 'readonly', s => s.get(what.tag)).catch(note);
  if (all) { all = new Uint8Array(all); got += size(what); show(); return all; }
  const ps = await Promise.all(what.parts.map(p => part(...p))); let at = 0; times.fetched = (times.fetched || 0) + size(what);
  if (ps.length === 1) all = ps[0]; else { all = new Uint8Array(size(what)); for (const p of ps) { all.set(p, at); at += p.length; } }
  shelf('packs', 'readwrite', s => s.put(all, what.tag)).catch(e => note('not kept', what.tag, e));
  return all;
}
async function bring(what) {                                /* the same, unsqueezed */
  const all = await fetched(what);
  return what.gz ? new Uint8Array(await new Response(new Blob([all]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()) : all;
}
async function tidy() {                                     /* packs of older versions go */
  const now = new Set([files.engine.tag, files.first.tag, ...Object.values(files.packs).map(p => p.tag)]);
  for (const k of await shelf('packs', 'readonly', s => s.getAllKeys()).catch(note) || []) if (!now.has(k)) shelf('packs', 'readwrite', s => s.delete(k)).catch(note);
}

/* ---- sections. live: they come while you play. boot: all but the songs before the game starts (where live does not work). */
let line = [], arrived = [], busy = false; const here = new Set(), asked = new Set(), without = new Map();      /* without: how often a wanted song did not come */
function mode() { try { return location.hash.includes('boot') || localStorage.getItem('shimmer-mode') === 'boot' ? 'boot' : files.mode || 'live'; } catch (e) { return files.mode || 'live'; } }
const home = n => '/sections/' + files.packs[n].file;
async function work() {
  if (busy) return; busy = true;
  while (line.length) {
    const n = line.shift(), wanted = () => waiting && waiting.names.includes(n);
    if (here.has(n) || !files.packs[n]) continue;
    if (n.startsWith('music:') && !asked.has(n)) {            /* a song nobody has wanted yet waits in the cupboard, not in the memory */
      try { if (!await shelf('packs', 'readonly', s => s.getKey(files.packs[n].tag))) await fetched(files.packs[n]); } catch (e) { note(n, e); }
      await new Promise(r => setTimeout(r, 150)); continue;
    }
    if (wanted()) { got = 0; want = size(files.packs[n]); show(); }
    try { const data = await bring(files.packs[n]); engine.copyToFS(home(n), data); here.add(n); arrived.push(n); }
    catch (e) { note(n, e); if (n.startsWith('music:')) without.set(n, (without.get(n) || 0) + 1); if (wanted() && !window.phone.without(n)) { $('waitsay').textContent = 'The line is bad. Trying again…'; line.unshift(n); } else line.push(n); await new Promise(r => setTimeout(r, 4000)); }
    await new Promise(r => setTimeout(r, waiting ? 0 : 150));        /* the game comes first */
  }
  busy = false;
}

/* ---- the farms */
const dev = (() => { const n = Math.random().toString(36).slice(2, 10); try { return localStorage.getItem('shimmer-dev') || (localStorage.setItem('shimmer-dev', n), n); } catch (e) { return n; } })();
const saves = new ShimmerSaves(store, dev, () => { if (!$('sheet').hidden) sheet(); });
let give = [], ready = false, seen = '', brought = '';
const when = t => new Date(t).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const el = (tag, text, on) => { const e = document.createElement(tag); e.textContent = text; if (on) e.onclick = on; return e; };
async function sheet() {                                    /* the only part outside the game: a phone lets a page copy only while its own button is touched */
  const l = $('farms'), rows = await saves.mine(); l.replaceChildren();
  for (const r of rows) {
    const row = el('div', '');
    row.append(el('span', `${r.label} · ${when(r.at)}`), el('button', 'Copy', async e => {
      const b = e.target, t = await saves.copy(r.name);
      try { await navigator.clipboard.writeText(t); b.textContent = 'Copied'; }
      catch (_) { $('text').value = t; $('text').select(); $('sheetsay').textContent = 'Hold the text and choose Copy.'; }
    }));
    l.append(row);
  }
  if (!rows.length) l.append(el('p', 'No farm yet.'));
  $('cloudsay').textContent = rows.length && rows.every(r => r.up === r.sum) ? 'All saved online too.' : saves.link === 'none' ? 'Only on this phone.' : rows.length ? 'Not all of it is online yet.' : '';
}
$('putback').onclick = async () => {
  try { const j = await ShimmerSaves.paste($('text').value); give.push({ file: '', text: j.text, fresh: true }); $('text').value = ''; $('sheetsay').textContent = `${j.label} will be a farm of its own under Load game.`; }
  catch (e) { $('sheetsay').textContent = e.message; }
};
/* thumbs: the buttons and the pretend controller are only there where fingers are. A laptop keeps its keyboard, mouse or controller. */
function thumbs(on) { if (on === document.body.classList.contains('thumbs')) return; document.body.classList.toggle('thumbs', on); window.phone.thumbs = on; if (started && on) pad.install(navigator, window); if (!on) pad.free(); pad.on = on; fit(); }
$('close').onclick = () => { $('sheet').hidden = true; canvas.focus(); };
const online = window.claude && claude.use ? Promise.all([claude.use('db'), claude.use('user')]) : Promise.resolve([]);      /* asked at once: the answer can take a minute */
online.catch(note);
async function cloud() {
  let place = null;
  try { const [db, user] = await online, id = db && user ? await user.id() : null; if (id) place = db.collection('data/users/' + id); } catch (e) { note('online', e); }
  await saves.join(place);
}
addEventListener('online', () => saves.wake());
document.addEventListener('visibilitychange', () => { if (!document.hidden) saves.wake(); });

/* ---- how it went, for whoever builds this: one line for each opening in the page's database, collection `reports`. Times in milliseconds since the
   page began, sizes and error lines. No names, no farms, nobody's id. */
const opened = Date.now().toString(36) + Math.random().toString(36).slice(2, 5); let writing = null, reported = '';
function report() {
  clearTimeout(writing); writing = setTimeout(async () => {
    try {
      const [db] = await online; if (!db) return;
      const d = { at: new Date().toISOString(), build: files ? files.first.tag : '', device: /iPhone/.test(navigator.userAgent) ? 'iPhone' : /iPad/.test(navigator.userAgent) ? 'iPad' : 'other', app: /Claude\//.test(navigator.userAgent), screen: `${innerWidth}x${innerHeight} of ${screen.width}x${screen.height}`, picture: `${wide} strip ${strip} insets ${['Top', 'Right', 'Bottom', 'Left'].map(inset)} framed ${window.top !== window}`, mode: files ? mode() : '', times, saves: saves.link, trouble: saves.why || '', stopped: broken, log: log.slice(-25) };
      const t = JSON.stringify({ ...d, at: 0 }); if (t === reported) return; reported = t;
      const all = db.collection('reports'); await all.doc(opened).set(d);
      const l = (await all.get()).docs.map(x => x.id).sort(); for (const id of l.slice(0, Math.max(0, l.length - 40))) await all.doc(id).delete();
    } catch (e) { console.warn('no report', e && e.code || e); }
  }, 3000);
}

/* ---- what the game calls. Everything goes over as text. */
window.phone = {
  playing: false,
  hello(t) { saves.missing(JSON.parse(t)).then(l => { give.push(...l); ready = true; cloud(); }, note); },      /* {file: {text, label}} of its own folder */
  thumbs: false,
  wide: () => wide + ' ' + corner,
  mode(m, f) { document.body.dataset.friend = f || m; if (document.body.dataset.mode !== m) { document.body.dataset.mode = m; if (m === 'title' || m === 'talk') pad.free(); } },      /* walk, wilds, play (a minigame), menu, talk, title: which buttons are of use */
  sheet() { $('sheet').hidden = false; pad.free(); sheet(); },
  step(k) { stamp(k); if (k === 'game') { go(0.95, 2500); $('say').textContent = 'Lighting the lanterns…'; } else if (k === 'title') { go(1, 100); setTimeout(() => { $('start').hidden = true; canvas.focus(); report(); }, 120); } },      /* the game tells how far it is */
  reading(k) { if (waiting) { waiting.reading = k; show(); } },                                                   /* the rest of the scripts, behind the waiting card */
  online_ready: () => saves.link === 'on',
  give() { if (!ready) return ''; give.push(...saves.homeless.splice(0)); const t = JSON.stringify(give); give = []; return t; },      /* farms to put into its folder; '' = not looked yet */
  saved(name, text, label) { saves.saved(name, text, label).catch(note); },
  play(on) { this.playing = !!on; },                                                                              /* on the farm, or at the title */
  news() { return saves.news.shift() || ''; },                                                                    /* one true sentence about the last save */
  offers() { return JSON.stringify(Object.values(saves.offers).map(o => ({ fid: o.fid, id: o.online.id, online: `${o.online.label} (${when(o.online.at)})`, mine: `${o.mine.label} (${when(o.mine.at)})`, both: !!o.played }))); },
  keep(fid) { saves.keep(fid).catch(note); },
  look() { seen = ''; saves.online().then(l => { for (const f of l.farms) { f.when = when(f.at); for (const c of f.copies) c.when = when(c.at); } seen = JSON.stringify(l); }, e => { note(e); seen = '{"state":"trouble","farms":[]}'; }); },
  seen() { return seen; },                                                                                        /* '' = still asking */
  bring(id) { brought = ''; saves.bring(id).then(g => { give.push(g); brought = 'ok'; }, e => { note(e); brought = e.code === 'broken' ? 'broken' : 'trouble'; }); },
  brought() { return brought; },
  arrived() { const t = arrived.map(n => n + '\t' + home(n)).join('\n'); arrived = []; return t; },
  need(list, say) {
    const names = String(list).split(',').filter(n => files.packs[n] && !here.has(n));
    for (const n of names) asked.add(n);
    line = [...names, ...line.filter(n => !names.includes(n))];
    if (say) { waiting = { names, say, from: performance.now() }; $('waitsay').textContent = `On the way to ${say}…`; $('wait').hidden = false; got = 0; show(); }
    work();
  },
  without: n => (without.get(n) || 0) > 1,                                                                          /* a song that failed twice: the door opens without it, it goes on coming */
  knows: n => !!files.packs[n],                                                                                   /* is there such a section in this build? */
  come() { if (waiting) { (times.doors ??= []).push([waiting.say, Math.round(performance.now() - waiting.from)]); report(); } waiting = null; $('wait').hidden = true; canvas.focus(); },
  bad(name) {
    note('section not taken:', name);
    if (mode() === 'boot') return fail('load of ' + name);
    try { localStorage.setItem('shimmer-mode', 'boot'); } catch (e) { note(e); }
    $('why').textContent = 'One more start is needed'; $('detail').textContent = 'This phone wants everything packed before the start. That takes a little longer.'; $('broken').hidden = false;
  },
  missing(path) {                                           /* a file the game did not find: a song is simply not here yet, the rest is worth a line */
    const song = 'music:' + String(path).split('/').pop().replace(/\.\w+$/, '');
    if (files.packs[song] && !here.has(song)) this.need(song, ''); else note('missing:', path);
  },
  about: () => JSON.stringify({ mode: mode(), here: [...here], link: saves.link, state: saves.state, why: saves.why, times, log: log.slice(-20) }),
};

/* ---- the picture: the whole screen, edge to edge, 448 high and as wide as the screen is (phone/PhoneWide.gd draws more land).
   In the Claude app an iPhone held sideways tells a page it is 324 high, while 402 are there: the app's round buttons lie over the rest. So the
   picture begins that much above the page's own top (`strip`). files.json: "strip": false keeps it below, should an app ever cut it off. */
const pad = new ShimmerPad(); window.SHIMMER = { pad }; let wide = 640, corner = 0, strip = 0;
const inset = side => parseFloat(getComputedStyle($('insets'))['padding' + side]) || 0;
function fit() {
  const w = innerWidth, h = innerHeight, tall = h > w * 1.05, phone = /iPhone/.test(navigator.userAgent), full = Math.min(screen.width, screen.height);
  strip = phone && !tall && full - h > 20 && full - h < 130 && !(files && files.strip === false) ? full - h : 0;
  const H = h + strip, k = tall ? w / 640 : H / 448; wide = tall ? 640 : Math.max(640, Math.min(1260, 2 * Math.round(w / k / 2)));
  const f = Math.min(k, w / wide), cw = Math.abs(wide * f - w) < 2 ? w : wide * f, ch = 448 * f;                       /* f < k only on a window narrower than the desktop's picture */
  if (canvas.width !== wide * 2) { canvas.width = wide * 2; canvas.height = 896; }
  Object.assign(canvas.style, { width: cw + 'px', height: ch + 'px', left: (w - cw) / 2 + 'px', top: (tall ? inset('Top') : (H - ch) / 2 - strip) + 'px' });
  const over = strip || (!tall && phone ? inset('Top') : 0); corner = over > 40 ? Math.round(196 / f) : 0;      /* the app's three buttons, top right: 192 points wide */
  document.body.style.setProperty('--app', !strip && over > 40 ? over + 'px' : '0px');
  document.body.classList.toggle('tall', tall); document.body.style.setProperty('--under', ch + 'px');
}
addEventListener('resize', fit); addEventListener('orientationchange', () => setTimeout(fit, 250));
for (const k of ['gesturestart', 'contextmenu', 'dblclick']) document.addEventListener(k, e => e.preventDefault());

/* ---- from nothing to the title */
const script = src => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(new Error('download stopped: ' + src)); document.head.append(s); });
async function load() {
  if (!window.WebAssembly || !document.createElement('canvas').getContext('webgl2')) throw new Error('This browser cannot draw the game');
  const r = await fetch('files.json', { cache: 'no-store' }); if (!r.ok) throw new Error('download of files.json: ' + r.status);
  files = await r.json();
  const early = mode() === 'boot' ? files.order.filter(n => !n.startsWith('music:')) : [], packs = [];
  want = size(files.engine) + size(files.first) + early.reduce((a, n) => a + size(files.packs[n]), 0);
  const [wasm, first] = await Promise.all([bring(files.engine), bring(files.first), script('engine.js' + (files.js ? '?v=' + files.js : ''))]);
  for (const n of early) packs.push([n, await bring(files.packs[n])]);
  stamp('download'); go(0.65, 600); $('say').textContent = 'Waking the farm…'; window.PHONE.module = await WebAssembly.compile(wasm);
  engine = new Engine({ canvas, executable: 'engine', canvasResizePolicy: 0, focusCanvas: true, args: ['--main-pack', 'first.pck', '--', '--phone', '--no-asset-warmup'],
    onPrint: (...a) => console.log(...a), onPrintError: (...a) => { note(...a); console.error(...a); }, onExit: c => fail('the game closed (' + c + ')') });
  Engine.load('engine'); await engine.preloadFile(first, 'first.pck');
  for (const [n, d] of packs) { await engine.preloadFile(d, home(n)); here.add(n); arrived.push(n); }
  await begin();
}
async function begin() {                                    /* nobody has to tap first: the sound wakes at the first touch anywhere */
  started = true; stamp('engine'); $('say').textContent = 'Opening the gate…'; go(0.8, 1500); fit(); if (pad.on) pad.install(navigator, window);
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(note); } catch (e) { note(e); }
  await new Promise(r => requestAnimationFrame(() => setTimeout(r, 30)));                     /* let the page be drawn once before the engine takes over */
  await engine.start({});
  line = [...line, ...files.order.filter(n => !here.has(n) && !line.includes(n))]; tidy(); setTimeout(work, 500);
}
for (const k of ['pointerdown', 'touchend', 'click', 'keydown']) addEventListener(k, () => { const a = window.PHONE.audio; if (a && a.state !== 'running') a.resume().catch(note); }, { capture: true, passive: true });
if (location.hash.includes('test')) { window.PADTEST = pad; window.phone.gift = text => { give.push({ file: '', text, fresh: true }); return give.length; }; }
$('again').onclick = () => location.reload();
pad.bind($('stick'), $('ring'), $('knob'), document.querySelectorAll('[data-pad]'));
pad.tap = (x, y) => {                                       /* a short touch where the stick would come is a tap on the picture below it */
  const m = (type, on, buttons) => on.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y, button: 0, buttons, bubbles: true, cancelable: true }));
  m('mousemove', canvas, 0); m('mousedown', canvas, 1); setTimeout(() => m('mouseup', canvas, 0), 60); canvas.focus();
};
$('more').addEventListener('pointerdown', e => { $('rest').hidden = !$('rest').hidden; e.preventDefault(); });
if (matchMedia('(pointer: coarse)').matches) thumbs(true); else fit();
addEventListener('touchstart', () => { if (![...pad.real()].some(Boolean)) thumbs(true); }, { passive: true });
addEventListener('gamepadconnected', e => { if (e.gamepad !== pad.pad && !e.gamepad.page) thumbs(false); });
/* one tab plays: two would write over each other's farm. The lock goes with the tab. A page that is just being loaded again lets go a moment late. */
async function alone() {
  if (!navigator.locks) return true;
  for (let i = 0; i < 10; i++) {
    const mine = await new Promise(yes => { try { navigator.locks.request('shimmer-farm', { ifAvailable: true }, l => { yes(!!l); return l ? new Promise(() => {}) : undefined; }).catch(() => yes(true)); } catch (e) { yes(true); } });      /* not allowed here: play on as before */
    if (mine) return true; await new Promise(r => setTimeout(r, 400));
  }
  return false;
}
go(0.02, 400);
alone().then(ok => { if (ok) return load(); $('why').textContent = 'The game is open in another tab'; $('detail').textContent = 'Close that one, then start again here.'; $('broken').hidden = false; }).catch(fail);
})();
