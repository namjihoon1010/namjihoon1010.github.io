// 시험장: 32 x 32 m 평지 위의 시설 14개. 길은 모두 갈수록 어려워지고, 숫자표가 그 자리의 실제 크기다.
export const YARD = 16, CELL = 0.025;
const PI = Math.PI, TAU = 2 * PI, tan = a => Math.tan(a * PI / 180);
const cut = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), ease = x => { x = cut(x); return x * x * (3 - 2 * x); };
// 칠 번호 -> 색. 0은 초록 바둑판. 19는 사진을 입히는 곳
export const COLORS = [null, '#4a4c50', '#e6e6e0', '#c23a30', '#a9a8a2', '#8d8c87', '#55683a', '#6f7f48', '#7d6547', '#8f7c60', '#5b5a58', '#7c7a75', '#a09c93', '#a87b4c', '#8f6539', '#c9b283', '#a4583f', '#8a4632', '#94949a', '#7d6547'];
const [, ASPHALT, WHITE, RED, CON1, CON2, , GRASS, SOIL, GRAVEL, ROCK1, ROCK2, ROCK3, WOOD1, WOOD2, SAND, BRICK1, BRICK2, MOON] = COLORS.keys();

// ---- 레이싱 트랙 (가운데 기준 좌표, 폭 1 m, 닫힌 곡선)
const T0 = [8.8, 9.2], CTRL = [[-3.4, -3.6], [-1, -3.7], [1.6, -3.6], [3.7, -2.9], [3.9, -1.2], [2.4, -0.4], [1.0, 0.4], [1.5, 1.6], [3.4, 1.9], [3.7, 3.3], [1.8, 3.9], [-0.2, 3.3], [-1.1, 1.8], [-2.2, 1.9], [-2.8, 3.4], [-4.0, 3.2], [-4.2, 1], [-3.4, -0.8], [-4.2, -2.2]];
const track = [];
CTRL.forEach((_, i) => {
  const [a, b, c, d] = [-1, 0, 1, 2].map(k => CTRL[(i + k + CTRL.length) % CTRL.length]);
  for (let k = 0; k < 16; k++) { const t = k / 16; track.push([0, 1].map(j => 0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t ** 3))); }
});
const M = track.length, START = 14, near = (i, k) => track[(i + k + M) % M];
function nearest(x, y) { let best = 1e9, i = 0; for (let k = 0; k < M; k++) { const d = (track[k][0] - x) ** 2 + (track[k][1] - y) ** 2; if (d < best) { best = d; i = k; } } return [i, Math.sqrt(best)]; }
function trackAt(x, y) {
  const [i, dist] = nearest(x, y), p = near(i, -1), q = near(i, 1), l = Math.hypot(q[0] - p[0], q[1] - p[1]);
  const side = ((q[0] - p[0]) * (y - track[i][1]) - (q[1] - p[1]) * (x - track[i][0])) / l, d = Math.max(Math.abs(side), dist * 0.98);
  if (d > 0.85) return 0;
  const paint = d > 0.5 ? 0 : d > 0.42 ? (Math.floor(i / 5) % 2 ? RED : WHITE) : Math.abs(i - START) < 2 && (Math.floor((side + 5) / 0.1) + i) % 2 ? WHITE : ASPHALT;
  return [0.05 * (1 - Math.cos(TAU * 4 * i / M)) * (1 - ease((d - 0.5) / 0.35)), paint];
}
// 한 바퀴 기록: 네 구간을 차례로 지나 출발선으로 돌아와야 한다. 트랙을 벗어나면 무효
export class Lap {
  best = null; stop() { this.t = null; }
  update(x, y, dt) { // -> 화면에 쓸 글, 트랙 밖이면 null
    const [i, d] = nearest(x - T0[0], y - T0[1]), k = (i - START + M) % M, quarter = Math.floor(4 * k / M);
    if (d > 0.6) { this.stop(); return null; }
    if (this.t != null) this.t += dt;
    if (this.t != null && quarter === this.next && quarter) this.next = (quarter + 1) % 4;
    if (k < 20 && this.last >= M - 20) {
      if (this.t != null && this.next === 0) { this.done = this.t; this.best = Math.min(this.best ?? Infinity, this.t); }
      this.t = 0; this.next = 1;
    }
    this.last = k;
    return `레이싱 트랙 ${this.t == null ? '출발선을 지나면 시작' : this.t.toFixed(1) + '초'}${this.best ? ` · 최고 ${this.best.toFixed(1)}초` : ''}`;
  }
}

