// Shared math. World frame is fixed to the Earth: radius 1, +Y is north,
// longitude 0 is +X and 90 E is -Z.
import { Vector3 } from 'three';

export const RAD = Math.PI / 180;
export const KM = 1 / 6371;

export function dir(lat, lon, out = new Vector3()) {
  const c = Math.cos(lat * RAD);
  return out.set(c * Math.cos(lon * RAD), Math.sin(lat * RAD), -c * Math.sin(lon * RAD));
}
export function latLon(v) {
  const l = v.length();
  return { lat: Math.asin(v.y / l) / RAD, lon: Math.atan2(-v.z, v.x) / RAD };
}

// Low-precision solar position (good to about 0.01 degrees), so the
// day/night line is where it really is for the time on the clock.
export function sky(ms) {
  const n = ms / 86400000 + 2440587.5 - 2451545.0;
  const L = (280.460 + 0.9856474 * n) * RAD;
  const g = (357.528 + 0.9856003 * n) * RAD;
  const lam = L + (1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * RAD;
  const eps = (23.439 - 0.0000004 * n) * RAD;
  const ra = Math.atan2(Math.cos(eps) * Math.sin(lam), Math.cos(lam)) / RAD;
  const dec = Math.asin(Math.sin(eps) * Math.sin(lam)) / RAD;
  const gmst = ((280.46061837 + 360.98564736629 * n) % 360 + 360) % 360;
  // Moon (main terms only: good to about half a degree)
  const Lm = (218.316 + 13.176396 * n) * RAD;
  const Mm = (134.963 + 13.064993 * n) * RAD;
  const F = (93.272 + 13.229350 * n) * RAD;
  const lm = Lm + 6.289 * RAD * Math.sin(Mm), bm = 5.128 * RAD * Math.sin(F);
  const mra = Math.atan2(Math.sin(lm) * Math.cos(eps) - Math.tan(bm) * Math.sin(eps), Math.cos(lm)) / RAD;
  const mdec = Math.asin(Math.sin(bm) * Math.cos(eps) + Math.cos(bm) * Math.sin(eps) * Math.sin(lm)) / RAD;
  return { sunLat: dec, sunLon: ra - gmst, gmst, moonLat: mdec, moonLon: mra - gmst };
}

export const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export const mix = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const ease = (t) => { t = clamp(t, 0, 1); return t * t * t * (t * (t * 6 - 15) + 10); };

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
