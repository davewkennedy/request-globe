// Requests in flight. Each one is a slot in a ring buffer; the graphics
// card works out where its light is from the launch time alone, so
// thousands of them cost the processor almost nothing.
import * as THREE from 'three';
import { KINDS, GONE, ATTACK, turnedAway } from './traffic.js';

// the kind goes to the graphics card as a number: attacks shine brighter,
// and served and redirected requests a little dimmer
const LOUDER = `${ATTACK - 0.5}`, QUIETER = `${GONE - 0.5}`;
import { clamp } from './geo.js';
import { FLAT_GLSL, BOW_GLSL, bow, flatU } from './flat.js';

const V3 = THREE.Vector3;
const a = new V3(), b = new V3();

export function curve(arc, t, out = new V3()) {
  if (arc.a) return bow(arc.a, arc.b, t, arc.seed, out);                   // on the flat map
  const { A, B, ang, lift } = arc;
  const s = Math.sin(ang) || 1e-6;
  const k = Math.sin((1 - t) * ang) / s, m = Math.sin(t * ang) / s;
  out.set(A.x * k + B.x * m, A.y * k + B.y * m, A.z * k + B.z * m).normalize();
  return out.multiplyScalar(1 + lift * Math.pow(4 * t * (1 - t), 0.85));
}

const CURVE = /* glsl */`
${FLAT_GLSL}
${BOW_GLSL}
uniform float uNow;
attribute vec3 iA, iB, iCol;
attribute vec4 iP;       // launch time, seconds in flight, where it stops, lift
attribute vec3 iQ;       // random, kind, 1 for a redirect bouncing back
// A bounce that was followed only hops back a little: it fades on the way.
float fading(float h) { return iQ.z > 0.5 && iP.z < 0.995 ? 1.0 - smoothstep(0.3, 1.0, h / iP.z) : 1.0; }
vec3 along(float t) {
  t = clamp(t, 0.0, 1.0); vec3 p;
  if (uFlat > 0.5) p = bow(onMap(iA), onMap(iB), t, iQ.x);
  else {
    float c = clamp(dot(iA, iB), -1.0, 1.0), ang = acos(c), s = max(sin(ang), 1e-5);
    p = normalize(iA * sin((1.0 - t) * ang) / s + iB * sin(t * ang) / s) * (1.0 + iP.w * pow(max(4.0 * t * (1.0 - t), 0.0), 0.85));
  }
  return p;
}
float headAt() { float x = (uNow - iP.x) / iP.y; return x; }
`;

export class Arcs {
  constructor(quality) {
    const N = this.N = quality.high ? 1400 : 600;
    this.slots = new Array(N).fill(null);
    this.next = 0;
    this.attr = {
      iA: new THREE.InstancedBufferAttribute(new Float32Array(N * 3), 3),
      iB: new THREE.InstancedBufferAttribute(new Float32Array(N * 3), 3),
      iCol: new THREE.InstancedBufferAttribute(new Float32Array(N * 3), 3),
      iP: new THREE.InstancedBufferAttribute(new Float32Array(N * 4).fill(-1e6), 4),
      iQ: new THREE.InstancedBufferAttribute(new Float32Array(N * 3), 3),
    };
    for (const k in this.attr) this.attr[k].setUsage(THREE.DynamicDrawUsage);
    this.u = {
      uNow: { value: 0 }, uPx: { value: new THREE.Vector2() }, uDpr: { value: 1 }, uPick: { value: -1 },
      uServer: { value: new V3() }, uDim: { value: 1 }, uCam: { value: new V3() }, uGain: { value: 1 }, uCover: { value: 0 }, ...flatU,
    };
    this.dirty = new Set();
    this.group = new THREE.Group();
    this.group.add(this.ribbons(quality), this.heads(), this.sparks(quality), this.pings());
  }

