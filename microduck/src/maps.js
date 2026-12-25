// microduck_terrain.py heights()의 JS판: 10 x 10 m, 2.5 cm 격자
export const N = 401, HALF = 5, ROUGH = 1.2;
export const STYLES = { perlin: '울퉁불퉁', steps: '계단 언덕', hills: '긴 언덕' };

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
  const rand = rng(seed);
  let h;
  if (style === 'hills') h = fractal(rand, 4, 3, 0.4).map(z => z * 0.30);
  else if (style === 'steps') h = fractal(rand, 2.5, 2, 0.4).map(z => Math.floor(z * 0.15 / 0.015) * 0.015);
  else h = fractal(rand, 2, 5, 0.7).map(z => z * 0.20);
  const top = h.reduce((a, b) => Math.max(a, b), 1e-9);
  // MuJoCo는 지도 PNG를 8비트로 읽는다. AI가 배운 땅과 같게 255단계로 맞춘다
  return { data: Float32Array.from(h, z => Math.round(z / top * 255) / 255), top: Math.max(top * ROUGH, 1e-4) };
}