// ---- 산길: tools/build_trail.py가 실제 지면 스캔을 이어 만든 조각. 색은 사진(assets/trail.jpg)
let hill = null;
export function setMountain(buf) { const [w, h] = new Uint16Array(buf, 0, 2); hill = { w, h, z: new Uint16Array(buf, 4) }; }
const PHOTO = 19, MX = -9, mw = () => (hill.w - 1) * CELL, mh = () => (hill.h - 1) * CELL, MY = () => 1.8 + mh() / 2;
const mountain = (x, y) => [(hill.z[Math.round((y + mh() / 2) / CELL) * hill.w + Math.round((x + mw() / 2) / CELL)] ?? 0) / 5000, PHOTO];

const LEN = 12.8, X0 = 2.4;
export function facilities(rand) {
  const r = (a, b) => a + (b - a) * rand(), many = (n, f) => Array.from({ length: n }, (_, i) => f(i)), list = [];
  list.push({ name: '산길', cx: MX, cy: MY(), w: mw(), h: mh(), f: mountain, photo: true, spawn: [MX, 1.35, PI / 2], sign: [MX - 1.4, 1.7], marks: [],
    read: (x, y) => { const z = mountain(x - MX, y - MY())[0]; return [z, `높이 ${z.toFixed(1)} m`]; } });
  list.push({ name: '레이싱 트랙', cx: T0[0], cy: T0[1], w: 10.4, h: 9.6, f: trackAt, spawn: [T0[0] - 2.2, T0[1] - 3.68, 0], sign: [T0[0] - 0.9, T0[1] - 4.5], marks: [], path: many(M + 20, i => track[(i + 8) % M]).map(p => [p[0] + T0[0], p[1] + T0[1]]) });

  // 가운데 광장에서 서쪽(-1)이나 동쪽(1)으로 뻗은 길. s = 들어온 거리, v = 길 가운데에서 옆으로 벗어난 거리
  const rows = { '-1': 0, 1: 0 };
  const lane = (dir, name, f, stages) => {
    const y = -0.2 - 2.3 * rows[dir]++, cx = dir * (X0 + LEN / 2);
    list.push({ name, cx, cy: y, w: LEN, h: 1.5, f: (x, v) => f(LEN / 2 + dir * x, v), spawn: [dir * (X0 - 0.45), y, dir > 0 ? 0 : PI], sign: [dir * X0, y + 0.95],
      marks: stages.map(([s, t]) => [dir * (X0 + s), y + 0.85, t]),
      read: x => { const s = dir * x - X0; let k = -1; stages.forEach(([a], i) => { if (s >= a - 0.02) k = i; }); return k < 0 ? null : [s, stages[k][1]]; } });
  };
  const end = s => cut((LEN - s) / 0.5), grow = s => cut((s - 0.3) / 11.7); // 0 -> 1로 어려워진다
  const at = (n, f) => many(n, k => [0.3 + 11.7 * k / (n - 1), f(k)]);

  lane(-1, '경사로', s => { let z = 0; for (let k = 0; k < 19; k++) z += (0.1 + 0.05 * k) * cut(s - 0.64 * k, 0, 0.64); return [z, Math.floor(s / 0.64) % 2 ? CON1 : CON2]; }, many(19, k => [0.64 * k, `${10 + 5 * k}%`]));
  lane(-1, '계단', s => { const n = cut(Math.floor(s / 0.34) + 1, 0, 36), g = Math.floor(n / 3); return [(3 * g * (g + 1) / 2 + (n - 3 * g) * (g + 1)) / 100, n % 2 ? CON1 : CON2]; }, many(12, k => [1.02 * k, `${k + 1} cm`]));
  lane(-1, '뛰어내리기', s => { if (s < 5) return [0.9 * s / 5, CON2]; const n = cut(Math.floor((s - 5.5) / 0.8) + 1, 0, 9); return [0.9 - n * (n + 1) / 100, n % 2 ? CON1 : CON2]; }, many(9, k => [5.5 + 0.8 * k, `${2 * k + 2} cm`]));
  lane(-1, '옆으로 기운 길', (s, v) => [tan(5 + 30 * grow(s)) * (v + 0.75) * cut(s / 0.6) * end(s), Math.floor((s - 0.3) / 1.95) % 2 ? SOIL : GRAVEL], at(7, k => `${5 + 5 * k}도`));
  lane(-1, '좁아지는 길', (s, v) => Math.abs(v) <= 0.3 - 0.25 * grow(s) ? [0.1 * cut(s / 0.6) * end(s), Math.floor(s / 0.15) % 2 ? WOOD1 : WOOD2] : 0, at(11, k => `${60 - 5 * k} cm`));
  const pads = []; let a = 0.8; for (let k = 0; k <= 15; k++) { pads.push([a, a + 0.6]); a += 0.6 + (k + 1) / 100; }
  lane(-1, '징검다리', (s, v) => Math.abs(v) > 0.4 ? 0 : s < 0.8 ? [0.1 * cut(s / 0.6), WOOD2] : s > pads[15][1] ? [0.1 * end(s), WOOD2] : pads.some(([p, q]) => s >= p && s < q) ? [0.1, WOOD1] : 0, many(15, k => [pads[k][1], `${k + 1} cm`]));

  lane(1, '큰 파도', s => { const k = Math.floor(s); return k > 11 ? 0 : [0.02 * (k + 1) * (1 - Math.cos(TAU * s)) / 2, SAND]; }, many(12, k => [k, `${2 * k + 2} cm`]));
  const cubes = many(64 * 8, () => rand());
  lane(1, '블록', (s, v) => { const c = Math.min(63, Math.floor(s / 0.2)), k = c * 8 + Math.floor((v + 0.8) / 0.2); return [cubes[k] * (0.01 + 0.11 * grow(c * 0.2)), k * 7 % 3 ? BRICK1 : BRICK2]; }, at(12, k => `${k + 1} cm`));
  const stones = many(210, k => { const s = 0.3 + 12 * k / 210, g = grow(s), q = r(0.6, 1); return [s, r(-0.65, 0.65), (0.01 + 0.14 * g) * q, (0.05 + 0.09 * g) * q, k % 3]; });
  lane(1, '돌길', (s, v) => { let h = 0, p = GRAVEL; for (const [b, c, top, R, t] of stones) { const d = ((s - b) ** 2 + (v - c) ** 2) / (R * R); if (d < 1) { const z = top * Math.sqrt(1 - d); if (z > h) { h = z; p = [ROCK1, ROCK2, ROCK3][t]; } } } return [h, p]; }, at(8, k => `${1 + 2 * k} cm`));
  const plates = many(110, k => [12.8 * (k + rand()) / 110, r(-0.8, 0.8), rand(), r(-1, 1), r(-1, 1), k % 2]);
  lane(1, '지진 난 땅', (s, v) => { let p, m = 9; for (const q of plates) { const d = (s - q[0]) ** 2 + (v - q[1]) ** 2; if (d < m) { m = d; p = q; } } const H = 0.01 + 0.11 * grow(p[0]); return [Math.max(0, H * (p[2] + 1.2 * (p[3] * (s - p[0]) + p[4] * (v - p[1])))) * end(s), p[5] ? ASPHALT : CON2]; }, at(12, k => `${k + 1} cm`));
  const holes = many(26, k => { const s = 0.6 + 11.6 * k / 25; return [s, r(-0.35, 0.35), 0.18 + 0.2 * grow(s), 0.02 + 0.16 * grow(s)]; });
  lane(1, '구덩이', (s, v) => { const base = 0.2 * cut(s / 1.5) * end(s) + 0.001; let z = base; for (const [b, c, R, D] of holes) { const q = Math.hypot(s - b, v - c) / R; if (q < 1) z = Math.min(z, base - Math.min(D, base) * (1 - q * q)); } return [Math.max(0, z), MOON]; }, at(9, k => `${2 + 2 * k} cm`));
  lane(1, '둥근 언덕', (s, v) => [(0.02 + 0.18 * grow(s)) * (Math.sin(TAU * s / 0.8) * Math.sin(TAU * (v + 0.2) / 0.8) + 1) / 2 * cut(s / 0.4) * end(s), GRASS], at(10, k => `${2 + 2 * k} cm`));
  return list;
}

export function makeYard(rand) {
  const n = 2 * YARD / CELL + 1, h = new Float32Array(n * n), paint = new Uint8Array(n * n), list = facilities(rand), ix = v => Math.round((v + YARD) / CELL);
  for (const { cx, cy, w, h: hh, f } of list)
    for (let r = ix(cy - hh / 2); r <= ix(cy + hh / 2); r++) for (let c = ix(cx - w / 2); c <= ix(cx + w / 2); c++) {
      const v = f(c * CELL - YARD - cx, r * CELL - YARD - cy), i = r * n + c;
      if (v) { h[i] = v[0]; paint[i] = v[1]; }
    }
  return { h, n, half: YARD, paint, facilities: list };
}
