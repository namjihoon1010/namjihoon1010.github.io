// microduck_terrain.py heights()의 JS판: 10 x 10 m, 2.5 cm 격자
export const N = 401, HALF = 5, ROUGH = 1.2;
export const STYLES = { yard: '시험장', perlin: '울퉁불퉁', steps: '계단 언덕', hills: '긴 언덕', bumpy: '자갈밭', blocks: '보도블록', ramps: '경사로',
  stairs: '계단', rocks: '돌밭', washboard: '빨래판', tilted: '옆 비탈' };

export function rng(seed) { // mulberry32
  return () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function fractal(rand, feature, octaves, persist) {
  const h = new Float64Array(N * N);
  let amp = 1, freq = 1 / feature;
  for (let o = 0; o < octaves; o++, amp *= persist, freq *= 2) {
    const n = Math.floor(2 * HALF * freq) + 3;
    const g = Array.from({ length: n * n }, () => { const a = rand() * 2 * Math.PI; return [Math.cos(a), Math.sin(a)]; });
    const dot = (ix, iy, dx, dy) => { const v = g[iy * n + ix]; return v[0] * dx + v[1] * dy; };
    const fade = t => t * t * t * (t * (t * 6 - 15) + 10);
    for (let r = 0; r < N; r++) {
      const y = r * 0.025 * freq, y0 = Math.floor(y), fy = y - y0, v = fade(fy);
      for (let c = 0; c < N; c++) {
        const x = c * 0.025 * freq, x0 = Math.floor(x), fx = x - x0, u = fade(fx);
        h[r * N + c] += amp * 1.414 * (
          (dot(x0, y0, fx, fy) * (1 - u) + dot(x0 + 1, y0, fx - 1, fy) * u) * (1 - v) +
          (dot(x0, y0 + 1, fx, fy - 1) * (1 - u) + dot(x0 + 1, y0 + 1, fx - 1, fy - 1) * u) * v);
      }
    }
  }
  let lo = Infinity, hi = -Infinity;
  for (const z of h) { if (z < lo) lo = z; if (z > hi) hi = z; }
  return h.map(z => (z - lo) / (hi - lo));
}

// 시험장: 평지 위 시설 8개. 이름, 가운데 위치(m), 높이 함수(u, v는 시설 가운데 기준, 크기 2.6 x 2.6 m)
const TAN = a => Math.tan(a * Math.PI / 180), cut = (x, a, b) => Math.min(b, Math.max(a, x));
const faces = (u, v) => [-v, u, v, -u].map(d => d - 0.35); // 남, 동, 북, 서쪽 면에서 꼭대기까지의 거리
const rim = (u, v, w) => cut((1.3 - Math.max(Math.abs(u), Math.abs(v))) / w, 0, 1); // 가장자리를 바닥까지 낮춘다
function facilities(rand) {
  const r = (a, b) => a + (b - a) * rand();
  const stones = Array.from({ length: 70 }, () => [r(-1.15, 1.15), r(-1.15, 1.15), r(0.015, 0.05), r(0.04, 0.09)]);
  const blocks = Array.from({ length: 169 }, (_, i) => r(0, 0.01 + 0.04 * (i % 13) / 12)); // 서쪽 1 cm -> 동쪽 5 cm
  return [
    ['계단 1·2·3·4 cm', 0, 3.1, (u, v) => Math.max(0, Math.min(...faces(u, v).map((d, i) => 0.12 - Math.ceil(Math.max(0, d - 1e-9) / [0.08, 0.15, 0.2, 0.25][i]) * [0.01, 0.02, 0.03, 0.04][i])))],
    ['경사로 10·15·20·25도', 3.1, 3.1, (u, v) => cut(Math.min(...faces(u, v).map((d, i) => 0.16 - TAN(10 + 5 * i) * d)), 0, 0.16)],
    ['빨래판', 3.1, 0, (u, v) => (0.01 + 0.04 * (u + 1.3) / 2.6) * (1 - Math.cos(2 * Math.PI * (u + 1.3) / 0.4)) / 2 * rim(u, v, 0.2)],
    ['돌밭', 3.1, -3.1, (u, v) => stones.reduce((h, [x, y, top, R]) => Math.max(h, top * Math.exp(-((u - x) ** 2 + (v - y) ** 2) / (2 * R * R))), 0) * rim(u, v, 0.1)],
    ['외나무다리 40·25·15 cm', 0, -3.1, (u, v) => [[-0.8, 0.4], [0, 0.25], [0.7, 0.15]].some(([x, w]) => Math.abs(u - x) <= w / 2 + 1e-9) ? 0.06 * cut((1.3 - Math.abs(v)) / 0.4, 0, 1) : 0],
    ['옆 비탈 10·15·20도', -3.1, -3.1, (u, v) => { const k = cut(Math.floor((u + 1.3) / 0.8667), 0, 2), w = Math.abs(u + 0.8667 - k * 0.8667); return Math.max(0, TAN(10 + 5 * k) * (0.4333 - w)) * cut((1.3 - Math.abs(v)) / 0.5, 0, 1); }],
    ['블록 1~5 cm', -3.1, 0, (u, v) => blocks[cut(Math.floor((v + 1.3) / 0.2), 0, 12) * 13 + cut(Math.floor((u + 1.3) / 0.2), 0, 12)]],
    ['분화구', -3.1, 3.1, (u, v) => 0.13 * Math.exp(-(((Math.hypot(u, v) - 0.8) / 0.25) ** 2)) * rim(u, v, 0.2)],
  ];
}

// -> { data: 0..1 격자, top: 최고 높이(m) }
export function makeMap(style, seed) {
  let extra = {};
  const rand = rng(seed), u = (a, b) => a + (b - a) * rand();
  const grid = f => Float64Array.from({ length: N * N }, (_, i) => f((i % N) * 0.025, Math.floor(i / N) * 0.025, i % N, Math.floor(i / N)));
  const tile = (x, y) => Math.max(Math.abs(x % 4 - 2), Math.abs(y % 4 - 2)); // 4 m 칸의 가운데에서 떨어진 거리
  let h;
  if (style === 'yard') {
    const F = facilities(rand);
    h = grid((x, y) => { const f = F.find(f => Math.abs(x - 5 - f[1]) <= 1.3 && Math.abs(y - 5 - f[2]) <= 1.3); return f ? f[3](x - 5 - f[1], y - 5 - f[2]) / ROUGH : 0; }); // 이름표의 숫자가 실제 크기
    extra = { spawn: [0, 0, Math.PI / 2], signs: F.map(([name, x, y]) => ({ name, x, y })) };
  } else if (style === 'bumpy') h = fractal(rand, 0.4, 3, 0.6).map(z => z * 0.035);
  else if (style === 'blocks') { // 25 cm 블록, 높이 차 2.5 cm까지
    const b = Array.from({ length: 41 * 41 }, rand), f = fractal(rand, 3, 2, 0.4);
    h = grid((x, y, c, r) => b[Math.floor(r / 10) * 41 + Math.floor(c / 10)] * 0.025 + f[r * N + c] * 0.08);
  } else if (style === 'ramps') { // 칸마다 5~15도
    const s = Array.from({ length: 9 }, () => Math.tan(u(5, 15) * Math.PI / 180));
    h = grid((x, y, c, r) => Math.min(0.25, Math.max(0, s[Math.floor(r / 160) * 3 + Math.floor(c / 160)] * (1.8 - tile(x, y)))));
  } else if (style === 'stairs') h = grid((x, y) => Math.floor(Math.min(1.6, Math.max(0, 1.8 - tile(x, y))) / 0.25) * 0.02);
  else if (style === 'rocks') { // 1.5~4 cm 둥근 돌 120개
    h = new Float64Array(N * N);
    for (let k = 0; k < 120; k++) {
      const cx = u(0, 10), cy = u(0, 10), top = u(0.015, 0.04), R = u(0.05, 0.12), at = v => Math.trunc(v / 0.025);
      for (let r = Math.max(0, at(cy - 3 * R)); r < Math.min(N, at(cy + 3 * R) + 1); r++)
        for (let c = Math.max(0, at(cx - 3 * R)); c < Math.min(N, at(cx + 3 * R) + 1); c++)
          h[r * N + c] = Math.max(h[r * N + c], top * Math.exp(-((c * 0.025 - cx) ** 2 + (r * 0.025 - cy) ** 2) / (2 * R * R)));
    }
  } else if (style === 'washboard') h = grid((x, y) => 0.006 * (Math.sin(2 * Math.PI * x / 0.6) + 1) + 0.005 * (Math.sin(2 * Math.PI * y / 0.9) + 1));
  else if (style === 'tilted') {
    const f = fractal(rand, 1, 2, 0.5);
    h = grid((x, y, c, r) => Math.tan(7 * Math.PI / 180) * (3 - Math.abs(x % 6 - 3)) + f[r * N + c] * 0.01);
  } else if (style === 'hills') h = fractal(rand, 4, 3, 0.4).map(z => z * 0.30);
  else if (style === 'steps') h = fractal(rand, 2.5, 2, 0.4).map(z => Math.floor(z * 0.15 / 0.015) * 0.015);
  else h = fractal(rand, 2, 5, 0.7).map(z => z * 0.20);
  const top = h.reduce((a, b) => Math.max(a, b), 1e-9);
  // MuJoCo는 지도 PNG를 8비트로 읽는다. AI가 배운 땅과 같게 255단계로 맞춘다
  return { data: Float32Array.from(h, z => Math.round(z / top * 255) / 255), top: Math.max(top * ROUGH, 1e-4), ...extra };
}
