// The camera. It always hangs off a point on the ground: where you're
// looking (lat, lon), how far back (range), how tilted toward the horizon,
// and which way is up (heading). Your hands move those; so does the tour.
import * as THREE from 'three';
import { RAD, dir, latLon, clamp, mix, smooth, ease } from './geo.js';

const UP = new THREE.Vector3(0, 1, 0);

export class Rig {
  constructor(el) {
    this.cam = new THREE.PerspectiveCamera(34, 1, 0.01, 200);
    this.now = { lat: 14, lon: -60, range: 4.2, tilt: 0, heading: 0 };
    this.want = { ...this.now };
    this.vel = { lon: 0, lat: 0 };
    this.lift = 0;                // moves the picture up to clear the controls
    this.drift = 1;               // idle turning, in degrees of longitude per second
    this.held = false; this.rest = 0;
    this.lastTouch = -1e9;
    this.fly = null;              // a move in progress
    this.ride = null;             // following one request
    this.flat = null;             // the flat map, when that's what your hands move
    this.blend = 0;
    this.onTap = null; this.onGrab = null;
    this.pos = new THREE.Vector3(); this.quat = new THREE.Quaternion();
    if (el) this.listen(el);
  }

  listen(el) {
    const pts = new Map();
    let moved = 0, pinch = 0, downAt = 0, twist = 0, midX = 0, midY = 0;
    const two = () => { const [a, b] = [...pts.values()]; return { d: Math.hypot(a.x - b.x, a.y - b.y), a: Math.atan2(b.y - a.y, b.x - a.x), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; };
    const hold = (on) => { this.held = on; if (this.flat) this.flat.held = on; };
    el.addEventListener('pointerdown', (e) => {
      el.setPointerCapture(e.pointerId);
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 1) { moved = 0; downAt = performance.now(); }
      if (pts.size === 2) { const t = two(); pinch = t.d; twist = t.a; midX = t.x; midY = t.y; moved = 99; }
      this.grab();
      hold(true); this.vel.lon = this.vel.lat = 0; if (this.flat) this.flat.vel.x = this.flat.vel.y = 0;
    });
    el.addEventListener('pointermove', (e) => {
      const p = pts.get(e.pointerId); if (!p) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX; p.y = e.clientY;
      if (pts.size === 1) {
        moved += Math.abs(dx) + Math.abs(dy);
        if (moved < 5) return;
        if (this.flat) this.flat.drag(dx, dy);
        else if (e.buttons & 2 || e.shiftKey) { this.want.tilt = clamp(this.want.tilt - dy * 0.25, 0, 82); this.want.heading += dx * 0.3; this.userTilt = true; }
        else this.drag(dx, dy);
      } else if (pts.size === 2) {
        const t = two();
        if (this.flat) { this.flat.drag(t.x - midX, t.y - midY); this.flat.zoom(pinch / Math.max(20, t.d), t.x, t.y); pinch = t.d; midX = t.x; midY = t.y; return; }
        this.zoom(pinch / Math.max(20, t.d)); pinch = t.d;
        let da = t.a - twist; if (da > Math.PI) da -= 2 * Math.PI; if (da < -Math.PI) da += 2 * Math.PI;
        this.want.heading -= da / RAD; twist = t.a;
        this.want.tilt = clamp(this.want.tilt - (t.y - midY) * 0.3, 0, 82); if (Math.abs(t.y - midY) > 1) this.userTilt = true; midY = t.y;
      }
    });
    const up = (e) => {
      if (!pts.has(e.pointerId)) return;
      pts.delete(e.pointerId);
      if (pts.size === 0) {
        hold(false); this.lastTouch = performance.now();
        if (e.type === 'pointerup' && moved < 8 && performance.now() - downAt < 450 && this.onTap) this.onTap(e.clientX, e.clientY, e.pointerType);
      }
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    // A phone follows a tap with a click on whatever is under the finger by then,
    // such as a button on the card the tap just opened. The tap was enough.
    el.addEventListener('touchend', (e) => { if (e.cancelable) e.preventDefault(); });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    el.addEventListener('wheel', (e) => { e.preventDefault(); this.grab(); this.lastTouch = performance.now(); const d = clamp(e.deltaY, -120, 120); if (this.flat) this.flat.zoom(Math.exp(d * 0.0024), e.clientX, e.clientY); else this.zoom(Math.exp(d * 0.0016)); }, { passive: false });
  }
  stay() { this.fly = null; this.want = { ...this.now }; this.vel.lon = this.vel.lat = 0; }
  grab() {
    if (this.fly) { this.want = { ...this.now }; this.fly = null; }
    if (this.onGrab) this.onGrab();
  }
  perPixel() { return 2 * this.now.range * Math.tan(this.cam.fov * RAD / 2) / this.height / RAD; }
  drag(dx, dy) {
    const k = Math.min(this.perPixel(), 0.35) * 1.0, h = this.now.heading * RAD;
    const x = dx * Math.cos(h) - dy * Math.sin(h), y = dx * Math.sin(h) + dy * Math.cos(h);
    const dl = -x * k / Math.max(0.25, Math.cos(this.want.lat * RAD)), da = y * k;
    this.want.lon += dl; this.want.lat = clamp(this.want.lat + da, -84, 84);
    this.vel.lon = mix(this.vel.lon, dl * 60, 0.4); this.vel.lat = mix(this.vel.lat, da * 60, 0.4); this.rest = 0;
  }
  zoom(f) { this.want.range = clamp(this.want.range * f, 0.16, 7); this.userTilt = this.userTilt && this.want.range < 1.8; }
  autoTilt(range) { return mix(58, 0, smooth(0.25, 1.9, range)); }

  flyTo(to, secs = 4) {
    const from = { ...this.now };
    const d = ((to.lon - from.lon) % 360 + 540) % 360 - 180;
    this.fly = { from, to: { heading: 0, ...to, lon: from.lon + d }, t: 0, secs, hop: Math.min(1.2, Math.abs(d) / 90) };
    this.userTilt = true;
  }

  place(s, pos, quat) {
    const F = dir(s.lat, s.lon), up = F.clone();
    const east = new THREE.Vector3().crossVectors(UP, up).normalize(), north = new THREE.Vector3().crossVectors(up, east);
    const h = s.heading * RAD, t = s.tilt * RAD;
    const ahead = north.clone().multiplyScalar(Math.cos(h)).addScaledVector(east, Math.sin(h));
    const back = up.clone().multiplyScalar(Math.cos(t)).addScaledVector(ahead, -Math.sin(t));
    pos.copy(F).addScaledVector(back, s.range);
    const u = ahead.multiplyScalar(Math.cos(t)).addScaledVector(up, Math.sin(t));
    const m = new THREE.Matrix4().lookAt(pos, F, u);
    quat.setFromRotationMatrix(m);
  }

  // curve(t) gives the request's path; look sits the camera behind and above it
  startRide(ride) { this.ride = { ...ride, t: 0 }; this.fly = null; }
  stopRide() { if (this.ride) this.ride.done = true; }

  update(dt, idle) {
    const n = this.now, w = this.want;
    if (this.fly) {
      const f = this.fly; f.t += dt / f.secs;
      const e = ease(f.t);
      for (const k of ['lat', 'lon', 'tilt', 'heading']) n[k] = mix(f.from[k], f.to[k], e);
      n.range = Math.exp(mix(Math.log(f.from.range), Math.log(f.to.range), e)) * (1 + f.hop * 0.5 * Math.sin(Math.PI * e));
      Object.assign(w, n);
      if (f.t >= 1) { Object.assign(n, f.to); Object.assign(w, f.to); this.fly = null; }
    } else {
      if (this.held) { if ((this.rest += dt) > 0.08) this.vel.lon = this.vel.lat = 0; }        // a hand that rests before letting go means stop
      else {
        w.lon += this.vel.lon * dt; w.lat = clamp(w.lat + this.vel.lat * dt, -84, 84);
        const k = Math.exp(-dt * 2.6); this.vel.lon *= k; this.vel.lat *= k;
        if (idle) w.lon += this.drift * dt * clamp(n.range / 3, 0.05, 1);
      }
      if (!this.userTilt) w.tilt = this.autoTilt(w.range);
      const a = 1 - Math.exp(-dt * 11), b = 1 - Math.exp(-dt * 7);
      n.lat = mix(n.lat, w.lat, a); n.lon = mix(n.lon, w.lon, a); n.heading = mix(n.heading, w.heading, a);
      n.range = Math.exp(mix(Math.log(n.range), Math.log(w.range), b)); n.tilt = mix(n.tilt, w.tilt, b);
    }
    this.place(n, this.pos, this.quat);
    const c = this.cam;
    c.position.copy(this.pos); c.quaternion.copy(this.quat);

    let fov = this.baseFov;
    if (this.ride) {
      const r = this.ride; r.t += dt;
      const p = new THREE.Vector3(), q = new THREE.Quaternion();
      const over = r.pose(r.t, p, q);
      this.blend = clamp(this.blend + (r.done || over ? -dt / 1.8 : dt / 1.6), 0, 1);
      const e = ease(this.blend);
      // swing around the planet, not through it
      const la = c.position.length(), lb = p.length();
      c.position.normalize().lerp(p.clone().normalize(), e).normalize().multiplyScalar(mix(la, lb, e));
      c.quaternion.slerp(q, e);
      fov = mix(fov, r.fov || 50, e);
      if ((r.done || over) && this.blend <= 0) { this.ride = null; if (r.onEnd) r.onEnd(); }
    }
    c.fov = fov;
    c.near = clamp((c.position.length() - 1) * 0.12, 0.0015, 0.05); c.far = 200;
    c.updateProjectionMatrix();
    c.projectionMatrix.elements[9] = -this.lift * (1 - ease(this.blend));
    c.projectionMatrixInverse.copy(c.projectionMatrix).invert();
    c.updateMatrixWorld();
  }

  setSize(w, h) {
    this.width = w; this.height = h;
    const a = w / h; this.cam.aspect = a;
    // on a tall phone, widen the view so the whole globe still fits
    this.baseFov = a >= 1 ? 34 : clamp(2 * Math.atan(Math.tan(17 * RAD) / Math.pow(a, 0.86)) / RAD, 34, 66);
    this.cam.fov = this.baseFov;
  }
  where() { return latLon(this.pos); }
}
