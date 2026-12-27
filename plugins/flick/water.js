// TwinDesk plugins, Flick. GPL-3.0, see LICENSE.
// The water of the bubble scene: one drop, joined to the edge while it's near it. A small shader in its own canvas, only
// as big as the drop; without a graphics card, a plain bubble.
'use strict';

const WATER = `precision highp float;
uniform vec2 n; uniform float span, R, E, lev, t, a, sx; uniform vec3 c0, c1;
varying vec2 v; // from the drop's middle, y down
float shape(vec2 q) {
  float u = dot(q, n), s = dot(q, vec2(-n.y, n.x));
  vec2 w = vec2(u / sx, s * sx);
  float th = atan(w.y, w.x), r = R * (1. + .030 * sin(3. * th + t * 4.1) + .020 * sin(5. * th - t * 5.7) + .012 * sin(8. * th + t * 7.));
  float drop = length(w) - r;
  float sea = u + E - lev * exp(-s * s * 1.1) * (1. + .10 * sin(s * 5. + t * 3.)) + .02;
  float k = .62, h = clamp(.5 + .5 * (sea - drop) / k, 0., 1.);
  return R < .02 ? sea : mix(sea, drop, h) - k * h * (1. - h);
}
void main() {
  float d = shape(v), px = span / 420.;
  if (d > px * 2.) { gl_FragColor = vec4(0.); return; }
  vec2 e = vec2(.012, 0.);
  vec2 g = normalize(vec2(shape(v + e) - shape(v - e), shape(v + e.yx) - shape(v - e.yx)) + 1e-5);
  float deep = clamp(-d / max(R * .92, .3), 0., 1.), z = sqrt(1. - (1. - deep) * (1. - deep));
  vec3 N = normalize(vec3(g * (1. - deep), z + .02));
  float rim = pow(1. - N.z, 2.4), low = max(dot(N.xy, normalize(vec2(.35, .9))), 0.);
  // A window's light at the top left, its faint double below, and the light gathered at the far side.
  vec2 b = (N.xy - vec2(-.46, -.52)) * mat2(.86, .5, -.5, .86);
  float box = smoothstep(.17, .11, abs(b.x)) * smoothstep(.24, .17, abs(b.y)) * (1. - .55 * smoothstep(.018, .0, abs(b.x)));
  float spark = pow(max(dot(N, normalize(vec3(-.25, -.62, .72))), 0.), 180.);
  float gather = pow(low, 3.) * smoothstep(.15, .75, 1. - N.z) * (.75 + .25 * sin(atan(v.y, v.x) * 9. + t * 3.));
  float ripple = .5 + .5 * sin(dot(v, vec2(7., 4.)) + sin(v.y * 6. + t * 2.) * 1.6 + t * 1.7);
  vec3 film = .5 + .5 * cos(6.2832 * (rim * 1.3 + vec3(.0, .33, .67)) + t);
  vec3 body = mix(c0, c1, .5 + .5 * N.y) * (.45 + .55 * (1. - rim)) + film * .16 * rim;
  float A = .13 + .62 * rim + .06 * ripple * (1. - rim);
  vec3 light = vec3(1.) * (box * .85 + spark) + mix(c1, vec3(1.), .55) * gather * .85;
  float on = smoothstep(px, -px, d) * a;
  float edge = smoothstep(px * 5., 0., -d) * .5;
  vec3 C = body * A + light + vec3(.9, 1., 1.) * edge * .6;
  gl_FragColor = vec4(min(C, 1.), clamp(A + max(max(light.r, light.g), light.b) * .9 + edge * .4, 0., 1.)) * on;
}`;

let pool = null; // {canvas, gl, at}, or false: no graphics card
function water() {
  if (pool !== null) return pool;
  const c = document.createElement('canvas');
  c.width = c.height = 420;
  const gl = c.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, failIfMajorPerformanceCaveat: true, powerPreference: 'low-power' });
  if (!gl) return (pool = false);
  const prog = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, 'attribute vec2 p; uniform float span; varying vec2 v; void main() { v = vec2(p.x, -p.y) * span * .5; gl_Position = vec4(p, 0., 1.); }'.replace('uniform float span;', 'uniform highp float span;')], [gl.FRAGMENT_SHADER, WATER]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (gl.getShaderParameter(s, gl.COMPILE_STATUS) !== true) { console.error('[flick] ' + gl.getShaderInfoLog(s)); return (pool = false); }
    gl.attachShader(prog, s);
  }
  gl.linkProgram(prog);
  gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(gl.getAttribLocation(prog, 'p'), 2, gl.FLOAT, false, 0, 0);
  const at = {};
  return (pool = { canvas: c, gl, at: (k) => (at[k] ||= gl.getUniformLocation(prog, k)) });
}

// b: {x, y, r (its radius), e (how far its middle is from the edge), lev (how high the edge swells), a, sx (stretch)}; one unit: 100 Z
function drawWater(g, q, b) {
  if (b.a <= 0.01) return;
  const U = 100 * q.Z, w = water();
  if (!w) {
    if (b.r <= 0) return;
    const f = g.createRadialGradient(b.x - b.r * 0.3, b.y - b.r * 0.35, b.r * 0.1, b.x, b.y, b.r);
    f.addColorStop(0, 'rgba(255,255,255,.5)');
    f.addColorStop(0.3, rgba(q.c[1], 0.12));
    f.addColorStop(0.85, rgba(q.c[0], 0.3));
    f.addColorStop(1, rgba(q.c[1], 0.85));
    g.globalAlpha = b.a;
    g.fillStyle = f;
    g.beginPath();
    g.arc(b.x, b.y, b.r, 0, TAU);
    g.fill();
    g.globalAlpha = 1;
    return;
  }
  const { gl, at } = w, span = 4.2;
  const f1 = { span, R: b.r / U, E: b.e / U, lev: b.lev / U, t: q.now, a: b.a, sx: b.sx || 1 };
  for (const k of Object.keys(f1)) gl.uniform1f(at(k), f1[k]);
  gl.uniform2f(at('n'), q.D.x, q.D.y);
  gl.uniform3f(at('c0'), ...rgb(q.c[0]).map((v) => v / 255));
  gl.uniform3f(at('c1'), ...rgb(q.c[1]).map((v) => v / 255));
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  g.drawImage(w.canvas, b.x - (span * U) / 2, b.y - (span * U) / 2, span * U, span * U);
}
