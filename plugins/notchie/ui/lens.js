// TwinDesk plugins, Notchie. GPL-3.0, see LICENSE.
// Liquid glass, drawn on the graphics card: what is behind Notchie (one small picture, notch.js) seen through a thick piece of glass. In the
// middle it is clear; towards its rim, round as a lens, it bends what is behind it, a little more for blue than for red; and light
// runs along the rim, strongest where it comes from and across from there. Drawn as the shape moves, and not while it is still.
'use strict';

const LENS = `precision highp float;
uniform sampler2D sharp, soft; uniform vec2 S, O, P; uniform vec4 F, tint; uniform float R, K, H, frost, light, from, to, dyn, side;
vec3 at(sampler2D t, vec2 p) { return texture2D(t, clamp((p - O) / P, .002, .998)).rgb; }
vec3 see(vec2 p, float f) { return mix(at(sharp, p), at(soft, p), f); }
void main() {
  vec2 p = vec2(gl_FragCoord.x, H - gl_FragCoord.y) / K;
  vec2 lo = -F.xy * 90., hi = S + F.zw * 90., half2 = (hi - lo) * .5, c = p - (lo + hi) * .5; // flat at the edge of the screen: it goes on there
  float r = min(R, min(half2.x, half2.y)); vec2 q = abs(c) - half2 + r, o = max(q, 0.);
  float d = r - length(o) - min(max(q.x, q.y), 0.); // how far in from the rim
  vec2 n = sign(c) * (q.x > 0. && q.y > 0. ? normalize(o + 1e-4) : q.x > q.y ? vec2(1., 0.) : vec2(0., 1.));
  // The rim gathers what is further in, and lets go of it softly; along a side it leans towards the middle, so straight lines flow.
  float B = min(34., min(S.x, S.y) * .55), x = clamp(d / B, 0., 1.), w = 1. - x * x * (3. - 2. * x);
  vec2 lean = c / half2, dir = normalize(n + lean * .55 * (1. - abs(n)));
  vec2 bend = dir * w * B * 1.55;
  float f = frost * (.35 + .65 * smoothstep(.1, 1., x));
  vec3 v = vec3(see(p - bend * .93, f).r, see(p - bend, f).g, see(p - bend * 1.07, f).b);
  float l = dot(v, vec3(.3, .59, .11)); v = clamp(mix(vec3(l), v, 1.5) * mix(1., 1.1, dyn), 0., 1.);
  v = mix(v, tint.rgb, tint.a);
  float e = dot(n, normalize(vec2(-1., -1.3))), line = smoothstep(1.6, .2, d), lit = line * (.3 + .6 * e * e) + exp(-d / 3.) * .2 + exp(-d / 9.) * .1 * e * e;
  v += (1. - v) * lit * light;
  float g = side < .5 ? p.y / S.y : side < 1.5 ? 1. - p.y / S.y : side < 2.5 ? p.x / S.x : 1. - p.x / S.x, k = clamp((g - from) / max(to - from, .001), 0., 1.);
  v *= k * k * (3. - 2. * k); // Dynamic glass: out of black
  gl_FragColor = vec4(v, 1.);
}`;

