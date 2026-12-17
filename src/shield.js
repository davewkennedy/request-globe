// The shield: a couple of hundred hexagonal panels over the server. Each hit
// lights the panels near it and sends a ripple across the rest. (It stands
// for something dull and true: the server has no such file, so it says 404.)
import * as THREE from 'three';
import { dir } from './geo.js';
import { FLAT_GLSL, flatU } from './flat.js';

export const SHIELD_R = 0.02625;

function panels(detail) {
  // Corners of a finely divided 20-sided ball become panel centers, and the
  // triangles around each one give the panel its six (or five) corners.
  const src = new THREE.IcosahedronGeometry(1, detail).attributes.position;
  const ids = new Map(), verts = [], around = [];
  const id = (x, y, z) => {
    const k = `${Math.round(x * 1e4)},${Math.round(y * 1e4)},${Math.round(z * 1e4)}`;
    if (!ids.has(k)) { ids.set(k, verts.length); verts.push(new THREE.Vector3(x, y, z).normalize()); around.push([]); }
    return ids.get(k);
  };
  for (let i = 0; i < src.count; i += 3) {
    const t = [0, 1, 2].map((j) => id(src.getX(i + j), src.getY(i + j), src.getZ(i + j)));
    const c = new THREE.Vector3().add(verts[t[0]]).add(verts[t[1]]).add(verts[t[2]]).normalize();
    t.forEach((v) => around[v].push(c));
  }
  return { verts, around };
}

