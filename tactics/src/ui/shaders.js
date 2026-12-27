// The looks. One ground shader draws every look, so that one can sweep over another and so that four panes share the same mesh.
export const LOOKS = [
  { id: 'light', name: 'Light', key: '1', tip: 'Paper map. Dots are trees, slant lines are fields, level lines are water.', bg: ['#f7f7f3', '#e3e6e1'], ink: '#1d2a2e', halo: 'rgba(247,247,243,.85)', dark: false },
  { id: 'dark', name: 'Dark', key: '2', tip: 'One solid colour with contour lines. Pick the colour in Layers.', bg: ['#1b443e', '#0e2a28'], ink: '#e2f6ec', halo: 'rgba(13,38,36,.8)', dark: true },
  { id: 'voxel', name: 'Voxels', key: '3', tip: 'The ground in steps, like a stack of blocks. Good for seeing terraces, cliffs and dead ground at a glance.', bg: ['#f3efe6', '#dcd9cf'], ink: '#2b2a26', halo: 'rgba(243,239,230,.85)', dark: false },
  { id: 'photo', name: 'Satellite', key: '4', tip: 'A real picture from Sentinel-2 over the ground, ten metres to a dot.', bg: ['#dfe4e4', '#c3cbcc'], ink: '#ffffff', halo: 'rgba(14,24,28,.72)', dark: true },
];
export const SOLIDS = { pine: { name: 'Pine', c: [0.086, 0.247, 0.224], bg: ['#1f4c45', '#0f2e2b'] }, ink: { name: 'Ink', c: [0.098, 0.176, 0.263], bg: ['#24405c', '#122235'] }, clay: { name: 'Clay', c: [0.29, 0.176, 0.133], bg: ['#5c382b', '#301c15'] }, plum: { name: 'Plum', c: [0.212, 0.149, 0.278], bg: ['#43305a', '#221833'] } };

const COMMON = /* glsl */ `
precision highp float; precision highp int; precision highp sampler2D;
uniform vec2 uHalf; uniform float uEx, uBase, uRise, uWipe, uSpan; uniform int uA, uB; uniform vec2 uC; uniform vec3 uSolid, uAcc;
float ease(float t){ t = clamp(t, 0., 1.); float s = 1.25, q = t - 1.; return q*q*((s+1.)*q + s) + 1.; }
int lookAt(vec2 p){ return distance(p, uC) < uWipe ? uB : uA; }
`;
export const VERT = COMMON + /* glsl */ `
float grow(vec2 p){ return ease(uRise * 1.7 - distance(p, uHalf) / uSpan * .7); }
vec3 put(vec2 p, float h){ return vec3(p.x - uHalf.x, (h - uBase) * uEx * grow(p), uHalf.y - p.y); }
`;
const FRAG = COMMON + /* glsl */ `
out vec4 outC;
float line1(float g, float w){ return 1. - smoothstep(w - .6, w + .6, g); }
float iso(float h, float st, float w){ float f = h / st, d = max(fwidth(f), 1e-6), g = abs(fract(f - .5) - .5) / d; return line1(g, w) * (1. - smoothstep(.22, .5, d)); }
float front(vec2 p){ return exp(-abs(distance(p, uC) - uWipe) / (uSpan * .012)) * step(.001, uWipe) * step(uWipe, uSpan * 1.2); }
`;
const PATTERN = /* glsl */ `
float dots(vec2 q, float r){ q.x += .5 * mod(floor(q.y), 2.); vec2 f = fract(q) - .5; float d = length(f), w = fwidth(q.x) * .8; return 1. - smoothstep(r - w, r + w, d); }
float hatch(float q, float r){ float f = abs(fract(q) - .5), w = fwidth(q) * .8; return 1. - smoothstep(r - w, r + w, f); }
float lodOf(float px){ return log2(px); }
/* a texture keeps its size on the screen: two scales are mixed as the view zooms */
float dotTex(vec2 p, float px, float r){ float l = log2(px), a = exp2(floor(l)), f = fract(l); return mix(dots(p / a, r), dots(p / (a * 2.), r), smoothstep(.35, .65, f)); }
float hatchTex(float p, float px, float r){ float l = log2(px), a = exp2(floor(l)), f = fract(l); return mix(hatch(p / a, r), hatch(p / (a * 2.), r), smoothstep(.35, .65, f)); }
`;

