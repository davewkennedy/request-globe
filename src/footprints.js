// Footprints: every place a request came from keeps a mark. It gets bigger and
// brighter each time that place comes back, so a long log slowly draws a map
// of who has been knocking.
import * as THREE from 'three';
import { KINDS } from './traffic.js';
import { dir } from './geo.js';
import { FLAT_GLSL } from './flat.js';

const K = KINDS.length, NOWHERE = 0xffffffff, at = new THREE.Vector3();

// Which place each request came from and what it was after, in one number, so
// that even a million of them can be counted in an instant. Kept on the log.
function survey(day) {
  if (day.prints) return day.prints;
  const ids = new Map(), places = [], code = new Uint32Array(day.ev.length);
  day.ev.forEach((e, i) => {
    if (!e.city || e.city.home) { code[i] = NOWHERE; return; }
    let p = ids.get(e.city); if (p === undefined) { ids.set(e.city, p = places.length); places.push(e.city); }
    code[i] = p * K + e.kind;
  });
  const n = new Uint32Array(places.length); let most = 1;
  for (const c of code) if (c !== NOWHERE) { const x = ++n[(c / K) | 0]; if (x > most) most = x; }
  return (day.prints = { places, code, most });
}

export class Footprints {
  constructor(uniforms) {
    const g = this.geo = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    this.room = this.count = this.i = 0; this.on = true; this.shown = KINDS.map(() => true); this.changed = new Set();
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: /* glsl */`
      ${FLAT_GLSL}
      attribute vec3 iAt; attribute vec4 iMark;     // where it is, then its color and how strong it has become
      uniform vec2 uPx; uniform float uDpr;
      varying vec2 vU; varying vec4 vC; varying float vPx;
      void main() {
        vU = position.xy; vC = vec4(0.0); vPx = 1.0; gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        if (iMark.w <= 0.0) return;
        vec3 p = uFlat > 0.5 ? vec3(onMap(iAt), 0.0) : iAt * 1.003;
        float w = seen(p).w; if (w <= 0.0) return;
        // a size on the screen that grows as you come closer, but not as fast as the ground does
        float px = (mix(1.7, 8.0, iMark.w * iMark.w) * clamp(pow(2.0 / w, 0.6), 0.8, 2.4) + 1.5) * uDpr;
        float s = px * w / (projectionMatrix[1][1] * uPx.y);
        if (uFlat > 0.5) p.xy += position.xy * s;
        else { vec3 e = normalize(cross(vec3(0.0, 1.0, 0.0), iAt)), n = cross(iAt, e); p += (e * position.x + n * position.y) * s; }
        gl_Position = seen(p);
        vC = iMark; vPx = px / uDpr;
      }`,
      fragmentShader: /* glsl */`
      varying vec2 vU; varying vec4 vC; varying float vPx; uniform float uGain;
      void main() {
        float d = (1.0 - length(vU)) * vPx; if (d < 0.0) discard;        // pixels in from the edge
        // a dark line around it, so it doesn't get lost among the city lights
        float disc = smoothstep(1.0, 2.0, d), rim = disc * smoothstep(4.0, 2.6, d);
        float f = (0.34 * disc + 0.42 * rim) * mix(0.6, 1.25, vC.w);
        gl_FragColor = vec4(vC.rgb * f * uGain, max(0.55 * smoothstep(0.0, 1.0, d), 0.85 * disc));
      }` }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 4;
  }

  setDay(day) {
    const { places, code, most } = survey(day), g = this.geo, n = this.count = places.length;
    this.code = code; this.full = Math.log1p(most); this.n = new Uint32Array(n * K); this.i = 0;
    if (n > this.room) {                             // needs bigger buffers
      this.room = Math.ceil(n * 1.25) + 64; g.dispose();
      g.setAttribute('iAt', this.at = new THREE.InstancedBufferAttribute(new Float32Array(this.room * 3), 3));
      g.setAttribute('iMark', this.mark = new THREE.InstancedBufferAttribute(new Float32Array(this.room * 4), 4).setUsage(THREE.DynamicDrawUsage));
    }
    places.forEach((c, p) => { dir(c.lat, c.lon, at).toArray(this.at.array, p * 3); });
    this.at.needsUpdate = true; this.turn(this.on); this.all();
  }
  turn(on) { this.on = on; this.geo.instanceCount = on ? this.count : 0; }
  show(shown) { this.shown = shown; this.all(); }
  all() { for (let p = 0; p < this.count; p++) this.changed.add(p); }

  // count up to request number i, or back down to it
  to(i) {
    if (!this.on) return;                            // it catches up when it's turned on
    const { code, n } = this, d = i > this.i ? 1 : -1;
    for (let a = Math.min(i, this.i), b = Math.max(i, this.i); a < b; a++) { const c = code[a]; if (c !== NOWHERE) { n[c] += d; this.changed.add((c / K) | 0); } }
    this.i = i; if (!this.changed.size) return;
    this.mark.clearUpdateRanges(); const few = this.changed.size < 64;
    for (const p of this.changed) {
      let sum = 0, top = 0, kind = 0;                // in the color of whatever came from there the most
      for (let k = 0; k < K; k++) { const x = this.shown[k] ? n[p * K + k] : 0; sum += x; if (x > top) { top = x; kind = k; } }
      const c = KINDS[kind].color; this.mark.setXYZW(p, c[0], c[1], c[2], sum ? Math.max(0.001, Math.log1p(sum) / this.full) : 0);
      if (few) this.mark.addUpdateRange(p * 4, 4);
    }
    this.mark.needsUpdate = true; this.changed.clear();
  }
}
