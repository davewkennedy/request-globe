// Flat Earth: the whole world at once, on a Mercator map with the server in
// the middle. Map units are radians. Across is longitude east of the server,
// and up is latitude, stretched the way Mercator does it.
import * as THREE from 'three';
import { RAD, clamp, mix, smooth, dir } from './geo.js';

const TAU = Math.PI * 2;
const merc = (lat) => Math.asinh(Math.tan(lat * RAD));
const TOP = merc(80), BOTTOM = merc(-62), CLOSEST = 16, TALL = 1.45;
const around = (x) => x - TAU * Math.floor(x / TAU + 0.5);                 // the same spot, at most half a world away

// The shield stands up from the map, seen from 35 degrees above the ground
const TILT = 35 * RAD, SQUASH = Math.sin(TILT);

// What every shader needs to know to draw on the map
export const flatU = {
  uFlat: { value: 0 }, uShift: { value: 0 }, uLon: { value: 0 }, uRing: { value: 1 },
  uSpot: { value: new THREE.Vector4(0, 0, 0.039, SQUASH) },                // the server, the shield's size, and how far it leans
  uEast: { value: new THREE.Vector3() }, uNorth: { value: new THREE.Vector3() },
  uEye: { value: new THREE.Vector4() },                                    // toward the viewer, and how faint the shield's lines get
  uView: { value: new THREE.Vector4(0, 0, 1, 1) }, uEdge: { value: new THREE.Vector2(TOP, BOTTOM) },
};
export const FLAT_GLSL = /* glsl */`
uniform float uFlat, uShift, uLon, uRing; uniform vec4 uSpot; uniform vec3 uEast, uNorth;
vec2 onMap(vec3 n) {
  float y = clamp(n.y, -0.9962, 0.9962), x = atan(-n.z, n.x) - uLon;
  return vec2(x - 6.2831853 * floor(x / 6.2831853 + 0.5), 0.5 * log((1.0 + y) / (1.0 - y)));
}
// where a point ends up on screen: on the globe, or on the map
vec4 seen(vec3 p) { if (uFlat > 0.5) p.x += uShift; return projectionMatrix * viewMatrix * vec4(p, 1.0); }
// something standing at the server, sized in map units
vec3 standing(vec3 q, vec3 up) { return vec3(uSpot.x + dot(q, uEast), uSpot.y + dot(q, uNorth) * uSpot.w + dot(q, up) * sqrt(1.0 - uSpot.w * uSpot.w), 0.0); }
`;

// The path of a request on the map: a plain bow, always over the top.
// (The real route would go over the Arctic and off the top of the screen.)
export const BOW_GLSL = /* glsl */`
vec3 bow(vec2 a, vec2 b, float t, float seed) {
  vec2 d = b - a; float L = max(length(d), 1e-5); vec2 p = vec2(-d.y, d.x) / L; if (d.x < 0.0) p = -p;
  return vec3(a + d * t + p * L * (0.14 + 0.12 * seed) * 4.0 * t * (1.0 - t), 0.0);
}
`;
export function bow(a, b, t, seed, out) {
  const dx = b.x - a.x, dy = b.y - a.y, k = (0.14 + 0.12 * seed) * 4 * t * (1 - t) * (dx < 0 ? -1 : 1);
  return out.set(a.x + dx * t - dy * k, a.y + dy * t + dx * k, 0);
}

export class FlatMap {
  constructor(server) {
    this.cam = new THREE.Camera();
    this.lon = server.lon * RAD; this.spot = new THREE.Vector3(0, merc(server.lat), 0);
    this.S = dir(server.lat, server.lon); this.E = new THREE.Vector3(0, 1, 0).cross(this.S).normalize(); this.N = new THREE.Vector3().crossVectors(this.S, this.E);
    this.eye = this.S.clone().multiplyScalar(SQUASH).addScaledVector(this.N, -Math.cos(TILT));
    flatU.uLon.value = this.lon; flatU.uEast.value.copy(this.E); flatU.uNorth.value.copy(this.N);
    this.want = null; this.now = null;                                     // the middle of the view, and map units per pixel
    this.vel = { x: 0, y: 0 }; this.held = false; this.rest = 0; this.twins = []; this.R = 0.039;
  }
  // The map repeats sideways, so what's drawn on it has to as well
  repeat(meshes) {
    return [-TAU, TAU].flatMap((side) => {
      const uShift = { value: side };
      return meshes.map((mesh) => {
        const m = mesh.material.clone(); m.uniforms = { ...mesh.material.uniforms, uShift };
        const t = new THREE.Mesh(mesh.geometry, m); t.frustumCulled = false; t.renderOrder = mesh.renderOrder; t.visible = false;
        this.twins.push({ t, side }); return t;
      });
    });
  }
  hide() { for (const { t } of this.twins) t.visible = false; }