export const GROUND_V = VERT + /* glsl */ `
in vec3 position; in float aSide; uniform mat4 projectionMatrix, modelViewMatrix; out vec2 vP; out float vH, vS;
void main(){ vP = position.xy; vH = position.z; vS = aSide; gl_Position = projectionMatrix * modelViewMatrix * vec4(put(position.xy, position.z), 1.); }`;
export const GROUND_F = FRAG + PATTERN + /* glsl */ `
in vec2 vP; in float vH, vS;
uniform sampler2D tH, tM1, tM2, tC, tPic, tWave; uniform vec3 uGrid, uWaveGrid; uniform vec4 uWave; uniform float uStep, uFloor, uL[12], uPx; uniform vec2 uOrigin, uRange, uCut; uniform int uTint, uOver;
/* height and slope, smoothed over nine measured points, so that contour lines are curves and not steps */
vec3 ground(vec2 p){ vec2 q = p / uGrid.x; ivec2 i = ivec2(floor(q + .5)), m = ivec2(uGrid.yz) - 1; vec2 f = q - vec2(i); vec3 wx = vec3(.5*(.5-f.x)*(.5-f.x), .75-f.x*f.x, .5*(.5+f.x)*(.5+f.x)), wy = vec3(.5*(.5-f.y)*(.5-f.y), .75-f.y*f.y, .5*(.5+f.y)*(.5+f.y)), dx = vec3(f.x-.5, -2.*f.x, f.x+.5), dy = vec3(f.y-.5, -2.*f.y, f.y+.5); vec3 r = vec3(0.);
  for (int b = 0; b < 3; b++) for (int a = 0; a < 3; a++){ float z = texelFetch(tH, clamp(i + ivec2(a - 1, b - 1), ivec2(0), m), 0).r; r += z * vec3(wx[a]*wy[b], dx[a]*wy[b], wx[a]*dy[b]); } return vec3(r.x, r.yz / uGrid.x); }
float wave(vec2 p){ vec2 q = clamp(p / uWaveGrid.x, vec2(0.), uWaveGrid.yz - 1.001); ivec2 i = ivec2(q); vec2 f = q - vec2(i); float a = texelFetch(tWave, i, 0).r, b = texelFetch(tWave, i + ivec2(1,0), 0).r, c = texelFetch(tWave, i + ivec2(0,1), 0).r, d = texelFetch(tWave, i + ivec2(1,1), 0).r, m = min(min(a,b),min(c,d)); if (max(max(a,b),max(c,d)) > 1e8) return m; return mix(mix(a,b,f.x), mix(c,d,f.x), f.y); }
vec3 ramp(float t){ return t < .33 ? mix(vec3(.25,.45,.47), vec3(.53,.68,.50), t*3.) : t < .66 ? mix(vec3(.53,.68,.50), vec3(.90,.80,.55), (t-.33)*3.) : mix(vec3(.90,.80,.55), vec3(.96,.93,.90), (t-.66)*3.); }
void main(){
  if (any(lessThan(vP, vec2(0.))) ) discard; int L = lookAt(vP); if (L == 2) discard;
  float px = max(length(vec2(dFdx(vP.x), dFdy(vP.x))), length(vec2(dFdx(vP.y), dFdy(vP.y)))); vec2 uv = vP / (2. * uHalf);
  vec3 paper = vec3(.953,.953,.933), c;
  if (vS > .5) { /* the cut side of the model: layers of ground that fade into the table */
    float d = clamp((vH - uFloor) / max(uRange.y - uFloor, 1.), 0., 1.), k = clamp((vH - uFloor) / ((uRange.x - uFloor) + 1.), 0., 1.); bool dk = L == 1; vec3 b = dk ? uSolid * .72 : L == 3 ? vec3(.33,.35,.34) : vec3(.80,.79,.75);
    c = b * (.9 + .2 * d); float a = iso(vH, uStep * 5., .7); c = mix(c, dk ? vec3(.62,.86,.76) : L == 3 ? vec3(.7) : vec3(.45,.38,.32), a * .45); outC = vec4(c + uAcc * front(vP) * .6, smoothstep(0., .9, k)); return; }
  vec3 g = ground(vP); float h = g.x, slope = length(g.yz); vec3 n = normalize(vec3(-g.yz * uEx * 1.25, 1.)); float lam = max(dot(n, vec3(-.52,.52,.678)), 0.) / .678;
  vec4 cov = texture(tC, uv); vec3 m1 = texture(tM1, uv).rgb, m2 = texture(tM2, uv).rgb; float wood = smoothstep(.4,.6,cov.r) * uL[6], crop = smoothstep(.45,.65,cov.g) * uL[6], built = smoothstep(.4,.7,cov.b) * uL[6], snow = smoothstep(.35,.7,cov.a) * uL[6], wet = smoothstep(.4,.6,m2.r) * uL[4], park = smoothstep(.3,.7,m2.b) * uL[6] * (1. - wood);
  float main_ = smoothstep(.12,.62,m1.r) * uL[1], small_ = smoothstep(.12,.7,m1.g) * uL[2], path = smoothstep(.12,.7,m1.b) * uL[3], rail = smoothstep(.15,.6,m2.g) * uL[5];
  float thin = uL[0] * iso(h, uStep, .55) * (1. - wet), thick = uL[0] * iso(h, uStep * 5., .75) * (1. - wet); float tx = px * 9.;
  float relief = mix(1., clamp(lam, .45, 1.18), uL[7]);
  if (L == 0) {
    c = paper; c = mix(c, vec3(.935,.918,.885), built); c = mix(c, vec3(.88,.915,.86), max(wood, park * .8)); c = mix(c, vec3(.965,.985,1.02), snow); c = mix(c, c * mix(vec3(.795,.835,.84), vec3(1.05,1.045,1.02), smoothstep(.35, 1.12, lam)), uL[7]);
    c = mix(c, vec3(.36,.50,.38), dotTex(vP, tx * .8, .2) * wood * .42); c = mix(c, vec3(.55,.50,.36), hatchTex(vP.x + vP.y, tx * 1.5, .05) * crop * .30);
    c = mix(c, vec3(.62,.44,.31), thin * .40); c = mix(c, vec3(.60,.40,.27), thick * .62);
    vec3 w = vec3(.765,.858,.878); w = mix(w, vec3(.40,.60,.66), hatchTex(vP.y, tx, .055) * .55); c = mix(c, w, wet);
    c = mix(c, vec3(.42,.44,.42), path * .55 * step(.42, fract((vP.x + vP.y) / (px * 7.)))); c = mix(c, vec3(.46,.49,.50), small_ * .62); c = mix(c, vec3(.13,.19,.21), main_ * .88); c = mix(c, vec3(.13,.19,.21), rail * .8 * step(.4, fract((vP.x - vP.y) / (px * 9.))));
  } else if (L == 1) {
    vec3 li = mix(uSolid, vec3(.80,1.,.90), .62), hi = mix(uSolid, vec3(.90,1.,.95), .9); float up = clamp((h - uRange.x) / (uRange.y - uRange.x), 0., 1.);
    c = uSolid * (.93 + .30 * up) * mix(1., relief, .34); c = mix(c, c * 1.12, built * .8); c = mix(c, li, snow * .16); c = mix(c, li, dotTex(vP, tx * .9, .13) * wood * .26);
    float soft = uL[0] * iso(h, uStep * 5., 3.2) * (1. - wet); c = mix(c, li, thin * (.30 + .25 * up)); c = mix(c, li, soft * .16); c = mix(c, hi, thick * (.62 + .3 * up));
    vec3 w = uSolid * .58; w = mix(w, li, hatchTex(vP.y, tx, .045) * .32); c = mix(c, w, wet);
    c = mix(c, li, path * .4 * step(.42, fract((vP.x + vP.y) / (px * 7.)))); c = mix(c, vec3(.86,.93,.88), small_ * .40); c = mix(c, vec3(1.,.93,.78), main_ * .95); c = mix(c, vec3(1.), rail * .6 * step(.4, fract((vP.x - vP.y) / (px * 9.))));
  } else {
    c = pow(texture(tPic, uv).rgb, vec3(.66)) * 1.06; c = mix(vec3(dot(c, vec3(.3,.6,.1))), c, .82); c *= mix(1., relief, .38); c = mix(c, vec3(1.,.97,.88), thin * .16 + thick * .42); c = mix(c, vec3(1.), small_ * .18 + path * .12); c = mix(c, vec3(1.,.93,.72), main_ * .8); c = mix(c, vec3(1.), rail * .5);
  }
  if (uOver == 1 && L != 3) c = mix(c, texture(tPic, uv).rgb * 1.1 * mix(1., relief, .4), .62 * (1. - max(main_, thick * .6)));
  if (uTint == 1) { float t = clamp((h - uRange.x) / (uRange.y - uRange.x), 0., 1.); c = mix(c, c * ramp(t) * (L == 1 ? 3.2 : 1.25), .8); }
  if (uTint == 2) { float dg = degrees(atan(slope)); float k = smoothstep(4.,6.,dg)*.22 + smoothstep(14.,16.,dg)*.26 + smoothstep(29.,31.,dg)*.32; vec3 s = L == 1 ? vec3(1.,.80,.55) : vec3(.62,.24,.12); c = mix(c, s, k * .72); c = mix(c, s, hatchTex(vP.x - vP.y, tx * .8, .12) * smoothstep(29.,31.,dg) * .55); }
  if (uL[8] > .5) { vec2 k = (vP + uOrigin) / 1000., d = fwidth(k), q = abs(fract(k - .5) - .5) / d; float a = max(line1(q.x, .5), line1(q.y, .5)); c = mix(c, L == 0 ? vec3(.15,.32,.42) : vec3(1.), a * .30); }
  if (uWave.x > .5) { float v = wave(vP), f = uWave.y; vec3 a = L == 0 ? mix(uAcc, vec3(.05,.45,.40), .5) : uAcc; if (v < 1e8) { float in_ = smoothstep(f + 1e-6, f - uWave.w * .004, v), fr = exp(-max(f - v, 0.) / (uWave.w * .028)) * in_; float live = step(f, uWave.w * .999);
      float str = L == 0 ? .20 : L == 1 ? .30 : .38, st = abs(uWave.z); c = mix(c, a, in_ * str + fr * .7 * live); if (st > 0.) { float e = uWave.z > 0. ? iso(v, st, 1.1) * in_ : 0.; float band = mod(floor(v / st), 2.); c = mix(c, a, band * .16 * in_); c = mix(c, L == 0 ? vec3(.02,.30,.27) : vec3(1.), e * .85); } } }
  c = mix(c, uAcc, front(vP) * .85); vec2 e2 = min(vP, 2. * uHalf - vP); c = mix(c, L == 1 ? vec3(.85,1.,.93) : vec3(.3), line1(min(e2.x, e2.y) / px, .8) * .35);
  outC = vec4(c, 1.);
}`;

