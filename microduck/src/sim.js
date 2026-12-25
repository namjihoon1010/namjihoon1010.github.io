// SprintEnv + BAM 모터 모델 + 게임 규칙 (microduck_sprint.py, bam/model.py, microduck_play.py). 화면 코드 없음.
const DEFAULT = { left_hip_yaw: 0, left_hip_roll: -0.0873, left_hip_pitch: -0.4579, left_knee: -0.0049, left_ankle: 0.4530,
  neck_pitch: 0.3491, head_pitch: 0.3491, head_yaw: 0, head_roll: 0, right_hip_yaw: 0, right_hip_roll: 0.0873,
  right_hip_pitch: 0.4579, right_knee: 0.0049, right_ankle: -0.4530 };
const MOUTH_CLOSED = -0.0872664626, VIN = 7.4, VIN_DROP = 0.1, VIN_MIN = 6, KP = 200;
export const DT = 0.02;
const clip = (x, lo, hi) => Math.min(Math.max(x, lo), hi);

export function rotInv([w, x, y, z], [vx, vy, vz]) {
  const tx = 2 * (y * vz - z * vy), ty = 2 * (z * vx - x * vz), tz = 2 * (x * vy - y * vx);
  return [vx - w * tx + (y * tz - z * ty), vy - w * ty + (z * tx - x * tz), vz - w * tz + (x * ty - y * tx)];
}

export class Sim {
  constructor(mj, xml, meshes, cfg, map, rand = Math.random) {
    this.mj = mj; this.cfg = cfg; this.rand = rand; this.lagRange = [3, 6]; this.gripRange = [0.7, 1.3];
    this.n = map.n ?? 401; this.half = map.half ?? 5;
    const vfs = new mj.MjVFS();
    for (const [name, buf] of Object.entries(meshes)) vfs.addBuffer(name, new Uint8Array(buf));
    const m = this.m = mj.MjModel.from_xml_string(xml.replace('nrow="401" ncol="401" size="5 5 HFZ', `nrow="${this.n}" ncol="${this.n}" size="${this.half} ${this.half} ${map.top.toFixed(4)}`), vfs);
    vfs.delete();
    m.hfield_data.set(map.data);
    this.d = new mj.MjData(m);
    this.top = m.hfield_size[2]; this.hf = map.data; this.spawn = map.facilities && [0, 0, Math.PI / 2];
    const id = (t, n) => mj.mj_name2id(m, mj.mjtObj[t].value, n);
    this.nu = cfg.joints.length;
    const jid = cfg.joints.map(n => id('mjOBJ_JOINT', n));
    this.jid = jid; this.jq = jid.map(j => m.jnt_qposadr[j]); this.jv = jid.map(j => m.jnt_dofadr[j]);
    this.mouth = cfg.joints.indexOf('mouth');
    this.acts = cfg.joints.map((_, i) => i).filter(i => i !== this.mouth);
    this.def = this.acts.map(i => Math.fround(DEFAULT[cfg.joints[i]]));
    this.trunk = id('mjOBJ_BODY', 'trunk_base');
    this.gyro = m.sensor_adr[id('mjOBJ_SENSOR', 'imu_ang_vel')];
    this.feet = ['left_foot_collision', 'right_foot_collision'].map(n => id('mjOBJ_GEOM', n));
    this.footMu = this.feet.map(g => m.geom_friction[3 * g]);
    this.cmd = [0, 0, 0];
    this.reset();
  }

  ground(x, y) {
    const { n, half } = this, at = v => clip(Math.round((v + half) / (2 * half) * (n - 1)), 0, n - 1);
    return this.hf[at(y) * n + at(x)] * this.top;
  }

  full(t) { const f = new Array(this.nu).fill(MOUTH_CLOSED); this.acts.forEach((a, i) => { f[a] = t[i]; }); return f; }

  reset(qpos0) { // SprintEnv.reset + mt.spawn
    const { mj, m, d, rand } = this, u = (a, b) => a + (b - a) * rand();
    mj.mj_resetData(m, d);
    const q = d.qpos;
    if (qpos0) q.set(qpos0);
    else {
      const [x, y, yaw] = this.spawn ?? [u(1 - this.half, this.half - 1), u(1 - this.half, this.half - 1), u(-Math.PI, Math.PI)];
      let z = 0;
      for (const dx of [-0.06, 0, 0.06]) for (const dy of [-0.06, 0, 0.06]) z = Math.max(z, this.ground(x + dx, y + dy));
      q.set([x, y, z + 0.125, Math.cos(yaw / 2), 0, 0, Math.sin(yaw / 2)]);
      this.acts.forEach((a, i) => { q[this.jq[a]] = this.def[i] + u(-0.05, 0.05); });
    }
    const grip = u(...this.gripRange);
    this.feet.forEach((g, i) => { m.geom_friction[3 * g] = this.footMu[i] * grip; });
    mj.mj_forward(m, d);
    this.hist = Array(7).fill(this.full(this.def));
    this.prevTorque = 0;
    this.lastAct = new Array(14).fill(0); this.prevVel = new Array(14).fill(0);
    this.cmd = [0, 0, 0]; this.fallenT = 0;
    this.raw = this.obs();
  }

