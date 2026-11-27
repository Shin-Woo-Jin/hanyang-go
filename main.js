// 한양 GO — AR 테스트: 바닥 인식(WebXR) + 카메라 모드 + GPS
import * as THREE from 'three';
import { makeLion, animateLion } from './lion.js';

const $ = (id) => document.getElementById(id);
const HANYANG = { lat: 37.5571, lng: 127.0453 };
let caught = 0;

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setPixelRatio(window.devicePixelRatio);
renderer.setSize(innerWidth, innerHeight);
renderer.domElement.id = 'gl';
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.01, 50);
scene.add(new THREE.HemisphereLight(0xffffff, 0x886644, 2.2));
const sun = new THREE.DirectionalLight(0xffffff, 1.6); sun.position.set(1, 3, 2); scene.add(sun);

let lion = null, catching = 0, mode = null;
const raycaster = new THREE.Raycaster();

function msg(t) { $('msg').textContent = t; }
function spawnLion(pos, scale) {
  if (lion) scene.remove(lion);
  lion = makeLion(); lion.userData.baseScale = scale;
  lion.position.copy(pos); lion.scale.setScalar(scale); scene.add(lion);
}
function tryCatch(ray) {
  if (!lion || catching) return;
  raycaster.ray.copy(ray);
  if (raycaster.intersectObject(lion, true).length) {
    catching = performance.now(); caught++;
    $('count').textContent = caught;
    msg('🎉 잡았다!'); navigator.vibrate?.(120);
  } else msg('빗나갔어요! 사자를 정확히 터치하세요');
}
function updateCatch(t) {
  if (!catching || !lion) return false;
  const p = Math.min((t - catching) / 700, 1);
  lion.rotation.y += 0.4;
  lion.scale.setScalar(lion.userData.baseScale * (1 - p));
  if (p >= 1) { scene.remove(lion); lion = null; catching = 0; onCaughtDone(); }
  return true;
}
let onCaughtDone = () => {};

// ---------------- 진짜 AR (갤럭시 크롬: 바닥 인식) ----------------
let hitSource = null, reticle = null;
async function startAR() {
  mode = 'ar';
  const session = await navigator.xr.requestSession('immersive-ar', {
    requiredFeatures: ['hit-test'], optionalFeatures: ['dom-overlay'],
    domOverlay: { root: $('overlay') },
  });
  renderer.xr.enabled = true;
  renderer.xr.setReferenceSpaceType('local');
  await renderer.xr.setSession(session);
  const viewer = await session.requestReferenceSpace('viewer');
  hitSource = await session.requestHitTestSource({ space: viewer });

  reticle = new THREE.Mesh(new THREE.RingGeometry(0.12, 0.16, 32).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0x2f80ff }));
  reticle.matrixAutoUpdate = false; reticle.visible = false; scene.add(reticle);

  const ctrl = renderer.xr.getController(0); scene.add(ctrl);
  ctrl.addEventListener('select', () => {
    if (!lion && reticle.visible) {
      spawnLion(new THREE.Vector3().setFromMatrixPosition(reticle.matrix), 0.35);
      msg('사자 등장! 사자를 터치해서 잡으세요');
    } else if (lion) {
      const m = ctrl.matrixWorld, o = new THREE.Vector3().setFromMatrixPosition(m);
      const d = new THREE.Vector3(0, 0, -1).applyMatrix4(new THREE.Matrix4().extractRotation(m));
      tryCatch(new THREE.Ray(o, d));
    }
  });
  onCaughtDone = () => msg('바닥을 비추고 파란 원이 보이면 터치 → 다음 사자 소환');
  session.addEventListener('end', () => location.reload());
  ui('playing'); msg('휴대폰을 천천히 움직여 바닥을 비춰주세요');
}

// ---------------- 카메라 모드 (AR 미지원 폰) ----------------
let yaw0 = null;
async function startCamera() {
  mode = 'cam';
  const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
  $('video').srcObject = stream; $('video').hidden = false;
  addEventListener('deviceorientation', (e) => {
    if (e.alpha == null) return;
    if (yaw0 == null) yaw0 = e.alpha;
    camera.rotation.y = THREE.MathUtils.degToRad(e.alpha - yaw0);
  });
  const place = () => {
    const a = camera.rotation.y + (Math.random() - 0.5) * 0.6;
    spawnLion(new THREE.Vector3(-Math.sin(a) * 3, -1.2, -Math.cos(a) * 3), 0.9);
  };
  place();
  onCaughtDone = () => setTimeout(() => { place(); msg('새 사자가 나타났어요!'); }, 800);
  renderer.domElement.addEventListener('pointerdown', (e) => {
    const p = new THREE.Vector2((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
    raycaster.setFromCamera(p, camera); tryCatch(raycaster.ray);
  });
  ui('playing'); msg('사자를 터치해서 잡으세요 (휴대폰을 돌려보세요)');
}

// ---------------- 렌더 루프 ----------------
renderer.setAnimationLoop((time, frame) => {
  const t = time / 1000;
  if (frame && hitSource) {
    const hits = frame.getHitTestResults(hitSource);
    const ref = renderer.xr.getReferenceSpace();
    if (hits.length && !lion) {
      reticle.visible = true;
      reticle.matrix.fromArray(hits[0].getPose(ref).transform.matrix);
    } else reticle.visible = false;
  }
  if (lion && !updateCatch(time)) {
    animateLion(lion, t);
    if (mode === 'cam') lion.position.y = -1.2 + Math.sin(t * 2) * 0.08;
  }
  renderer.render(scene, camera);
});

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

// ---------------- GPS ----------------
function distKm(a, b) {
  const R = 6371, r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
function startGPS() {
  if (!navigator.geolocation) { $('gps').textContent = '이 브라우저는 위치를 지원하지 않아요'; return; }
  $('gps').textContent = '위치 찾는 중…';
  navigator.geolocation.watchPosition((p) => {
    const me = { lat: p.coords.latitude, lng: p.coords.longitude };
    $('gps').textContent = `위도 ${me.lat.toFixed(5)}, 경도 ${me.lng.toFixed(5)} · 오차 ±${Math.round(p.coords.accuracy)}m · 한양대까지 ${distKm(me, HANYANG).toFixed(2)}km`;
  }, (e) => { $('gps').textContent = '위치 권한이 필요해요 (' + e.message + ')'; },
  { enableHighAccuracy: true, maximumAge: 2000 });
}

// ---------------- 시작 화면 ----------------
function ui(state) { document.body.dataset.state = state; }
(async () => {
  let arOK = false;
  try { arOK = !!(navigator.xr && await navigator.xr.isSessionSupported('immersive-ar')); } catch {}
  $('arStatus').textContent = arOK ? '✅ 이 폰은 진짜 AR(바닥 인식)을 지원해요' : '⚠️ 진짜 AR 미지원 → 카메라 모드로 플레이해요';
  $('btnAR').hidden = !arOK;
  $('btnAR').onclick = () => startAR().catch((e) => alert('AR 시작 실패: ' + e.message));
  $('btnCam').onclick = () => startCamera().catch((e) => alert('카메라 시작 실패: ' + e.message));
  $('btnGPS').onclick = startGPS;
})();
