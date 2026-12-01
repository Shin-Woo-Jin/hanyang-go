// 한양 GO — 포획 미니게임
// 카메라 화면 위에 사자가 나타나고, 한양볼을 위로 밀어 던져 잡는다.
// 줄어드는 링이 작을 때 맞히면 포획 확률이 올라가고, 100% 잡히지는 않는다.
import * as THREE from 'three';
import { makeLion, animateLion, RARITY } from './lion.js';

const $ = (id) => document.getElementById(id);
const BALLS = 6;
const LION_Z = -3.4, GROUND_Y = -1.15, BALL_REST = new THREE.Vector3(0, -0.56, -1.3); // 공 위치(카메라 기준)

// ---- 자이로: 휴대폰 방향대로 카메라를 돌려 사자가 실제 공간에 고정돼 보이게 ----
const gyro = { on: false, a0: null, q: new THREE.Quaternion() };
const _e = new THREE.Euler(), _q0 = new THREE.Quaternion(), _z = new THREE.Vector3(0, 0, 1);
const _q1 = new THREE.Quaternion(-Math.sqrt(0.5), 0, 0, Math.sqrt(0.5));
function onOrient(ev) {
  if (ev.alpha == null || !state) return;
  if (gyro.a0 == null) gyro.a0 = ev.alpha;              // 처음 바라본 방향 = 사자가 있는 방향
  const d = THREE.MathUtils.degToRad;
  _e.set(d(ev.beta), d(ev.alpha - gyro.a0), -d(ev.gamma), 'YXZ');
  gyro.q.setFromEuler(_e).multiply(_q1).multiply(_q0.setFromAxisAngle(_z, -d(screen.orientation?.angle || 0)));
  gyro.on = true;
}

let renderer, scene, camera, stream;
let state = null;                       // 현재 조우 상태
const tweens = [];

function tween(ms, step, done) { tweens.push({ t0: performance.now(), ms, step, done }); }
function runTweens(now) {
  for (let i = tweens.length - 1; i >= 0; i--) {
    const tw = tweens[i], p = Math.min((now - tw.t0) / tw.ms, 1);
    tw.step(p);
    if (p >= 1) { tweens.splice(i, 1); tw.done?.(); }
  }
}
const ease = (p) => 1 - (1 - p) ** 3;
const buzz = (p) => navigator.vibrate?.(p);

function setup() {
  if (renderer) return;
  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.domElement.className = 'enc-canvas';
  $('encounter').prepend(renderer.domElement);
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(60, 1, 0.05, 50);
  scene.add(camera);
  addEventListener('deviceorientation', onOrient);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x6b5b3e, 2.4));
  const sun = new THREE.DirectionalLight(0xffffff, 1.5); sun.position.set(1.5, 3, 2); scene.add(sun);
  addEventListener('resize', resize);
  const c = renderer.domElement;
  c.addEventListener('pointerdown', onDown);
  c.addEventListener('pointermove', onMove);
  c.addEventListener('pointerup', onUp);
  c.addEventListener('pointercancel', onUp);
}
function resize() {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
}

// 한양볼: 남색 윗면 + 흰 아랫면 + 금색 띠 (오리지널 디자인)
function makeBall() {
  const g = new THREE.Group(), r = 0.12;
  const top = new THREE.Mesh(new THREE.SphereGeometry(r, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: 0x0e4a84, roughness: 0.35 }));
  const bottom = new THREE.Mesh(new THREE.SphereGeometry(r, 32, 16, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4 }));
  const band = new THREE.Mesh(new THREE.TorusGeometry(r * 1.005, r * 0.12, 8, 40),
    new THREE.MeshStandardMaterial({ color: 0xffc53d, metalness: 0.4, roughness: 0.3 }));
  band.rotation.x = Math.PI / 2;
  const knob = new THREE.Mesh(new THREE.SphereGeometry(r * 0.28, 16, 12),
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3 }));
  knob.position.z = r * 0.95;
  g.add(top, bottom, band, knob);
  return g;
}

function makeRings(color) {
  const target = new THREE.Mesh(new THREE.RingGeometry(0.98, 1.04, 64),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.75, depthTest: false }));
  const inner = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.0, 64),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(color), transparent: true, opacity: 0.95, depthTest: false }));
  target.renderOrder = inner.renderOrder = 5;
  return { target, inner };
}

