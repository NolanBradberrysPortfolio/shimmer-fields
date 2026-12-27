/* Thumbs instead of a controller. The page shows a stick and buttons beside the picture and tells the browser's gamepad list that a standard
   controller is there. Godot asks that list, so the game sees a real one and nothing in it has to know about phones. Touching the picture itself
   is a tap on the game (menus, talks, walking there). A real controller takes over by itself. */
(root => {
  const NAMES = { a: 0, b: 1, x: 2, y: 3, lb: 4, rb: 5, lt: 6, rt: 7, back: 8, start: 9, ls: 10, rs: 11, up: 12, down: 13, left: 14, right: 15 };
  const button = () => ({ pressed: false, touched: false, value: 0 });
  class Pad {
    constructor(now = () => performance.now()) {
      this.pad = { id: 'Shimmer Fields touch (STANDARD GAMEPAD)', index: 0, connected: true, mapping: 'standard', timestamp: 0, axes: [0, 0, 0, 0], buttons: Array.from({ length: 16 }, button) };
      this.now = now; this.on = false; this.least = 70; this.down = {}; this.real = () => [];
    }
    list() {
      const real = [...this.real()].filter(Boolean), mine = real.length || !this.on ? real : [this.pad];
      return this.friend ? [mine[0] || this.idle, this.away && mine[1] || this.friend] : mine;                       /* a friend on another device is always the SECOND controller, also when the first player has only a keyboard */
    }
    pair(nav, win) {
      const twin = (i, id) => ({ id, index: i, page: true, connected: true, mapping: 'standard', timestamp: this.now(), axes: [0, 0, 0, 0], buttons: Array.from({ length: 16 }, button) });
      const was = !!this.friend; this.idle ??= twin(0, 'Shimmer Fields first player (STANDARD GAMEPAD)'); this.friend ??= twin(1, 'Shimmer Fields friend (STANDARD GAMEPAD)');
      this.over(nav); if (was) return;
      for (const p of this.list()) { const e = new win.Event('gamepadconnected'); Object.defineProperty(e, 'gamepad', { value: p }); win.dispatchEvent(e); }
    }
    set(name, on) {                                        /* a very quick tap still lasts long enough for a slow frame to see it */
      const i = NAMES[name], t = this.now(); if (i === undefined) return;
      if (on) { this.down[name] = t; this.put(i, 1); return; }
      const mine = this.down[name], left = this.least - (t - (mine ?? -1e9));
      if (left > 0) setTimeout(() => { if (this.down[name] === mine) this.put(i, 0); }, left); else this.put(i, 0);
    }
    put(i, v) { const b = this.pad.buttons[i]; b.pressed = b.touched = !!v; b.value = v; this.pad.timestamp = this.now(); }
    /* the stick: dx, dy from where the thumb came down, r = its ring. Small wobbles are nothing, the ring is everything. */
    stick(dx, dy, r) {
      const l = Math.hypot(dx, dy) / r, much = l < 0.18 ? 0 : Math.min(1, (l - 0.18) / 0.72), k = l ? much / l : 0;
      this.pad.axes[0] = dx / r * k; this.pad.axes[1] = dy / r * k; this.pad.timestamp = this.now();
    }
    free() { this.pad.axes.fill(0); for (const n in NAMES) this.put(NAMES[n], 0); }
    install(nav, win) {
      this.on = true; this.over(nav);
      const e = new win.Event('gamepadconnected'); Object.defineProperty(e, 'gamepad', { value: this.pad }); win.dispatchEvent(e);
    }
    over(nav) {
      if (this.in) return;
      this.in = true; const old = nav.getGamepads ? nav.getGamepads.bind(nav) : () => [];
      this.real = () => { try { return old() || []; } catch (e) { return []; } };
      Object.defineProperty(nav, 'getGamepads', { configurable: true, value: () => this.list() });
    }
    /* the elements of the page. Every finger is followed by itself. */
    bind(area, ring, knob, buttons) {
      const R = 52; let who = null, x0 = 0, y0 = 0, far = 0, since = 0;
      area.addEventListener('pointerdown', e => {
        if (who !== null) return;
        who = e.pointerId; const b = area.getBoundingClientRect(); x0 = e.clientX; y0 = e.clientY; far = 0; since = this.now();
        try { area.setPointerCapture(who); } catch (_) { /* gone already */ }
        ring.style.left = x0 - b.left + 'px'; ring.style.top = y0 - b.top + 'px'; knob.style.transform = ''; e.preventDefault();      /* it shows once the thumb moves: a tap leaves no ring behind */
      });
      area.addEventListener('pointermove', e => {
        if (e.pointerId !== who) return;
        const dx = e.clientX - x0, dy = e.clientY - y0, l = Math.hypot(dx, dy), k = l > R ? R / l : 1;
        far = Math.max(far, l); if (far > 8) ring.hidden = false;
        this.stick(dx, dy, R); knob.style.transform = `translate(${dx * k}px,${dy * k}px)`; e.preventDefault();
      });
      const up = e => { if (e.pointerId !== who) return; who = null; this.stick(0, 0, R); ring.hidden = true; if (e.type === 'pointerup' && far <= 8 && this.now() - since < 350 && this.tap) this.tap(x0, y0); };
      for (const k of ['pointerup', 'pointercancel', 'lostpointercapture']) area.addEventListener(k, up);
      for (const el of buttons) {
        const name = el.dataset.pad; let mine = null;
        el.addEventListener('pointerdown', e => { mine = e.pointerId; try { el.setPointerCapture(mine); } catch (_) { /* gone already */ } el.classList.add('on'); this.set(name, true); e.preventDefault(); });
        const off = e => { if (e.pointerId !== mine) return; mine = null; el.classList.remove('on'); this.set(name, false); };
        for (const k of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(k, off);
      }
      document.addEventListener('visibilitychange', () => { if (document.hidden) this.free(); });
    }
  }
  root.ShimmerPad = Pad;
})(typeof window === 'undefined' ? globalThis : window);