  touch() {
    const t = [0, 0], cs = this.d.contact;
    for (let i = 0; i < this.d.ncon; i++) {
      const c = cs.get(i);
      this.feet.forEach((g, k) => { if (c.geom1 === g || c.geom2 === g) t[k] = 1; });
      c.delete();
    }
    cs.delete();
    return t;
  }

  yaw() { const [w, x, y, z] = this.d.qpos.subarray(3, 7); return Math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z)); }

  obs() { // 61 기본 + 발 스위치 2 + 시뮬 전용 7. 명령은 원본처럼 한 스텝 늦게 들어간다
    const { d, trunk } = this, q = d.qpos, v = d.qvel, quat = d.xquat.subarray(4 * trunk, 4 * trunk + 4);
    const vel = this.prevVel;
    this.prevVel = this.acts.map(a => v[this.jv[a]]);
    const yaw = this.yaw(), c = Math.cos(yaw), s = Math.sin(yaw), g0 = this.ground(q[0], q[1]);
    return [...d.sensordata.subarray(this.gyro, this.gyro + 3), ...rotInv(quat, [0, 0, -1]),
      ...this.acts.map((a, i) => q[this.jq[a]] - this.def[i]), ...vel, ...this.lastAct, ...this.cmd, ...new Array(10).fill(0),
      ...this.touch(), ...rotInv(quat, v.subarray(0, 3)).map(x => x / 0.5),
      ...[[c, s], [-c, -s], [-s, c], [s, -c]].map(([dx, dy]) => (this.ground(q[0] + 0.1 * dx, q[1] + 0.1 * dy) - g0) / 0.05)];
  }

  motors() { // _fast_bam_update
    const { d, m, nu, cfg } = this, lo = this.lagRange[0], hi = this.lagRange[1];
    this.hist.push(this.target); this.hist.shift();
    const goal = this.hist[6 - (lo + Math.floor(this.rand() * (hi - lo + 1)))];
    const vin = Math.max(VIN - VIN_DROP * this.prevTorque, VIN_MIN);
    const q = d.qpos, dq = d.qvel, bias = d.qfrc_bias, con = d.qfrc_constraint, act = d.qfrc_actuator;
    const ctrl = d.ctrl, loss = m.dof_frictionloss, damp = m.dof_damping;
    const fric = new Float64Array(m.nv); // 관절 마찰 구속의 힘. efc_id는 dof 번호인데 원본(bam)은 관절 번호로 찾는다.
    // 5칸 어긋난 셈이지만 AI가 그 상태로 학습했으므로 그대로 둔다
    const type = d.efc_type, eid = d.efc_id, force = d.efc_force;
    for (let i = 0, n = d.nefc; i < n; i++) if (type[i] === 1) fric[eid[i]] += force[i];
    let sum = 0;
    for (let i = 0; i < nu; i++) {
      const p = cfg.motors[i], v = this.jv[i], w = dq[v], emf = p.kt * w;
      const span = Math.sqrt(emf * emf + 4 * vin * p.R * p.current_limit);
      let duty = (goal[i] - q[this.jq[i]]) * KP * cfg.errorGain;
      duty = clip(clip(duty, (emf - span) / (2 * vin), (emf + span) / (2 * vin)), -1, 1);
      const tau = p.kt * (vin * duty) / p.R - p.kt * p.kt * w / p.R;
      ctrl[i] = tau; sum += Math.abs(tau);
      const ext = -bias[v] + con[v] - fric[this.jid[i]], mot = act[v];
      const st = Math.exp(-(Math.abs(w / p.dtheta_stribeck) ** p.alpha));
      const ae = Math.abs(ext), am = Math.abs(mot);
      let f = p.friction_base + Math.abs(ext * p.load_friction_external - mot * p.load_friction_motor) + st * p.friction_stribeck
        + st * Math.abs(ext * p.load_friction_external_stribeck - mot * p.load_friction_motor_stribeck);
      if (Math.sign(ext) !== Math.sign(mot))
        f += st * (ae < am ? p.load_friction_external_quad * ae * ae : ae > am ? p.load_friction_motor_quad * am * am : 0);
      loss[v] = f; damp[v] = p.friction_viscous;
    }
    this.prevTorque = sum;
  }

  // 50 Hz 한 스텝. goal = [앞뒤 m/s, 회전 rad/s]
  step(policy, goal) {
    const { mj, m, d } = this;
    [goal[0], 0, goal[1]].forEach((g, i) => { const r = 1.5 * DT * (i === 2 ? 2 : 1); this.cmd[i] += clip(g - this.cmd[i], -r, r); });
    const a = Array.from(policy.act(this.raw), x => clip(x, -20, 20));
    this.target = this.full(a.map((x, i) => Math.fround(this.def[i] + x)));
    for (let k = 0; k < 4; k++) { this.motors(); mj.mj_step(m, d); }
    this.lastAct = a;
    this.raw = this.obs();
    const up = -this.raw[5], q = d.qpos;
    // 원본 게임은 절대 높이 z < 0.07로 본다. 지도 최저점이 0이라 같은 뜻
    const fell = q[2] < 0.07 || up < 0.5;
    if (fell || this.fallenT) this.fallenT++;
    return { act: a, fell, edge: Math.max(Math.abs(q[0]), Math.abs(q[1])) > this.half - 0.3 };
  }

  speed() { const v = this.d.qvel; return Math.hypot(v[0], v[1]); }
  dispose() { this.d.delete(); this.m.delete(); }
}