export const VOX_V = VERT + /* glsl */ `
in vec3 position; in vec2 aCell; in vec4 aCol; uniform mat4 projectionMatrix, modelViewMatrix; uniform float uCell; out vec2 vP; out vec3 vCol; out float vH; flat out int vN;
void main(){ vec2 mid = (aCell + .5) * uCell; vP = mid; vCol = aCol.rgb; vN = int(aCol.a * 255. + .5); vH = position.z; float d = (uWipe - distance(mid, uC)) / (uSpan * .16), k = uB == 2 && uA != 2 ? ease(d) : 1.; vec3 q = put(mid, position.z); q.xz = vec2(position.x - uHalf.x, uHalf.y - position.y); q.y *= k; gl_Position = projectionMatrix * modelViewMatrix * vec4(q, 1.); }`;
export const VOX_F = FRAG + /* glsl */ `
in vec2 vP; in vec3 vCol; in float vH; flat in int vN; uniform float uStep2, uFloor; uniform vec2 uRange; uniform vec4 uWave; uniform sampler2D tWave; uniform vec3 uWaveGrid;
void main(){ if (lookAt(vP) != 2) discard; vec3 c = vCol; if (vN > 0) { float s = vN == 1 ? .80 : vN == 2 ? .66 : vN == 3 ? .74 : .88; c *= s; c *= 1. - .35 * iso(vH, uStep2, .55); float k = clamp((vH - uFloor) / ((uRange.x - uFloor) + 1.), 0., 1.); c = mix(vec3(.80,.78,.73), c, smoothstep(.0, .9, k)); outC = vec4(c, smoothstep(0., .5, k)); }
  else outC = vec4(c, 1.);
  if (uWave.x > .5 && vN == 0) { float v = texelFetch(tWave, ivec2(clamp(vP / uWaveGrid.x + .5, vec2(0.), uWaveGrid.yz - 1.)), 0).r, f = uWave.y; if (v < f) { float fr = exp(-(f - v) / (uWave.w * .028)) * step(f, uWave.w * .999), band = uWave.z != 0. ? mod(floor(v / abs(uWave.z)), 2.) : 0.; outC.rgb = mix(outC.rgb, mix(uAcc, vec3(.05,.45,.40), .5), .22 + band * .16 + fr * .7); } }
  outC.rgb = mix(outC.rgb, uAcc, front(vP) * .85); }`;

