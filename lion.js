// 한양 GO — 사자 캐릭터
// 한양대 공식 캐릭터 하이리온 이미지(mascot.js)를 사용하고,
// 이미지를 못 불러오면 three.js 도형으로 만든 3D 사자로 대체
import * as THREE from 'three';
import MASCOT_URL from './mascot.js';

export const mascotUrl = MASCOT_URL;

export const RARITY = {
  normal:    { label: '일반', points: 1,  catchRate: 0.55, flee: 0.10, fur: 0xf2b544, mane: 0xb5652a, color: '#f2b544' },
  rare:      { label: '희귀', points: 5,  catchRate: 0.35, flee: 0.20, fur: 0xf4ead8, mane: 0x8fb4d9, color: '#6fa8dc' },
  legendary: { label: '전설', points: 20, catchRate: 0.15, flee: 0.35, fur: 0xffd54a, mane: 0xe8590c, color: '#ff8a00' },
};

let mascotTex;                       // undefined = 아직 확인 전, null = 없음
export async function loadMascot() {
  if (mascotTex !== undefined) return mascotTex;
  try {
    mascotTex = await new THREE.TextureLoader().loadAsync(MASCOT_URL);
    mascotTex.colorSpace = THREE.SRGBColorSpace;
    // 지도 아이콘·알림 그림도 하이리온으로 교체
    const fix = () => {
      document.querySelectorAll('img[src="mascot.png"], #alert img').forEach((i) => {
        if (i.getAttribute('src') !== MASCOT_URL) i.setAttribute('src', MASCOT_URL);
      });
    };
    new MutationObserver(fix).observe(document.body, { childList: true, subtree: true });
    fix();
  } catch { mascotTex = null; }
  return mascotTex;
}
export const hasMascotImage = () => !!mascotTex;

export function makeLion(rarity = 'normal') {
  const r = RARITY[rarity] || RARITY.normal;
  if (mascotTex) return makeMascotSprite(r, rarity);

  const g = new THREE.Group();
  const mat = (c, rough = 0.7, emissive = 0) =>
    new THREE.MeshStandardMaterial({ color: c, roughness: rough, emissive, emissiveIntensity: 0.25 });
  const glow = rarity === 'legendary' ? 0xffb300 : 0;
  const fur = mat(r.fur, 0.7, glow), mane = mat(r.mane, 0.8, glow);
  const light = mat(0xfbe3b0), dark = mat(0x2b1a12, 0.4);
  const add = (parent, geo, m, x, y, z, sx = 1, sy = 1, sz = 1) => {
    const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.scale.set(sx, sy, sz); parent.add(o); return o;
  };
  const S = (rad) => new THREE.SphereGeometry(rad, 24, 16);

  add(g, S(0.5), fur, 0, 0.55, 0, 0.9, 0.8, 1.2);
  for (const [x, z] of [[-0.25, 0.35], [0.25, 0.35], [-0.25, -0.35], [0.25, -0.35]]) {
    add(g, new THREE.CylinderGeometry(0.11, 0.12, 0.4, 12), fur, x, 0.2, z);
    add(g, S(0.13), light, x, 0.03, z + 0.03, 1, 0.6, 1.2);
  }
  const tail = add(g, new THREE.CylinderGeometry(0.04, 0.04, 0.55, 8), fur, 0, 0.75, -0.7);
  tail.rotation.x = -0.9;
  add(g, S(0.1), mane, 0, 0.95, -0.92);

  const head = new THREE.Group(); head.position.set(0, 1.0, 0.45); g.add(head);
  add(head, S(0.5), mane, 0, 0, -0.08, 1, 1, 0.55);
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    const c = add(head, new THREE.ConeGeometry(0.13, 0.3, 8), mane, Math.cos(a) * 0.48, Math.sin(a) * 0.48, -0.1);
    c.rotation.z = a - Math.PI / 2;
  }
  add(head, S(0.36), fur, 0, 0, 0.08);
  add(head, S(0.1), fur, -0.26, 0.28, 0.02); add(head, S(0.1), fur, 0.26, 0.28, 0.02);
  add(head, S(0.16), light, 0, -0.1, 0.36, 1.2, 0.85, 0.8);
  add(head, S(0.06), dark, 0, -0.04, 0.48, 1.3, 0.8, 1);
  for (const x of [-0.13, 0.13]) {
    add(head, S(0.06), dark, x, 0.08, 0.38);
    add(head, S(0.02), mat(0xffffff, 0.2), x + 0.02, 0.1, 0.43);
  }
  add(head, S(0.05), mat(0xff9aa2), -0.22, -0.06, 0.33, 1, 0.6, 0.5);
  add(head, S(0.05), mat(0xff9aa2), 0.22, -0.06, 0.33, 1, 0.6, 0.5);

  g.add(makeShadow());
  g.userData = { head, tail, height: 1.5 };
  return g;
}

function makeMascotSprite(r, rarity) {
  const g = new THREE.Group();
  const img = mascotTex.image, aspect = img.width / img.height, h = 1.6;
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(h * aspect, h),
    new THREE.MeshBasicMaterial({ map: mascotTex, transparent: true, alphaTest: 0.05 }));
  plane.position.y = h / 2;
  g.add(plane, makeShadow());
  if (rarity !== 'normal') {          // 희귀·전설은 뒤에 등급 색 빛을 깔아 구분
    const glow = new THREE.Mesh(new THREE.CircleGeometry(h * 0.62, 48),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(r.color), transparent: true,
        opacity: rarity === 'legendary' ? 0.55 : 0.4, depthWrite: false }));
    glow.position.set(0, h / 2, -0.05);
    g.add(glow);
    g.userData.glow = glow;
  }
  g.userData = { ...g.userData, sprite: plane, height: h, tint: r.color };
  return g;
}

function makeShadow() {
  const s = new THREE.Mesh(new THREE.CircleGeometry(0.6, 32),
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.28, depthWrite: false }));
  s.rotation.x = -Math.PI / 2; s.position.y = 0.005; s.scale.set(1, 1.3, 1);
  return s;
}

// 숨쉬기·고개 흔들기 애니메이션
export function animateLion(lion, t) {
  const u = lion.userData, s = u.baseScale || 1;
  lion.scale.setScalar(s * (1 + Math.sin(t * 3) * 0.015));
  if (u.head) {
    u.head.rotation.z = Math.sin(t * 1.5) * 0.12;
    u.head.rotation.y = Math.sin(t * 0.8) * 0.2;
    u.tail.rotation.z = Math.sin(t * 4) * 0.4;
  } else if (u.sprite) {
    u.sprite.rotation.z = Math.sin(t * 1.6) * 0.05;
    u.sprite.position.y = u.height / 2 + Math.abs(Math.sin(t * 2.2)) * 0.06;   // 통통 튀기
    if (u.glow) u.glow.scale.setScalar(1 + Math.sin(t * 3) * 0.06);
  }
}
