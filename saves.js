/* The farms. Every save goes to the phone at once and online by itself as soon as it can. Online nothing is ever written over: each save is a new
   document "<farm>~<number>~<check>", read back and checked before an older one may go. A farm is known by its own id (inside the save), never by its
   file, so a new farm in an old place cannot touch another farm's copies. Kept online for each farm: the last 3, the last one of each of the 7 last
   days played, and the newest of each phone. When two phones have both played on, both saves are kept (the later one to arrive as a `side` copy) and the player is asked. */
(root => {
  const LIMIT = 240000, KEEP = 3, DAYS = 7;                /* one document may hold 256 KB; a big farm squeezed is far below */
  const b64 = u => { let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); };
  const raw = t => Uint8Array.from(atob(t), c => c.charCodeAt(0));
  const run = async (u, stream) => new Uint8Array(await new Response(new Blob([u]).stream().pipeThrough(stream)).arrayBuffer());
  const squeeze = async t => b64(await run(new TextEncoder().encode(t), new CompressionStream('gzip')));
  const open = async t => new TextDecoder().decode(await run(raw(t), new DecompressionStream('gzip')));
  const sum = t => { let a = 0xdeadbeef, b = 0x41c6ce57; for (let i = 0; i < t.length; i++) { const c = t.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
    a = Math.imul(a ^ a >>> 16, 2246822507) ^ Math.imul(b ^ b >>> 13, 3266489909); b = Math.imul(b ^ b >>> 16, 2246822507) ^ Math.imul(a ^ a >>> 13, 3266489909); return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36) + '.' + t.length; };
  const wait = ms => new Promise(r => setTimeout(r, ms)), err = (code, message) => Object.assign(new Error(message || code), { code });
  const parse = t => { try { const j = JSON.parse(t); return j && typeof j === 'object' ? j : {}; } catch (e) { return {}; } };
  const day = t => { const d = new Date(t); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const newest = (a, b) => b.at - a.at || b.n - a.n, best = l => l.reduce((a, v) => !a || v.n > a.n || v.n === a.n && v.at > a.at ? v : a, null), head = l => best(l.filter(v => !v.side)) || best(l);
  /* online copies of the first test page (Dec 24): one document a farm, named after its file, without a farm id */
  const norm = (id, d) => d.fid || !d.gz || id.startsWith('spare~') ? { id, ...d } : { id, fid: 'first~' + id, n: d.n, at: d.at, day: day(d.at), label: d.label, dev: 'first', sum: d.sum, size: d.gz.length, gz: d.gz, old: true };
  const good = async c => { try { return !!c && c.gz.length === c.size && (c.old ? !!parse(await open(c.gz)).coins || parse(await open(c.gz)).day > 0 : sum(await open(c.gz)) === c.sum); } catch (e) { return false; } };
  function keepers(list) {                                 /* which copies of one farm stay */
    const l = [...list].sort(newest), k = new Set(l.slice(0, KEEP)), days = new Set(), phones = new Set(); if (l.length) k.add(head(l));
    for (const v of l) { if (!days.has(v.day) && days.size < DAYS) { days.add(v.day); k.add(v); } if (!phones.has(v.dev) && phones.size < 4) { phones.add(v.dev); k.add(v); } }
    return k;
  }
  class Saves {
    /* store: {get(file), put(rec) -> true when it really lies on the phone, all()}. dev: this phone's own mark. changed(): something to show has changed. */
    constructor(store, dev, changed = () => {}, now = () => Date.now()) {
      Object.assign(this, { store, dev, changed, now, place: null, link: 'asking', offers: {}, state: {}, base: {}, news: [], homeless: [], line: Promise.resolve(), timers: {}, tries: {}, pause: 300, patience: 400, limit: 15000, again: [15000, 60000, 300000] });
    }
    queue(f) { const p = this.line.then(f, f); this.line = p.catch(() => {}); return p; }         /* one thing after the other */
    tell(t) { if (this.news[this.news.length - 1] !== t) this.news.push(t); }

    /* ---- from the game */
    saved(file, text, label) { return this.queue(async () => {
      let was = await this.store.get(file); if (was && !was.fid) was = null;      /* a record of the first test page, before farms had ids: the game's own folder has the farm */
      const mark = sum(text), j = parse(text), fid = String(j.phone_farm || (was && !parse(await open(was.gz)).phone_farm ? was.fid : '') || 'f' + sum(this.dev + this.now() + Math.random()).split('.')[0]).replace(/[^\w-]/g, '');
      const same = was && was.fid === fid;
      if (same && was.sum === mark) { if (was.up !== mark) this.later(file); return was; }
      if (was && !same && was.up !== was.sum) this.homeless.push({ file: '', text: await open(was.gz), fresh: false });      /* another farm lay here and is not online: it gets a place of its own */
      const rec = { name: file, fid, at: this.now(), label, sum: mark, gz: await squeeze(text), base: same ? was.base : this.base[fid] || 0, up: null };
      if (was) await this.store.put({ ...was, name: 'spare~' + file });
      rec.kept = await this.store.put(rec);
      this.state[file] = 'waiting'; this.later(file); this.changed(); if (this.link === 'none') this.say(file, rec);
      else setTimeout(() => { if (this.state[file] === 'waiting') this.say(file, rec); }, this.pause + 5000);
      return rec;
    }); }
    say(file, rec) {                                        /* only what is true at this moment */
      const s = this.state[file]; if (rec.told === s) return; rec.told = s;
      this.tell(s === 'online' ? 'Saved online' : !rec.kept ? 'This browser keeps nothing: copy your save' : s === 'full' ? 'Saved on this phone. The online place is full' : this.link === 'none' ? 'Saved on this phone' : 'Saved on this phone, will go online later');
    }
    later(file, ms = this.pause) { clearTimeout(this.timers[file]); if (!this.place) return; const t = this.timers[file] = setTimeout(() => this.queue(() => this.sync(file)), ms); if (ms > 1000 && t.unref) t.unref(); }
    /* at the start the game tells which farms its own folder holds; back come those only this copy still has */
    async missing(files) {
      const out = [];
      for (const f in files) {                              /* the page was closed before its folder was written: the folder has exactly the save before this copy's. This copy is the farm. */
        const r = await this.store.get(f), s = await this.store.get('spare~' + f), mark = sum(files[f].text);
        if (r && s && r.fid && r.fid === s.fid && r.sum !== mark && s.sum === mark) out.push({ file: f, text: await open(r.gz), fresh: false });
        else await this.saved(f, files[f].text, files[f].label);
      }
      for (const r of await this.store.all()) if (!files[r.name] && !r.name.startsWith('spare~')) out.push({ file: r.name, text: await open(r.gz), fresh: false });
      return out;
    }
    async mine() { return (await this.store.all()).filter(r => r.fid && !r.name.startsWith('spare~')).sort((a, b) => b.at - a.at); }

    /* ---- online: place = a collection only this person can read */
    async join(place) { this.place = place; this.link = place ? 'on' : 'none'; if (place) await this.wake(); else for (const r of await this.mine()) if (this.state[r.name] === 'waiting') this.say(r.name, r); this.changed(); }
    async wake() { if (this.place) for (const r of await this.mine()) await this.queue(() => this.sync(r.name)); }      /* the line is back, or the page was opened */
    call(p) { let t; return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(err('offline')), this.limit); })]).finally(() => clearTimeout(t)); }
    async fresh(ask) {                                      /* what really lies there, not an old copy of it */
      for (let i = 0; i < 4; i++) { const s = await this.call(ask()); if (!(s.metadata && s.metadata.fromCache)) return s; await wait(this.patience * (i + 1)); }
      throw err('offline');
    }
    async list(fid) { const q = await this.fresh(() => (fid ? this.place.where('fid', '==', fid) : this.place).get()); return q.docs.map(d => norm(d.id, d.data())).filter(v => v.fid && v.gz && (!fid || v.fid === fid)); }
    async sync(file) {
      const r = await this.store.get(file); if (!this.place || !r) return;
      try {
        const l = await this.list(r.fid), h = head(l);
        if (h && h.sum === r.sum && await good(h)) { delete this.offers[r.fid]; await this.done(file, r, h.n); return; }
        const others = l.filter(v => !v.side && v.n > r.base && v.dev !== this.dev && v.sum !== r.sum), top = head(others);
        if (r.up !== r.sum) {
          if (r.gz.length > LIMIT) throw err('full', 'too big');
          const n = others.length ? r.base + 1 : Math.max(h ? h.n : 0, r.base) + 1, c = { fid: r.fid, n, at: r.at, day: day(r.at), label: r.label, dev: this.dev, side: others.length > 0, sum: r.sum, size: r.gz.length, gz: r.gz }, id = `${r.fid}~${n}~${r.sum}${others.length ? '~side' : ''}`;
          await this.write(id, c);
          await this.done(file, r, others.length ? r.base : n);
          await this.prune(r.fid);
        }
        if (top) { this.offers[r.fid] = { fid: r.fid, file, online: top, mine: { label: r.label, at: r.at }, played: r.at > 0 && l.some(v => v.dev === this.dev && v.n > r.base) || r.up !== r.sum }; this.changed(); }
      } catch (e) { this.trouble(file, r, e); }
    }
    async write(id, c) {                                    /* written, read back, unsqueezed, compared. Three tries. */
      for (let i = 0; i < 3; i++) {
        await this.call(this.place.doc(id).set(c)); const s = await this.fresh(() => this.place.doc(id).get());
        if (s.exists && s.data().sum === c.sum && s.data().size === c.size && await good(s.data())) return;
        await this.call(this.place.doc(id).delete());
      }
      throw err('broken');
    }
    async done(file, r, base) {
      const rec = { ...r, base, up: r.sum }; await this.store.put(rec); this.base[r.fid] = base; const was = this.state[file];
      this.state[file] = 'online'; this.tries[file] = 0; this.link = 'on'; if (was && was !== 'online') this.say(file, rec); this.changed();
    }
    trouble(file, r, e) {
      const code = String(e && e.code || e); this.why = code + ' ' + (e && e.message || ''); const full = /quota|full/.test(code);
      if (r.up !== r.sum) { this.state[file] = full ? 'full' : 'later'; this.say(file, r); }
      const k = this.tries[file] = (this.tries[file] || 0) + 1; this.later(file, this.again[Math.min(k, this.again.length) - 1]); this.changed();
    }
    async prune(fid) {                                      /* only after the new copy was checked; a copy that cannot go now goes next time */
      try { const l = await this.list(fid), k = keepers(l); for (const v of l) if (!k.has(v)) await this.call(this.place.doc(v.id).delete()); } catch (e) { this.why = 'prune ' + (e.code || e); }
    }

    /* ---- the title: all farms online with their copies, newest first */
    async online() {
      if (!this.place) return { state: this.link, farms: [] };
      const by = {}, mine = await this.mine(); for (const v of await this.list()) (by[v.fid] ??= []).push(v);
      const farms = Object.values(by).map(l => { l.sort(newest); const r = mine.find(m => m.fid === l[0].fid);
        return { fid: l[0].fid, label: head(l).label, at: head(l).at, here: !!r, copies: l.map(v => ({ id: v.id, label: v.label, at: v.at, now: !!r && r.sum === v.sum })) }; });
      return { state: 'on', farms: farms.sort((a, b) => b.at - a.at) };
    }
    /* one copy comes to the phone. The farm that lies there goes online first if it can; the game keeps it beside the new one anyway. */
    bring(id) { return this.queue(async () => {
      const s = await this.fresh(() => this.place.doc(id).get()), c = s.exists ? norm(id, s.data()) : null; if (!await good(c)) throw err('broken'); if (c.old) return { file: '', text: await open(c.gz), fresh: false };
      const r = (await this.mine()).find(m => m.fid === c.fid); if (r && r.up !== r.sum) await this.sync(r.name);
      const n = head(await this.list(c.fid)).n; this.base[c.fid] = n; delete this.offers[c.fid]; const text = await open(c.gz);
      if (!r) return { file: '', text, fresh: false };
      await this.store.put({ ...r, name: 'spare~' + r.name }); await this.store.put({ name: r.name, fid: c.fid, at: this.now(), label: c.label, sum: c.sum, gz: c.gz, base: n, up: null }); this.state[r.name] = 'waiting'; this.later(r.name); this.changed();
      return { file: r.name, text, fresh: false };
    }); }
    /* the player goes on with this phone's farm: it becomes the newest one online; the other stays among the copies */
    keep(fid) { return this.queue(async () => {
      const o = this.offers[fid]; if (!o) return; const r = await this.store.get(o.file), n = head(await this.list(fid)).n;
      delete this.offers[fid]; await this.store.put({ ...r, base: n, up: null }); await this.sync(o.file); this.changed();
    }); }

    /* ---- as a text */
    async copy(file) { const r = await this.store.get(file), text = await open(r.gz); return 'SHIMMER1:' + r.sum + ':' + await squeeze(JSON.stringify({ label: r.label, at: r.at, text })) + ':'; }
    static async paste(t) {
      const m = String(t).replace(/\s+/g, '').match(/SHIMMER1:([\w.]+):([A-Za-z0-9+/=]+):/);
      if (!m) throw new Error('This is not a whole save. Copy all of it, from SHIMMER1 to the last colon.');
      let j; try { j = JSON.parse(await open(m[2])); } catch (e) { throw new Error('The save is damaged. Copy it once more.'); }
      if (sum(j.text) !== m[1]) throw new Error('The save is damaged. Copy it once more.');
      return j;
    }
  }
  Object.assign(Saves, { keepers }); root.ShimmerSaves = Saves;
})(typeof window === 'undefined' ? globalThis : window);