export const BUILD_V = VERT + /* glsl */ `
in vec3 position; in vec4 aB; in vec2 aId; uniform mat4 projectionMatrix, modelViewMatrix; uniform float uGrow; uniform sampler2D tB; out vec2 vP; out float vT; out vec3 vN; flat out vec4 vMark;
void main(){ int id = int(aId.x + .5); vMark = texelFetch(tB, ivec2(id % 256, id / 256), 0); vP = position.xy; vT = aB.w; vN = aB.xyz; float g = ease(uGrow * 1.8 - distance(position.xy, uHalf) / uSpan * .8); gl_Position = projectionMatrix * modelViewMatrix * vec4(put(position.xy, position.z - (1. - g) * aId.y), 1.); }`;
export const BUILD_F = FRAG + /* glsl */ `
in vec2 vP; in float vT; in vec3 vN; flat in vec4 vMark; uniform float uSeen;
void main(){ int L = lookAt(vP); if (L == 2) discard; bool roof = vN.z > .5; float s = roof ? 1. : .80 + .16 * dot(vN.xy, vec2(-.71,.71)); vec3 c; float edge = roof ? 0. : line1((1. - vT) / max(fwidth(vT), 1e-5), 1.1);
  if (L == 0) { c = vec3(.985,.982,.965) * (roof ? 1. : s * .90); c = mix(c, vec3(.25,.31,.33), edge * .55); }
  else if (L == 1) { c = mix(uSolid, vec3(.80,1.,.90), roof ? .30 : .12 + .10 * s); c = mix(c, vec3(.88,1.,.94), edge * .75); }
  else { c = vec3(.93,.92,.88) * s; c = mix(c, vec3(1.), edge * .4); }
  if (vMark.a > .5) { float str = roof ? 1. : step(.35, fract((vT) * 5.)); c = mix(c, vMark.rgb * (roof ? 1.05 : s), roof ? .95 : .55 + .35 * str); }
  c = mix(c, uAcc, front(vP) * .7); outC = vec4(c, 1.); }`;

