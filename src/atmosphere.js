// The air. Real constants for Rayleigh scattering, haze and ozone, with
// the height stretched by K so the thin blue line reads at globe scale
// (the density drops by the same factor, so the colors stay right).
import * as THREE from 'three';
import { KM } from './geo.js';

export const K = 1.7;
export const TOP = 1 + K * 100 * KM;
const HR = K * 8 * KM, HM = K * 1.2 * KM;
const BR = [36.96 / K, 86.38 / K, 210.9 / K];
const BM = 28.3 / K, BMS = 25.46 / K;
const BO = [4.14 / K, 11.98 / K, 0.54 / K];

// How much sunlight gets through the air from radius r toward a direction
// whose cosine from straight up is mu.
export function transmittance(r, mu, steps = 48) {
  const b = r * mu, c = r * r - TOP * TOP;
  const len = -b + Math.sqrt(Math.max(0, b * b - c));
  let dr = 0, dm = 0, doz = 0;
  const ds = len / steps;
  for (let i = 0; i < steps; i++) {
    const t = (i + 0.5) * ds;
    const h = Math.max(0, Math.sqrt(r * r + t * t + 2 * r * t * mu) - 1);
    dr += Math.exp(-h / HR) * ds;
    dm += Math.exp(-h / HM) * ds;
    doz += Math.max(0, 1 - Math.abs(h - K * 25 * KM) / (K * 15 * KM)) * ds;
  }
  return [0, 1, 2].map((i) => Math.exp(-(BR[i] * dr + BM * dm + BO[i] * doz)));
}

export function makeLUT() {
  const W = 256, H = 64, data = new Uint16Array(W * H * 4);
  const half = THREE.DataUtils.toHalfFloat;
  for (let y = 0; y < H; y++) {
    const v = y / (H - 1), r = 1 + v * v * (TOP - 1);
    const muh = -Math.sqrt(Math.max(0, 1 - 1 / (r * r)));
    for (let x = 0; x < W; x++) {
      const u = x / (W - 1), mu = muh + u * u * (1 - muh);
      const T = transmittance(r, mu, 40), o = (y * W + x) * 4;
      data[o] = half(T[0]); data[o + 1] = half(T[1]); data[o + 2] = half(T[2]); data[o + 3] = half(1);
    }
  }
  const t = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, THREE.HalfFloatType);
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

const f = (x) => x.toFixed(6);
export const ATMO_GLSL = /* glsl */`
const float PI = 3.14159265359;
const float KM = ${f(KM)};
const float STRETCH = ${f(K)};
const float RTOP = ${f(TOP)};
const float HR = ${f(HR)};
const float HM = ${f(HM)};
const vec3 BR = vec3(${BR.map(f).join(',')});
const float BMS = ${f(BMS)};
const float BME = ${f(BM)};
const vec3 BO = vec3(${BO.map(f).join(',')});
uniform sampler2D uTrans;
#ifdef OWN_SUN
vec3 uSun;
#else
uniform vec3 uSun;
#endif
uniform float uSunE;
uniform float uTime;

vec3 toSun(float r, float mu) {
  float muh = -sqrt(max(0.0, 1.0 - 1.0 / (r * r)));
  float u = sqrt(clamp((mu - muh) / (1.0 - muh), 0.0, 1.0));
  float v = sqrt(clamp((r - 1.0) / (RTOP - 1.0), 0.0, 1.0));
  vec3 T = texture(uTrans, vec2(u * 255.0 / 256.0 + 0.5 / 256.0, v * 63.0 / 64.0 + 0.5 / 64.0)).rgb;
  return T * smoothstep(-0.012, 0.006, mu - muh);
}
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }

// Light scattered toward the eye between t0 and t1. focus says where the
// air is thickest along the ray: 1 at the far end (looking at the ground),
// 0 in the middle (looking along the edge of the Earth).
vec3 scatter(vec3 ro, vec3 rd, float t0, float t1, float focus, int N, float jitter, out vec3 T) {
  float mu = dot(rd, uSun);
  float pR = 3.0 / (16.0 * PI) * (1.0 + mu * mu);
  const float g = 0.78;
  float pM = 3.0 / (8.0 * PI) * ((1.0 - g * g) * (1.0 + mu * mu)) / ((2.0 + g * g) * pow(1.0 + g * g - 2.0 * g * mu, 1.5));
  vec3 od = vec3(0.0), sR = vec3(0.0), sM = vec3(0.0), sA = vec3(0.0);
  float prev = t0, len = t1 - t0;
  for (int i = 0; i < N; i++) {
    float s = (float(i) + 1.0) / float(N);
    float e = focus > 0.5 ? 1.0 - (1.0 - s) * (1.0 - s)
                          : 0.5 + 0.5 * sign(s - 0.5) * pow(abs(2.0 * s - 1.0), 1.7);
    float next = t0 + len * e, ds = next - prev;
    vec3 p = ro + rd * (prev + ds * jitter);
    prev = next;
    float r = length(p), h = max(0.0, r - 1.0);
    float dR = exp(-h / HR) * ds, dM = exp(-h / HM) * ds;
    float dO = max(0.0, 1.0 - abs(h - STRETCH * 25.0 * KM) / (STRETCH * 15.0 * KM)) * ds;
    vec3 ext = BR * dR + BME * dM + BO * dO;
    vec3 Tv = exp(-(od + 0.5 * ext));
    float mus = dot(p, uSun) / r;
    vec3 Ts = toSun(r, mus);
    sR += Tv * Ts * dR;
    sM += Tv * Ts * dM;
    // light that bounced more than once: soft, blue, and reaches past dusk
    sA += Tv * (dR * BR * vec3(0.62, 0.80, 1.0) + dM * BMS * 0.5) * exp(-max(0.0, 0.16 - mus) * 17.0) * 0.016;
    // the faint green line of the night sky, about 95 km up
    float gl = (h - STRETCH * 92.0 * KM) / (STRETCH * 4.0 * KM);
    sA += vec3(0.24, 0.36, 0.17) * exp(-gl * gl) * ds * 0.030;
    od += ext;
  }
  T = exp(-od);
  return uSunE * (BR * pR * sR + BMS * pM * sM + sA);
}
`;
