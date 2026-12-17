// Film side: draw in high dynamic range, spread the bright parts like a
// real lens does, then map it down to what a screen can show.
import * as THREE from 'three';

const VS = /* glsl */`
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

// A pixel that went wrong (not a number, or infinite) has all its exponent
// bits set. Testing the bits works everywhere; some compilers drop isnan().
const BROKEN = /* glsl */`
bool broken(vec3 c) { return any(equal(floatBitsToUint(c) & 0x7f800000u, uvec3(0x7f800000u))); }`;

export class Film {
  constructor(renderer, quality) {
    this.r = renderer;
    this.quality = quality;
    this.levels = quality.high ? 7 : 6;
    const rt = (samples, depth) => new THREE.WebGLRenderTarget(4, 4, {
      type: THREE.HalfFloatType, format: THREE.RGBAFormat, samples, depthBuffer: depth,
      minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false,
    });
    this.scene = rt(quality.high ? 4 : 2, true);
    this.chain = Array.from({ length: this.levels }, () => rt(0, false));
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    this.quad.frustumCulled = false;
    const mat = (fragmentShader, uniforms, extra = {}) => new THREE.ShaderMaterial({
      vertexShader: VS, fragmentShader, uniforms, depthTest: false, depthWrite: false, ...extra });
    this.down = mat(/* glsl */`
      varying vec2 vUv; uniform sampler2D t; uniform vec2 px; uniform float first;${BROKEN}
      vec3 s(vec2 o) { vec3 c = texture2D(t, vUv + o * px).rgb; return broken(c) ? vec3(0.0) : clamp(c, 0.0, 60.0); }
      float w(vec3 c) { return 1.0 / (1.0 + max(c.r, max(c.g, c.b))); }
      void main() {
        vec3 a = s(vec2(-2,2)), b = s(vec2(0,2)), c = s(vec2(2,2)), d = s(vec2(-2,0)), e = s(vec2(0)), f = s(vec2(2,0)),
             g = s(vec2(-2,-2)), h = s(vec2(0,-2)), i = s(vec2(2,-2)), j = s(vec2(-1,1)), k = s(vec2(1,1)), l = s(vec2(-1,-1)), m = s(vec2(1,-1));
        vec3 g0 = (j + k + l + m) * 0.25, g1 = (a + b + d + e) * 0.25, g2 = (b + c + e + f) * 0.25, g3 = (d + e + g + h) * 0.25, g4 = (e + f + h + i) * 0.25;
        vec4 ww = vec4(0.125); float w0 = 0.5;
        if (first > 0.5) { w0 *= w(g0); ww *= vec4(w(g1), w(g2), w(g3), w(g4)); }
        vec3 o = g0 * w0 + g1 * ww.x + g2 * ww.y + g3 * ww.z + g4 * ww.w;
        gl_FragColor = vec4(o / (w0 + ww.x + ww.y + ww.z + ww.w), 1.0);
      }`, { t: { value: null }, px: { value: new THREE.Vector2() }, first: { value: 0 } });
    this.up = mat(/* glsl */`
      varying vec2 vUv; uniform sampler2D t; uniform vec2 px; uniform float amt;
      void main() {
        vec3 o = texture2D(t, vUv).rgb * 4.0;
        o += (texture2D(t, vUv + vec2(px.x, 0)).rgb + texture2D(t, vUv - vec2(px.x, 0)).rgb + texture2D(t, vUv + vec2(0, px.y)).rgb + texture2D(t, vUv - vec2(0, px.y)).rgb) * 2.0;
        o += texture2D(t, vUv + px).rgb + texture2D(t, vUv - px).rgb + texture2D(t, vUv + vec2(px.x, -px.y)).rgb + texture2D(t, vUv + vec2(-px.x, px.y)).rgb;
        gl_FragColor = vec4(o / 16.0, amt);
      }`, { t: { value: null }, px: { value: new THREE.Vector2() }, amt: { value: 0.6 } },
      { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
    this.final = mat(/* glsl */`
      varying vec2 vUv;
      uniform sampler2D t, bloom; uniform float exposure, strength, time, fade, aspect, corners; uniform vec2 px, side;${BROKEN}
      // ACES filmic curve (Stephen Hill's fit)
      vec3 aces(vec3 v) {
        v = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777) * v;
        v = (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.4329510) + 0.238081);
        return clamp(mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602) * v, 0.0, 1.0);
      }
      float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
      void main() {
        vec2 c = vUv - 0.5; float r2 = dot(c * vec2(aspect, 1.0), c * vec2(aspect, 1.0));
        vec2 ca = c * r2 * 0.0052 * corners;             // a trace of lens fringing out there too
        vec3 col = vec3(texture2D(t, vUv + ca).r, texture2D(t, vUv).g, texture2D(t, vUv - ca).b);
        vec3 bl = texture2D(bloom, vUv).rgb;
        if (broken(col)) col = bl;                       // never show a hole: use the glow around it
        col = mix(col, bl, strength);
        col *= exposure * (1.0 - corners * smoothstep(0.12, 1.1, r2));        // darker toward the corners
        col = aces(col * 1.2);
        col = max(mix(vec3(dot(col, vec3(0.2126, 0.7152, 0.0722))), col, 1.10), 0.0);
        col = mix(12.92 * col, 1.055 * pow(max(col, 0.0), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, col));
        col *= 1.0 - smoothstep(side.x, side.y, vUv.x);  // black from here on, for a list beside the picture
        float n = hash(gl_FragCoord.xy + fract(time) * 517.0) + hash(gl_FragCoord.yx + fract(time * 1.7) * 311.0) - 1.0;
        col += n * (0.010 + 0.012 * (1.0 - col));        // grain, which also hides banding in the dark
        gl_FragColor = vec4(col * fade, 1.0);
      }`, {
      t: { value: null }, bloom: { value: null }, exposure: { value: 1 }, strength: { value: 0.10 }, time: { value: 0 },
      fade: { value: 1 }, aspect: { value: 1 }, corners: { value: 0.42 }, px: { value: new THREE.Vector2() }, side: { value: new THREE.Vector2(2, 3) } });
  }
  setSize(w, h) {
    this.w = w; this.h = h;
    this.scene.setSize(w, h);
    let x = w, y = h;
    for (const c of this.chain) { x = Math.max(2, x >> 1); y = Math.max(2, y >> 1); c.setSize(x, y); }
    this.final.uniforms.aspect.value = w / h;
  }
  pass(mat, target) {
    this.quad.material = mat;
    this.r.setRenderTarget(target);
    this.r.render(this.quad, this.cam);
  }
  render(scene, camera, time) {
    const r = this.r;
    r.autoClear = false;
    r.setRenderTarget(this.scene);
    r.setClearColor(0x000000, 1);
    r.clear(true, true, false);
    r.render(scene, camera);
    let src = this.scene;
    this.chain.forEach((c, i) => {
      this.down.uniforms.t.value = src.texture;
      this.down.uniforms.px.value.set(1 / src.width, 1 / src.height);
      this.down.uniforms.first.value = i === 0 ? 1 : 0;
      this.pass(this.down, c);
      src = c;
    });
    for (let i = this.levels - 1; i > 0; i--) {
      const a = this.chain[i], b = this.chain[i - 1];
      this.up.uniforms.t.value = a.texture;
      this.up.uniforms.px.value.set(1 / a.width, 1 / a.height);
      this.up.uniforms.amt.value = 0.62;
      this.pass(this.up, b);
    }
    const u = this.final.uniforms;
    u.t.value = this.scene.texture; u.bloom.value = this.chain[0].texture; u.time.value = time;
    this.pass(this.final, null);
  }
}
