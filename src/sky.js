// Everything past the air: real stars in their real places, the Milky Way,
// the Moon, and the Sun with the glare a lens would give it.
import * as THREE from 'three';
import { dir, rng } from './geo.js';
import { TOP, transmittance } from './atmosphere.js';

// B-V color index to a star's color
function bvColor(bv) {
  const t = 4600 * (1 / (0.92 * bv + 1.7) + 1 / (0.92 * bv + 0.62));
  const k = t / 100;
  const r = k <= 66 ? 1 : 1.2929 * Math.pow(k - 60, -0.1332);
  const g = k <= 66 ? 0.39008 * Math.log(k) - 0.63184 : 1.12989 * Math.pow(k - 60, -0.0755);
  const b = k >= 66 ? 1 : 0.5432 * Math.log(Math.max(1.1, k - 10)) - 1.19625;
  return [r, g, b].map((x) => Math.min(1, Math.max(0.2, x)) ** 1.6);
}

export function makeSky(stars, tex, quality) {
  const group = new THREE.Group();          // turns with the sky, not the Earth
  const R = 60;

  const milky = new THREE.Mesh(new THREE.SphereGeometry(R * 1.2, 48, 24), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: { t: { value: tex.milky }, gain: { value: 0.08 } },
    vertexShader: 'varying vec3 d; void main() { d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */`
      varying vec3 d; uniform sampler2D t; uniform float gain;
      void main() {
        vec3 n = normalize(d);
        float ra = atan(-n.z, n.x) / 6.2831853;
        float a = 0.5 - ra, b = fract(a + 0.5) - 0.5;
        float u = fwidth(a) < fwidth(b) + 1e-4 ? a : b;
        vec3 c = texture2D(t, vec2(u, asin(clamp(n.y, -1.0, 1.0)) / 3.14159265 + 0.5)).rgb;
        gl_FragColor = vec4(pow(c, vec3(1.25)) * gain, 1.0);
      }`,
  }));
  milky.renderOrder = -10;
  group.add(milky);

  const n = stars.length / 4;
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 4);
  const v = new THREE.Vector3(), rand = rng(7);
  for (let i = 0; i < n; i++) {
    const [ra, dec, mag, bv] = [stars[i * 4], stars[i * 4 + 1], stars[i * 4 + 2], stars[i * 4 + 3]];
    dir(dec, ra, v).multiplyScalar(R);
    pos.set([v.x, v.y, v.z], i * 3);
    const b = Math.pow(10, -0.4 * mag * 0.78);     // a little flatter than real, so faint stars survive
    const c = bvColor(bv);
    col.set([c[0] * b, c[1] * b, c[2] * b, rand()], i * 4);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('col', new THREE.BufferAttribute(col, 4));
  const starMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { dpr: { value: 1 }, gain: { value: 1 } },
    vertexShader: /* glsl */`
      attribute vec4 col; varying vec3 c; uniform float dpr, gain;
      void main() {
        float l = max(col.r, max(col.g, col.b));
        float size = clamp(1.5 + 2.2 * sqrt(l), 1.5, 5.0) * dpr;
        c = col.rgb * gain * 15.0 / (size * size) * dpr * dpr;
        gl_PointSize = size * 1.6;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */`
      varying vec3 c;
      void main() { vec2 p = gl_PointCoord * 2.0 - 1.0; float r = dot(p, p); if (r > 1.0) discard; gl_FragColor = vec4(c * exp(-r * 4.5) * 2.2, 1.0); }`,
  });
  const points = new THREE.Points(g, starMat);
  points.frustumCulled = false;
  points.renderOrder = -9;
  group.add(points);

  // The Moon, at its real place for the date, drawn 2.2 times life size.
  const moonR = 0.0045 * 2.2 * 50;
  const moon = new THREE.Mesh(new THREE.SphereGeometry(moonR, 48, 24), new THREE.ShaderMaterial({
    uniforms: { t: { value: tex.moon }, sun: { value: new THREE.Vector3() } },
    vertexShader: 'varying vec3 n; varying vec2 u; void main() { u = uv; n = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'varying vec3 n; varying vec2 u; uniform sampler2D t; uniform vec3 sun; void main() { float l = pow(max(dot(normalize(n), sun), 0.0), 0.7); gl_FragColor = vec4(texture2D(t, u).rgb * (l * 1.5 + 0.004), 1.0); }',
  }));
  moon.renderOrder = -8;

  // The Sun: a disc for the eye and a camera-facing quad for the glare.
  const D = 55;
  const disc = new THREE.Mesh(new THREE.CircleGeometry(0.0062 * D, 48), new THREE.ShaderMaterial({
    depthWrite: false, transparent: true, blending: THREE.AdditiveBlending,
    uniforms: { c: { value: new THREE.Vector3(1, 1, 1) } },
    vertexShader: 'varying vec2 u; void main() { u = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'varying vec2 u; uniform vec3 c; void main() { float r = length(u); gl_FragColor = vec4(c * 55.0 * smoothstep(1.0, 0.82, r) * (0.65 + 0.35 * sqrt(max(0.0, 1.0 - r * r))), 1.0); }',
  }));
  disc.renderOrder = -7;

  const glare = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    depthTest: false, depthWrite: false, transparent: true, blending: THREE.AdditiveBlending,
    uniforms: { c: { value: new THREE.Vector3() }, at: { value: new THREE.Vector2() }, aspect: { value: 1 }, amt: { value: 0 } },
    vertexShader: 'varying vec2 p; void main() { p = position.xy; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: /* glsl */`
      varying vec2 p; uniform vec3 c; uniform vec2 at; uniform float aspect, amt;
      void main() {
        if (amt < 0.001) discard;
        vec2 A = vec2(aspect, 1.0); vec2 d = (p - at) * A; float r = length(d);
        float a = atan(d.y, d.x);
        // diffraction spikes from a six-bladed aperture, each a bit different
        float sp = pow(abs(cos(a * 3.0 + 0.35)), 240.0) * (0.75 + 0.25 * sin(a * 5.0));
        float fine = pow(abs(cos(a * 41.0 + sin(a * 7.0) * 2.0)), 6.0) * 0.10;
        vec3 o = c * (0.030 / (r * r * 26.0 + 0.020) * 0.26 + (sp * 0.85 + fine) * exp(-r * 4.2) * 0.45 + exp(-r * 1.5) * 0.030);
        // faint reflections between the lens elements, across the frame
        vec2 ax = -at;
        for (int i = 0; i < 4; i++) {
          float k = i == 0 ? 0.42 : i == 1 ? 0.86 : i == 2 ? 1.28 : 1.75;
          float s = i == 0 ? 0.055 : i == 1 ? 0.10 : i == 2 ? 0.040 : 0.17;
          vec3 t = i == 0 ? vec3(0.4, 0.8, 1.0) : i == 1 ? vec3(0.9, 0.5, 0.35) : i == 2 ? vec3(0.5, 1.0, 0.6) : vec3(0.5, 0.5, 1.0);
          vec2 q = (p - (at + ax * k * 1.4)) * A; float l = length(q) / s;
          o += c * t * smoothstep(1.0, 0.86, l) * (0.35 + 0.65 * l * l) * 0.010;
        }
        gl_FragColor = vec4(o * amt, 1.0);
      }`,
  }));
  glare.frustumCulled = false;
  glare.renderOrder = 50;

  const tmp = new THREE.Vector3(), cd = new THREE.Vector3();
  let seen = 0;
  return {
    objects: [group, moon, disc, glare], group, moon, disc, glare, starMat, milky,
    update(s, sun, moonDir, camera, aspect, dpr, dt, exposure) {
      moon.visible = disc.visible = !s.still;            // the light goes round, but the sky behind holds still
      group.rotation.y = -s.gmst * Math.PI / 180;
      group.position.copy(camera.position);
      starMat.uniforms.dpr.value = dpr;
      moon.position.copy(moonDir).multiplyScalar(50).add(camera.position);
      moon.rotation.y = Math.atan2(-moonDir.z, moonDir.x) + Math.PI;
      moon.material.uniforms.sun.value.copy(sun);
      disc.position.copy(sun).multiplyScalar(D).add(camera.position);
      disc.quaternion.copy(camera.quaternion);
      // color and strength of the sun as seen from here, through any air
      const ro = camera.position, b = ro.dot(sun), c = ro.lengthSq();
      const near2 = c - b * b;                         // closest approach to the center, squared
      let T = [1, 1, 1], vis = 1;
      if (b < 0 && near2 < TOP * TOP) {
        const r = Math.sqrt(Math.max(near2, 1));
        T = transmittance(r, 0, 32).map((x) => x * x);   // in and back out
        vis = THREE.MathUtils.smoothstep(Math.sqrt(near2), 0.9965, 1.004);
      }
      disc.material.uniforms.c.value.set(T[0], T[1], T[2]);
      tmp.copy(disc.position).project(camera);
      camera.getWorldDirection(cd);
      const ahead = cd.dot(sun);
      const edge = Math.max(Math.abs(tmp.x), Math.abs(tmp.y));
      const want = ahead > 0 && !s.still ? vis * THREE.MathUtils.smoothstep(1.5 - edge, 0, 0.45) : 0;
      seen += (want - seen) * Math.min(1, dt * 14);
      const u = glare.material.uniforms;
      u.at.value.set(tmp.x, tmp.y); u.aspect.value = aspect; u.amt.value = seen;
      const warm = 0.12;
      u.c.value.set(T[0] + warm * T[0], T[1] + warm * T[0] * 0.6, T[2] + warm * T[0] * 0.25).multiplyScalar(1 / Math.max(0.6, exposure));
      glare.visible = seen > 0.002;
    },
  };
}