/* a line of constant width on the screen that lies on the ground, drawn on as it is found */
export const LINE_V = VERT + /* glsl */ `
in vec3 position, aPrev, aNext; in vec2 aE; uniform mat4 projectionMatrix, modelViewMatrix; uniform vec2 uView; uniform float uWide, uLift; out float vD, vX; out vec2 vP;
vec4 pr(vec3 q){ vec3 w = put(q.xy, q.z); w.y += uLift; return projectionMatrix * modelViewMatrix * vec4(w, 1.); }
void main(){ vec4 c = pr(position), a = pr(aPrev), b = pr(aNext); vec2 s = uView * .5, pa = a.xy / max(a.w, 1.) * s, pb = b.xy / max(b.w, 1.) * s, d = pb - pa; d = length(d) < .001 ? vec2(1., 0.) : normalize(d); vec2 n = vec2(-d.y, d.x) * aE.x * uWide * .5; vD = aE.y; vX = aE.x; vP = position.xy; c.xy += n / s * c.w; c.z -= .0006 * c.w; gl_Position = c; }`;
export const LINE_F = FRAG + /* glsl */ `
in float vD, vX; in vec2 vP; uniform float uHead, uTotal, uTime, uAlpha, uDash, uWide; uniform vec3 uCol, uCase; uniform float uFaint;
void main(){ if (vD > uHead) discard; float e = abs(vX), aa = fwidth(vX); float core = 1. - smoothstep(.58 - aa, .58 + aa, e), all_ = 1. - smoothstep(1. - 2. * aa, 1., e); vec3 c = mix(uCase, uCol, core); float tip = exp(-(uHead - vD) / (uTotal * .03)) * step(uHead, uTotal * .999);
  c = mix(c, vec3(1.), tip * .7); if (uDash > 0.) { float f = fract(vD / uDash - uTime); c = mix(c, mix(uCol, vec3(1.), .75), core * smoothstep(.0,.5,f) * (1. - smoothstep(.5,.56,f)) * .8); } outC = vec4(c, all_ * uAlpha * uFaint); }`;

