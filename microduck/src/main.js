import * as THREE from 'three';
import { toCreasedNormals } from '../vendor/BufferGeometryUtils.js';
import loadMujoco from '../vendor/mujoco.js';
import { Sim, DT } from './sim.js?v=579c7693';
import { loadPolicy, loadModel, Runner } from './policy.js?v=579c7693';
import { makeMap, setMountain, STYLES, COLORS, Lap } from './maps.js?v=579c7693';

const $ = id => document.getElementById(id);
const get = async (p, kind) => { const r = await fetch(p); if (!r.ok) throw Error(`${p} ${r.status}`); return r[kind](); };
let msgTimer;
const say = (t, ms) => { $('msg').textContent = t; clearTimeout(msgTimer); if (ms) msgTimer = setTimeout(() => { $('msg').textContent = ''; }, ms); };

// ---- 화면
const renderer = new THREE.WebGLRenderer({ canvas: $('c'), antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(45, 1, 0.02, 60);
scene.background = new THREE.Color(0xa9c4d6);
scene.fog = new THREE.Fog(0xa9c4d6, 4, 14);
camera.up.set(0, 0, 1);
scene.add(new THREE.HemisphereLight(0xe8f2ff, 0x6b7058, 1.6));
const sun = new THREE.DirectionalLight(0xfff4e0, 2.6), SUN = new THREE.Vector3(-1.4, -0.8, 1.3);
sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024); sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.002;
Object.assign(sun.shadow.camera, { left: -.5, right: .5, top: .5, bottom: -.5, near: .1, far: 5 });
scene.add(sun, sun.target);
const resize = () => { renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); };
addEventListener('resize', resize); resize();