// The same without the graphics card (none, an old driver, or it restarted): the shader above in plain numbers, into px (RGBA, w × h).
// q: points of the glass per pixel; a, z: what is behind it, sharp and soft, {data, width, height}; n: tint r g b a, frost, light, from, to
function paintLens(px, w, h, q, b, pic, flat, side, n, dyn, a, z) {
  const A = a.data, Z = z.data, aw = a.width, ah = a.height, kx = aw / pic.w, ky = ah / pic.h, [tr, tg, tb, ta, frost, light, from, to] = n;
  const x0 = -flat[0] * 90, y0 = -flat[1] * 90, hx = (b.w + flat[2] * 90 - x0) / 2, hy = (b.h + flat[3] * 90 - y0) / 2, R = Math.min(b.r, hx, hy), B = Math.min(34, Math.min(b.w, b.h) * 0.55), span = Math.max(to - from, 0.001), melt = to > 0;
  const see = (x, y, c, f) => { // between four pixels
    const u = Math.min(aw - 1.001, Math.max(0, (x - pic.x) * kx - 0.5)), v = Math.min(ah - 1.001, Math.max(0, (y - pic.y) * ky - 0.5)), i = u | 0, j = v | 0, s = u - i, t = v - j, o = (j * aw + i) * 4 + c, l = aw * 4;
    const m = (1 - s) * (1 - t), e = s * (1 - t), g = (1 - s) * t, k = s * t, soft = Z[o] * m + Z[o + 4] * e + Z[o + l] * g + Z[o + l + 4] * k;
    return f > 0.995 ? soft : (A[o] * m + A[o + 4] * e + A[o + l] * g + A[o + l + 4] * k) * (1 - f) + soft * f;
  };
  for (let j = 0, at = 0; j < h; j++) {
    const y = (j + 0.5) * q, cy = y - y0 - hy, sy = cy < 0 ? -1 : 1, qy = Math.abs(cy) - hy + R;
    for (let i = 0; i < w; i++, at += 4) {
      const x = (i + 0.5) * q, g = side < 0.5 ? y / b.h : side < 1.5 ? 1 - y / b.h : side < 2.5 ? x / b.w : 1 - x / b.w; let k = 1;
      if (melt) { k = Math.min(1, Math.max(0, (g - from) / span)); k *= k * (3 - 2 * k); if (k < 0.002) { px[at] = px[at + 1] = px[at + 2] = 0; px[at + 3] = 255; continue; } }
      const cx = x - x0 - hx, sx = cx < 0 ? -1 : 1, qx = Math.abs(cx) - hx + R, ox = Math.max(qx, 0), oy = Math.max(qy, 0), d = R - Math.sqrt(ox * ox + oy * oy) - Math.min(Math.max(qx, qy), 0), e = Math.min(1, Math.max(0, d / B));
      let r, gr, bl, lit = 0;
      if (e >= 1) { r = see(x, y, 0, frost); gr = see(x, y, 1, frost); bl = see(x, y, 2, frost); } else {
        let nx = 0, ny = 0;
        if (qx > 0 && qy > 0) { const l = Math.sqrt(ox * ox + oy * oy) || 1; nx = sx * ox / l; ny = sy * oy / l; } else if (qx > qy) nx = sx; else ny = sy;
        const t = Math.min(1, Math.max(0, (e - 0.1) / 0.9)), f = frost * (0.35 + 0.65 * t * t * (3 - 2 * t)), W = (1 - e * e * (3 - 2 * e)) * B * 1.55;
        let vx = nx + cx / hx * 0.55 * (1 - Math.abs(nx)), vy = ny + cy / hy * 0.55 * (1 - Math.abs(ny)); const l = Math.sqrt(vx * vx + vy * vy) || 1; vx *= W / l; vy *= W / l;
        r = see(x - vx * 0.93, y - vy * 0.93, 0, f); gr = see(x - vx, y - vy, 1, f); bl = see(x - vx * 1.07, y - vy * 1.07, 2, f);
        const s = (-nx - 1.3 * ny) / 1.64, c = Math.min(1, Math.max(0, (1.6 - d) / 1.4));
        lit = c * c * (3 - 2 * c) * (0.3 + 0.6 * s * s) + Math.exp(-d / 3) * 0.2 + Math.exp(-d / 9) * 0.1 * s * s; lit *= light;
      }
      const l = r * 0.3 + gr * 0.59 + bl * 0.11, m = dyn ? 1.1 : 1, one = (v, t) => { v = Math.min(255, Math.max(0, (l + (v - l) * 1.5) * m)); v += (t * 255 - v) * ta; return (v + (255 - v) * lit) * k; };
      px[at] = one(r, tr); px[at + 1] = one(gr, tg); px[at + 2] = one(bl, tb); px[at + 3] = 255;
    }
  }
}

