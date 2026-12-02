// 한양 GO — 지도, 위치, 사자 출현, 알림, 도감
import { startEncounter, leaveEncounter } from './catch.js';
import { RARITY, loadMascot, hasMascotImage } from './lion.js';
import HYNARI from './hynari.js';
import { BUILDINGS, QUIZ, QUIZ_PTS, MECH, KIND, DEPTS, deptsOf, byId, pos, eventState } from './campus.js';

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
const dex = Object.assign({ normal: 0, rare: 0, legendary: 0, bonus: 0, log: [], quizDone: [], visited: [] }, store.load());
const score = () => dex.normal * 1 + dex.rare * 5 + dex.legendary * 20 + dex.bonus;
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
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '© OpenStreetMap contributors',
  }).addTo(map);
  accCircle = L.circle(HANYANG, { radius: 0, color: '#0e4a84', weight: 1, fillOpacity: 0.08 }).addTo(map);
  playerMarker = L.marker(HANYANG, {
    icon: L.divIcon({ className: '', html: `<div class="me"><span></span><img src="${HYNARI}" alt=""></div>`, iconSize: [48, 48], iconAnchor: [24, 24] }),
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
  checkBuildings();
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
const SHOT = new URLSearchParams(location.search).get('shot') === '1';   // 캡처용: 주소 끝에 ?shot=1
function rollRarity() {
  const x = Math.random();
  return SHOT ? (x < 0.5 ? 'legendary' : x < 0.9 ? 'rare' : 'normal') : (x < 0.06 ? 'legendary' : x < 0.3 ? 'rare' : 'normal');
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
    nextSpawn = now + (SHOT ? 3000 + Math.random() * 3000 : mode === 'demo' ? 8000 + Math.random() * 10000 : 20000 + Math.random() * 25000);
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
  if (l.rarity === 'normal') return runEncounter(l, id, 1);
  // 희귀·전설 사자: 퀴즈를 맞히면 잡힐 확률이 2배
  const q = pickQuiz();
  askQuiz(q, { tag: `${RARITY[l.rarity].label} 사자의 퀴즈 · 맞히면 잡힐 확률 2배`, skip: '그냥 도전' }, (ok) => {
    if (ok) toast('정답! 잡힐 확률이 2배가 됐어요');
    runEncounter(l, id, ok ? 2 : 1);
  });
}

function runEncounter(l, id, boost) {
  startEncounter({
    rarity: l.rarity, boost,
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
  if (!eventState().open) return toast(eventState().note);
  mode = m;
  document.body.dataset.screen = 'map';
  map.invalidateSize();
  renderHud(); renderNearby(); showBuildingPins(true);
  try { swReg = await navigator.serviceWorker?.register('sw.js'); } catch {}
  try { if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission(); } catch {}
  nextSpawn = Date.now() + (m === 'demo' ? 3000 : 6000);
  if (m === 'demo') { setPlayer(HANYANG[0], HANYANG[1]); return; }
  $('gpsChip').textContent = '위치 찾는 중…';
  navigator.geolocation.watchPosition(
    (p) => setPlayer(p.coords.latitude, p.coords.longitude, p.coords.accuracy),
    (err) => {
      if (err.code === 1 && mode === 'gps') {      // 위치 권한 거부 → 데모 모드
        toast('위치 권한이 꺼져 있어서 위치 없이 둘러보기로 바꿀게요');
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
  initCampus();
  const q = new URLSearchParams(location.search).get('lion');   // 알림 클릭으로 열린 경우
  if (q) history.replaceState(null, '', location.pathname);
})();


// ======================================================================
// 캠퍼스 안내 · 퀴즈 · 가이드
// ======================================================================
const EDIT = new URLSearchParams(location.search).get('edit') === '1';
const pins = new Map();
const shown = new Map();            // 건물 id → 마지막으로 안내 띄운 시각
let peekId = null;
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function buildPins() {
  for (const b of BUILDINGS) {
    const m = L.marker(pos(b), {
      icon: L.divIcon({ className: '', html: `<div class="bpin">${esc(b.short)}</div>`, iconSize: null, iconAnchor: [20, 10] }),
      draggable: EDIT, zIndexOffset: -100, keyboard: true, title: b.name,
    });
    m.on('click', () => { if (!EDIT) openBuilding(b.id); });
    m.on('dragend', () => {
      const ll = m.getLatLng(), fix = JSON.parse(localStorage.getItem('hygo-fix') || '{}');
      fix[b.id] = [+ll.lat.toFixed(6), +ll.lng.toFixed(6)];
      localStorage.setItem('hygo-fix', JSON.stringify(fix));
    });
    pins.set(b.id, m);
  }
}
function showBuildingPins(on) {
  if (!pins.size) buildPins();
  for (const m of pins.values()) on ? m.addTo(map) : map.removeLayer(m);
}

// 걷다가 건물 가까이 가면 안내 카드
function checkBuildings() {
  if (!mode || document.body.classList.contains('in-encounter') || !$('quiz').hidden || !$('bld').hidden) return;
  const now = Date.now();
  let best = null;
  for (const b of BUILDINGS) {
    const [la, ln] = pos(b), d = dist(player, { lat: la, lng: ln });
    if (d <= b.r && (!best || d < best.d)) best = { b, d };
  }
  if (!best || best.b.id === peekId) return;
  if (now - (shown.get(best.b.id) || 0) < 10 * 60 * 1000) return;
  shown.set(best.b.id, now);
  showPeek(best.b);
}
function showPeek(b) {
  peekId = b.id;
  if (!dex.visited.includes(b.id)) { dex.visited.push(b.id); store.save(dex); }
  $('peekName').textContent = b.name;
  $('peekText').textContent = b.blurb;
  const q = QUIZ.find((x) => x.b === b.id && !dex.quizDone.includes(x.id));
  $('peekQuiz').hidden = !q;
  $('peek').hidden = false;
  navigator.vibrate?.(80);
}
const closePeek = () => { $('peek').hidden = true; peekId = null; };

// ---------------- 퀴즈 ----------------
function pickQuiz(bid) {
  const pool = QUIZ.filter((q) => (bid ? q.b === bid : true));
  const fresh = pool.filter((q) => !dex.quizDone.includes(q.id));
  const from = fresh.length ? fresh : pool;
  return from[Math.floor(Math.random() * from.length)];
}
let quizCb = null;
function askQuiz(q, { tag, skip = '건너뛰기', award = false }, cb) {
  quizCb = cb;
  $('qTag').textContent = tag;
  $('qText').textContent = q.q;
  $('qWhy').hidden = true; $('qNext').hidden = true; $('qSkip').hidden = false; $('qSkip').textContent = skip;
  $('qOpts').innerHTML = q.o.map((t, i) => `<button class="qo" data-i="${i}">${esc(t)}</button>`).join('');
  $('qOpts').onclick = (e) => {
    const bt = e.target.closest('.qo'); if (!bt || $('qWhy').hidden === false) return;
    const i = +bt.dataset.i, ok = i === q.a;
    [...$('qOpts').children].forEach((c, k) => { c.classList.toggle('ok', k === q.a); if (k === i && !ok) c.classList.add('no'); });
    let first = false;
    if (ok && !dex.quizDone.includes(q.id)) { dex.quizDone.push(q.id); first = true; if (award) dex.bonus += QUIZ_PTS; store.save(dex); renderHud(); }
    $('qWhy').textContent = (ok ? (first && award ? `정답! +${QUIZ_PTS}점 · ` : '정답! ') : '아쉬워요. ') + q.why;
    $('qWhy').hidden = false; $('qSkip').hidden = true; $('qNext').hidden = false;
    $('qNext').onclick = () => finishQuiz(ok);
  };
  $('qSkip').onclick = () => finishQuiz(false);
  $('quiz').hidden = false;
}
function finishQuiz(ok) { $('quiz').hidden = true; const cb = quizCb; quizCb = null; cb?.(ok); }

// ---------------- 건물 상세 (가이드 / 안내 카드 공용) ----------------
let bldId = null;
function openBuilding(id) {
  const b = byId(id); if (!b) return;
  bldId = id; closePeek();
  $('bName').textContent = `${b.id.match(/^\d/) ? b.id + '. ' : ''}${b.name}`;
  $('bBlurb').textContent = b.blurb;
  const ds = deptsOf(id);
  let h = '';
  if (b.college || ds.length) {
    h += '<p class="bsec">수업 듣는 학과</p><ul class="fac">' +
      (ds.length ? ds.map((d) => `<li>${esc(d.n)}${d.v ? '' : '<small>※ 학과 사무실 위치는 한 번 더 확인해 주세요</small>'}</li>`).join('') : `<li>${esc(b.college)}</li>`) + '</ul>';
  }
  h += '<p class="bsec">안에 있는 시설</p>';
  h += b.fac.length ? '<ul class="fac">' + b.fac.map((f) => `<li><b>${esc(f.n)}</b> · ${esc(KIND[f.k] || '')}${f.f ? ' · ' + esc(f.f) : ''}${f.how ? `<small>${esc(f.how)}</small>` : ''}</li>`).join('') + '</ul>'
    : '<p class="gnote">정리된 시설 정보가 아직 없어요.</p>';
  if (b.tips.length) h += '<p class="bsec">알아두면 좋은 팁</p><ul class="fac">' + b.tips.map((t) => `<li>${esc(t)}</li>`).join('') + '</ul>';
  $('bBody').innerHTML = h;
  $('bld').hidden = false;
}

// ---------------- 새내기 가이드 ----------------
let gKind = '', gQuery = '';
function renderGuide() {
  const kinds = Object.entries(KIND);
  $('gKinds').innerHTML = [['', '전체'], ...kinds].map(([k, n]) => `<button data-k="${k}" class="${gKind === k ? 'on' : ''}">${n}</button>`).join('');
  const q = gQuery.trim().toLowerCase();
  const list = BUILDINGS.filter((b) => {
    if (gKind && !b.fac.some((f) => f.k === gKind)) return false;
    if (!q) return true;
    const hay = [b.name, b.short, b.college, b.blurb, ...deptsOf(b.id).map((d) => d.n), ...b.fac.map((f) => f.n + ' ' + (KIND[f.k] || ''))].join(' ').toLowerCase();
    return hay.includes(q);
  });
  const mech = (!q && !gKind) ? `<p class="gnote"><b>🛠 기계공학부 새내기 코스</b> (자주 가는 순서)</p>` + MECH.map((m, i) => { const b = byId(m.b); return b ? `<button class="gb" data-id="${b.id}"><b>${i + 1}. ${esc(b.short)}</b><small>${esc(m.why)}</small></button>` : ''; }).join('') + `<p class="gnote"><b>전체 건물</b></p>` : '';
  $('gList').innerHTML = mech + (list.length ? list.map((b) => {
    const sub = [deptsOf(b.id)[0]?.n || b.college, [...new Set(b.fac.map((f) => KIND[f.k]))].join('·')].filter(Boolean).join(' · ');
    return `<button class="gb" data-id="${b.id}"><b>${esc(b.name)}</b><small>${esc(sub || b.blurb)}</small></button>`;
  }).join('') : '<p class="gnote">찾는 결과가 없어요. 다른 말로 검색해 보세요.</p>');
}

function initCampus() {
  const ev = eventState();
  $('evNote').textContent = ev.note;
  $('evNote').classList.toggle('open', ev.open);
  if (!ev.open) { $('btnStart').hidden = true; $('btnDemo').hidden = true; $('btnGuide').classList.replace('btn-sub', 'btn-main'); }
  $('btnGuide').onclick = () => { renderGuide(); $('guide').hidden = false; };
  $('gClose').onclick = () => { $('guide').hidden = true; };
  $('gSearch').oninput = (e) => { gQuery = e.target.value; renderGuide(); };
  $('gKinds').onclick = (e) => { const b = e.target.closest('button'); if (b) { gKind = b.dataset.k; renderGuide(); } };
  $('gList').onclick = (e) => { const b = e.target.closest('.gb'); if (b) openBuilding(b.dataset.id); };
  $('bClose').onclick = () => { $('bld').hidden = true; };
  $('bMap').onclick = () => {                      // 가이드 → 지도에서 건물 위치 보기
    const b = byId(bldId); $('bld').hidden = true; $('guide').hidden = true;
    if (document.body.dataset.screen !== 'map') { document.body.dataset.screen = 'gmap'; $('gmapBar').hidden = false; map.invalidateSize(); showBuildingPins(true); }
    follow = false; map.flyTo(pos(b), 19);
  };
  $('gmapBack').onclick = () => { document.body.dataset.screen = 'start'; $('gmapBar').hidden = true; $('guide').hidden = false; };
  $('peekMore').onclick = () => openBuilding(peekId);
  $('peekClose').onclick = closePeek;
  $('peekQuiz').onclick = () => {
    const b = byId(peekId), q = QUIZ.find((x) => x.b === peekId && !dex.quizDone.includes(x.id)); closePeek();
    if (q) askQuiz(q, { tag: `${b.short} 퀴즈 · 처음 맞히면 +${QUIZ_PTS}점`, award: true });
  };
  if (EDIT) {
    document.body.insertAdjacentHTML('beforeend', '<button id="editBar">건물 핀을 끌어 위치 고치기 · 눌러서 좌표 복사</button>');
    $('editBar').onclick = async () => {
      const out = {}; for (const b of BUILDINGS) { const ll = pins.get(b.id)?.getLatLng(); if (ll) out[b.id] = [+ll.lat.toFixed(6), +ll.lng.toFixed(6)]; }
      try { await navigator.clipboard.writeText(JSON.stringify(out)); toast('좌표를 복사했어요'); } catch { prompt('복사하세요', JSON.stringify(out)); }
    };
    if (ev.open) {} else { document.body.dataset.screen = 'gmap'; $('gmapBar').hidden = true; showBuildingPins(true); }
  }
}