const checker = new THREE.DataTexture(new Uint8Array([122, 138, 104, 255, 106, 122, 90, 255, 106, 122, 90, 255, 122, 138, 104, 255]), 2, 2);
checker.wrapS = checker.wrapT = THREE.RepeatWrapping; checker.colorSpace = THREE.SRGBColorSpace;
checker.magFilter = THREE.NearestFilter; checker.minFilter = THREE.LinearMipmapLinearFilter; checker.generateMipmaps = true; checker.needsUpdate = true;
const land = new THREE.Group(); scene.add(land);
const landMat = new THREE.MeshLambertMaterial({ map: checker, vertexColors: true, side: THREE.DoubleSide });
landMat.color.setScalar(255 / 40); // 조각 색은 1.0을 40으로 저장한다
const PAINT = COLORS.map(c => { const k = c && new THREE.Color(c); return (k ? [k.r / 0.195, k.g / 0.254, k.b / 0.138] : [1, 1, 1]).map(v => Math.min(255, Math.round(v * 40))); }); // 바닥 무늬의 밝은 칸 색에 곱해 원하는 색을 낸다
// 땅을 2 m 조각으로 나눠 가까운 곳만 촘촘히 그린다. 조각 둘레에는 틈을 가리는 짧은 치마를 단다
const Q = 80, COARSE = 4, chunkIndex = step => {
  const w = Q + 1, a = [], quad = (p, q, r, s) => a.push(p, q, r, q, s, r);
  for (let r = 0; r < Q; r += step) for (let c = 0; c < Q; c += step) quad(r * w + c, r * w + c + step, (r + step) * w + c, (r + step) * w + c + step);
  const skirt = w * w;
  for (let k = 0; k < Q; k += step) [k => k, k => Q * w + k, k => k * w, k => k * w + Q].forEach((at, e) => quad(at(k), at(k + step), skirt + e * w + k, skirt + e * w + k + step));
  return new THREE.BufferAttribute(new Uint16Array(a), 1);
};
const FINE = chunkIndex(1), MID = chunkIndex(2), FAR = chunkIndex(COARSE);
const signs = new THREE.Group(); scene.add(signs);
function drawSigns(map) { // 시설 이름표와 단계 숫자
  const list = (map.facilities ?? []).flatMap(f => [[f.name, ...f.sign, 0.2, 0.55], ...(f.marks ?? []).map(([x, y, t]) => [t, x, y, 0.09, 0.12])]);
  const ground = (x, y) => map.data[Math.round((y + map.half) / 0.025) * map.n + Math.round((x + map.half) / 0.025)] * map.top;
  signs.children.forEach(s => { s.material.map.dispose(); s.material.dispose(); }); signs.clear();
  for (const [name, x, y, size, up] of list) {
    const c = document.createElement('canvas'), g = c.getContext('2d'), font = '600 40px "Malgun Gothic","Apple SD Gothic Neo",sans-serif';
    g.font = font; c.width = g.measureText(name).width + 40; c.height = 64;
    g.font = font; g.fillStyle = '#1d2a33'; g.fillRect(0, 0, c.width, 64); g.fillStyle = '#fff'; g.textBaseline = 'middle'; g.fillText(name, 20, 34);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t }));
    s.scale.set(size * c.width / 64, size, 1); s.position.set(x, y, ground(x, y) + up); signs.add(s);
  }
}
const trailMat = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }), trail = new THREE.Mesh(new THREE.BufferGeometry(), trailMat);
trail.receiveShadow = true; scene.add(trail);
function photoGeometry(f, H, cell, half) { // 둘레 한 줄은 땅까지 내려 옆면을 만든다
  const w = Math.round(f.w / cell) + 1, h = Math.round(f.h / cell) + 1, c0 = Math.round((f.cx - f.w / 2 + half) / cell), r0 = Math.round((f.cy - f.h / 2 + half) / cell), pos = [], uv = [], idx = [];
  for (let r = -1; r <= h; r++) for (let c = -1; c <= w; c++) {
    const R = Math.min(h - 1, Math.max(0, r)), C = Math.min(w - 1, Math.max(0, c));
    pos.push((c0 + C) * cell - half, (r0 + R) * cell - half, R === r && C === c ? H(r0 + r, c0 + c) : 0); uv.push(C / (w - 1), R / (h - 1));
    if (r < h && c < w) { const i = (r + 1) * (w + 2) + c + 1; idx.push(i, i + 1, i + w + 2, i + 1, i + w + 3, i + w + 2); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}
function drawMap(map) {
  drawSigns(map);
  land.children.forEach(m => m.geometry.dispose()); land.clear();
  const { n, half, data, top, paint } = map, cell = 2 * half / (n - 1), w = Q + 1, H = (r, c) => data[Math.min(n - 1, Math.max(0, r)) * n + Math.min(n - 1, Math.max(0, c))] * top;
  for (let R = 0; R + 1 < n; R += Q) for (let C = 0; C + 1 < n; C += Q) {
    const count = w * w + 4 * w, pos = new Float32Array(3 * count), nor = new Float32Array(3 * count), uv = new Float32Array(2 * count), col = new Uint8Array(3 * count);
    const put = (i, r, c, drop) => {
      const dx = (H(r, c - 1) - H(r, c + 1)) / (2 * cell), dy = (H(r - 1, c) - H(r + 1, c)) / (2 * cell), l = Math.hypot(dx, dy, 1), x = c * cell - half, y = r * cell - half;
      pos.set([x, y, paint?.[r * n + c] === 19 ? -0.05 : H(r, c) - drop], 3 * i); // 사진을 입히는 곳은 아래 trail이 그린다
      nor.set([dx / l, dy / l, 1 / l], 3 * i); const code = paint?.[r * n + c] ?? 0;
      uv.set(code ? [0.25, 0.25] : [x / 0.5, y / 0.5], 2 * i); col.set(PAINT[code], 3 * i); // 칠한 곳에는 바둑판 무늬가 없다
    };
    for (let r = 0; r < w; r++) for (let c = 0; c < w; c++) put(r * w + c, R + r, C + c, 0);
    for (let k = 0; k < w; k++) [[0, k], [Q, k], [k, 0], [k, Q]].forEach(([r, c], e) => put(w * w + e * w + k, R + r, C + c, 0.12));
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.BufferAttribute(col, 3, true));
    g.setIndex(FAR); g.computeBoundingSphere();
    const m = new THREE.Mesh(g, landMat); m.receiveShadow = true; m.flat = g.boundingSphere.radius < 1.42; m.userData = [(C + Q / 2) * cell - half, (R + Q / 2) * cell - half]; land.add(m);
  }
  trail.geometry.dispose(); trail.visible = false;
  const f = map.facilities?.find(p => p.photo); if (f) { trail.geometry = photoGeometry(f, H, cell, half); trail.visible = true; }
  scene.fog.near = half > 5 ? 9 : 4; scene.fog.far = half > 5 ? 30 : 14;
}
function detail(x, y) { for (const m of land.children) { const d = Math.hypot(m.userData[0] - x, m.userData[1] - y); m.geometry.setIndex(m.flat || d > 10 ? FAR : d < 3.2 ? FINE : MID); } }

// ---- 입력
const keys = new Set(), stick = { x: 0, y: 0 }, view = { az: 0, el: 18, dist: 0.9 };
const KEY = { KeyW: 'w', ArrowUp: 'w', KeyS: 's', ArrowDown: 's', KeyA: 'a', ArrowLeft: 'a', KeyD: 'd', ArrowRight: 'd' };
addEventListener('keydown', e => {
  if ($('dlg').open || e.ctrlKey || e.metaKey || e.altKey) return;
  if (KEY[e.code]) { keys.add(KEY[e.code]); e.preventDefault(); }
  if (e.repeat) return;
  if (e.code === 'KeyR') restart();
  if (e.code === 'KeyN') nextMap();
});
addEventListener('keyup', e => keys.delete(KEY[e.code]));
addEventListener('blur', () => keys.clear());

const knob = p => { $('knob').style.transform = `translate(${stick.x * 40}px,${-stick.y * 40}px)`; };
let stickId = null;
const moveStick = e => {
  if (e.pointerId !== stickId) return;
  const b = $('stick').getBoundingClientRect(), x = (e.clientX - b.left - b.width / 2) / 48, y = -(e.clientY - b.top - b.height / 2) / 48, l = Math.max(1, Math.hypot(x, y));
  stick.x = x / l; stick.y = y / l; knob();
};
$('stick').onpointerdown = e => { stickId = e.pointerId; $('stick').setPointerCapture(stickId); moveStick(e); };
$('stick').onpointermove = moveStick;
$('stick').onpointerup = $('stick').onpointercancel = e => { if (e.pointerId === stickId) { stickId = null; stick.x = stick.y = 0; knob(); } };

const drag = new Map(); // 한 손가락: 회전, 두 손가락: 확대
const cv = $('c');
cv.onpointerdown = e => { cv.setPointerCapture(e.pointerId); drag.set(e.pointerId, [e.clientX, e.clientY]); };
cv.onpointermove = e => {
  const o = drag.get(e.pointerId); if (!o) return;
  const gap = () => { const [a, b] = [...drag.values()]; return Math.hypot(a[0] - b[0], a[1] - b[1]); };
  const g0 = drag.size === 2 && gap();
  drag.set(e.pointerId, [e.clientX, e.clientY]);
  if (drag.size === 2) zoom(g0 / Math.max(gap(), 1));
  else if (drag.size === 1) {
    view.az -= 0.3 * (e.clientX - o[0]); cam.az -= 0.3 * (e.clientX - o[0]);
    view.el = Math.min(85, Math.max(2, view.el + 0.3 * (e.clientY - o[1])));
  }
};
cv.onpointerup = cv.onpointercancel = e => drag.delete(e.pointerId);
const zoom = f => { view.dist = Math.min(4, Math.max(0.3, view.dist * f)); };
cv.addEventListener('wheel', e => { e.preventDefault(); zoom(1.1 ** Math.sign(e.deltaY)); }, { passive: false });

const goal = () => { // 조이스틱은 기울인 만큼, 가운데 조금은 무시
  const dead = v => Math.abs(v) < 0.15 ? 0 : v;
  const on = k => +keys.has(k), lim = v => Math.max(-1, Math.min(1, v));
  return [0.4 * lim(on('w') - on('s') + dead(stick.y)), 1.5 * lim(on('a') - on('d') - dead(stick.x))];
};

// ---- 불러오기
const BASE = 690153104; // 목록을 못 받았을 때 쓰는 AI (teacher_best)
const FIXED = [{ steps: 'base', name: '기본 모델', note: '제조사가 만든 걷기, 추가 학습 전' }, { steps: 'run', name: '달리기 모델', note: '받은 원본. 평지용, 앞으로 끝까지 밀면 달려요' }];
let mj, xml, cfg, meshes, policy, sim, bodies = [], style = 'yard';
const cam = { az: 35, at: new THREE.Vector3() };

async function loadDuck() {
  const [parts, bin] = await Promise.all([get('assets/duck.json', 'json'), get('assets/duck.bin', 'arrayBuffer')]);
  const by = {};
  for (const p of parts) {
    const src = new Int16Array(bin, ...p.pos), g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(src, v => v * p.scale), 3));
    g.setIndex(new THREE.BufferAttribute(new Uint16Array(bin, ...p.idx), 1));
    const mesh = new THREE.Mesh(toCreasedNormals(g, 0.6), new THREE.MeshStandardMaterial({ color: new THREE.Color().setRGB(...p.rgba.slice(0, 3), THREE.SRGBColorSpace), roughness: .6 }));
    mesh.castShadow = mesh.receiveShadow = true;
    if (!by[p.body]) { by[p.body] = new THREE.Group(); scene.add(by[p.body]); }
    by[p.body].add(mesh);
  }
  return by;
}