/* places a road search has looked at: they flash as the search reaches them and then stay as embers */
export const SPARK_V = VERT + /* glsl */ `
in vec3 position; in float aT; uniform mat4 projectionMatrix, modelViewMatrix; uniform float uFront, uSize, uLift; out float vA; out vec2 vP;
void main(){ vP = position.xy; float d = uFront - aT; vA = d < 0. ? 0. : .42 + .58 * exp(-d * 16.); vec3 w = put(position.xy, position.z); w.y += uLift; gl_Position = projectionMatrix * modelViewMatrix * vec4(w, 1.); gl_Position.z -= .001 * gl_Position.w; gl_PointSize = d < 0. ? 0. : uSize * (1. + 1.5 * exp(-d * 16.)); }`;
export const SPARK_F = FRAG + /* glsl */ `
in float vA; in vec2 vP; void main(){ float d = length(gl_PointCoord - .5) * 2.; if (d > 1. || vA <= 0.) discard; int L = lookAt(vP); vec3 a = L == 1 || L == 3 ? uAcc : mix(uAcc, vec3(.02,.42,.36), .62); outC = vec4(mix(a, vec3(1.), max(vA - .75, 0.) * 1.6), (1. - smoothstep(.55, 1., d)) * vA); }`;

export const BACK_V = `precision highp float; in vec3 position; out vec2 v; void main(){ v = position.xy; gl_Position = vec4(position.xy, .9999, 1.); }`;
export const BACK_F = `precision highp float; in vec2 v; out vec4 outC; uniform vec3 uIn, uOut; void main(){ float d = length(v * vec2(.75, .85) - vec2(0., .1)); vec3 c = mix(uIn, uOut, smoothstep(.1, 1.35, d)); float n = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453); outC = vec4(c + (n - .5) / 90., 1.); }`;
export const SHADE_V = `precision highp float; in vec3 position; uniform mat4 projectionMatrix, modelViewMatrix; out vec2 v; void main(){ v = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`;
export const SHADE_F = `precision highp float; in vec2 v; out vec4 outC; uniform vec2 uHalf; uniform float uDeep; void main(){ vec2 d = max(abs(v) - uHalf * .94, 0.) / (uHalf.x * .42); float k = 1. - clamp(length(d), 0., 1.); outC = vec4(vec3(.05,.09,.09), k * k * uDeep); }`;
