// TwinDesk plugins, Notchie. GPL-3.0, see LICENSE.
// Liquid glass, drawn on the graphics card: what is behind Notchie (one small picture, notch.js) seen through a thick piece of glass. In the
// middle it is clear; towards its rim, round as a lens, it bends what is behind it, a little more for blue than for red; and light
// runs along the rim, strongest where it comes from and across from there. Drawn as the shape moves, and not while it is still.
'use strict';

const LENS = `precision highp float;
uniform sampler2D sharp, soft; uniform vec2 S, O, P; uniform vec4 F, tint; uniform float R, K, H, frost, light, from, to, dyn, side;
vec3 at(sampler2D t, vec2 p) { return texture2D(t, clamp((p - O) / P, .002, .998)).rgb; }
void main() {
  vec2 p = vec2(gl_FragCoord.x, H - gl_FragCoord.y) / K;
  vec2 lo = -F.xy * 90., hi = S + F.zw * 90., half2 = (hi - lo) * .5, c = p - (lo + hi) * .5; // flat at the edge of the screen: it goes on there
  float r = min(R, min(half2.x, half2.y)); vec2 q = abs(c) - half2 + r, o = max(q, 0.);
  float d = r - length(o) - min(max(q.x, q.y), 0.); // how far in from the rim
  vec2 n = sign(c) * (q.x > 0. && q.y > 0. ? normalize(o + 1e-4) : q.x > q.y ? vec2(1., 0.) : vec2(0., 1.));
  float B = min(30., min(S.x, S.y) * .5), x = clamp(d / B, 0.004, 1.), a = atan((1. - x) / sqrt(1. - (1. - x) * (1. - x)));
  float bend = B * 1.5 * tan(a - asin(sin(a) / 1.5)); // Snell's law, glass 1.5
  float f = frost * smoothstep(0., .8, x);
  vec2 pr = p - n * bend * .92, pg = p - n * bend, pb = p - n * bend * 1.1;
  vec3 v = mix(vec3(at(sharp, pr).r, at(sharp, pg).g, at(sharp, pb).b), vec3(at(soft, pr).r, at(soft, pg).g, at(soft, pb).b), f);
  float l = dot(v, vec3(.3, .59, .11)); v = clamp(mix(vec3(l), v, mix(1.45, 1., dyn)), 0., 1.); if (dyn < .5 && dot(tint.rgb, vec3(.333)) < .5) v /= 1. + .3 * l * frost; // white words stay readable on what is bright
  v = mix(v, tint.rgb, tint.a) + .07 * dyn;
  float e = dot(n, normalize(vec2(-1., -1.3))), line = smoothstep(1.5, .3, d), lit = line * (.13 + .8 * pow(abs(e), 2.5)) + exp(-d / 5.) * (.05 + .16 * e * e);
  v += (1. - v) * lit * light;
  float g = side < .5 ? p.y / S.y : side < 1.5 ? 1. - p.y / S.y : side < 2.5 ? p.x / S.x : 1. - p.x / S.x, k = clamp((g - from) / max(to - from, .001), 0., 1.);
  v *= k * k * (3. - 2. * k); // Dynamic glass: out of black
  gl_FragColor = vec4(v, 1.);
}`;

class Lens {
  constructor(canvas) {
    this.c = canvas; this.now = null; this.has = false;
    const g = this.g = canvas.getContext('webgl', { alpha: true, antialias: false, depth: false, powerPreference: 'low-power' });
    if (!g) return;
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.g = null; this.has = false; document.body.classList.remove('lens'); });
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
  picture(sharp, soft) { const g = this.g; if (!g) return false; [sharp, soft].forEach((c, i) => { g.activeTexture(g.TEXTURE0 + i); g.texImage2D(g.TEXTURE_2D, 0, g.RGB, g.RGB, g.UNSIGNED_BYTE, c); }); this.has = true; return true; }
  // b: {w, h, r}; pic: where the picture is from its corner, {x, y, w, h}; flat: [left, top, right, bottom]; room: the window, {w, h};
  // to: {tint: [r, g, b, a], frost, light, from, to, dyn}, where it goes softly.
  draw(b, pic, flat, side, room, to) {
    const g = this.g;
    if (!g || !this.has) return;
    const K = devicePixelRatio * room.k, W = Math.ceil(room.w * K), H = Math.ceil(room.h * K), u = this.u, c = this.c, t = performance.now();
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; c.style.width = `${W / K}px`; c.style.height = `${H / K}px`; }
    const want = [...to.tint, to.frost, to.light, to.from, to.to], near = this.now ? 1 - Math.exp(-Math.min(50, t - this.t) / 55) : 1;
    this.now = this.now ? this.now.map((v, i) => (Math.abs(want[i] - v) < 0.004 ? want[i] : v + (want[i] - v) * near)) : want;
    this.t = t;
    const n = this.now, w = Math.min(W, Math.ceil(b.w * K) + 1), h = Math.min(H, Math.ceil(b.h * K) + 1);
    g.viewport(0, 0, W, H); g.enable(g.SCISSOR_TEST); g.scissor(0, H - h, w, h);
    g.uniform2f(u.S, b.w, b.h); g.uniform2f(u.O, pic.x, pic.y); g.uniform2f(u.P, pic.w, pic.h); g.uniform4fv(u.F, flat); g.uniform1f(u.R, b.r); g.uniform1f(u.K, K); g.uniform1f(u.H, H); g.uniform1f(u.side, side);
    g.uniform4f(u.tint, n[0], n[1], n[2], n[3]); g.uniform1f(u.frost, n[4]); g.uniform1f(u.light, n[5]); g.uniform1f(u.from, n[6]); g.uniform1f(u.to, n[7]); g.uniform1f(u.dyn, to.dyn);
    g.drawArrays(g.TRIANGLES, 0, 3);
    if (n.some((v, i) => v !== want[i])) { cancelAnimationFrame(this.next); this.next = requestAnimationFrame(() => this.again()); }
  }
  again() {} // notch.js: drawn once more, while its colours still change
}