function newMap() {
  const map = makeMap(style, Math.floor(Math.random() * 2 ** 31));
  sim?.dispose();
  sim = new Sim(mj, xml, meshes, cfg, map);
  bodies.forEach(b => { b.id = mj.mj_name2id(sim.m, mj.mjtObj.mjOBJ_BODY.value, b.name); });
  drawMap(map); places = map.facilities ?? []; $('go').hidden = !places.length; $('map').textContent = `${STYLES[style]} (${Object.keys(STYLES).indexOf(style) + 1}/${Object.keys(STYLES).length})`; restart();
}
function restart() { if (!sim) return; sim.reset(); policy.reset?.(); lap.stop(); run = null; $('rec').textContent = ''; cam.at.set(...sim.d.qpos.subarray(0, 3)); cam.az = 35 + deg(sim.yaw()) + view.az; }
function nextMap() { if (!sim || $('dlg').open) return; const k = Object.keys(STYLES); style = k[(k.indexOf(style) + 1) % k.length]; newMap(); say(STYLES[style], 1200); }
const deg = r => r * 180 / Math.PI;

$('reset').onclick = e => { restart(); e.target.blur(); };
$('next').onclick = e => { nextMap(); e.target.blur(); };
$('pick').onclick = () => { $('dlg').close(); $('file').click(); };
$('close').onclick = () => $('dlg').close();
const eok = n => (n / 1e8).toFixed(2) + '억 걸음';
const when = t => new Date(t * 1000).toLocaleString('ko-KR', { month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' });
let current = 0, places = [];
function choose(title, rows, own) { // rows: [이름, 작은 글씨, 지금 것인지, 누르면 할 일]
  $('dlgt').textContent = title; $('pick').hidden = !own;
  $('list').replaceChildren(...rows.map(([name, note, on, act]) => {
    const b = document.createElement('button'), s = document.createElement('small');
    b.textContent = name; s.textContent = note; b.append(s);
    if (on) b.setAttribute('aria-current', 'true');
    b.onclick = () => { $('dlg').close(); act(); };
    return b;
  }));
  keys.clear(); $('dlg').showModal(); $('list').scrollTop = 0;
}
$('go').onclick = e => {
  e.target.blur(); if (!sim) return;
  const to = spawn => () => { sim.spawn = spawn; restart(); }, here = s => String(s) === String(sim.spawn), home = [0, 0, Math.PI / 2];
  choose('시설로 이동', [['가운데 광장', '', here(home), to(home)], ...places.map(p => [p.name, '', here(p.spawn), to(p.spawn)])], false);
};
const getList = async () => { const r = await fetch('ai/list.json', { cache: 'no-cache' }); if (!r.ok) throw Error(r.status); return r.json(); }; // 걸음 수 순서
async function useSaved(i, text) {
  say('불러오는 중');
  try {
    const model = async n => loadModel(await get(`ai/${n}.bin`, 'arrayBuffer'));
    policy = i.steps === 'run' ? new Runner(...await Promise.all(['base', 'run_original'].map(model))) : i.name ? await model(i.steps) : await loadPolicy(await get(`ai/${i.steps}.zip`, 'arrayBuffer'), cfg);
  }
  catch (e) { console.error(e); return say('학습을 불러오지 못했어요. 인터넷 연결을 확인해 주세요.', 4000); }
  current = i.steps; $('ai').textContent = 'AI: ' + (i.name ?? `${eok(i.steps)} 학습`);
  if (sim) restart();
  say(text, 2500);
}
$('now').onclick = async e => {
  e.target.blur(); if (!sim) return;
  try { const i = (await getList()).at(-1); await useSaved(i, `${when(i.saved)}에 저장된 ${eok(i.steps)} 학습이에요`); }
  catch (e) { console.error(e); say('학습 목록을 불러오지 못했어요.', 4000); }
};
$('past').onclick = async e => {
  e.target.blur(); if (!sim) return;
  try {
    choose('과거 학습', [...FIXED, ...(await getList()).reverse()].map(i => { const name = i.name ?? eok(i.steps); return [name, i.note ?? when(i.saved), i.steps === current, () => useSaved(i, i.name ? `${name}로 바꿨어요` : `${name} 학습으로 바꿨어요`)]; }), true);
  } catch (e) { console.error(e); say('학습 목록을 불러오지 못했어요.', 4000); }
};
async function useFile(f) {
  if (!f) return;
  try {
    policy = await loadPolicy(await f.arrayBuffer(), cfg);
    const n = +/_(\d+)_steps/.exec(f.name)?.[1];
    current = n; $('ai').textContent = 'AI: ' + (n ? eok(n) + ' 학습' : f.name);
    restart(); say('새 AI로 바꿨어요', 1500);
  } catch (e) { say(e.message, 5000); }
}
$('file').onchange = e => { useFile(e.target.files[0]); e.target.value = ''; };
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => { e.preventDefault(); useFile(e.dataTransfer.files[0]); });

// ---- 기록: 지금 시설에서 가장 멀리 간 단계, 트랙은 한 바퀴 시간
const lap = new Lap(); let run = null;
function record() {
  const [x, y] = sim.d.qpos, f = places.find(p => Math.abs(x - p.cx) < p.w / 2 && Math.abs(y - p.cy) < p.h / 2);
  if (!f) return;
  sim.spawn = f.spawn; // 넘어지면 이 시설 앞에서 다시
  if (!f.read) { $('rec').textContent = lap.update(x, y, DT) ?? '레이싱 트랙 이탈'; return; }
  const got = f.read(x, y); if (run?.f !== f) run = { f, far: -1 };
  if (got && got[0] > run.far) { run.far = got[0]; run.text = `${f.name} ${got[1]}`; $('rec').textContent = run.text; }
}

// ---- 반복
const stat = window.stat = { ms: 0, steps: 0, falls: 0, pct: 0 };
let last = 0, acc = 0;
function step() {
  const t = performance.now(), r = policy.step ? policy.step(sim, goal()) : sim.step(policy, goal());
  stat.ms += performance.now() - t; stat.steps++; stat.pct = 100 * stat.ms / (stat.steps * DT * 1000);
  if (sim.fallenT === 1) { stat.falls++; say(run?.text ? `${run.text}에서 넘어졌어요` : '넘어졌어요', 1500); }
  if (!sim.fallenT) record();
  if (r.edge || sim.fallenT > 50) restart();
}
function draw(dt) {
  const { d } = sim, q = d.qpos, x = d.xpos, w = d.xquat, k = n => 1 - (1 - n) ** (dt / DT);
  for (const b of bodies) { b.obj.position.set(x[3 * b.id], x[3 * b.id + 1], x[3 * b.id + 2]); b.obj.quaternion.set(w[4 * b.id + 1], w[4 * b.id + 2], w[4 * b.id + 3], w[4 * b.id]); }
  cam.at.lerp(new THREE.Vector3(q[0], q[1], q[2]), k(0.15)); cam.at.z = q[2] - 0.04;
  const diff = ((deg(sim.yaw()) + 35 + view.az - cam.az + 180) % 360 + 360) % 360 - 180;
  cam.az += k(0.05) * diff;
  const a = cam.az * Math.PI / 180, e = view.el * Math.PI / 180, r = view.dist * (camera.aspect < 1 ? 1.25 : 1);
  camera.position.set(cam.at.x - r * Math.cos(e) * Math.cos(a), cam.at.y - r * Math.cos(e) * Math.sin(a), cam.at.z + r * Math.sin(e));
  camera.position.z = Math.max(camera.position.z, sim.ground(camera.position.x, camera.position.y) + 0.05);
  camera.lookAt(cam.at);
  sun.target.position.copy(cam.at); sun.position.copy(cam.at).add(SUN);
  $('speed').textContent = sim.speed().toFixed(2) + ' m/s';
  detail(cam.at.x, cam.at.y);
  renderer.render(scene, camera);
}
function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min((now - last) / 1000, 0.1); last = now; acc += dt; // 느린 기기는 밀린 시간을 버린다
  while (acc >= DT) { step(); acc -= DT; }
  draw(dt);
}

