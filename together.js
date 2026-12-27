/* Two people, one farm, two devices. One device (the host) runs the game's own two-player mode as on the couch. The friend's device runs no
   game: it shows the host's picture live, with sound, and sends its stick and buttons back. In the host's game they are the second controller,
   so nothing in the game has to know. PeerJS only introduces the two; after that picture and buttons go straight from one to the other.
   Needs a page of our own: inside claude.ai direct lines are not allowed, and then nothing of this shows. */
(() => {
const PRE = 'shimmer-farm-1-', ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ', FAST = 900, $ = id => document.getElementById(id);
const ICE = [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun.cloudflare.com:3478' }, { urls: ['turn:eu-0.turn.peerjs.com:3478', 'turn:us-0.turn.peerjs.com:3478'], username: 'peerjs', credential: 'peerjsp' }];      /* the last one is PeerJS's own free relay, open to everybody: better than nothing on mobile data */
const NAMES = ['a', 'b', 'x', 'y', 'lb', 'rb', 'lt', 'rt', 'back', 'start', 'ls', 'rs', 'up', 'down', 'left', 'right'];
const here = /github\.io$|^localhost$|^127\./.test(location.hostname), clean = s => String(s || '').replace(/^.*[?&]room=/i, '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 5);
const wanted = clean(new URLSearchParams(location.search).get('room')); const guest = window.SHIMMER_GUEST = here && wanted.length === 5;
const card = $('mate'), say = t => { $('matesay').textContent = t; };
const lib = () => window.Peer ? Promise.resolve() : new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'peerjs.min.js'; s.onload = ok; s.onerror = () => no(new Error('blocked')); document.head.append(s); });
const relay = location.hash.includes('relay') ? 'relay' : 'all', open = id => new window.Peer(id, { debug: 0, config: { iceServers: ICE, iceTransportPolicy: relay } });
const link = code => location.origin + location.pathname + '?room=' + code;
/* the quick way for buttons: a lost packet is forgotten, the next one says it all again */
const quick = (c, hear) => { const f = c.peerConnection.createDataChannel('fast', { negotiated: true, id: FAST, ordered: false, maxRetransmits: 0 }); f.onmessage = e => { try { hear(JSON.parse(e.data)); } catch (_) { /* nonsense is nothing */ } }; return f; };

/* ---------------------------------------------------------------- sound: whatever goes to the loudspeaker can go to the friend as well */
const loud = []; let ears = null;
if (window.AudioNode && !guest) {
  const plain = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function (to, ...more) {
    const out = plain.call(this, to, ...more);
    if (to && to === this.context.destination) { loud.push(this); if (ears && ears.context === this.context) plain.call(this, ears); }
    return out;
  };
  window.SHIMMER_EARS = () => {
    const n = loud[loud.length - 1]; if (!n) return null;
    if (!ears || ears.context !== n.context) { ears = n.context.createMediaStreamDestination(); for (const l of loud) if (l.context === ears.context) plain.call(l, ears); }
    return ears.stream.getAudioTracks()[0];
  };
}

/* ---------------------------------------------------------------- a screen that stays lit */
let lamp = null, burn = false;
async function lit(on) { burn = on; try { if (on && !document.hidden && navigator.wakeLock) { const l = await navigator.wakeLock.request('screen'); if (burn) lamp = l; else l.release(); } else if (!on && lamp) { lamp.release(); lamp = null; } } catch (_) { /* the screen may go dark */ } }
document.addEventListener('visibilitychange', () => { if (burn) lit(true); });

/* ---------------------------------------------------------------- the host */
let code = '', peer = null, mate = null, film = null, last = 0, seq = -1, told = '', beat = 0;
const pads = () => window.SHIMMER && window.SHIMMER.pad;
function state(m) {                                        /* [number, stick x, stick y, right x, right y, buttons as bits] */
  if (!Array.isArray(m) || m.length < 6 || !m.every(Number.isFinite) || !pads()) return;
  if (m[0] <= seq && seq - m[0] < 100000) return;
  seq = m[0]; last = performance.now(); const f = pads().friend; if (!f) return;
  for (let i = 0; i < 4; i++) f.axes[i] = Math.max(-1, Math.min(1, m[i + 1]));
  for (let i = 0; i < 16; i++) { const on = m[5] >> i & 1, b = f.buttons[i]; b.pressed = b.touched = !!on; b.value = on; }
  f.timestamp = last;
}
const still = () => { const f = pads() && pads().friend; if (f) { f.axes.fill(0); for (const b of f.buttons) { b.pressed = b.touched = false; b.value = 0; } f.timestamp = performance.now(); } };
function gone(quiet) {
  if (!mate) return; const c = mate; mate = null; still(); pads().away = true;
  if (film) { for (const t of film.localStream ? film.localStream.getVideoTracks() : []) t.stop(); film.close(); } film = null;      /* not the sound: that track is used again */
  setTimeout(() => { try { c.close(); } catch (_) { /* gone */ } }, 150);                                    /* else their page never learns that nobody is listening */
  say('Your friend has left. The room is still open.'); paint(); if (quiet) return;
  const h = $('hintjoin'); h.textContent = 'Your friend is gone. The room is still open.'; h.hidden = false; setTimeout(() => { h.hidden = true; }, 7000);
}
function welcome(c) {
  if (mate && mate !== c && mate.open && performance.now() - last < 4000) { c.on('open', () => { c.send(JSON.stringify({ full: 1 })); setTimeout(() => c.close(), 500); }); return; }      /* two only */
  const ready = () => {
    const canvas = $('canvas'); let stream = null; try { stream = canvas.captureStream(60); } catch (_) { /* no such thing here, or not allowed */ }
    if (!stream || !stream.getVideoTracks().length) {        /* no picture, no friend: both are told, and one's own game goes on */
      const h = $('hintjoin'); say(h.textContent = 'This browser cannot send the picture to your friend. Let your friend make the room, or try another browser.'); h.hidden = false; setTimeout(() => { h.hidden = true; }, 12000);
      c.send(JSON.stringify({ blind: 1 })); setTimeout(() => c.close(), 500); return;
    }
    if (mate && mate !== c) gone(true); mate = c; seq = -1; last = performance.now(); quick(c, m => { if (mate === c) state(m); }); pads().pair(navigator, window); pads().away = false; $('hintjoin').hidden = true;
    const voice = window.SHIMMER_EARS && window.SHIMMER_EARS(); if (voice) stream.addTrack(voice);
    const v = stream.getVideoTracks()[0]; if (v) v.contentHint = 'motion';
    film = peer.call(c.peer, stream, { sdpTransform: s => s.replace(/useinbandfec=1/g, 'useinbandfec=1;stereo=1;maxaveragebitrate=96000') });
    setTimeout(() => { for (const s of film && film.peerConnection ? film.peerConnection.getSenders() : []) if (s.track && s.track.kind === 'video') { const p = s.getParameters(); p.degradationPreference = 'maintain-framerate'; for (const e of p.encodings || []) { e.maxBitrate = 6e6; e.maxFramerate = 60; e.networkPriority = e.priority = 'high'; } s.setParameters(p).catch(() => {}); } }, 1500);
    told = ''; say('Your friend is here.'); paint(); setTimeout(() => { if (!card.hidden) { card.hidden = true; $('canvas').focus(); } }, 1200);
  };
  c.on('open', ready); if (c.open) ready();
  c.on('data', d => { try { if (JSON.parse(d).bye && mate === c) gone(); } catch (_) { /* nothing */ } });
  c.on('close', () => mate === c && gone()); c.on('error', () => mate === c && gone());
}
async function host() {
  say('Opening a room…');
  try {
    await lib(); code = Array.from(crypto.getRandomValues(new Uint32Array(5)), v => ABC[v % ABC.length]).join('');
    peer = open(PRE + code); peer.on('connection', welcome);
    let up = false; peer.on('open', () => { up = true; lit(true); say('Send your friend the link. Keep this screen on and in front: the game runs here.'); paint(); });
    peer.on('error', e => { if (e.type !== 'peer-unavailable' && !mate) { say(up ? 'The line to the service is bad. Trying again…' : 'Could not reach the service that brings the two together. Try again.'); if (!up && peer && !peer.open) { peer.destroy(); peer = null; code = ''; paint(); } } });
    peer.on('disconnected', () => setTimeout(() => { if (peer && !peer.destroyed) try { peer.reconnect(); } catch (_) { /* again later */ } }, 1500));
  } catch (_) { say('Could not open a room here.'); }
}
function close() { if (mate) try { mate.send(JSON.stringify({ bye: 1 })); } catch (_) { /* gone */ } gone(true); const p = peer; peer = null; code = ''; lit(false); setTimeout(() => p && p.destroy(), 200); card.hidden = true; $('canvas').focus(); paint(); }
function paint() {
  $('matecode').textContent = code ? code.split('').join(' ') : ''; $('matemake').hidden = !!code; $('matecopy').hidden = $('mateleave').hidden = !code; $('matejoin').hidden = !!code;
  $('friend').classList.toggle('on', !!mate); $('friend').textContent = mate ? '2 players' : code ? 'Room ' + code : 'Play with a friend';
}
setInterval(() => {                                         /* the friend's buttons go up when their line is silent; their page learns what is going on, for its own buttons */
  if (!mate) return;
  if (performance.now() - last > 700) still(); if (performance.now() - last > 15000) { gone(); return; }
  const c = $('canvas'), m = JSON.stringify({ mode: document.body.dataset.friend || document.body.dataset.mode || '', w: c.width, h: c.height });
  if (m !== told && mate.open) { told = m; try { mate.send(m); } catch (_) { told = ''; } }
  if (performance.now() - beat > 1000 && mate.open) { beat = performance.now(); try { mate.send('{"beat":1}'); } catch (_) { /* gone */ } }      /* a sign of life: a line can die without a word (seen in a real browser) */
}, 200);

/* ---------------------------------------------------------------- the friend */
async function join() {
  document.body.classList.add('guest'); $('knockback').onclick = () => { location.href = location.pathname; }; $('start').hidden = true; $('friend').hidden = true;
  const v = $('film'), pad = new ShimmerPad(), keys = {}; let c = null, f = null, n = 0, was = '', at = 0, ok = false, tries = 0, shut = false, full = false, word = 0, off = false;      /* word: when the host's page was last heard */
  const box = $('knock'), tell = t => { $('knocksay').textContent = t; }; box.hidden = false; tell(`Looking for room ${wanted}…`);
  const coarse = matchMedia('(pointer: coarse)').matches; document.body.classList.toggle('thumbs', coarse); document.body.dataset.mode = 'play';
  pad.bind($('stick'), $('ring'), $('knob'), document.querySelectorAll('[data-pad]'));
  $('more').addEventListener('pointerdown', e => { $('rest').hidden = !$('rest').hidden; e.preventDefault(); });
  addEventListener('touchstart', () => document.body.classList.add('thumbs'), { passive: true });
  /* a laptop: the keys of the game's first player */
  const KEY = { KeyE: 'a', Enter: 'a', Space: 'a', KeyF: 'x', KeyQ: 'b', Escape: 'b', KeyC: 'y', Digit1: 'lb', Digit2: 'rb', KeyT: 'rt', Tab: 'start' }, WAY = { KeyW: [0, -1], ArrowUp: [0, -1], KeyS: [0, 1], ArrowDown: [0, 1], KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0] };
  const steer = () => { let x = 0, y = 0; for (const k in keys) if (keys[k] && WAY[k]) { x += WAY[k][0]; y += WAY[k][1]; } const l = Math.hypot(x, y) || 1; pad.pad.axes[0] = x / l; pad.pad.axes[1] = y / l; };
  addEventListener('keydown', e => { if (e.repeat) { if (KEY[e.code] || WAY[e.code]) e.preventDefault(); return; } if (WAY[e.code]) { keys[e.code] = 1; steer(); } else if (KEY[e.code]) pad.set(KEY[e.code], true); else return; e.preventDefault(); });
  addEventListener('keyup', e => { if (WAY[e.code]) { keys[e.code] = 0; steer(); } else if (KEY[e.code]) pad.set(KEY[e.code], false); });
  addEventListener('blur', () => { for (const k in keys) keys[k] = 0; pad.free(); });
  function send() {                                         /* at every change, and again and again: a lost packet costs a moment, never a stuck button */
    requestAnimationFrame(send); if (!f || f.readyState !== 'open') return;
    const real = [...(navigator.getGamepads ? navigator.getGamepads() : [])].find(Boolean), p = pad.pad; let bits = 0; const ax = [0, 1, 2, 3].map(i => p.axes[i] || (real && Math.abs(real.axes[i] || 0) > 0.12 ? real.axes[i] : 0));
    for (let i = 0; i < 16; i++) if (p.buttons[i].pressed || real && real.buttons[i] && real.buttons[i].pressed) bits |= 1 << i;
    const m = ax.map(a => Math.round(a * 100) / 100), now = performance.now(), s = m.join() + bits;
    if (s === was && now - at < 40) return; was = s; at = now; if (f.bufferedAmount < 3000) f.send(JSON.stringify([++n, ...m, bits]));
  }
  const fit = () => { const w = v.videoWidth || 1280, h = v.videoHeight || 896, tall = innerHeight > innerWidth * 1.05, k = tall ? innerWidth / w : Math.min(innerWidth / w, innerHeight / h); Object.assign(v.style, { width: w * k + 'px', height: h * k + 'px', left: (innerWidth - w * k) / 2 + 'px', top: (tall ? 0 : (innerHeight - h * k) / 2) + 'px' }); document.body.classList.toggle('tall', tall); document.body.style.setProperty('--under', h * k + 'px'); };
  addEventListener('resize', fit); v.addEventListener('resize', fit); v.addEventListener('loadedmetadata', fit);
  const awake = () => { if (ok) { v.muted = false; v.play().catch(() => {}); } }; for (const k of ['pointerup', 'touchend', 'keydown', 'click']) addEventListener(k, awake, { capture: true, passive: true });      /* browsers let a page make sound only after a touch */
  const lost = t => { if (!ok && tries > 5) { tell(t); return; } ok = false; f = null; box.hidden = false; tell(t); };
  function call() {
    tries++; full = false; const p = peer = open(undefined);
    setTimeout(() => { if (peer === p && !ok && !shut) { tell('No answer yet. Is the game open and in front on your friend\'s device? Trying again…'); again(p); } }, 20000);
    p.on('open', () => {
      c = p.connect(PRE + wanted, { reliable: true, serialization: 'raw' });
      c.on('open', () => { f = quick(c, () => {}); tell('Found it. The picture is on its way…'); });
      c.on('data', d => { let m; try { m = JSON.parse(d); } catch (_) { return; } if (peer === p && m.beat) word = performance.now(); if (m.away !== undefined) off = !!m.away; if (m.full) { full = true; tell('Two are already playing in that room.'); } if (m.blind) { shut = true; lost('Your friend\'s browser cannot send the picture. Try it the other way round: you make the room.'); } if (m.bye) { shut = true; lost('The room is closed.'); } if (m.away !== undefined && ok) { box.hidden = !m.away; tell('Your friend is looking at something else. The game goes on when they are back.'); } if (m.mode !== undefined) document.body.dataset.mode = /^(title|talk|menu)$/.test(m.mode) ? 'play' : m.mode; });
      c.on('close', () => { if (peer === p && !shut) { if (!full) lost('The line broke. Trying again…'); again(p); } });
    });
    p.on('call', k => {
      k.on('close', () => { if (peer === p && !shut) { lost('The line broke. Trying again…'); again(p); } });
      k.answer(undefined, { sdpTransform: s => s.replace(/useinbandfec=1/g, 'useinbandfec=1;stereo=1') });
      k.on('stream', s => {
        for (const r of k.peerConnection.getReceivers()) { try { r.jitterBufferTarget = 0; } catch (_) { /* older browser */ } try { r.playoutDelayHint = 0; } catch (_) { /* older browser */ } }
        if (v.srcObject !== s) v.srcObject = s; v.muted = true; v.play().then(() => { ok = true; box.hidden = true; $('hintjoin').hidden = false; setTimeout(() => { $('hintjoin').hidden = true; }, 9000); fit(); }).catch(() => { ok = true; tell('Tap to begin.'); box.onclick = () => { if (!ok) return; v.play().catch(() => {}); box.hidden = true; fit(); }; });
      });
    });
    p.on('error', e => { if (e.type === 'peer-unavailable') { tell(`Room ${wanted} is not open. Ask your friend for a new link.`); again(p); } else if (!ok) { tell('Could not reach your friend. Trying again…'); again(p); } });
  }
  document.addEventListener('visibilitychange', () => { if (word) word = performance.now(); });
  setInterval(() => { if (!ok || !word || shut || document.hidden || !peer || performance.now() - word < (off ? 45000 : 8000)) return; lost('The line broke. Trying again…'); again(peer); }, 1000);
  const again = p => { if (peer !== p) return; peer = null; word = 0; off = false; setTimeout(function go() { if (document.hidden) { setTimeout(go, 1000); return; } try { p.destroy(); } catch (_) { /* gone */ } call(); }, tries < 40 ? 3000 : 12000); };      /* a page nobody looks at sends no buttons: it waits */
  addEventListener('pagehide', () => { try { c && c.send(JSON.stringify({ bye: 1 })); } catch (_) { /* gone */ } });
  if (location.hash.includes('test')) window.MATETEST = { pad, v, get f() { return f; }, get pc() { return peer && Object.values(peer.connections).flat().map(x => x.peerConnection); } };
  fit(); send(); try { await lib(); call(); } catch (_) { tell('Could not load what brings the two together.'); }
  lit(true);
}

if (guest) join();
else if (here) {
  $('friend').hidden = false; paint();
  $('friend').onclick = () => { card.hidden = false; if (!code) say('Two devices, one farm. The game runs on yours; your friend sees it live and plays Player 2.'); };
  $('mateclose').onclick = () => { card.hidden = true; $('canvas').focus(); }; $('matemake').onclick = host; $('mateleave').onclick = close;
  $('matecopy').onclick = async e => { const b = e.target; try { if (navigator.share && matchMedia('(pointer: coarse)').matches) await navigator.share({ title: 'Shimmer Fields', text: 'Come and help on my farm. Room ' + code, url: link(code) }); else { await navigator.clipboard.writeText(link(code)); b.textContent = 'Copied'; setTimeout(() => { b.textContent = 'Send the link'; }, 1600); } } catch (x) { if (!x || x.name !== 'AbortError') prompt('Your link', link(code)); } };
  $('matego').onclick = () => { const k = clean($('matetype').value); if (k.length === 5) { if (!(window.phone && window.phone.playing) || confirm('Your own farm closes now. What you did since your last save is lost. Join?')) location.href = link(k); } else say('A code has five letters.'); };
  $('matetype').oninput = e => { e.target.value = clean(e.target.value); }; for (const k of ['keydown', 'keyup']) $('matetype').addEventListener(k, e => { e.stopPropagation(); if (k === 'keydown' && e.key === 'Enter') $('matego').click(); });
  addEventListener('pagehide', () => { try { mate && mate.send(JSON.stringify({ bye: 1 })); } catch (_) { /* gone */ } });
  document.addEventListener('visibilitychange', () => { try { mate && mate.send(JSON.stringify({ away: document.hidden ? 1 : 0 })); } catch (_) { /* gone */ } });
  window.MATE = { host, close, state, get code() { return code; }, get mate() { return !!mate; } };
}
})();