  inst(geo) {
    const g = new THREE.InstancedBufferGeometry();
    g.index = geo.index;
    for (const k in geo.attributes) g.setAttribute(k, geo.attributes[k]);
    for (const k in this.attr) g.setAttribute(k, this.attr[k]);
    g.instanceCount = this.N;
    return g;
  }
  mesh(geo, vertexShader, fragmentShader, extra = {}) {
    const m = new THREE.Mesh(this.inst(geo), new THREE.ShaderMaterial({
      uniforms: this.u, vertexShader, fragmentShader, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      // Light adds to what's behind it. Over sunlit cloud that washes out, so
      // there it blocks some of the cloud too: that's alpha, set by uCover.
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, ...extra }));
    m.frustumCulled = false; m.renderOrder = 5;
    return m;
  }

  ribbons(quality) {
    const S = quality.high ? 56 : 36, pos = [], idx = [];
    for (let i = 0; i <= S; i++) pos.push(i / S, -1, 0, i / S, 1, 0);
    for (let i = 0; i < S; i++) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 2, k + 1, k + 3); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
    return this.mesh(g, /* glsl */`
      ${CURVE}
      uniform vec2 uPx; uniform float uDpr, uPick;
      varying vec4 vC; varying float vV;
      const float TAIL = 0.62;
      void main() {
        float h = headAt(), picked = abs(float(gl_InstanceID) - uPick) < 0.5 ? 1.0 : 0.0;
        if (h < 0.0 || h > iP.z + TAIL + 0.02) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vC = vec4(0.0); vV = 0.0; return; }
        float lo = picked > 0.5 ? 0.0 : max(0.0, h - TAIL), hi = min(h, iP.z);
        float s = position.x; s = 1.0 - (1.0 - s) * (1.0 - s) * mix(1.0, 0.6, s);   // more points near the head
        float t = mix(lo, hi, s);
        vec3 p = along(t), q = along(t + 0.004), o = along(t - 0.004);
        vec4 c = seen(p), c1 = seen(q), c0 = seen(o);
        vec2 d = (c1.xy / max(c1.w, 1e-4) - c0.xy / max(c0.w, 1e-4)) * uPx;
        d = length(d) > 1e-5 ? normalize(d) : vec2(1.0, 0.0);
        float back = (h - t) / TAIL;
        float w = clamp(5.2 / c.w, 2.2, 11.0) * uDpr * mix(0.55, 1.0, exp(-back * 3.0)) * (1.0 + picked * 0.5);
        c.xy += vec2(-d.y, d.x) * position.y * w / uPx * c.w;
        gl_Position = c;
        float fall = exp(-back * 5.2) * 1.0 + exp(-back * 1.7) * 0.16;
        fall *= smoothstep(1.0, 0.75, back) * smoothstep(0.0, 0.03, t + 0.01);
        float a = (fall * 1.75 + picked * 0.9) * fading(h);
        vC = vec4(iCol, a * (iQ.y > ${LOUDER} ? 1.25 : iQ.y < ${QUIETER} ? 0.80 : 1.0));
        vV = position.y;
      }`, /* glsl */`
      varying vec4 vC; varying float vV; uniform float uDim, uGain, uCover;
      void main() {
        float core = exp(-vV * vV * 22.0), halo = exp(-vV * vV * 4.5) * smoothstep(1.0, 0.6, abs(vV)) * 0.16;
        vec3 c = vC.rgb * (core + halo) + vec3(0.8) * core * core * smoothstep(1.2, 3.0, vC.a) * 0.35;
        gl_FragColor = vec4(c * vC.a * uDim * uGain, min(core * vC.a * 1.2, 1.0) * uCover);
      }`);
  }

  heads() {
    return this.mesh(new THREE.PlaneGeometry(2, 2), /* glsl */`
      ${CURVE}
      uniform vec2 uPx; uniform float uDpr, uPick; varying vec2 vU; varying vec3 vC;
      void main() {
        float h = headAt(); vU = position.xy; vC = vec3(0.0);
        if (h < 0.0 || h > iP.z) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
        vec4 c = seen(along(h));
        float w = clamp(24.0 / c.w, 7.0, 42.0) * uDpr;
        c.xy += position.xy * w / uPx * c.w; gl_Position = c;
        vC = mix(iCol, vec3(1.0), 0.25) * smoothstep(0.0, 0.05, h) * fading(h) * (iQ.y > ${LOUDER} ? 1.3 : 1.0);
      }`, /* glsl */`
      varying vec2 vU; varying vec3 vC; uniform float uDim, uGain, uCover;
      void main() {
        float r = length(vU); if (r > 1.0) discard;
        float g = exp(-r * r * 60.0) * 5.0 + exp(-r * r * 9.0) * 0.30 * smoothstep(1.0, 0.5, r);
        gl_FragColor = vec4(vC * g * uDim * uGain, min(g * 0.8, 1.0) * uCover * min(dot(vC, vec3(1.0)), 1.0));
      }`);
  }

  // what is left when a request breaks on the shield
  sparks(quality) {
    const K = quality.high ? 14 : 7, pos = [], k = [], idx = [];
    for (let i = 0; i < K; i++) { pos.push(-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0); for (let j = 0; j < 4; j++) k.push(i); const o = i * 4; idx.push(o, o + 1, o + 2, o, o + 2, o + 3); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('k', new THREE.Float32BufferAttribute(k, 1)); g.setIndex(idx);
    return this.mesh(g, /* glsl */`
      ${CURVE}
      attribute float k; uniform vec2 uPx; uniform float uDpr; uniform vec3 uServer;
      varying vec2 vU; varying vec3 vC;
      float r1(float n) { return fract(sin(n * 127.1 + iQ.x * 311.7) * 43758.5453); }
      void main() {
        vU = position.xy; vC = vec3(0.0); gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        float age = uNow - iP.x - iP.y * iP.z, life = 0.45 + 0.75 * r1(k + 3.0);
        if (iP.z > 0.995 || iQ.z > 0.5 || age < 0.0 || age > life) return;
        vec3 hit = along(iP.z), n = normalize(hit - uServer), down = normalize(hit);
        vec3 t1 = normalize(cross(n, vec3(0.31, 0.9, 0.2)));
        if (uFlat > 0.5) { n = normalize(hit - vec3(uSpot.xy, 0.0)); t1 = vec3(-n.y, n.x, 0.0); down = vec3(0.0, uSpot.z * 32.0, 0.0); }
        vec3 t2 = cross(n, t1);
        float an = r1(k) * 6.2831853, sp = (0.01 + 0.05 * r1(k + 9.0) * r1(k + 5.0)) * (uFlat > 0.5 ? uSpot.z * 38.0 : 1.0), out_ = 0.15 + 0.9 * r1(k + 17.0);
        vec3 v = (t1 * cos(an) + t2 * sin(an)) * sp + n * sp * out_;
        float drag = (1.0 - exp(-age * 3.2)) / 3.2;
        vec3 p = hit + v * drag * 1.9 - down * age * age * 0.006;
        vec3 pv = p + v * 0.035 * exp(-age * 3.2);
        vec4 c = seen(p), c2 = seen(pv);
        vec2 d = (c2.xy / max(c2.w, 1e-4) - c.xy / max(c.w, 1e-4)) * uPx; float L = length(d); d = L > 1e-5 ? d / L : vec2(1.0, 0.0);
        float w = clamp(2.6 / c.w, 1.1, 4.2) * uDpr;
        c.xy += (d * position.x * (w + L * 0.6) + vec2(-d.y, d.x) * position.y * w) / uPx * c.w;
        gl_Position = c;
        float f = 1.0 - age / life;
        vC = mix(iCol, vec3(1.0, 0.8, 0.5), 0.25 * f) * f * f * 2.8;
      }`, /* glsl */`
      varying vec2 vU; varying vec3 vC; uniform float uDim, uGain;
      void main() { float r = dot(vU, vU); if (r > 1.0) discard; gl_FragColor = vec4(vC * exp(-r * 3.2) * uDim * uGain, 0.0); }`);
  }

  // a ring on the ground where it set off, and one where it lands. A bounce
  // sets off from the server, so it only gets the second: back home.
  pings() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0, -1, -1, 1, 1, -1, 1, 1, 1, 1, -1, 1, 1], 3));
    g.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
    return this.mesh(g, /* glsl */`
      ${CURVE}
      varying vec2 vU; varying vec4 vC;
      void main() {
        vU = position.xy; vC = vec4(0.0); gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        float land = position.z, age = uNow - iP.x - land * iP.y * iP.z;
        bool atServer = land > 0.5 && iQ.z < 0.5;
        if (age < 0.0 || age > 1.3 || (land > 0.5 && iP.z < 0.995) || (land < 0.5 && iQ.z > 0.5)) return;
        vec3 n = land > 0.5 ? iB : iA, e = normalize(cross(vec3(0.0, 1.0, 0.0), n)), m = cross(n, e);
        float s = atServer ? 0.013 : 0.022;
        vec3 p = n * 1.0035 + (e * position.x + m * position.y) * s;
        if (uFlat > 0.5) p = atServer ? standing((uEast * position.x + uNorth * position.y) * uSpot.z * 0.55, iB) : vec3(onMap(n) + position.xy * s * uRing, 0.0);
        gl_Position = seen(p);
        vC = vec4(iCol, age / 1.3);
      }`, /* glsl */`
      varying vec2 vU; varying vec4 vC; uniform float uDim, uGain, uCover;
      void main() {
        float r = length(vU), a = vC.a, R = 1.0 - pow(max(1.0 - a, 0.0), 2.4);
        float k = (r - R * 0.9) * 16.0, ring = exp(-k * k), dot_ = exp(-r * r * 160.0) * 2.0;
        float f = (ring * 1.1 + dot_) * (1.0 - a) * (1.0 - a);
        gl_FragColor = vec4(vC.rgb * f * uDim * uGain, min(f, 1.0) * uCover);
      }`);
  }

  // Where one ends: at the server, or at the shield if it's turned away.
  // On the flat map the shield changes size as you zoom, hence a function.
  aim(arc, map, shieldR) {
    arc.stop = 1;
    if (turnedAway(arc.e)) {
      const out = map ? (p) => !map.inShield(p) : (p) => p.distanceTo(arc.B) > shieldR;
      let lo = 0.3, hi = 1;
      for (let k = 0; k < 18; k++) { const m = (lo + hi) / 2; if (out(curve(arc, m, b))) lo = m; else hi = m; }
      arc.stop = out(curve(arc, 0.3, b)) ? hi : 0.99;
    }
    arc.lands = arc.t0 + arc.dur * arc.stop;
  }
  reaim(map, now) { for (const s of this.slots) if (s && s.a && !s.bounce && s.lands > now) { this.aim(s, map); this.attr.iP.setZ(s.i, s.stop); this.dirty.add(s.i); } }

  // Launch one. Returns the arc, with the moment it will arrive.
  launch(e, A, B, now, shieldR, opt = {}) {
    const i = this.next; this.next = (i + 1) % this.N;
    const seed = e.seed, ang = Math.acos(clamp(A.dot(B), -1, 1));
    const lift = (opt.lift ?? (0.035 + 0.30 * Math.pow(ang / Math.PI, 0.9) * (0.75 + 0.5 * seed)));
    // spread starts a little, so a busy city looks like a place, not a point
    const j = 0.008;
    const start = A.clone().add(a.set(((seed * 91.7) % 1) - 0.5, ((seed * 57.3) % 1) - 0.5, ((seed * 23.9) % 1) - 0.5).multiplyScalar(j)).normalize();
    const arc = { e, A: start, B: B.clone(), ang: Math.acos(clamp(start.dot(B), -1, 1)), lift, i, kind: e.kind, seed };
    arc.dur = opt.dur ?? (1.15 + 1.35 * ang / Math.PI) * (0.9 + 0.25 * ((seed * 7.7) % 1));
    arc.t0 = opt.t0 ?? now;
    if (opt.map) { arc.a = opt.map.from(start); arc.b = opt.map.spot; }
    this.aim(arc, opt.map, shieldR);
    const c = KINDS[e.kind].color, at = this.attr;
    at.iA.setXYZ(i, start.x, start.y, start.z); at.iB.setXYZ(i, B.x, B.y, B.z); at.iCol.setXYZ(i, c[0], c[1], c[2]);
    at.iP.setXYZW(i, arc.t0, arc.dur, arc.stop, lift); at.iQ.setXYZ(i, seed, e.kind, 0);
    this.slots[i] = arc; this.dirty.add(i);
    return arc;
  }

  // A redirect bounces off the server when it lands. If the visitor asked
  // for the new address, it hops back a little way and fades. If not, it
  // goes all the way home, lower than it came, and a ring shows it got back.
  bounce(arc, home) {
    const i = this.next; this.next = (i + 1) % this.N;
    const hop = clamp(0.06 / Math.max(arc.ang, 1e-3), 0.15, 0.4);
    const b = { e: arc.e, A: arc.B.clone(), B: arc.A.clone(), ang: arc.ang, lift: arc.lift * 0.5, i, kind: arc.kind, seed: arc.seed - 1, bounce: true, home };
    b.stop = home ? 1 : hop;
    b.dur = home ? arc.dur * 0.95 : Math.max(arc.dur * 0.95, 0.6 / hop);      // a hop takes a moment, however far it came
    b.t0 = arc.lands; b.lands = b.t0 + b.dur * b.stop;
    if (arc.a) { b.a = arc.b.clone(); b.b = arc.a.clone(); }
    const c = KINDS[arc.kind].color, at = this.attr;
    at.iA.setXYZ(i, b.A.x, b.A.y, b.A.z); at.iB.setXYZ(i, b.B.x, b.B.y, b.B.z); at.iCol.setXYZ(i, c[0], c[1], c[2]);
    at.iP.setXYZW(i, b.t0, b.dur, b.stop, b.lift); at.iQ.setXYZ(i, b.seed, arc.kind, 1);
    this.slots[i] = b; this.dirty.add(i);
    return b;
  }
  clear() {
    this.slots.fill(null); this.attr.iP.array.fill(-1e6);
    for (const k in this.attr) { this.attr[k].clearUpdateRanges(); this.attr[k].needsUpdate = true; }
    this.dirty.clear(); this.emptied = true; this.u.uPick.value = -1;
  }
  update(now, w, h, dpr, camera) {
    this.u.uNow.value = now; this.u.uPx.value.set(w / 2, h / 2); this.u.uDpr.value = dpr;
    if (this.dirty.size || this.emptied) {
      for (const k in this.attr) {
        const at = this.attr[k]; at.clearUpdateRanges();
        if (this.dirty.size < 64 && !this.emptied) for (const i of this.dirty) at.addUpdateRange(i * at.itemSize, at.itemSize);
        at.needsUpdate = true;
      }
      this.dirty.clear(); this.emptied = false;
    }
  }
  alive(now) { let n = 0; for (const s of this.slots) if (s && !s.bounce && now >= s.t0 && now < s.t0 + s.dur * (s.stop + 0.6)) n++; return n; }

  // The request nearest a tap, within reach of a fingertip. place() turns a
  // point into a spot on the screen, or returns false if something hides it.
  pick(x, y, now, reach, place) {
    let best = null, bd = reach; const p = new V3();
    for (const s of this.slots) {
      if (!s) continue;
      const head = (now - s.t0) / s.dur;
      if (head < 0 || head > s.stop + 0.45) continue;
      for (let k = 0; k < 14; k++) {
        const t = Math.min(head, s.stop) - k * 0.035; if (t < 0) break;
        if (!place(curve(s, t, p))) continue;
        const dd = Math.hypot(p.x - x, p.y - y) + k * 0.8;
        if (dd < bd) { bd = dd; best = s; }
      }
    }
    return best;
  }
}
