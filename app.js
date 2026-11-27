// 한양 GO — 지도, 위치, 사자 출현, 알림, 도감
import { startEncounter, leaveEncounter } from './catch.js';
import { RARITY, loadMascot, hasMascotImage } from './lion.js';

const $ = (id) => document.getElementById(id);
const HANYANG = [37.5571, 127.0453];
const CATCH_RANGE = 60;          // m — 이 거리 안에 들어와야 잡기 가능 (GPS 모드)
const MAX_LIONS = 3;
const LION_LIFE = 4 * 60 * 1000; // 사자는 4분 뒤 사라짐

let map, playerMarker, accCircle, mode = null, follow = true;
const player = { lat: HANYANG[0], lng: HANYANG[1], acc: 0, ok: false };
const lions = new Map();
let nextSpawn = 0, seq = 0, swReg = null;

// ---------------- 저장(도감) ----------------
const store = {
  load() { try { return JSON.parse(localStorage.getItem('hygo') || '{}'); } catch { return {}; } },
  save(d) { try { localStorage.setItem('hygo', JSON.stringify(d)); } catch {} },
};
const dex = Object.assign({ normal: 0, rare: 0, legendary: 0, log: [] }, store.load());
const score = () => dex.normal * 1 + dex.rare * 5 + dex.legendary * 20;
function renderHud() {
  $('hudCount').textContent = dex.normal + dex.rare + dex.legendary;
  $('hudScore').textContent = score();
}

// ---------------- 거리 계산 ----------------
function dist(a, b) {
  const R = 6371000, r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
function offset(lat, lng, meters, bearingDeg) {
  const R = 6371000, b = bearingDeg * Math.PI / 180;
  return { lat: lat + (meters * Math.cos(b)) / R * 180 / Math.PI,
           lng: lng + (meters * Math.sin(b)) / (R * Math.cos(lat * Math.PI / 180)) * 180 / Math.PI };
}
const dirName = (deg) => ['북', '북동', '동', '남동', '남', '남서', '서', '북서'][Math.round(((deg % 360) + 360) % 360 / 45) % 8];
function bearing(a, b) {
  const r = Math.PI / 180, y = Math.sin((b.lng - a.lng) * r) * Math.cos(b.lat * r);
  const x = Math.cos(a.lat * r) * Math.sin(b.lat * r) - Math.sin(a.lat * r) * Math.cos(b.lat * r) * Math.cos((b.lng - a.lng) * r);
  return Math.atan2(y, x) / r;
}

// ---------------- 지도 ----------------
function lionIconHtml(rarity) {
  const c = RARITY[rarity].color;
  const face = hasMascotImage()
    ? '<img src="mascot.png" alt="">'
    : `<svg viewBox="0 0 48 48" aria-hidden="true"><g fill="${rarity === 'rare' ? '#8fb4d9' : rarity === 'legendary' ? '#e8590c' : '#b5652a'}">${
        Array.from({ length: 12 }, (_, i) => `<circle cx="${24 + 15 * Math.cos(i * Math.PI / 6)}" cy="${25 + 15 * Math.sin(i * Math.PI / 6)}" r="7"/>`).join('')
      }</g><circle cx="24" cy="25" r="14" fill="${rarity === 'rare' ? '#f4ead8' : rarity === 'legendary' ? '#ffd54a' : '#f2b544'}"/>
      <circle cx="13" cy="13" r="4" fill="#f2b544"/><circle cx="35" cy="13" r="4" fill="#f2b544"/>
      <ellipse cx="24" cy="30" rx="7" ry="5" fill="#fbe3b0"/><circle cx="19" cy="23" r="2.2" fill="#2b1a12"/>
      <circle cx="29" cy="23" r="2.2" fill="#2b1a12"/><ellipse cx="24" cy="28" rx="2.6" ry="1.8" fill="#2b1a12"/></svg>`;
  return `<div class="lion-pin" style="--c:${c}">${face}</div>`;
}

function initMap() {
  map = L.map('map', { zoomControl: false, attributionControl: true }).setView(HANYANG, 18);
  L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', {
    maxZoom: 20, subdomains: 'abcd',
    attribution: '© OpenStreetMap contributors © CARTO',
  }).addTo(map);
  accCircle = L.circle(HANYANG, { radius: 0, color: '#0e4a84', weight: 1, fillOpacity: 0.08 }).addTo(map);
  playerMarker = L.marker(HANYANG, {
    icon: L.divIcon({ className: '', html: '<div class="me"><span></span></div>', iconSize: [28, 28], iconAnchor: [14, 14] }),
    interactive: false, zIndexOffset: 1000,
  }).addTo(map);
  map.on('dragstart', () => { follow = false; $('btnRecenter').hidden = false; });
  map.on('click', (e) => { if (mode === 'demo') walkTo(e.latlng.lat, e.latlng.lng); });
}