class Lens {
  constructor(canvas) { this.c = canvas; this.now = null; this.has = false; this.g = this.x = null; this.lost = 0; }
  // Made with the first picture. plain: not with the graphics card.
  _begin(plain) {
    if ((this.g && !plain) || this.x) return;
    if (this.g || (this.tried && !this.g)) { const c = this.c.cloneNode(); this.c.replaceWith(c); this.c = c; this.g = null; } // (a canvas is only ever one kind)
    this.tried = true;
    if (!plain && this.lost < 3) this._graphics();
    if (this.g) return;
    if (!plain) { const c = this.c.cloneNode(); this.c.replaceWith(c); this.c = c; }
    this.x = this.c.getContext('2d', { willReadFrequently: true }); // kept in memory, not on the card
  }
  _graphics() {
    const canvas = this.c, g = this.g = canvas.getContext('webgl', { alpha: true, antialias: false, depth: false, powerPreference: 'low-power' });
    if (!g) return;
    // The card restarted (sleep, a new driver, a remote desktop): begun again with the next picture; after three times without the card.
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); if (this.c !== canvas) return; this.g = null; this.has = false; this.lost++; setTimeout(() => this.gone(), 300); });
    const p = g.createProgram();
    for (const [t, s] of [[g.VERTEX_SHADER, 'attribute vec2 p; void main() { gl_Position = vec4(p, 0., 1.); }'], [g.FRAGMENT_SHADER, LENS]]) { const x = g.createShader(t); g.shaderSource(x, s); g.compileShader(x); g.attachShader(p, x); }
    g.linkProgram(p);
    if (!g.getProgramParameter(p, g.LINK_STATUS)) { this.g = null; return; }
    g.useProgram(p); g.bindBuffer(g.ARRAY_BUFFER, g.createBuffer()); g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), g.STATIC_DRAW);
    const at = g.getAttribLocation(p, 'p'); g.enableVertexAttribArray(at); g.vertexAttribPointer(at, 2, g.FLOAT, false, 0, 0);
    this.u = {}; for (const n of ['sharp', 'soft', 'S', 'O', 'P', 'F', 'tint', 'R', 'K', 'H', 'frost', 'light', 'from', 'to', 'dyn', 'side']) this.u[n] = g.getUniformLocation(p, n);
    this.pics = [0, 1].map((i) => { const t = g.createTexture(); g.activeTexture(g.TEXTURE0 + i); g.bindTexture(g.TEXTURE_2D, t); for (const [k, v] of [[g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE], [g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE], [g.TEXTURE_MIN_FILTER, g.LINEAR], [g.TEXTURE_MAG_FILTER, g.LINEAR]]) g.texParameteri(g.TEXTURE_2D, k, v); return t; });
    g.uniform1i(this.u.sharp, 0); g.uniform1i(this.u.soft, 1);
  }
  // What is behind it, once as it is and once blurred: canvases.
  picture(sharp, soft, plain) {
    this._begin(plain);
    if (this.x) { this.pics2 = [sharp, soft].map((c) => c.getContext('2d').getImageData(0, 0, c.width, c.height)); this.has = true; return true; }
    const g = this.g; [sharp, soft].forEach((c, i) => { g.activeTexture(g.TEXTURE0 + i); g.texImage2D(g.TEXTURE_2D, 0, g.RGB, g.RGB, g.UNSIGNED_BYTE, c); }); this.has = true; return true;
  }
  // b: {w, h, r}; pic: where the picture is from its corner, {x, y, w, h}; flat: [left, top, right, bottom]; room: the window, {w, h};
  // to: {tint: [r, g, b, a], frost, light, from, to, dyn}, where it goes softly.
  // moving: it is on its way, so without the card it is drawn at half its size until it stands.
  draw(b, pic, flat, side, room, to, moving) {
    const g = this.g;
    if (!(g || this.x) || !this.has) return;
    const K = this.x ? (moving ? 0.5 : 1) : devicePixelRatio * room.k, W = Math.ceil(room.w * K), H = Math.ceil(room.h * K), u = this.u, c = this.c, t = performance.now();
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; c.style.width = `${W / K}px`; c.style.height = `${H / K}px`; }
    const want = [...to.tint, to.frost, to.light, to.from, to.to], near = this.now ? 1 - Math.exp(-Math.min(50, t - this.t) / 55) : 1;
    this.now = this.now ? this.now.map((v, i) => (Math.abs(want[i] - v) < 0.004 ? want[i] : v + (want[i] - v) * near)) : want;
    this.t = t;
    const n = this.now, w = Math.min(W, Math.ceil(b.w * K) + 1), h = Math.min(H, Math.ceil(b.h * K) + 1);
    const more = () => { if (n.some((v, i) => v !== want[i])) { cancelAnimationFrame(this.next); this.next = requestAnimationFrame(() => this.again()); } };
    if (this.x) {
      const o = this.out && this.out.width === w && this.out.height === h ? this.out : (this.out = this.x.createImageData(w, h));
      paintLens(o.data, w, h, 1 / K, b, pic, flat, side, n, to.dyn, ...this.pics2); this.x.putImageData(o, 0, 0); more();
      return;
    }
    g.viewport(0, 0, W, H); g.enable(g.SCISSOR_TEST); g.scissor(0, H - h, w, h);
    g.uniform2f(u.S, b.w, b.h); g.uniform2f(u.O, pic.x, pic.y); g.uniform2f(u.P, pic.w, pic.h); g.uniform4fv(u.F, flat); g.uniform1f(u.R, b.r); g.uniform1f(u.K, K); g.uniform1f(u.H, H); g.uniform1f(u.side, side);
    g.uniform4f(u.tint, n[0], n[1], n[2], n[3]); g.uniform1f(u.frost, n[4]); g.uniform1f(u.light, n[5]); g.uniform1f(u.from, n[6]); g.uniform1f(u.to, n[7]); g.uniform1f(u.dyn, to.dyn);
    g.drawArrays(g.TRIANGLES, 0, 3);
    more();
  }
  gone() {} // notch.js: a new picture is wanted
  again() {} // notch.js: drawn once more, while its colours still change
}