export async function startEncounter({ rarity, onDone, boost = 1 }) {
  try { DeviceOrientationEvent?.requestPermission?.().catch(() => {}); } catch {}   // 아이폰용 권한
  setup(); resize();
  gyro.on = false; gyro.a0 = null; camera.quaternion.identity();
  const r = RARITY[rarity];
  $('encounter').hidden = false;
  document.body.classList.add('in-encounter');
  $('encRarity').textContent = `${r.label} 사자`;
  $('encRarity').style.setProperty('--tag', r.color);
  feedback('');
  hint(boost > 1 ? '퀴즈 정답! 잡힐 확률이 올라갔어요 · 한양볼을 위로 밀어 던지세요' : '한양볼을 위로 밀어서 던지세요');

  // 카메라 (실패하면 잔디 배경)
  $('encounter').classList.remove('no-cam');
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
    $('encVideo').srcObject = stream;
  } catch { $('encounter').classList.add('no-cam'); }

  const lion = makeLion(rarity);
  lion.userData.baseScale = 0.85;
  lion.position.set(0, GROUND_Y, LION_Z);
  lion.scale.setScalar(0);
  scene.add(lion);
  const rings = makeRings(r.color); scene.add(rings.target, rings.inner);
  const ball = makeBall(); ball.position.copy(BALL_REST); camera.add(ball);

  state = { rarity, r, lion, rings, ball, balls: BALLS, busy: true, drag: null, onDone, boost,
            moveTo: 0, nextMove: performance.now() + 2500, ringScale: 1, t0: performance.now() };
  updateBalls();

  // 등장 연출
  buzz([60, 40, 60]);
  tween(450, (p) => lion.scale.setScalar(0.85 * ease(p)), () => { state.busy = false; });
  renderer.setAnimationLoop(loop);
}

function loop(now) {
  const s = state; if (!s) return;
  runTweens(now);
  const t = (now - s.t0) / 1000;
  const { lion, rings } = s;

  // 사자 좌우 이동 (희귀할수록 자주, 빠르게)
  if (!s.captured && now > s.nextMove) {
    const range = s.rarity === 'normal' ? 0.35 : s.rarity === 'rare' ? 0.6 : 0.85;
    s.moveTo = (Math.random() * 2 - 1) * range;
    s.nextMove = now + (s.rarity === 'legendary' ? 1500 : 2600) + Math.random() * 1500;
  }
  if (!s.captured) {
    lion.position.x += (s.moveTo - lion.position.x) * 0.04;
    animateLion(lion, t);
  }

  // 줄어드는 링: 1.0 → 0.25 반복
  const period = s.rarity === 'legendary' ? 1.1 : s.rarity === 'rare' ? 1.4 : 1.7;
  s.ringScale = 1 - ((t % period) / period) * 0.75;
  const cy = GROUND_Y + lion.userData.height * 0.85 * 0.5;
  const R = 0.62;
  rings.target.position.set(lion.position.x, cy, LION_Z + 0.6);
  rings.inner.position.copy(rings.target.position);
  rings.target.scale.setScalar(R);
  rings.inner.scale.setScalar(R * s.ringScale);
  rings.target.visible = rings.inner.visible = !s.captured;
  rings.target.lookAt(camera.position); rings.inner.quaternion.copy(rings.target.quaternion);

  if (gyro.on) camera.quaternion.slerp(gyro.q, 0.3);
  // 사자가 화면 밖이면 찾는 방향 안내
  if (!s.captured && !s.flying) {
    const p = new THREE.Vector3(lion.position.x, cy, LION_Z).project(camera);
    const off = p.z > 1 || Math.abs(p.x) > 1 || Math.abs(p.y) > 1;
    const msg = off ? (p.z > 1 ? '뒤를 돌아 사자를 찾아보세요' : p.x < 0 ? '← 왼쪽으로 돌려 사자를 찾아보세요' : '오른쪽으로 돌려 사자를 찾아보세요 →') : '';
    if (off !== s.off) { s.off = off; hint(off ? msg : '한양볼을 위로 밀어서 던지세요'); }
  }

  if (!s.drag && !s.flying && !s.captured) {
    s.ball.position.y = BALL_REST.y + Math.sin(t * 3) * 0.01;
    s.ball.rotation.y += 0.01;
  }
  renderer.render(scene, camera);
}