function setPlayer(lat, lng, acc = 0) {
  player.lat = lat; player.lng = lng; player.acc = acc; player.ok = true;
  playerMarker.setLatLng([lat, lng]);
  accCircle.setLatLng([lat, lng]).setRadius(acc);
  if (follow) map.panTo([lat, lng], { animate: true });
  $('gpsChip').textContent = mode === 'demo' ? '사자가 나타나면 눌러서 잡으세요' : `GPS ±${Math.round(acc)}m`;
  renderNearby();
}

// 데모 모드: 지도를 누르면 그 위치로 걸어감
let walkAnim = 0;
function walkTo(lat, lng) {
  cancelAnimationFrame(walkAnim);
  const from = { lat: player.lat, lng: player.lng }, d = dist(from, { lat, lng });
  const ms = Math.min(4000, Math.max(400, d * 25)), t0 = performance.now();
  const step = (now) => {
    const p = Math.min((now - t0) / ms, 1);
    setPlayer(from.lat + (lat - from.lat) * p, from.lng + (lng - from.lng) * p);
    if (p < 1) walkAnim = requestAnimationFrame(step);
  };
  walkAnim = requestAnimationFrame(step);
}

// ---------------- 사자 출현 ----------------
function rollRarity() {
  const x = Math.random();
  return x < 0.06 ? 'legendary' : x < 0.3 ? 'rare' : 'normal';
}
function spawnLion() {
  const rarity = rollRarity();
  const m = mode === 'demo' ? 30 + Math.random() * 70 : 20 + Math.random() * 90;
  const pos = offset(player.lat, player.lng, m, Math.random() * 360);
  const id = 'L' + (++seq);
  const lion = { id, rarity, ...pos, expires: Date.now() + LION_LIFE };
  lion.marker = L.marker([pos.lat, pos.lng], {
    icon: L.divIcon({ className: '', html: lionIconHtml(rarity), iconSize: [54, 54], iconAnchor: [27, 27] }),
    keyboard: true, title: `${RARITY[rarity].label} 사자`,
  }).addTo(map).on('click', () => openLion(id));
  lions.set(id, lion);
  announce(lion);
  renderNearby();
}
function removeLion(id) {
  const l = lions.get(id); if (!l) return;
  map.removeLayer(l.marker); lions.delete(id); renderNearby();
}

function announce(lion) {
  const d = Math.round(dist(player, lion)), dir = dirName(bearing(player, lion));
  const text = `${RARITY[lion.rarity].label} 사자 등장 · ${dir}쪽 ${d}m`;
  navigator.vibrate?.(lion.rarity === 'legendary' ? [300, 100, 300, 100, 300] : [200, 100, 200]);
  const a = $('alert');
  a.querySelector('b').textContent = text;
  a.style.setProperty('--c', RARITY[lion.rarity].color);
  a.dataset.id = lion.id;
  a.hidden = false; a.classList.remove('show'); void a.offsetWidth; a.classList.add('show');
  clearTimeout(announce.t); announce.t = setTimeout(() => { a.hidden = true; }, 6000);
  // 화면이 꺼져 있거나 다른 앱을 보고 있을 때 시스템 알림
  if (document.hidden && swReg && 'Notification' in window && Notification.permission === 'granted') {
    swReg.showNotification('한양 GO · 사자 등장', {
      body: text, tag: lion.id, vibrate: [200, 100, 200], data: { id: lion.id }, icon: 'icon.svg',
    });
  }
}

setInterval(() => {
  if (!mode || !player.ok || document.body.classList.contains('in-encounter')) return;
  const now = Date.now();
  for (const l of lions.values()) if (now > l.expires) removeLion(l.id);
  if (lions.size < MAX_LIONS && now > nextSpawn) {
    spawnLion();
    nextSpawn = now + (mode === 'demo' ? 8000 + Math.random() * 10000 : 20000 + Math.random() * 25000);
  }
}, 2000);

// ---------------- 근처 사자 목록 ----------------
function renderNearby() {
  const list = [...lions.values()].map((l) => ({ l, d: dist(player, l) })).sort((a, b) => a.d - b.d);
  $('nearby').innerHTML = list.length
    ? list.map(({ l, d }) => `<button class="near" data-id="${l.id}" style="--c:${RARITY[l.rarity].color}">
        <i></i><span>${RARITY[l.rarity].label}</span><em>${Math.round(d)}m</em></button>`).join('')
    : '<p class="near-empty">주변을 걸어 다니면 사자가 나타나요</p>';
}
$('nearby').addEventListener('click', (e) => {
  const b = e.target.closest('.near'); if (b) openLion(b.dataset.id);
});

