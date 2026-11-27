// 한양 GO — 오리지널 사자 캐릭터 (three.js 기본 도형으로 만든 3D 모델)
import * as THREE from 'three';

export function makeLion() {
  const g = new THREE.Group();
  const mat = (c, r = 0.7) => new THREE.MeshStandardMaterial({ color: c, roughness: r });
  const fur = mat(0xf2b544), mane = mat(0xb5652a), light = mat(0xfbe3b0), dark = mat(0x2b1a12, 0.4);
  const add = (geo, m, x, y, z, sx = 1, sy = 1, sz = 1) => {
    const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.scale.set(sx, sy, sz); g.add(o); return o;
  };
  const S = (r) => new THREE.SphereGeometry(r, 24, 16);

  // 몸통과 다리
  add(S(0.5), fur, 0, 0.55, 0, 0.9, 0.8, 1.2);
  for (const [x, z] of [[-0.25, 0.35], [0.25, 0.35], [-0.25, -0.35], [0.25, -0.35]]) {
    add(new THREE.CylinderGeometry(0.11, 0.12, 0.4, 12), fur, x, 0.2, z);
    add(S(0.13), light, x, 0.03, z + 0.03, 1, 0.6, 1.2);
  }
  // 꼬리
  const tail = add(new THREE.CylinderGeometry(0.04, 0.04, 0.55, 8), fur, 0, 0.75, -0.7);
  tail.rotation.x = -0.9;
  add(S(0.1), mane, 0, 0.95, -0.92);

  // 머리 (갈기 + 얼굴)
  const head = new THREE.Group(); head.position.set(0, 1.0, 0.45); g.add(head);
  const h = (geo, m, x, y, z, sx = 1, sy = 1, sz = 1) => {
    const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.scale.set(sx, sy, sz); head.add(o); return o;
  };
  h(S(0.5), mane, 0, 0, -0.08, 1, 1, 0.55);
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    const c = h(new THREE.ConeGeometry(0.13, 0.3, 8), mane, Math.cos(a) * 0.48, Math.sin(a) * 0.48, -0.1);
    c.rotation.z = a - Math.PI / 2;
  }
  h(S(0.36), fur, 0, 0, 0.08);
  h(S(0.1), fur, -0.26, 0.28, 0.02); h(S(0.1), fur, 0.26, 0.28, 0.02);
  h(S(0.16), light, 0, -0.1, 0.36, 1.2, 0.85, 0.8);
  h(S(0.06), dark, 0, -0.04, 0.48, 1.3, 0.8, 1);
  for (const x of [-0.13, 0.13]) {
    h(S(0.06), dark, x, 0.08, 0.38);
    h(S(0.02), mat(0xffffff, 0.2), x + 0.02, 0.1, 0.43);
  }
  h(S(0.05), mat(0xff9aa2), -0.22, -0.06, 0.33, 1, 0.6, 0.5);
  h(S(0.05), mat(0xff9aa2), 0.22, -0.06, 0.33, 1, 0.6, 0.5);

  // 바닥 그림자 (실제 바닥에 서 있는 느낌)
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.6, 32),
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.25, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.005; shadow.scale.set(1, 1.3, 1); g.add(shadow);

  g.userData.head = head;
  g.userData.tail = tail;
  return g;
}

// 숨쉬기·고개 흔들기 애니메이션
export function animateLion(lion, t) {
  const s = lion.userData.baseScale || 1;
  lion.scale.setScalar(s * (1 + Math.sin(t * 3) * 0.015));
  lion.userData.head.rotation.z = Math.sin(t * 1.5) * 0.12;
  lion.userData.head.rotation.y = Math.sin(t * 0.8) * 0.2;
  lion.userData.tail.rotation.z = Math.sin(t * 4) * 0.4;
}
