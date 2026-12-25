// 학습이 저장한 stable-baselines3 zip을 그대로 읽어 걷기 신경망으로 만든다.
async function unzip(buf) {
  const u8 = new Uint8Array(buf), dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength), files = {};
  let e = u8.length - 22;
  while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw Error('zip이 아닙니다');
  let p = dv.getUint32(e + 16, true);
  for (let i = dv.getUint16(e + 10, true); i > 0; i--) {
    const method = dv.getUint16(p + 10, true), size = dv.getUint32(p + 20, true);
    const nl = dv.getUint16(p + 28, true), skip = dv.getUint16(p + 30, true) + dv.getUint16(p + 32, true);
    const at = dv.getUint32(p + 42, true), name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nl));
    files[name] = async () => {
      const s = at + 30 + dv.getUint16(at + 26, true) + dv.getUint16(at + 28, true), raw = u8.slice(s, s + size);
      if (method === 0) return raw;
      return new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
    };
    p += 46 + nl + skip;
  }
  return files;
}

// data.pkl에서 "텐서 이름 -> 저장소 번호"만 뽑는다 (이름 문자열 다음에 나오는 숫자 문자열)
function tensorKeys(pkl) {
  const dv = new DataView(pkl.buffer, pkl.byteOffset, pkl.byteLength), out = {}, dec = new TextDecoder();
  let name = null;
  for (let i = 0; i + 5 < pkl.length; i++) {
    if (pkl[i] !== 0x58) continue; // 'X' = BINUNICODE
    const n = dv.getUint32(i + 1, true);
    if (n === 0 || n > 200 || i + 5 + n > pkl.length) continue;
    const s = dec.decode(pkl.subarray(i + 5, i + 5 + n));
    if (/^[\w.]+\.(weight|bias)$/.test(s)) name = s;
    else if (name && /^\d+$/.test(s)) { out[name] = s; name = null; }
    else continue;
    i += 4 + n;
  }
  return out;
}

export async function loadPolicy(buf, cfg) {
  const bad = why => Error(`이 게임에 맞는 AI 파일이 아니에요. ${why}`);
  let layers;
  try {
    const outer = await unzip(buf), inner = await unzip(await outer['policy.pth']());
    const pkl = Object.keys(inner).find(n => n.endsWith('/data.pkl')), dir = pkl.slice(0, -8);
    const keys = tensorKeys(await inner[pkl]());
    const get = async n => { const b = await inner[`${dir}data/${keys[n]}`](); return new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4); };
    layers = [];
    for (const n of ['mlp_extractor.policy_net.0', 'mlp_extractor.policy_net.2', 'mlp_extractor.policy_net.4', 'action_net']) {
      const w = await get(n + '.weight'), b = await get(n + '.bias');
      layers.push({ w, b, nin: w.length / b.length, nout: b.length });
    }
  } catch { throw bad('학습이 저장한 terrain_…_steps.zip을 골라 주세요.'); }
  const dim = layers[0].nin;
  if (![61, 63, 70].includes(dim)) throw bad(`입력이 ${dim}개인데 61, 63, 70개만 지원해요.`);
  if (layers.some((l, i) => i && l.nin !== layers[i - 1].nout) || layers[3].nout !== 14) throw bad('신경망 모양이 달라요.');
  if (layers.some(l => !l.w.every(Number.isFinite) || !l.b.every(Number.isFinite))) throw bad('값이 깨져 있어요.');

  const norm = raw => { // TerrainEnv.norm
    const x = Float32Array.from(raw.slice(0, dim));
    for (let i = 48; i < 51; i++) x[i] *= 2;
    for (let i = 0; i < 61; i++) x[i] = (x[i] - cfg.mean[i]) / cfg.div[i];
    for (let i = 61; i < Math.min(63, dim); i++) x[i] = 2 * x[i] - 1;
    return x;
  };
  return { dim, norm, act: raw => forward(layers, norm(raw)) };
}

function forward(layers, x) {
  layers.forEach(({ w, b, nin, nout }, k) => {
    const y = new Float32Array(nout);
    for (let o = 0, p = 0; o < nout; o++) {
      let s = b[o];
      for (let i = 0; i < nin; i++) s += w[p++] * x[i];
      y[o] = k < 3 && s < 0 ? Math.expm1(s) : s;
    }
    x = y;
  });
  return x;
}

// tools/build_models.py가 묶은 모델. gain: 속도 명령에 곱하는 값 (기본 모델은 명령의 절반 속도로 걸어서 험지에서는 2배로 준다)
export function loadModel(buf) {
  const dims = new Uint32Array(buf, 0, 5), f = new Float32Array(buf, 20); let p = 0;
  const take = n => f.subarray(p, p += n), mean = take(61), div = take(61);
  const layers = [0, 1, 2, 3].map(i => ({ nin: dims[i], nout: dims[i + 1], w: take(dims[i] * dims[i + 1]), b: take(dims[i + 1]) }));
  if (p !== f.length) throw Error('모델 파일 크기가 달라요');
  return { dim: 61, act: (raw, gain = 2) => forward(layers, Float32Array.from(mean, (m, i) => (raw[i] * (i >= 48 && i < 51 ? gain : 1) - m) / div[i])) };
}

// microduck_play.py의 달리기 규칙: 앞으로 끝까지 밀면 달리기 모델, 멈추면 충분히 느려진 뒤 기본 모델이 1초에 걸쳐 이어받는다
const HEAD = [5, 6, 7, 8], clip = (x, m) => Math.min(m, Math.max(-m, x));
export class Runner {
  constructor(base, run) { this.base = base; this.fast = run; this.reset(); }
  reset() { this.running = false; this.k = 50; }
  step(sim, goal) {
    const want = goal[0] > 0.36 && Math.abs(goal[1]) < 0.4, q = sim.d.qpos;
    if (want && !this.running) { this.running = true; sim.cmd = [Math.max(sim.cmd[0], 0.3), 0, 0]; }
    if (this.running && !want) {
      const y = sim.yaw(), v = sim.d.qvel;
      if (sim.cmd[0] <= 0.35 && v[0] * Math.cos(y) + v[1] * Math.sin(y) < 0.15) { this.running = false; this.k = 0; this.head = HEAD.map(h => q[sim.jq[sim.acts[h]]] - sim.def[h]); }
    }
    if (this.running) return sim.step({ act: raw => { const a = this.fast.act(raw, 1); HEAD.forEach(h => { a[h] = clip(a[h], 3); }); return a; } }, [want ? 1.5 : 0.15, 0]);
    return sim.step({ act: raw => {
      const a = this.base.act(raw, 1);
      if (this.k < 50) { const t = ++this.k / 50; HEAD.forEach((h, i) => { a[h] = (1 - t) * this.head[i] + t * clip(a[h], 20); }); }
      return a;
    } }, goal);
  }
}