// ---------------- 사자 누르기 → 포획 ----------------
function openLion(id) {
  const l = lions.get(id); if (!l) return toast('사자가 이미 사라졌어요');
  const d = dist(player, l);
  if (mode === 'gps' && d > CATCH_RANGE) {
    follow = false; $('btnRecenter').hidden = false;
    map.flyTo([l.lat, l.lng], 18);
    return toast(`${Math.round(d)}m 떨어져 있어요 · ${CATCH_RANGE}m 안으로 가까이 가세요`);
  }
  $('alert').hidden = true;
  startEncounter({
    rarity: l.rarity,
    onDone: (result, info) => {
      if (result === 'caught') {
        dex[l.rarity]++; dex.log.unshift({ r: l.rarity, t: Date.now() }); dex.log = dex.log.slice(0, 30);
        store.save(dex); renderHud(); removeLion(id);
        showResult(l.rarity, info);
      } else if (result === 'fled') { removeLion(id); toast('사자가 도망갔어요'); }
    },
  });
}

function showResult(rarity, info) {
  const r = RARITY[rarity];
  $('resTitle').textContent = `${r.label} 사자를 잡았어요`;
  $('resPoints').textContent = `+${r.points}점`;
  $('resMeta').textContent = `${info.grade} · 한양볼 ${info.ballsUsed}개 사용`;
  $('result').style.setProperty('--c', r.color);
  $('result').hidden = false;
}

// ---------------- 도감 ----------------
function renderDex() {
  $('dexRows').innerHTML = Object.entries(RARITY).map(([k, r]) =>
    `<li style="--c:${r.color}"><i></i><span>${r.label} 사자</span><b>${dex[k]}마리</b><em>${r.points}점씩</em></li>`).join('');
  $('dexScore').textContent = score();
  $('dexLog').innerHTML = dex.log.length
    ? dex.log.slice(0, 8).map((x) => `<li>${RARITY[x.r].label} 사자 · ${new Date(x.t).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })}</li>`).join('')
    : '<li>아직 잡은 사자가 없어요</li>';
}

// ---------------- 토스트 ----------------
function toast(t) {
  const el = $('toast'); el.textContent = t; el.hidden = false;
  el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(() => { el.hidden = true; }, 3200);
}

// ---------------- 시작 ----------------
async function begin(m) {
  mode = m;
  document.body.dataset.screen = 'map';
  map.invalidateSize();
  renderHud(); renderNearby();
  try { swReg = await navigator.serviceWorker?.register('sw.js'); } catch {}
  try { if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission(); } catch {}
  nextSpawn = Date.now() + (m === 'demo' ? 3000 : 6000);
  if (m === 'demo') { setPlayer(HANYANG[0], HANYANG[1]); return; }
  $('gpsChip').textContent = '위치 찾는 중…';
  navigator.geolocation.watchPosition(
    (p) => setPlayer(p.coords.latitude, p.coords.longitude, p.coords.accuracy),
    (err) => {
      if (err.code === 1 && mode === 'gps') {      // 위치 권한 거부 → 데모 모드
        toast('위치 권한이 꺼져 있어서 데모 모드로 바꿀게요');
        mode = 'demo'; setPlayer(HANYANG[0], HANYANG[1]);
      } else if (!player.ok) $('gpsChip').textContent = 'GPS 신호 찾는 중… 창가나 밖으로 나가보세요';
    },
    { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 },
  );
}

navigator.serviceWorker?.addEventListener('message', (e) => { if (e.data?.openLion) openLion(e.data.openLion); });

(async () => {
  await loadMascot();
  initMap();
  $('btnStart').onclick = () => begin('gps');    // 실제 GPS (캠퍼스용)
  $('btnDemo').onclick = () => begin('demo');    // 위치 없이 (집·발표 시연용)
  $('btnRecenter').onclick = () => { follow = true; $('btnRecenter').hidden = true; map.panTo([player.lat, player.lng]); };
  $('alert').onclick = () => openLion($('alert').dataset.id);
  $('btnDex').onclick = () => { renderDex(); $('dex').hidden = false; };
  $('dexClose').onclick = () => { $('dex').hidden = true; };
  $('resClose').onclick = () => { $('result').hidden = true; };
  $('encExit').onclick = () => leaveEncounter();
  const q = new URLSearchParams(location.search).get('lion');   // 알림 클릭으로 열린 경우
  if (q) history.replaceState(null, '', location.pathname);
})();