try {
  let duck;
  [mj, xml, cfg, duck] = await Promise.all([loadMujoco(), get('assets/robot.xml', 'text'), get('assets/config.json', 'json'), loadDuck()]);
  setMountain(await get('assets/trail.bin', 'arrayBuffer'));
  trailMat.map = await new THREE.TextureLoader().loadAsync('assets/trail.jpg'); trailMat.map.colorSpace = THREE.SRGBColorSpace; trailMat.map.anisotropy = 8;
  meshes = Object.fromEntries(await Promise.all(cfg.meshes.map(async n => [n, await get('assets/' + n, 'arrayBuffer')])));
  await useSaved((await getList().catch(() => [])).at(-1) ?? { steps: BASE }, ''); // 들어올 때마다 가장 새 학습
  if (!policy) await useSaved({ steps: BASE }, '');
  if (!policy) throw Error('no policy');
  bodies = Object.entries(duck).map(([name, obj]) => ({ name, obj }));
  newMap(); say('');
  window.game = { scene, land, get bodies() { return bodies; }, get sim() { return sim; }, get policy() { return policy; }, step, useFile };
  last = performance.now(); requestAnimationFrame(loop);
} catch (e) { console.error(e); say('게임을 불러오지 못했어요. 새로고침해 주세요.'); }
