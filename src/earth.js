// The Earth: one shader does the ground, sea, city lights, clouds and the
// air in front of them, so they all agree on where the sun is.
import * as THREE from 'three';
import { ATMO_GLSL, TOP, makeLUT } from './atmosphere.js';
import { flatU } from './flat.js';

const NOISE = /* glsl */`
float h31(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float vnoise(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h31(i), h31(i + vec3(1,0,0)), f.x), mix(h31(i + vec3(0,1,0)), h31(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(h31(i + vec3(0,0,1)), h31(i + vec3(1,0,1)), f.x), mix(h31(i + vec3(0,1,1)), h31(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm(vec3 p) { float a = 0.5, s = 0.0; for (int i = 0; i < OCT; i++) { s += a * vnoise(p); p = p * 2.03 + 11.7; a *= 0.5; } return s; }
`;

// Light from the ground, and the clouds over it, toward V, before the air gets
// in the way. P is the spot on the ground and C the spot in the cloud deck.
// Without CLOUDS it's the ground alone, for the map.
const GROUND = /* glsl */`
uniform sampler2D uDay, uNight, uNormal, uWater, uDayIn, uNightIn;
uniform float uNightGain;
uniform vec3 uMoon, uServer;
uniform vec4 uFlash;
${ATMO_GLSL}
${NOISE}
vec2 llUV(vec3 n) {
  float a = atan(-n.z, n.x) / (2.0 * PI);
  float b = fract(a + 1.0);
  // pick whichever wrap has no jump here, or the date line shows
  float u = fwidth(a) < fwidth(b) + 1e-4 ? a : b;
  return vec2(u + 0.5, asin(clamp(n.y, -1.0, 1.0)) / PI + 0.5);
}
#ifdef CLOUDS
uniform sampler2D uCloud; uniform float uDrift;
const float RC = 1.0 + STRETCH * 9.0 * KM;            // how high the clouds are
vec3 spinY(vec3 v, float a) { float c = cos(a), s = sin(a); return vec3(c * v.x + s * v.z, v.y, -s * v.x + c * v.z); }
float cloudAt(vec3 n, float bias) {
  return texture(uCloud, llUV(spinY(n, uDrift)), bias).r;
}
#endif
vec3 ground(vec3 P, vec3 C, vec3 V) {
  vec3 N0 = normalize(P);
  vec2 uv = llUV(N0);
  float px = length(fwidth(N0));                 // ground size of a pixel

  vec3 E = normalize(vec3(N0.z, 0.0, -N0.x)), Nn = cross(N0, E);
  vec3 day = texture(uDay, uv).rgb;
  float night = texture(uNight, uv).r;
  float water = texture(uWater, uv).r;

  // sharper imagery around the server: 20 degrees square
  vec2 ll = vec2(uv.x * 360.0 - 180.0, uv.y * 180.0 - 90.0);
  if (ll.x > 180.0) ll.x -= 360.0;
  vec2 q = (ll - vec2(-127.0, 25.0)) / 20.0;
  vec2 ed = smoothstep(vec2(0.0), vec2(0.09), q) * smoothstep(vec2(0.0), vec2(0.09), 1.0 - q);
  float inset = ed.x * ed.y;
  vec2 qc = clamp(q, 0.0, 1.0);
  vec3 dIn = texture(uDayIn, qc).rgb; float nIn = texture(uNightIn, qc).r;
  day = mix(day, dIn, inset);
  night = mix(night, nIn, inset);

  vec3 nm = texture(uNormal, uv).xyz * 2.0 - 1.0;
  nm.xy *= mix(1.0, 0.0, water);
  // break up the flat look when close to the ground
  float near = smoothstep(0.004, 0.0004, px);
  if (near > 0.0) {
    float g1 = fbm(N0 * 900.0) - 0.5;
    day *= 1.0 + g1 * 0.35 * near * (1.0 - water);
  }
  vec3 N = normalize(E * nm.x + Nn * nm.y + N0 * max(nm.z, 0.2));

  float mu = dot(N0, uSun);
  vec3 Ts = toSun(1.0005, mu);
  float lit = max(0.0, dot(N, uSun)) * smoothstep(-0.02, 0.05, mu);
  vec3 amb = vec3(0.30, 0.50, 1.0) * 0.075 * smoothstep(-0.16, 0.45, mu);

  float dens = 0.0, fine = 0.5, ca = 0.0, sh = 1.0;
#ifdef CLOUDS
  dens = cloudAt(C, 0.0);
  vec3 cw = spinY(C, uDrift);
  float nearC = smoothstep(0.006, 0.0006, px);
  float det = fbm(cw * 60.0 + fbm(cw * 23.0) * 2.0);
  if (nearC > 0.0) fine = fbm(cw * 420.0 + det * 2.0);
  dens = clamp(dens + (det - 0.48) * 0.34 * smoothstep(0.04, 0.4, dens) * (1.0 - 0.5 * dens) + (fine - 0.48) * 0.42 * nearC * smoothstep(0.05, 0.35, dens) * (1.0 - 0.6 * dens), 0.0, 1.0);
  ca = 1.0 - exp(-dens * dens * 3.6 - dens * 0.35);   // thin cloud lets the ground through

  // shadow of the clouds on the ground, along the sun's direction
  float slant = (RC - 1.0) / max(mu, 0.10);
  vec3 Sh = normalize(P + uSun * slant);
  sh = 1.0 - 0.72 * smoothstep(0.10, 0.85, cloudAt(Sh, 1.2)) * smoothstep(-0.02, 0.1, mu);
#endif

  // ground
  vec3 alb = day * 1.12;
  vec3 sea = day * vec3(0.72, 0.88, 1.0) + vec3(0.0012, 0.0045, 0.0105);
  alb = mix(alb, sea, water);
  vec3 col = alb / PI * (Ts * lit * sh + amb);

  // sun glint: the sea is a rough mirror
  if (water > 0.02 && mu > -0.05) {
    vec3 w1 = vec3(vnoise(N0 * 260.0 + uTime * 0.05), vnoise(N0 * 260.0 + 37.0), vnoise(N0 * 260.0 + 71.0)) - 0.5;
    float patchy = fbm(N0 * 14.0 + 5.0);
    vec3 Nw = normalize(N0 + w1 * 0.05);
    vec3 H = normalize(V + uSun);
    float nh = max(dot(Nw, H), 0.0), nv = clamp(dot(N0, V), 0.04, 1.0), nl = max(mu, 0.0);
    float a = mix(0.20, 0.34, patchy), a2 = a * a, dd = nh * nh * (a2 - 1.0) + 1.0;
    float D = a2 / (PI * dd * dd);
    float F = 0.02 + 0.98 * pow(1.0 - clamp(dot(V, H), 0.0, 1.0), 5.0);
    float G = nl * nv / ((nl * (1.0 - a * 0.5) + a * 0.5) * (nv * (1.0 - a * 0.5) + a * 0.5));
    col += water * Ts * sh * min(D * F * G / (4.0 * nv), 3.0) * GLINT;
    float Fs = 0.02 + 0.5 * pow(1.0 - nv, 5.0);
    col += water * Fs * amb * 1.2;
  }
  col *= uSunE;

  // cities after dark, softened where cloud covers them
  float dark = 1.0 - smoothstep(-0.13, 0.03, mu);
  float glow = night * (1.0 - 0.80 * ca);
  vec3 warm = mix(vec3(1.0, 0.56, 0.22), vec3(1.0, 0.83, 0.60), smoothstep(0.15, 0.9, night));
  col += warm * (glow * 0.35 + glow * glow * 1.9) * dark * uNightGain;
  // moonlight and starlight, barely there
  float moonl = max(0.0, dot(N0, uMoon));
  col += (alb * 0.5 + vec3(0.0006, 0.0012, 0.0024)) * (0.022 + 0.17 * moonl) * vec3(0.55, 0.75, 1.15) * dark * uNightGain;

#ifdef CLOUDS
  // cloud light: sun through the air, self shadow, and a soft top
  float muc = dot(C, uSun);
  vec3 Tc = toSun(RC, muc);
  float s1 = cloudAt(normalize(C + uSun * 0.0035), 0.5), s2 = cloudAt(normalize(C + uSun * 0.009), 1.5);
  float self = exp(-max(0.0, (s1 + s2) * 0.5 - dens * 0.7) * mix(2.0, 0.7, smoothstep(0.1, 0.7, muc)));
  float relief = clamp(1.0 + (cloudAt(C, 0.8) - s1) * mix(2.2, 0.7, smoothstep(0.1, 0.8, muc)), 0.5, 1.5);
  float cl = smoothstep(-0.06, 0.30, muc) * (0.30 + 0.70 * max(muc, 0.0));
  vec3 cc = 1.02 / PI * uSunE * (Tc * cl * self * relief * (0.82 + 0.18 * fine) + amb * 1.3);
  float darkc = 1.0 - smoothstep(-0.15, 0.02, muc);
  cc += (vec3(0.52, 0.72, 1.1) * (0.0030 + 0.052 * max(0.0, dot(C, uMoon)) * (0.35 + 0.65 * fine) * clamp(1.0 + (dens - cloudAt(normalize(C + uMoon * 0.004), 0.5)) * 1.8, 0.3, 1.7)) + warm * texture(uNight, uv, 4.0).r * 0.16) * darkc * uNightGain;
  // lightning in the thick tropical clouds
  vec3 cell = floor(cw * 34.0); float tick = floor(uTime * 9.0);
  float bolt = step(0.9985, h31(cell + tick * 0.37)) * h31(cell * 1.7 + tick);
  vec3 mid = fract(cw * 34.0) - 0.5; bolt *= 1.7 * exp(-dot(mid, mid) * 24.0);      // a glow, not a square
  cc += vec3(0.75, 0.82, 1.0) * bolt * smoothstep(0.55, 0.95, dens) * darkc * smoothstep(0.62, 0.35, abs(C.y)) * 0.55 * (0.4 + fine);
  col = mix(col, cc, ca * 0.97);
#endif

  // light thrown on the ground by hits on the shield
  float sd = distance(N0, uServer);
  col += uFlash.rgb * uFlash.a * exp(-sd * sd * 160.0) * (0.02 + alb * 1.5 + ca * 0.22 * (0.25 + 1.1 * fine) * (0.4 + dens));
  return col;
}
`;