// ---------------- 던지기 입력 ----------------
function screenToBallPlane(x, y) {               // 화면 좌표 → 카메라 기준 공 위치
  const h = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * -BALL_REST.z;
  return new THREE.Vector3(((x / innerWidth) * 2 - 1) * h * camera.aspect, (-(y / innerHeight) * 2 + 1) * h, BALL_REST.z);
}
function onDown(e) {
  const s = state; if (!s || s.busy || s.flying || s.captured || s.balls <= 0 || s.off) return;
  s.drag = { pts: [{ x: e.clientX, y: e.clientY, t: performance.now() }] };
  e.target.setPointerCapture?.(e.pointerId);
}
function onMove(e) {
  const s = state; if (!s?.drag) return;
  s.drag.pts.push({ x: e.clientX, y: e.clientY, t: performance.now() });
  if (s.drag.pts.length > 12) s.drag.pts.shift();
  const p = screenToBallPlane(e.clientX, e.clientY);
  s.ball.position.set(p.x, Math.min(p.y, 0.2), BALL_REST.z);
}
function onUp(e) {
  const s = state; if (!s?.drag) return;
  const pts = s.drag.pts; s.drag = null;
  const end = { x: e.clientX, y: e.clientY, t: performance.now() };
  const from = pts.find((p) => end.t - p.t < 140) || pts[0];
  const dt = Math.max(end.t - from.t, 16);
  const vy = (from.y - end.y) / dt * 1000 / innerHeight;   // 화면 높이/초 (위쪽 +)
  const vx = (end.x - from.x) / dt * 1000 / innerWidth;
  if (vy < 0.9) {                                           // 너무 약함 → 던지지 않음
    hint('조금 더 빠르게 위로 밀어주세요');
    tween(250, (p) => s.ball.position.lerp(BALL_REST, p));
    return;
  }
  throwBall(vy, vx, end.x / innerWidth);
}

function throwBall(power, vx, releaseX) {
  const s = state; s.flying = true; s.balls--; updateBalls(); hint('');
  const ring = s.ringScale;
  const cy = GROUND_Y + s.lion.userData.height * 0.85 * 0.5;
  const C = new THREE.Vector3(s.lion.position.x, cy, LION_Z);
  const p = C.clone().project(camera);                 // 사자가 화면 어디에 보이는지
  const aim = (releaseX * 2 - 1) + vx * 0.35;          // 던진 방향(화면 기준)
  const dist = C.length();
  const ray = new THREE.Vector3(aim, Math.max(-0.9, Math.min(0.9, p.z < 1 ? p.y : 0)), 0.5)
    .unproject(camera).normalize();
  let end, outcome;
  if (power < 1.6) { outcome = 'short'; end = ray.clone().multiplyScalar(dist * 0.55); end.y = GROUND_Y; }
  else if (power > 5.5) { outcome = 'long'; end = ray.clone().multiplyScalar(dist * 1.6); end.y += 0.9; }
  else {
    const visible = p.z < 1 && Math.abs(p.x) < 1.05 && Math.abs(p.y) < 1.05;
    outcome = visible && Math.abs(aim - p.x) < 0.3 ? 'hit' : 'miss';
    end = outcome === 'hit' ? C.clone().add(new THREE.Vector3(0, 0, 0.35)) : ray.clone().multiplyScalar(dist);
  }
  scene.attach(s.ball);                                // 카메라에서 떼어 공간으로 던짐
  const start = s.ball.position.clone();
  const mid = start.clone().lerp(end, 0.5); mid.y += 1.1;
  buzz(20);
  tween(650, (p) => {
    const a = start.clone().lerp(mid, p), b = mid.clone().lerp(end, p);
    s.ball.position.copy(a.lerp(b, p));
    s.ball.rotation.x -= 0.35;
  }, () => (outcome === 'hit' ? capture(ring) : missed(outcome)));
}

function missed(kind) {
  const s = state;
  feedback(kind === 'short' ? '조금 약해요' : kind === 'long' ? '너무 세요' : '빗나갔어요');
  const p0 = s.ball.position.clone();
  tween(400, (p) => { s.ball.position.set(p0.x, p0.y - p * 1.2, p0.z); }, () => resetBall());
}