  // w is the part of the window the map gets, from the left. A list beside the
  // map takes the rest of W, the whole window.
  setSize(w, h, W = w) {
    const zoom = this.want ? this.full / this.want.u : 1;
    this.w = w; this.h = h; this.W = W; this.full = Math.max(TAU / w, 3 / h);          // the whole way around, or as much as a wide window needs
    // On a tall screen the whole world is only a thin strip, so start closer:
    // enough to fill the space between the controls, with Europe and Japan still in.
    // On a phone the counts are two rows above the timeline: keep the map above them.
    const over = 100, under = w <= 640 ? clamp(h * 0.375, 285, 315) : 240, H = (TOP - BOTTOM) / this.full;
    this.start = H < h ? clamp((h - over - under) / H, 1, TALL) : 1;
    const spare = Math.max(0, h - H * this.start), up = Math.min(spare, under - over) / 2;
    this.above = spare / 2 - up; this.below = spare / 2 + up;              // what that leaves empty above and below the map, in pixels
    if (!this.want || this.fresh) this.home(); else { this.want.u = this.full / zoom; this.keep(this.want); }
    this.now = { ...this.want };
  }
  home() { this.want = this.keep({ x: 0, y: merc(78) - this.h * this.full / 2, u: this.full / this.start }); this.vel.x = this.vel.y = 0; this.fresh = true; }
  // to remember it by: a zoom of 0 means nobody has moved it
  get() { return this.fresh ? [0, 0, 0] : [this.want.x, this.want.y, this.full / this.want.u]; }
  set([x, y, zoom]) {
    this.home();
    if (zoom > 1.001 || (zoom && (this.start === 1 || Math.abs(x) > 0.001))) { this.want = this.keep({ x, y, u: zoom > 1.001 ? this.full / zoom : this.want.u }); this.fresh = false; }
    this.now = { ...this.want };
  }
  // Stay on the map: no closer than its detail, no farther than the whole world,
  // and no more empty space above and below than at the start. A map smaller
  // than at the start goes in the middle of where that was.
  keep(s) {
    s.u = clamp(s.u, this.full / CLOSEST, this.full);
    const H = (TOP - BOTTOM) / s.u, room = this.h - this.above - this.below, top = this.h / 2 - (TOP - s.y) / s.u;       // its height and its top edge, in pixels
    s.y = TOP - (this.h / 2 - (H <= room ? this.above + (room - H) / 2 : clamp(top, this.h - this.below - H, this.above))) * s.u;
    return s;
  }

  drag(dx, dy) {
    const w = this.want; w.x -= dx * w.u; w.y += dy * w.u; this.keep(w); this.rest = 0; this.fresh = false;
    this.vel.x = mix(this.vel.x, -dx * w.u * 60, 0.4); this.vel.y = mix(this.vel.y, dy * w.u * 60, 0.4);
  }
  // what's under the pointer stays under it
  zoom(f, px, py) {
    const w = this.want, ax = Math.min(px, this.w) - this.w / 2, ay = this.h / 2 - py, X = w.x + ax * w.u, Y = w.y + ay * w.u;
    w.u = clamp(w.u * f, this.full / CLOSEST, this.full); w.x = X - ax * w.u; w.y = Y - ay * w.u;
    this.keep(w); this.vel.x = this.vel.y = 0; this.fresh = false;
  }

  update(dt) {
    const n = this.now, w = this.want, v = this.vel;
    if (this.held) { if ((this.rest += dt) > 0.08) v.x = v.y = 0; }        // a hand that rests before letting go means stop
    else { w.x += v.x * dt; w.y += v.y * dt; this.keep(w); const k = Math.exp(-dt * 4.5); v.x *= k; v.y *= k; }
    const a = this.held ? 1 : 1 - Math.exp(-dt * 14); for (const j of ['x', 'y', 'u']) n[j] = mix(n[j], w[j], a);
    const lap = n.x - around(n.x); n.x -= lap; w.x -= lap;
    // the middle of the window, which is off to the right of the map's when there's a list beside it
    const hw = this.W * n.u / 2, hh = this.h * n.u / 2, z = this.full / n.u, half = this.w * n.u / 2, x = n.x - half + hw;
    flatU.uView.value.set(x, n.y, hw, hh);
    // line widths are worked out from distance, so stand in for one
    const D = mix(3.0, 0.9, smooth(0, 1, Math.log(z) / Math.log(CLOSEST)));
    this.cam.projectionMatrix.set(D / hw, 0, 0, -D * x / hw, 0, D / hh, 0, -D * n.y / hh, 0, 0, 0, 0, 0, 0, 0, D);
    this.cam.projectionMatrixInverse.identity();                           // it has none, and nothing here needs it
    // the shield grows as you zoom in, but not as fast as the map does
    this.R = clamp(this.w / 132, 8, 16) * Math.pow(z, 0.7) * n.u;
    flatU.uSpot.value.set(this.spot.x, this.spot.y, this.R, SQUASH);
    flatU.uEye.value.set(this.eye.x, this.eye.y, this.eye.z, mix(0.6, 1, smooth(1, 5, z)));
    flatU.uRing.value = Math.max(1, 9 * n.u / 0.022);
    for (const { t, side } of this.twins) t.visible = side > 0 ? n.x + half > Math.PI + 0.02 : n.x - half < -Math.PI - 0.02;
  }

  // a place on Earth to the map
  from(p, out = new THREE.Vector3()) { const y = clamp(p.y, -0.9962, 0.9962); return out.set(around(Math.atan2(-p.z, p.x) - this.lon), Math.atanh(y), 0); }
  // the map to the screen, taking the copy nearest the middle of the view
  toScreen(p, out) { const n = this.now; out.x = this.w / 2 + around(p.x - n.x) / n.u; out.y = this.h / 2 - (p.y - n.y) / n.u; return out; }

  inShield(p) { const x = p.x - this.spot.x, y = p.y - this.spot.y, r = this.R; return y >= 0 ? x * x + y * y < r * r : x * x + (y / SQUASH) ** 2 < r * r; }
  // the point on the real shield that a hit at this place on the map stands for
  onShield(p, out) {
    const x = (p.x - this.spot.x) / this.R, y = (p.y - this.spot.y) / this.R;
    out.copy(this.S).addScaledVector(this.E, x);
    return y >= 0 ? out.addScaledVector(this.N, y * SQUASH).addScaledVector(this.S, y * Math.cos(TILT)) : out.addScaledVector(this.N, y / SQUASH);
  }
}
