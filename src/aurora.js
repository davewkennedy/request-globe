// The northern and southern lights: thin curtains hung in a ring around
// each magnetic pole, only where it's dark.
import * as THREE from 'three';
import { dir, KM } from './geo.js';
import { K } from './atmosphere.js';

export function makeAurora(quality) {
  const N = quality.high ? 720 : 360, ROWS = 5, pos = [], uv = [], idx = [];
  const poles = [dir(80.8, -72.8), dir(-80.8, 107.2)];
  const e = new THREE.Vector3(), n = new THREE.Vector3(), p = new THREE.Vector3();
  const geo = new THREE.BufferGeometry(), pole = [], band = [];
  let base = 0;
  poles.forEach((P, pi) => {
    e.set(0.2, 0.1, 0.97).cross(P).normalize(); n.crossVectors(P, e);
    for (let row = 0; row < ROWS; row++) {
      for (let i = 0; i <= N; i++) for (let s = 0; s < 2; s++) {
        const a = i / N * Math.PI * 2;
        p.copy(e).multiplyScalar(Math.cos(a)).addScaledVector(n, Math.sin(a));
        pos.push(p.x, p.y, p.z); uv.push(i / N, s); pole.push(P.x, P.y, P.z); band.push(row + pi * 10);
      }
      for (let i = 0; i < N; i++) { const k = base + i * 2; idx.push(k, k + 1, k + 2, k + 2, k + 1, k + 3); }
      base += (N + 1) * 2;
    }
  });
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('pole', new THREE.Float32BufferAttribute(pole, 3));
  geo.setAttribute('band', new THREE.Float32BufferAttribute(band, 1));
  geo.setIndex(idx);
  const u = { uNow: { value: 0 }, uSun: { value: new THREE.Vector3() }, uGain: { value: 1 } };
  const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    uniforms: u, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    vertexShader: `
      attribute vec3 pole; attribute float band; uniform float uNow; uniform vec3 uSun;
      varying vec2 vU; varying float vB, vDark; varying vec3 vW, vNn;
      void main() {
        float a = uv.x * 6.2831853, b = band * 1.7;
        // the ring sags toward the night side and wanders
        vec3 away = normalize(-uSun + pole * dot(uSun, pole));
        float r = 0.335 + 0.060 * dot(position, away) + (mod(band, 10.0) - 2.0) * 0.017;
        r += 0.016 * sin(a * 5.0 + b + uNow * 0.05) + 0.009 * sin(a * 13.0 - b * 2.0 - uNow * 0.09) + 0.0035 * sin(a * 47.0 + b * 3.0 + uNow * 0.35) + 0.0016 * sin(a * 131.0 - uNow * 0.6);
        vec3 d = normalize(pole * cos(r) + position * sin(r));
        float h = mix(${(K * 92 * KM).toFixed(5)}, ${(K * 270 * KM).toFixed(5)}, uv.y);
        vec3 w = d * (1.0 + h);
        vU = uv; vB = band; vW = w; vNn = normalize(position);
        vDark = smoothstep(-0.02, -0.26, dot(d, uSun));
        gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
      }`,
    fragmentShader: `
      varying vec2 vU; varying float vB, vDark; varying vec3 vW, vNn; uniform float uNow, uGain;
      float h(float n) { return fract(sin(n) * 43758.5453); }
      float n1(float x) { float i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(h(i), h(i + 1.0), f); }
      void main() {
        if (vDark < 0.01) discard;
        float x = vU.x * 6.2831853, b = vB * 7.3;
        float patch_ = smoothstep(0.38, 0.85, n1(vU.x * 14.0 + b + uNow * 0.03)) * smoothstep(0.2, 0.75, n1(vU.x * 41.0 - b - uNow * 0.07));
        float rays = 0.35 + 0.65 * pow(n1(vU.x * 900.0 + b + uNow * 0.5) * 0.6 + n1(vU.x * 2300.0 - uNow * 0.9) * 0.4, 1.6);
        float y = clamp(vU.y, 0.0, 1.0), rim = (y - 0.015) * 60.0, low = smoothstep(0.0, 0.05, y) * exp(-y * 5.5), high = smoothstep(0.05, 0.35, y) * exp(-y * 3.0);
        vec3 c = vec3(0.10, 1.0, 0.38) * low * 1.1 + vec3(0.62, 0.10, 0.42) * high * 0.34 + vec3(0.75, 0.15, 0.55) * exp(-rim * rim) * 0.25;
        // edge-on curtains look brighter: you see through more of them
        float edge = 1.0 / max(0.22, abs(dot(normalize(cameraPosition - vW), vNn)));
        gl_FragColor = vec4(c * patch_ * rays * vDark * min(edge, 3.2) * 0.17 * uGain, 1.0);
      }`,
  }));
  mesh.frustumCulled = false; mesh.renderOrder = 2;
  return { mesh, u };
}