export function makeShield(server, quality) {
  const S = dir(server.lat, server.lon);
  const { verts, around } = panels(quality.high ? 5 : 4);
  const pos = [], cell = [], edge = [];
  const u = new THREE.Vector3(), v = new THREE.Vector3(), d = new THREE.Vector3();
  verts.forEach((c, i) => {
    if (c.dot(S) < -0.10) return;
    u.set(0.3, 0.9, 0.1).cross(c).normalize(); v.crossVectors(c, u);
    const ring = around[i].map((p) => { d.copy(p).sub(c); return { p, a: Math.atan2(d.dot(v), d.dot(u)) }; }).sort((a, b) => a.a - b.a);
    for (let k = 0; k < ring.length; k++) {
      const a = ring[k].p, b = ring[(k + 1) % ring.length].p;
      for (const [q, e] of [[c, 1], [a, 0], [b, 0]]) { pos.push(q.x, q.y, q.z); cell.push(c.x, c.y, c.z); edge.push(e); }
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('cell', new THREE.Float32BufferAttribute(cell, 3));
  g.setAttribute('edge', new THREE.Float32BufferAttribute(edge, 1));

  const N = quality.high ? 40 : 18;
  const uniforms = {
    uNow: { value: 0 }, uS: { value: S }, uR: { value: SHIELD_R }, uGain: { value: 1 }, uLoad: { value: 0 }, uUp: { value: 0 },
    uHit: { value: Array.from({ length: N }, () => new THREE.Vector4(0, 1, 0, -1e6)) },
    uHitC: { value: Array.from({ length: N }, () => new THREE.Vector4()) },
    uPulse: { value: 0 }, uCover: { value: 0 }, ...flatU,
  };
  // It's made of light, which adds to what's behind it. Over sunlit cloud that
  // washes out, so there it also tints what's behind it, like glass (uCover).
  const mat = new THREE.ShaderMaterial({
    uniforms, defines: { HITS: N }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    vertexShader: /* glsl */`
      ${FLAT_GLSL}
      attribute vec3 cell; attribute float edge;
      uniform float uNow, uR, uUp; uniform vec3 uS; uniform vec4 uHit[HITS], uHitC[HITS];
      varying float vE, vSeed, vH, vUpDot; varying vec3 vN, vW; flat varying vec4 vHeat;
      void main() {
        vec3 heat = vec3(0.0); float kick = 0.0;
        for (int i = 0; i < HITS; i++) {
          float age = uNow - uHit[i].w;
          if (age < 0.0 || age > 1.5) continue;
          float d = distance(cell, uHit[i].xyz);
          float flash = exp(-d * d * 34.0) * exp(-age * 5.5);
          float far = (d - age * 1.5) * 8.5, ring = exp(-far * far) * exp(-age * 3.4) * 0.34;
          heat += uHitC[i].rgb * (flash + ring) * uHitC[i].a;
          kick += (flash * 0.9 - ring * 0.3) * uHitC[i].a;
        }
        vSeed = fract(sin(dot(cell, vec3(127.1, 311.7, 74.7))) * 43758.5453);
        // panels rise into place one by one when the shield starts up
        float up = smoothstep(0.0, 0.25, uUp * 1.35 - (1.0 - dot(cell, uS)) * 0.55 - vSeed * 0.25);
        vec3 q = mix(cell, position, 0.94 * up) * (1.0 + min(kick, 1.5) * 0.030 + (1.0 - up) * 0.25);
        vec3 w = uS + q * uR;
        vE = edge; vW = w; vN = normalize(position); vH = length(w) - 1.0; vUpDot = dot(cell, uS);
        vHeat = vec4(heat, up);
        if (uFlat > 0.5) { vH = dot(q, uS) * uR; w = standing(q * uSpot.z, uS); }
        gl_Position = seen(w);
      }`,
    fragmentShader: /* glsl */`
      varying float vE, vSeed, vH, vUpDot; varying vec3 vN, vW; flat varying vec4 vHeat;
      uniform float uNow, uGain, uLoad, uR, uFlat, uCover; uniform vec4 uEye;
      void main() {
        if (vH < -0.0005) discard;
        vec3 V = uFlat > 0.5 ? uEye.xyz : normalize(cameraPosition - vW);
        // panels seen edge-on are thinner than a pixel and get sampled a bit
        // outside themselves, so f has to be kept in range
        float f = clamp(1.0 - abs(dot(V, normalize(vN))), 0.0, 1.0), fr = pow(f, 3.2);
        float aa = fwidth(vE) * 1.2;
        float line = smoothstep(0.10 + aa, 0.02, vE), inner = smoothstep(0.45, 0.0, vE);
        float sweep = pow(max(0.5 + 0.5 * sin(vUpDot * 9.0 - uNow * 1.1 + vSeed * 0.8), 0.0), 14.0);
        float twinkle = 0.65 + 0.35 * sin(uNow * (0.6 + vSeed * 1.7) + vSeed * 40.0);
        vec3 ice = vec3(0.22, 0.62, 1.0);
        float far = uFlat > 0.5 ? uEye.w : mix(1.0, 0.42, smoothstep(0.9, 3.0, distance(cameraPosition, vW)));
        vec3 c = ice * far * (line * (0.050 + 0.16 * fr + 0.085 * sweep) + (0.010 + 0.16 * fr) * twinkle * (0.45 + 0.55 * inner) + 0.012 * sweep);
        c += mix(ice, vec3(1.0, 0.25, 0.12), 0.75) * uLoad * (0.025 + 0.08 * line + 0.10 * fr);
        c += ice * exp(-vH / uR * 27.0) * 0.55;                       // where it meets the ground
        c += vHeat.rgb * (0.38 + 1.35 * line + 0.55 * inner) * (0.8 + 0.4 * vSeed);
        float front = dot(V, vN) > 0.0 ? 1.0 : 0.45;
        gl_FragColor = vec4(c * uGain * front, min(0.24 + 0.30 * line + 0.30 * fr, 0.8) * uCover) * vHeat.a;
      }`,
  });
  const dome = new THREE.Mesh(g, mat);
  dome.frustumCulled = false; dome.renderOrder = 6;

  // a beam straight up, so you can find the server from anywhere
  const beam = new THREE.Mesh(new THREE.PlaneGeometry(2, 1).translate(0, 0.5, 0), new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    vertexShader: /* glsl */`
      ${FLAT_GLSL}
      uniform vec3 uS; uniform float uUp; varying vec2 u;
      void main() {
        u = vec2(position.x, position.y);
        vec3 p = uS * (1.0 + position.y * 0.30 * uUp);
        vec3 side = normalize(cross(uS, cameraPosition - p));
        p += side * position.x * 0.0042;
        if (uFlat > 0.5) p = standing(uS * position.y * uSpot.z * 9.2 * uUp, uS) + vec3(position.x * min(uSpot.z * 0.28, uRing * 0.0079), 0.0, 0.0);
        gl_Position = seen(p);
      }`,
    fragmentShader: /* glsl */`
      varying vec2 u; uniform float uPulse, uGain, uNow, uCover;
      void main() {
        float core = exp(-u.x * u.x * 90.0), halo = exp(-u.x * u.x * 9.0) * 0.16;
        float k = (fract(u.y - uNow * 0.35) - 0.5) * 7.0, climb = exp(-k * k) * 0.6;
        float fade = pow(clamp(1.0 - u.y, 0.0, 1.0), 1.8) * smoothstep(0.0, 0.01, u.y);
        gl_FragColor = vec4(vec3(0.45, 0.80, 1.0) * (core + halo) * fade * (0.55 + climb + uPulse * 1.8) * uGain, core * fade * 0.7 * uCover);
      }`,
  }));
  beam.frustumCulled = false; beam.renderOrder = 7;

  const e = new THREE.Vector3(0, 1, 0).cross(S).normalize(), n = new THREE.Vector3().crossVectors(S, e);
  const pad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms: { ...uniforms, uE: { value: e }, uN: { value: n } }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    vertexShader: /* glsl */`
      ${FLAT_GLSL}
      uniform vec3 uS, uE, uN; varying vec2 u;
      void main() {
        u = position.xy; vec3 o = uE * u.x + uN * u.y, p = normalize(uS + o * 0.010) * 1.0028;
        if (uFlat > 0.5) p = standing(o * uSpot.z * 0.40, uS);
        gl_Position = seen(p);
      }`,
    fragmentShader: /* glsl */`
      varying vec2 u; uniform float uPulse, uGain, uNow, uUp, uCover;
      void main() {
        float r = length(u), a = atan(u.y, u.x) / 6.2831853, aa = fwidth(r);
        float ring1 = smoothstep(aa * 1.5, 0.0, abs(r - 0.34) - 0.008), ring2 = smoothstep(aa * 1.5, 0.0, abs(r - 0.80) - 0.006);
        float ticks = smoothstep(0.06, 0.03, abs(fract(a * 48.0) - 0.5) * r) * step(0.84, r) * step(r, 0.93);
        float sweep = pow(fract(a - uNow * 0.12), 10.0) * step(r, 0.80) * 0.5;
        float core = exp(-r * r * 70.0) * 2.6;
        vec3 c = vec3(0.35, 0.75, 1.0) * (ring1 * 0.8 + ring2 * 0.55 + ticks * 0.5 + sweep + core) * (0.5 + uPulse);
        gl_FragColor = vec4(c * uGain, (0.35 + 0.5 * max(ring1, ring2)) * uCover) * uUp * smoothstep(1.0, 0.95, r);
      }`,
  }));
  pad.frustumCulled = false; pad.renderOrder = 4;

  let k = 0;
  const p = new THREE.Vector3();
  const api = {
    S, objects: [pad, dome, beam], uniforms, heat: new THREE.Vector3(), load: 0,
    hit(point, color, when, strength = 1) {
      p.copy(point).sub(S).normalize();
      uniforms.uHit.value[k].set(p.x, p.y, p.z, when);
      uniforms.uHitC.value[k].set(color[0], color[1], color[2], strength);
      k = (k + 1) % N;
      api.heat.x += color[0] * strength * 0.16; api.heat.y += color[1] * strength * 0.16; api.heat.z += color[2] * strength * 0.16;
      api.load = Math.min(1, api.load + 0.016 * strength);
    },
    land() { uniforms.uPulse.value = Math.min(1.6, uniforms.uPulse.value + 0.5); },
    clear() { for (const h of uniforms.uHit.value) h.w = -1e6; api.heat.set(0, 0, 0); api.load = 0; },
    update(now, dt) {
      uniforms.uNow.value = now;
      uniforms.uPulse.value *= Math.exp(-dt * 4);
      api.load *= Math.exp(-dt * 0.8); api.heat.multiplyScalar(Math.exp(-dt * 6));
      uniforms.uLoad.value += (api.load - uniforms.uLoad.value) * Math.min(1, dt * 3);
    },
  };
  return api;
}