export function makeEarth(tex, quality) {
  const uniforms = {
    uTrans: { value: makeLUT() },
    uSun: { value: new THREE.Vector3(1, 0, 0) },
    uSunE: { value: Math.PI * 1.35 },
    uTime: { value: 0 },
    uDay: { value: tex.day }, uNight: { value: tex.night }, uCloud: { value: tex.clouds },
    uNormal: { value: tex.normal }, uWater: { value: tex.water },
    uDayIn: { value: tex.dayInset }, uNightIn: { value: tex.nightInset },
    uDrift: { value: 0 },
    uNightGain: { value: 1 },
    uMoon: { value: new THREE.Vector3(0, 1, 0) },
    uServer: { value: new THREE.Vector3() },
    uFlash: { value: new THREE.Vector4() },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    defines: { OCT: quality.high ? 5 : 3, STEPS: quality.high ? 14 : 8, GLINT: '1.0', CLOUDS: 1 },
    vertexShader: /* glsl */`
      varying vec3 vP;
      void main() { vP = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */`
      varying vec3 vP;
      ${GROUND}
      float sphere(vec3 ro, vec3 rd, float r) {
        float b = dot(ro, rd), c = dot(ro, ro) - r * r, d = b * b - c;
        return d < 0.0 ? -1.0 : -b - sqrt(d);
      }
      void main() {
        vec3 ro = cameraPosition, rd = normalize(vP - ro);
        float tg = sphere(ro, rd, 1.0);
        vec3 P = tg > 0.0 ? ro + rd * tg : vP;
        if (tg < 0.0) tg = length(vP - ro);
        // the clouds are a real shell above the ground, so they slide over it
        vec3 col = ground(P, normalize(ro + rd * max(sphere(ro, rd, RC), 0.0)), -rd);

        // and the air between here and the camera
        float b = dot(ro, rd), dd2 = b * b - dot(ro, ro) + RTOP * RTOP;
        float t0 = max(0.0, -b - sqrt(max(dd2, 0.0)));
        vec3 T; vec3 L = scatter(ro, rd, t0, tg, 1.0, STEPS, 0.35 + 0.3 * ign(gl_FragCoord.xy), T);
        gl_FragColor = vec4(col * T + L, 1.0);
      }`,
  });
  const seg = quality.high ? 384 : 224;
  const earth = new THREE.Mesh(new THREE.SphereGeometry(1, seg, seg / 2), mat);
  earth.renderOrder = 0;

  const air = new THREE.Mesh(
    new THREE.SphereGeometry(TOP * 1.002, 192, 96),
    new THREE.ShaderMaterial({
      uniforms: { uTrans: uniforms.uTrans, uSun: uniforms.uSun, uSunE: uniforms.uSunE, uTime: uniforms.uTime },
      defines: { STEPS: quality.high ? 26 : 16 },
      side: THREE.BackSide, transparent: true, depthWrite: false,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: /* glsl */`
        varying vec3 vP;
        void main() { vP = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */`
        varying vec3 vP;
        ${ATMO_GLSL}
        void main() {
          vec3 ro = cameraPosition, rd = normalize(vP - ro);
          float b = dot(ro, rd), c = dot(ro, ro), d = b * b - c + RTOP * RTOP;
          if (d <= 0.0) discard;
          float t0 = max(0.0, -b - sqrt(d)), t1 = -b + sqrt(d);
          float g = b * b - c + 1.0;
          float focus = 0.0;
          if (g > 0.0 && b < 0.0) { t1 = -b - sqrt(g); focus = 1.0; }
          vec3 T; vec3 L = scatter(ro, rd, t0, t1, focus, STEPS, 0.35 + 0.3 * ign(gl_FragCoord.xy), T);
          gl_FragColor = vec4(L, 1.0 - dot(T, vec3(0.3, 0.5, 0.2)));
        }`,
    }));
  air.renderOrder = 1;

  // The same ground, laid out flat and seen from straight above, under a clear sky
  const { uSun, ...shared } = uniforms;
  const sheet = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms: { ...shared, uSunAt: uSun, uAll: { value: 0 }, uView: flatU.uView, uEdge: flatU.uEdge, uLon: flatU.uLon },
    defines: { OWN_SUN: 1, OCT: quality.high ? 5 : 3, STEPS: quality.high ? 8 : 5, GLINT: '0.45' },
    depthTest: false, depthWrite: false,
    vertexShader: /* glsl */`
      varying vec2 vM; uniform vec4 uView; uniform vec2 uEdge;
      void main() { vM = uView.xy + position.xy * uView.zw; vM.y = clamp(vM.y, uEdge.y, uEdge.x); gl_Position = vec4((vM - uView.xy) / uView.zw, 0.0, 1.0); }`,
    fragmentShader: /* glsl */`
      varying vec2 vM; uniform vec3 uSunAt; uniform float uAll, uLon; uniform vec2 uEdge;
      ${GROUND}
      void main() {
        float lon = vM.x + uLon, c = 1.0 / cosh(vM.y);
        vec3 N = vec3(c * cos(lon), tanh(vM.y), -c * sin(lon)), E = vec3(-sin(lon), 0.0, -cos(lon));
        // daylight everywhere: each place has the sun high to its northwest, the way maps are shaded
        uSun = normalize(mix(uSunAt, N * 0.82 - E * 0.36 + cross(N, E) * 0.44, uAll));
        vec3 col = ground(N, N, N);
        vec3 T, L = scatter(N * RTOP, -N, 0.0, RTOP - 1.0, 1.0, STEPS, 0.35 + 0.3 * ign(gl_FragCoord.xy), T);
        vec2 in_ = vec2(uEdge.x - vM.y, vM.y - uEdge.y) / (fwidth(vM.y) * 8.0); float edge = clamp(min(in_.x, in_.y), 0.0, 1.0);
        gl_FragColor = vec4((col * T + L) * edge, 1.0);
      }`,
  }));
  sheet.frustumCulled = false; sheet.visible = false;
  return { earth, air, sheet, uniforms };
}
