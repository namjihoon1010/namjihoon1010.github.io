import * as THREE from 'three';
import { toCreasedNormals } from '../vendor/BufferGeometryUtils.js';
import loadMujoco from '../vendor/mujoco.js';
import { Sim, DT } from './sim.js?v=ddc8bd99';
import { loadPolicy } from './policy.js?v=ddc8bd99';
import { makeMap, STYLES, N, HALF } from './maps.js?v=ddc8bd99';

const $ = id => document.getElementById(id);
const get = async (p, kind) => { const r = await fetch(p); if (!r.ok) throw Error(`${p} ${r.status}`); return r[kind](); };
let msgTimer;
const say = (t, ms) => { $('msg').textContent = t; clearTimeout(msgTimer); if (ms) msgTimer = setTimeout(() => { $('msg').textContent = ''; }, ms); };

// ---- 화면
const renderer = new THREE.WebGLRenderer({ canvas: $('c'), antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(45, 1, 0.02, 40);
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

const checker = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255, 232, 232, 232, 255, 232, 232, 232, 255, 255, 255, 255, 255]), 2, 2);
checker.wrapS = checker.wrapT = THREE.RepeatWrapping; checker.repeat.set(20, 20); checker.colorSpace = THREE.SRGBColorSpace;
checker.magFilter = THREE.NearestFilter; checker.minFilter = THREE.LinearMipmapLinearFilter; checker.generateMipmaps = true; checker.needsUpdate = true;
const land = new THREE.Mesh(new THREE.PlaneGeometry(2 * HALF, 2 * HALF, N - 1, N - 1), new THREE.MeshLambertMaterial({ map: checker, vertexColors: true }));
land.geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(3 * N * N), 3));
land.receiveShadow = true; scene.add(land);
const GROUND = { perlin: 0x74884f, steps: 0xb59a68, hills: 0xa9b84a, bumpy: 0x8d9094, blocks: 0xa8604c, ramps: 0xd9c48c,
  stairs: 0x7f97ad, rocks: 0x6f5a48, washboard: 0xc49a83, tilted: 0x5f9c8a };
function blur(h, R) { // 가로, 세로 이동 평균: 주변보다 높은 곳을 찾는 데 쓴다
  for (const [a, b] of [[1, N], [N, 1]]) {
    const o = new Float32Array(N * N);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      let s = 0; for (let k = -R; k <= R; k++) s += h[j * b + Math.min(N - 1, Math.max(0, i + k)) * a];
      o[j * b + i * a] = s / (2 * R + 1);
    }
    h = o;
  }
  return h;
}
function drawMap(map) {
  const base = new THREE.Color(GROUND[style]), soft = blur(map.data, 5), col = land.geometry.attributes.color;
  const p = land.geometry.attributes.position; // PlaneGeometry는 y가 큰 줄부터, 지도는 y가 작은 줄부터
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
    const i = r * N + c, to = (N - 1 - r) * N + c;
    p.setZ(to, map.data[i] * map.top);
    const k = Math.min(1.6, Math.max(0.35, 1 + (map.data[i] - soft[i]) * map.top / 0.016)); // 주변보다 1.6 cm 높으면 두 배 밝게
    col.setXYZ(to, base.r * k, base.g * k, base.b * k);
  }
  p.needsUpdate = col.needsUpdate = true; land.geometry.computeVertexNormals(); land.geometry.computeBoundingSphere();
}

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
const BASE = 690153104; // 처음 켤 때의 AI (teacher_best)
let mj, xml, cfg, meshes, policy, sim, bodies = [], style = 'perlin';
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
  drawMap(map); $('map').textContent = `${STYLES[style]} (${Object.keys(STYLES).indexOf(style) + 1}/${Object.keys(STYLES).length})`; restart();
}
function restart() { if (!sim) return; sim.reset(); cam.at.set(...sim.d.qpos.subarray(0, 3)); cam.az = 35 + deg(sim.yaw()) + view.az; }
function nextMap() { if (!sim || $('dlg').open) return; const k = Object.keys(STYLES); style = k[(k.indexOf(style) + 1) % k.length]; newMap(); say(STYLES[style], 1200); }
const deg = r => r * 180 / Math.PI;

$('reset').onclick = e => { restart(); e.target.blur(); };
$('next').onclick = e => { nextMap(); e.target.blur(); };
$('pick').onclick = () => { $('dlg').close(); $('file').click(); };
$('close').onclick = () => $('dlg').close();
const eok = n => (n / 1e8).toFixed(2) + '억 걸음';
const when = t => new Date(t * 1000).toLocaleString('ko-KR', { month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' });
let current = 0;
const getList = async () => { const r = await fetch('ai/list.json', { cache: 'no-cache' }); if (!r.ok) throw Error(r.status); return r.json(); }; // 걸음 수 순서
async function useSaved(i, text) {
  say('불러오는 중');
  try { policy = await loadPolicy(await get(`ai/${i.steps}.zip`, 'arrayBuffer'), cfg); }
  catch (e) { console.error(e); return say('학습을 불러오지 못했어요. 인터넷 연결을 확인해 주세요.', 4000); }
  current = i.steps; $('ai').textContent = `AI: ${eok(i.steps)} 학습`;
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
    $('list').replaceChildren(...(await getList()).reverse().map(i => {
      const b = document.createElement('button'), s = document.createElement('small');
      b.textContent = eok(i.steps); s.textContent = when(i.saved); b.append(s);
      if (i.steps === current) b.setAttribute('aria-current', 'true');
      b.onclick = () => { $('dlg').close(); useSaved(i, `${eok(i.steps)} 학습으로 바꿨어요`); };
      return b;
    }));
    keys.clear(); $('dlg').showModal();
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

// ---- 반복
const stat = window.stat = { ms: 0, steps: 0, falls: 0, pct: 0 };
let last = 0, acc = 0;
function step() {
  const t = performance.now(), r = sim.step(policy, goal());
  stat.ms += performance.now() - t; stat.steps++; stat.pct = 100 * stat.ms / (stat.steps * DT * 1000);
  if (sim.fallenT === 1) { stat.falls++; say('넘어졌어요', 1000); }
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
  meshes = Object.fromEntries(await Promise.all(cfg.meshes.map(async n => [n, await get('assets/' + n, 'arrayBuffer')])));
  await useSaved({ steps: BASE }, ''); if (!policy) throw Error('no policy');
  bodies = Object.entries(duck).map(([name, obj]) => ({ name, obj }));
  newMap(); say('');
  window.game = { scene, land, get bodies() { return bodies; }, get sim() { return sim; }, get policy() { return policy; }, step, useFile };
  last = performance.now(); requestAnimationFrame(loop);
} catch (e) { console.error(e); say('게임을 불러오지 못했어요. 새로고침해 주세요.'); }
