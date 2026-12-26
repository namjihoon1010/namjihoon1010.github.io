// microduck_terrain.py heights()의 JS판: 10 x 10 m, 2.5 cm 격자
import { makeYard } from './yard.js?v=579c7693';
export { setMountain, COLORS, Lap } from './yard.js?v=579c7693';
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

// -> { data: 0..1 격자, top: 최고 높이(m) }
export function makeMap(style, seed) {
  if (style === 'yard') { // 3 m 높이까지 있어 8비트로는 1 cm씩 끊긴다. 여기만 그대로 쓴다
    const y = makeYard(rng(1)), top = y.h.reduce((a, b) => Math.max(a, b), 0);
    return { ...y, h: undefined, data: y.h.map(z => z / top), top };
  }
  const rand = rng(seed), u = (a, b) => a + (b - a) * rand();
  const grid = f => Float64Array.from({ length: N * N }, (_, i) => f((i % N) * 0.025, Math.floor(i / N) * 0.025, i % N, Math.floor(i / N)));
  const tile = (x, y) => Math.max(Math.abs(x % 4 - 2), Math.abs(y % 4 - 2)); // 4 m 칸의 가운데에서 떨어진 거리
  let h;
  if (style === 'bumpy') h = fractal(rand, 0.4, 3, 0.6).map(z => z * 0.035);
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
  return { data: Float32Array.from(h, z => Math.round(z / top * 255) / 255), top: Math.max(top * ROUGH, 1e-4), n: N, half: HALF };
}