function resetBall() {
  const s = state; if (!s) return;
  s.flying = false;
  s.ball.rotation.set(0, 0, 0);
  if (s.balls <= 0) return flee('한양볼을 다 썼어요');
  camera.add(s.ball); s.ball.rotation.set(0, 0, 0);
  s.ball.position.set(BALL_REST.x, BALL_REST.y - 0.4, BALL_REST.z);
  tween(250, (p) => { s.ball.position.y = BALL_REST.y - 0.4 + 0.4 * ease(p); });
  hint('다시 던져보세요');
}

// ---------------- 포획 판정 ----------------
function capture(ring) {
  const s = state;
  const grade = ring < 0.42 ? ['완벽해요', 1.8] : ring < 0.68 ? ['훌륭해요', 1.35] : ['좋아요', 1.0];
  const chance = Math.min(0.95, s.r.catchRate * grade[1] * (s.boost || 1));   // boost: 퀴즈 정답 보너스
  const success = Math.random() < chance;
  const shakes = success ? 3 : 1 + Math.floor(Math.random() * 3);
  s.captured = true; s.lastGrade = grade[0];
  feedback(grade[0]); buzz(60);

  const lion = s.lion, ball = s.ball, sc = lion.scale.x;
  const groundBall = new THREE.Vector3(ball.position.x, GROUND_Y + 0.12, LION_Z + 0.35);
  tween(350, (p) => { lion.scale.setScalar(sc * (1 - p)); }, () => {
    lion.visible = false;
    const p0 = ball.position.clone();
    tween(380, (p) => {
      ball.position.lerpVectors(p0, groundBall, p);
      ball.position.y = p0.y + (groundBall.y - p0.y) * p + Math.sin(p * Math.PI) * 0.15;
      ball.rotation.set(0, 0, 0);
    }, () => shake(1));
  });

  function shake(n) {
    if (n > shakes) return success ? caught() : breakOut();
    hint(`흔들흔들 ${n}`);
    buzz(30);
    tween(700, (p) => { ball.rotation.z = Math.sin(p * Math.PI * 2) * 0.45 * (1 - p * 0.3); }, () => setTimeout(() => shake(n + 1), 180));
  }
  function caught() {
    hint(''); feedback('잡았어요'); buzz([80, 60, 160]);
    tween(300, (p) => ball.scale.setScalar(1 + Math.sin(p * Math.PI) * 0.25), () => setTimeout(() => finish('caught'), 600));
  }
  function breakOut() {
    hint(''); feedback('빠져나왔어요'); buzz(120);
    camera.add(ball); ball.position.copy(BALL_REST); ball.visible = false;
    lion.visible = true;
    tween(300, (p) => lion.scale.setScalar(sc * ease(p)), () => {
      ball.visible = true; s.captured = false; s.flying = true;
      if (Math.random() < s.r.flee) return flee('사자가 도망갔어요');
      resetBall();
    });
  }
}

function flee(msg) {
  const s = state; s.captured = true; s.busy = true;
  feedback(msg); hint(''); buzz(200);
  const x0 = s.lion.position.x;
  tween(700, (p) => { s.lion.position.x = x0 + p * 3; s.lion.position.y = GROUND_Y + Math.sin(p * Math.PI * 3) * 0.15; },
    () => setTimeout(() => finish('fled'), 400));
}

export function leaveEncounter() { if (state) finish('left'); }

function finish(result) {
  const s = state; if (!s) return;
  state = null; tweens.length = 0;
  renderer.setAnimationLoop(null);
  scene.remove(s.lion, s.rings.target, s.rings.inner); s.ball.removeFromParent();
  stream?.getTracks().forEach((tr) => tr.stop()); stream = null;
  $('encVideo').srcObject = null;
  $('encounter').hidden = true;
  document.body.classList.remove('in-encounter');
  s.onDone(result, { grade: s.lastGrade, ballsUsed: BALLS - s.balls });
}

function updateBalls() { $('encBalls').textContent = state.balls; }
function feedback(t) {
  const el = $('encFeedback'); el.textContent = t;
  el.classList.remove('pop'); void el.offsetWidth; if (t) el.classList.add('pop');
}
function hint(t) { $('encHint').textContent = t; }
