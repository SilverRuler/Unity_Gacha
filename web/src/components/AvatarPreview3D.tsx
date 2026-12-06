import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { petVisual, type AvatarLook } from './AvatarDresser';

/**
 * 👗 치장실 3D 미리보기 (12-05) — Unity 로비 캐릭터(LobbyAvatarLook.cs)와 같은 도형·좌표로 그린다.
 *  마우스 드래그 / 터치 드래그로 360° 돌려 보고, 휠·핀치로 확대.
 *  Unity 는 왼손 좌표계라 그룹을 x 로 뒤집어(scale.x = -1) 같은 모습이 되게 한다.
 */
type V3 = [number, number, number];

function buildAvatar(root: THREE.Group, baseCol: string, lk: AvatarLook) {
  const s = (k: string, def: string, allowed?: string[]) => {
    const v = lk[k];
    if (!v) return def;
    return allowed && !allowed.includes(v) ? def : v;
  };
  const hex = (k: string, def: string) => (/^#[0-9a-fA-F]{6}$/.test(lk[k] || '') ? (lk[k] as string) : def);
  const Std = (h: string, metal: number, rough: number, em?: string, emI = 0) =>
    new THREE.MeshStandardMaterial({ color: h, metalness: metal, roughness: rough, ...(em && emI > 0 ? { emissive: em, emissiveIntensity: emI } : {}) });
  const D = Math.PI / 180;
  const V = (geo: THREE.BufferGeometry, mat: THREE.Material, pos: V3, rot?: V3 | THREE.Quaternion, scale?: V3, parent: THREE.Object3D = root) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(...pos);
    if (rot instanceof THREE.Quaternion) m.quaternion.copy(rot);
    else if (rot) m.rotation.set(rot[0] * D, rot[1] * D, rot[2] * D, 'YXZ');
    if (scale) m.scale.set(...scale);
    parent.add(m);
    return m;
  };
  const Cyl = (rt: number, rb: number, h: number, seg: number) => new THREE.CylinderGeometry(rt, rb, h, seg);
  const Sph = (r: number, w = 16, h = 12) => new THREE.SphereGeometry(r, w, h);
  const Box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
  const Tor = (r: number, t: number, rad: number, tub: number) => new THREE.TorusGeometry(r, t, rad, tub);
  const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];

  const skin = hex('skin', '#fde3c4');
  const top = hex('top', baseCol);
  const topStyle = s('topStyle', 'tee');
  const pants = hex('pants', '#1e293b');
  const shoes = s('shoes', 'basic');
  const shoesCol = hex('shoesColor', '#f8fafc');
  const gloves = s('gloves', 'none');
  const glovesCol = hex('glovesColor', '#f8fafc');
  const hand = s('hand', 'none');
  const hairCol = hex('hair', baseCol);
  const hairStyle = s('hairStyle', 'short');
  const hat = s('hat', 'none');
  const hatCol = hex('hatColor', '#ef4444');
  const eyes = s('eyes', 'dot');
  const eyewear = s('eyewear', 'none');
  const face = s('face', 'none');
  const neck = s('neck', 'none');
  const neckCol = hex('neckColor', '#dc2626');
  const back = s('back', 'none');
  const backCol = hex('backColor', '#7c3aed');

  const skinM = Std(skin, 0, 0.7);
  const topM = Std(top, 0.05, 0.55);
  const white = Std('#f8fafc', 0, 0.6);
  const LR = [-1, 1];

  // 몸통 / 옷
  if (topStyle === 'dress') V(Cyl(0.14, 0.26, 0.6, 16), topM, [0, 0.44, 0]);
  else V(Cyl(0.15, 0.19, 0.56, 14), topM, [0, 0.46, 0]);
  if (topStyle === 'hoodie') {
    V(Sph(0.13, 12, 8), topM, [0, 0.78, -0.13], undefined, [1.2, 0.8, 0.8]);
    V(Box(0.18, 0.08, 0.02), Std(top, 0.05, 0.75), [0, 0.34, 0.18], [-8, 0, 0]);
    LR.forEach((x) => V(Cyl(0.006, 0.006, 0.12, 6), white, [x * 0.04, 0.66, 0.15]));
  } else if (topStyle === 'suit') {
    V(Cyl(0, 0.07, 0.24, 3), white, [0, 0.62, 0.13], [180, 0, 0], [1, 1, 0.25]);
    for (let k = 0; k < 2; k++) V(Sph(0.012, 6, 4), Std('#facc15', 0.6, 0.3), [0, 0.42 - k * 0.08, 0.175 + k * 0.006]);
  } else if (topStyle === 'stripe') {
    for (let k = 0; k < 3; k++) {
      const y = 0.32 + k * 0.14;
      const r = 0.19 + (0.15 - 0.19) * ((y - 0.18) / 0.56) + 0.004;
      V(Cyl(r, r, 0.035, 14), white, [0, y, 0]);
    }
  } else if (topStyle === 'overalls') {
    const pm = Std(pants, 0.05, 0.6);
    V(Cyl(0.172, 0.195, 0.26, 14), pm, [0, 0.31, 0]);
    V(Box(0.14, 0.12, 0.02), pm, [0, 0.5, 0.165], [-5, 0, 0]);
    LR.forEach((x) => V(Box(0.025, 0.2, 0.02), pm, [x * 0.06, 0.62, 0.15], [-12, 0, 0]));
  }

  // 팔 · 손
  const gloveM = gloves === 'none' ? skinM : gloves === 'goldgloves' ? Std('#facc15', 0.85, 0.25, '#f59e0b', 0.5) : Std(glovesCol, 0.05, 0.6);
  const handR = gloves === 'boxing' ? 0.065 : gloves === 'mittens' ? 0.052 : gloves === 'goldgloves' ? 0.05 : 0.045;
  LR.forEach((x) => {
    V(Cyl(0.045, 0.04, 0.3, 10), topM, [x * 0.205, 0.57, 0], [0, 0, x * 10]);
    V(Sph(handR, 10, 8), gloveM, [x * 0.232, 0.4, 0.01]);
    if (gloves === 'gloves' || gloves === 'goldgloves') V(Cyl(0.05, 0.05, 0.04, 10), gloveM, [x * 0.228, 0.44, 0.005]);
  });

  // 다리 · 신발
  const legM = Std(pants, 0.1, 0.6);
  const shoeM = Std(shoesCol, 0.1, 0.5);
  LR.forEach((x) => {
    V(Cyl(0.05, 0.05, 0.18, 8), legM, [x * 0.08, 0.09, 0]);
    if (shoes === 'sneakers') {
      V(Box(0.09, 0.05, 0.15), shoeM, [x * 0.08, 0.025, 0.03]);
      V(Box(0.095, 0.015, 0.155), white, [x * 0.08, 0.006, 0.03]);
    } else if (shoes === 'boots') {
      V(Cyl(0.058, 0.058, 0.12, 10), shoeM, [x * 0.08, 0.06, 0]);
      V(Box(0.09, 0.04, 0.13), shoeM, [x * 0.08, 0.02, 0.03]);
    } else if (shoes === 'heels') {
      V(Box(0.07, 0.03, 0.12), shoeM, [x * 0.08, 0.03, 0.03], [12, 0, 0]);
      V(Cyl(0.008, 0.012, 0.05, 6), shoeM, [x * 0.08, 0.025, -0.02]);
    } else if (shoes === 'goldshoes') {
      V(Box(0.09, 0.05, 0.15), Std('#facc15', 0.85, 0.25, '#f59e0b', 0.6), [x * 0.08, 0.025, 0.03]);
      V(Box(0.095, 0.015, 0.155), white, [x * 0.08, 0.006, 0.03]);
    } else if (shoes === 'rollerskates') {
      V(Box(0.09, 0.07, 0.15), shoeM, [x * 0.08, 0.075, 0.03]);
      V(Box(0.07, 0.012, 0.16), Std('#94a3b8', 0.8, 0.3), [x * 0.08, 0.035, 0.03]);
      for (const wz of [-0.03, 0.09]) V(Cyl(0.022, 0.022, 0.07, 10), Std('#f472b6', 0.1, 0.4, '#f472b6', 0.6), [x * 0.08, 0.022, wz], [0, 0, 90]);
    } else if (shoes === 'slippers') V(Sph(0.06, 10, 6), shoeM, [x * 0.08, 0.02, 0.03], undefined, [0.9, 0.5, 1.4]);
    else V(Box(0.085, 0.04, 0.12), Std('#0f172a', 0.1, 0.5), [x * 0.08, 0.02, 0.02]);
  });

  // 머리
  V(Sph(0.16, 16, 12), skinM, [0, 0.9, 0]);
  const hm = Std(hairCol, 0.05, 0.6);
  const hatCovers = hat === 'beanie' || hat === 'tophat' || hat === 'cap';
  if (hairStyle !== 'bald') {
    if (hairStyle === 'afro') V(Sph(0.23, 16, 12), hm, [0, 0.98, -0.04], undefined, [1, 0.85, 1]);
    else V(Sph(0.165, 16, 8), hm, [0, 0.95, -0.01], undefined, [1, 0.55, 1]);
    if (hairStyle === 'long') V(Cyl(0.15, 0.17, 0.32, 14), hm, [0, 0.8, -0.06], undefined, [1, 1, 0.7]);
    if (hairStyle === 'spiky' && !hatCovers)
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        const dir = new THREE.Vector3(Math.sin(a) * 0.6, 1, Math.cos(a) * 0.6 - 0.15).normalize();
        V(Cyl(0, 0.045, 0.12, 6), hm, [dir.x * 0.15, 0.92 + dir.y * 0.15, -0.02 + dir.z * 0.15], new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir));
      }
    if (hairStyle === 'bun') V(Sph(0.075, 12, 8), hm, [0, 1.06, -0.09]);
    if (hairStyle === 'mohawk' && !hatCovers) V(Box(0.04, 0.1, 0.26), hm, [0, 1.08, -0.02]);
    if (hairStyle === 'twin') LR.forEach((x) => V(Sph(0.06, 10, 8), hm, [x * 0.17, 0.9, -0.05], undefined, [0.8, 1.6, 0.8]));
    if (hairStyle === 'ponytail') {
      V(Sph(0.05, 10, 8), hm, [0, 0.98, -0.16]);
      V(Cyl(0.025, 0.05, 0.22, 10), hm, [0, 0.86, -0.2], [-15, 0, 0]);
    }
  }

  // 눈
  const eyeM = Std('#0f172a', 0, 0.3);
  if (eyes === 'happy') LR.forEach((x) => V(Sph(0.026, 8, 6), eyeM, [x * 0.055, 0.915, 0.147], undefined, [1.2, 0.35, 0.6]));
  else if (eyes === 'sleepy') LR.forEach((x) => V(Box(0.04, 0.008, 0.01), eyeM, [x * 0.055, 0.905, 0.15]));
  else if (eyes === 'wink') {
    V(Sph(0.022, 8, 6), eyeM, [-0.055, 0.91, 0.145]);
    V(Sph(0.026, 8, 6), eyeM, [0.055, 0.912, 0.147], undefined, [1.2, 0.3, 0.6]);
  } else if (eyes === 'star') {
    const st = Std('#fde047', 0, 0.3, '#facc15', 1.6);
    LR.forEach((x) => V(Sph(0.03, 8, 6), st, [x * 0.055, 0.91, 0.145]));
  } else if (eyes === 'heart') {
    const hr = Std('#f43f5e', 0, 0.3, '#f43f5e', 1.2);
    LR.forEach((x) => {
      V(Sph(0.014, 8, 6), hr, [x * 0.055 - 0.01, 0.917, 0.148]);
      V(Sph(0.014, 8, 6), hr, [x * 0.055 + 0.01, 0.917, 0.148]);
      V(Cyl(0, 0.02, 0.025, 4), hr, [x * 0.055, 0.9, 0.148], [180, 45, 0]);
    });
  } else LR.forEach((x) => V(Sph(0.022, 8, 6), eyeM, [x * 0.055, 0.91, 0.145]));

  // 얼굴 장식
  if (face === 'blush') LR.forEach((x) => V(Sph(0.022, 8, 6), Std('#fb7185', 0, 0.8), [x * 0.09, 0.87, 0.13], undefined, [1.3, 0.6, 0.4]));
  if (face === 'mustache') LR.forEach((x) => V(Sph(0.03, 8, 6), hm, [x * 0.025, 0.855, 0.152], [0, 0, x * -15], [1.4, 0.5, 0.5]));
  if (face === 'mask') V(Sph(0.12, 12, 8), white, [0, 0.85, 0.07], undefined, [1.05, 0.55, 0.75]);
  if (face === 'bandaid') V(Box(0.06, 0.018, 0.01), Std('#fcd34d', 0, 0.7), [0.08, 0.87, 0.14], [0, 25, 30]);
  if (face === 'smile') V(Tor(0.03, 0.006, 6, 12), eyeM, [0, 0.86, 0.15], undefined, [1, 0.6, 0.3]);

  // 안경
  if (eyewear === 'glasses') {
    const fm = Std('#1f2937', 0.4, 0.4);
    LR.forEach((x) => V(Tor(0.038, 0.007, 6, 16), fm, [x * 0.058, 0.91, 0.158]));
    V(Box(0.04, 0.008, 0.008), fm, [0, 0.915, 0.16]);
  } else if (eyewear === 'sunglasses') V(Box(0.22, 0.05, 0.02), Std('#020617', 0.6, 0.15), [0, 0.912, 0.15]);
  else if (eyewear === 'goggles') {
    V(Cyl(0.168, 0.168, 0.04, 18), Std('#334155', 0.2, 0.5), [0, 0.92, 0]);
    LR.forEach((x) => V(Cyl(0.045, 0.045, 0.03, 14), Std('#38bdf8', 0.5, 0.1, '#0ea5e9', 0.5), [x * 0.058, 0.915, 0.155], [90, 0, 0]));
  } else if (eyewear === 'vr') {
    V(Cyl(0.168, 0.168, 0.035, 18), Std('#1e293b', 0.2, 0.5), [0, 0.915, 0]);
    V(Box(0.24, 0.1, 0.08), Std('#e2e8f0', 0.3, 0.4), [0, 0.915, 0.165]);
    V(Box(0.2, 0.065, 0.01), Std('#22d3ee', 0.1, 0.2, '#06b6d4', 1.6), [0, 0.915, 0.207]);
  } else if (eyewear === 'heartglasses') {
    const hg = Std('#f472b6', 0.2, 0.2, '#ec4899', 0.8);
    LR.forEach((x) => {
      V(Sph(0.024, 8, 6), hg, [x * 0.058 - 0.017, 0.925, 0.16], undefined, [1, 1, 0.4]);
      V(Sph(0.024, 8, 6), hg, [x * 0.058 + 0.017, 0.925, 0.16], undefined, [1, 1, 0.4]);
      V(Cyl(0, 0.036, 0.045, 4), hg, [x * 0.058, 0.896, 0.16], [180, 45, 0], [1, 1, 0.4]);
    });
    V(Box(0.03, 0.008, 0.008), hg, [0, 0.925, 0.162]);
  } else if (eyewear === 'monocle') {
    const gm = Std('#facc15', 0.8, 0.25);
    V(Tor(0.04, 0.007, 6, 16), gm, [0.058, 0.91, 0.158]);
    V(Cyl(0.003, 0.003, 0.14, 4), gm, [0.09, 0.84, 0.15]);
  }

  // 모자
  const hatM = Std(hatCol, 0.1, 0.5);
  if (hat === 'cap') {
    V(Sph(0.172, 16, 8), hatM, [0, 0.97, -0.01], undefined, [1, 0.62, 1]);
    V(Cyl(0.12, 0.12, 0.015, 16), hatM, [0, 0.99, 0.15], undefined, [1, 1, 0.8]);
  } else if (hat === 'beanie') {
    V(Sph(0.175, 16, 10), hatM, [0, 0.98, -0.005], undefined, [1, 0.75, 1]);
    V(Sph(0.045, 10, 8), white, [0, 1.12, 0]);
  } else if (hat === 'crown') {
    const gold = Std('#facc15', 0.8, 0.25, '#f59e0b', 0.4);
    V(Cyl(0.11, 0.1, 0.08, 16), gold, [0, 1.08, 0]);
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2;
      V(Cyl(0, 0.03, 0.06, 6), gold, [Math.sin(a) * 0.1, 1.15, Math.cos(a) * 0.1]);
    }
    V(Sph(0.022, 8, 6), Std('#ef4444', 0.2, 0.2, '#ef4444', 0.8), [0, 1.08, 0.105]);
  } else if (hat === 'tophat') {
    V(Cyl(0.2, 0.2, 0.015, 18), hatM, [0, 1.03, 0]);
    V(Cyl(0.12, 0.12, 0.2, 18), hatM, [0, 1.13, 0]);
    V(Cyl(0.122, 0.122, 0.03, 18), white, [0, 1.05, 0]);
  } else if (hat === 'party') {
    V(Cyl(0, 0.09, 0.22, 14), hatM, [0.02, 1.13, 0], [0, 0, -10]);
    V(Sph(0.03, 8, 6), Std('#fde047', 0, 0.5), [0.04, 1.25, 0]);
  } else if (hat === 'cat') {
    LR.forEach((x) => {
      V(Cyl(0, 0.06, 0.1, 4), hatM, [x * 0.1, 1.06, -0.01], [0, 45, x * -18]);
      V(Cyl(0, 0.035, 0.06, 4), Std('#fbcfe8', 0, 0.7), [x * 0.1, 1.05, 0.012], [0, 45, x * -18]);
    });
  } else if (hat === 'bunny') {
    LR.forEach((x) => {
      V(Sph(0.05, 10, 8), hatM, [x * 0.06, 1.16, -0.02], [0, 0, x * -10], [0.7, 2.6, 0.45]);
      V(Sph(0.03, 8, 6), Std('#fbcfe8', 0, 0.7), [x * 0.06, 1.16, 0], [0, 0, x * -10], [0.7, 3, 0.3]);
    });
  } else if (hat === 'headphones') {
    V(Tor(0.17, 0.014, 6, 20), hatM, [0, 0.93, 0], [0, 90, 0]);
    LR.forEach((x) => V(Cyl(0.055, 0.055, 0.04, 14), hatM, [x * 0.165, 0.9, 0], [0, 0, 90]));
  } else if (hat === 'ribbon') {
    LR.forEach((x) => V(Cyl(0, 0.05, 0.09, 4), hatM, [0.08 + x * 0.045, 1.05, -0.02], [0, 0, x * 90], [1, 1, 0.5]));
    V(Sph(0.02, 8, 6), hatM, [0.08, 1.05, -0.02]);
  } else if (hat === 'horns') {
    LR.forEach((x) => V(Cyl(0, 0.035, 0.1, 8), hatM, [x * 0.09, 1.06, 0.02], [0, 0, x * -25]));
  } else if (hat === 'chef') {
    V(Cyl(0.135, 0.135, 0.16, 18), white, [0, 1.1, 0]);
    V(Sph(0.16, 14, 10), white, [0, 1.21, 0], undefined, [1, 0.6, 1]);
  } else if (hat === 'goldcrown') {
    const gc = Std('#fde047', 0.9, 0.2, '#f59e0b', 0.8);
    V(Cyl(0.13, 0.12, 0.11, 18), gc, [0, 1.09, 0]);
    for (let k = 0; k < 7; k++) {
      const a = (k / 7) * Math.PI * 2;
      V(Cyl(0, 0.032, 0.09, 6), gc, [Math.sin(a) * 0.12, 1.19, Math.cos(a) * 0.12]);
      V(Sph(0.012, 6, 4), gc, [Math.sin(a) * 0.12, 1.245, Math.cos(a) * 0.12]);
    }
    ['#ef4444', '#3b82f6', '#22c55e'].forEach((c, k) => V(Sph(0.02, 8, 6), Std(c, 0.2, 0.2, c, 1), [(k - 1) * 0.06, 1.09, 0.125 - Math.abs(k - 1) * 0.015]));
  } else if (hat === 'sprout') {
    const lf = Std('#22c55e', 0, 0.5, '#16a34a', 0.3);
    V(Cyl(0.006, 0.006, 0.1, 6), lf, [0, 1.1, 0]);
    LR.forEach((x) => V(Sph(0.04, 10, 6), lf, [x * 0.035, 1.16, 0], [0, 0, x * -30], [1, 0.3, 0.55]));
  } else if (hat === 'wizard') {
    V(Cyl(0.21, 0.21, 0.015, 20), hatM, [0, 1.02, 0]);
    V(Cyl(0, 0.13, 0.36, 16), hatM, [0.02, 1.2, 0], [0, 0, -8]);
    const st = Std('#fde047', 0, 0.3, '#facc15', 1.6);
    V(Sph(0.025, 8, 6), st, [0.02, 1.17, 0.1]);
    V(Sph(0.018, 8, 6), st, [-0.05, 1.1, 0.115]);
  } else if (hat === 'santa') {
    V(Cyl(0, 0.15, 0.28, 16), Std('#dc2626', 0.05, 0.6), [0.04, 1.13, 0], [0, 0, -22]);
    V(Cyl(0.172, 0.172, 0.055, 18), white, [0, 1.0, 0]);
    V(Sph(0.045, 10, 8), white, [0.12, 1.24, 0]);
  } else if (hat === 'viking') {
    V(Sph(0.178, 16, 10), Std('#94a3b8', 0.85, 0.3), [0, 0.97, -0.005], undefined, [1, 0.72, 1]);
    V(Cyl(0.18, 0.18, 0.03, 18), Std('#a16207', 0.6, 0.4), [0, 0.95, 0]);
    LR.forEach((x) => V(Cyl(0, 0.038, 0.16, 8), Std('#fef3c7', 0.1, 0.4), [x * 0.19, 1.07, 0], [0, 0, x * -55]));
  } else if (hat === 'halo') {
    V(Tor(0.11, 0.014, 8, 24), Std('#fef08a', 0.2, 0.3, '#fde047', 1.8), [0, 1.17, 0], [90, 0, 0]);
  }

  // 목
  const neckM = Std(neckCol, 0.05, 0.6);
  if (neck === 'scarf') {
    V(Tor(0.12, 0.035, 8, 18), neckM, [0, 0.75, 0], [90, 0, 0]);
    V(Box(0.06, 0.18, 0.025), neckM, [0.07, 0.64, 0.15], [-10, 0, 8]);
  } else if (neck === 'tie') V(Cyl(0.035, 0, 0.24, 4), neckM, [0, 0.6, 0.16], [-8, 45, 0], [1, 1, 0.3]);
  else if (neck === 'bowtie') LR.forEach((x) => V(Cyl(0, 0.04, 0.07, 4), neckM, [x * 0.035, 0.72, 0.15], [0, 0, x * 90], [1, 1, 0.4]));
  else if (neck === 'necklace') {
    V(Tor(0.13, 0.006, 6, 20), Std('#facc15', 0.8, 0.25), [0, 0.7, 0.02], [70, 0, 0]);
    V(Sph(0.02, 8, 6), Std(neckCol, 0.3, 0.2, neckCol, 0.6), [0, 0.62, 0.16]);
  } else if (neck === 'medal') {
    V(Box(0.03, 0.14, 0.01), neckM, [0, 0.66, 0.16], [-10, 0, 0]);
    V(Cyl(0.035, 0.035, 0.01, 16), Std('#facc15', 0.8, 0.25, '#f59e0b', 0.4), [0, 0.57, 0.18], [80, 0, 0]);
  }

  if (neck === 'silvermedal') {
    V(Box(0.03, 0.14, 0.01), neckM, [0, 0.66, 0.16], [-10, 0, 0]);
    V(Cyl(0.038, 0.038, 0.01, 16), Std('#e2e8f0', 0.9, 0.2, '#cbd5e1', 0.5), [0, 0.57, 0.18], [80, 0, 0]);
  }

  // 등
  const bm = Std(backCol, 0.05, 0.6);
  if (back === 'rainbowwings') {
    const rw = ['#f43f5e', '#facc15', '#22c55e', '#3b82f6'];
    LR.forEach((x) => rw.forEach((c, k) => V(Sph(0.15 - k * 0.02, 12, 8), Std(c, 0, 0.5, c, 0.7), [x * (0.15 + k * 0.035), 0.64 - k * 0.04, -0.2 - k * 0.012], [0, x * 30, x * (-20 - k * 12)], [1, 0.5, 0.1])));
  } else if (back === 'pokeball') {
    const pb: V3 = [0, 0.5, -0.26];
    V(Sph(0.13, 16, 12), white, pb);
    V(Sph(0.133, 16, 12), Std('#ef4444', 0.1, 0.3), add(pb, [0, 0.045, 0]), undefined, [1, 0.68, 1]);
    V(Cyl(0.135, 0.135, 0.022, 18), Std('#0f172a', 0.2, 0.4), pb);
    V(Cyl(0.035, 0.035, 0.03, 14), white, add(pb, [0, 0, -0.125]), [90, 0, 0]);
  } else if (back === 'jetpack') {
    LR.forEach((x) => {
      V(Cyl(0.06, 0.06, 0.3, 14), Std('#94a3b8', 0.85, 0.3), [x * 0.07, 0.52, -0.24]);
      V(Cyl(0, 0.06, 0.07, 14), Std('#ef4444', 0.3, 0.3), [x * 0.07, 0.705, -0.24]);
      V(Cyl(0.045, 0, 0.14, 10), Std('#fb923c', 0, 0.3, '#f97316', 2.2), [x * 0.07, 0.3, -0.24]);
    });
  } else if (back === 'dragonwings') {
    LR.forEach((x) => {
      V(Cyl(0, 0.2, 0.4, 3), bm, [x * 0.25, 0.7, -0.22], [0, x * 25, x * 65], [1, 1, 0.12]);
      V(Cyl(0, 0.13, 0.28, 3), Std(backCol, 0.1, 0.5, backCol, 0.4), [x * 0.22, 0.56, -0.21], [0, x * 25, x * 110], [1, 1, 0.12]);
      V(Cyl(0, 0.02, 0.08, 6), Std('#fef3c7', 0.1, 0.4), [x * 0.36, 0.86, -0.24], [0, 0, x * -40]);
    });
  }
  if (back === 'cape') V(Box(0.34, 0.5, 0.025), bm, [0, 0.47, -0.2], [-8, 0, 0]);
  else if (back === 'wings') {
    const wm = Std('#f8fafc', 0, 0.6, '#e0f2fe', 0.3);
    LR.forEach((x) => V(Sph(0.16, 12, 8), wm, [x * 0.17, 0.62, -0.2], [0, x * 30, x * -25], [1, 0.55, 0.12]));
  } else if (back === 'devilwings') LR.forEach((x) => V(Cyl(0, 0.12, 0.24, 3), bm, [x * 0.17, 0.64, -0.2], [0, x * 25, x * 70], [1, 1, 0.15]));
  else if (back === 'backpack') {
    V(Box(0.24, 0.28, 0.12), bm, [0, 0.52, -0.21]);
    V(Box(0.18, 0.1, 0.03), white, [0, 0.45, -0.28]);
  } else if (back === 'tail') {
    V(Cyl(0.02, 0.045, 0.3, 8), bm, [0, 0.25, -0.24], [-55, 0, 0]);
    V(Sph(0.04, 8, 6), bm, [0, 0.36, -0.36]);
  } else if (back === 'guitar') {
    V(Sph(0.11, 12, 8), bm, [0.05, 0.38, -0.22], [0, 0, -30], [1, 1.2, 0.35]);
    V(Box(0.03, 0.36, 0.02), Std('#78350f', 0.1, 0.6), [-0.07, 0.62, -0.22], [0, 0, -30]);
  }

  // 손에 든 것 (오른손 = +x)
  const hp: V3 = [0.232, 0.4, 0.05];
  if (hand === 'balloon') {
    V(Cyl(0.003, 0.003, 0.6, 4), white, add(hp, [0.02, 0.3, 0]));
    V(Sph(0.11, 14, 10), Std('#f43f5e', 0.1, 0.25, '#f43f5e', 0.25), add(hp, [0.02, 0.68, 0]), undefined, [1, 1.15, 1]);
  } else if (hand === 'sword') {
    V(Box(0.025, 0.42, 0.008), Std('#e2e8f0', 0.9, 0.15), add(hp, [0, 0.23, 0.02]));
    V(Box(0.1, 0.02, 0.025), Std('#facc15', 0.8, 0.25), add(hp, [0, 0.03, 0.02]));
  } else if (hand === 'wand') {
    V(Cyl(0.008, 0.008, 0.28, 6), Std('#78350f', 0.1, 0.6), add(hp, [0, 0.1, 0.04]), [30, 0, 0]);
    V(Sph(0.03, 8, 6), Std('#fde047', 0, 0.3, '#fde047', 2), add(hp, [0, 0.22, 0.11]));
  } else if (hand === 'flag') {
    V(Cyl(0.007, 0.007, 0.5, 6), Std('#94a3b8', 0.6, 0.3), add(hp, [0, 0.2, 0]));
    V(Box(0.005, 0.13, 0.2), Std(hatCol, 0.05, 0.6), add(hp, [0, 0.38, 0.1]));
  } else if (hand === 'icecream') {
    V(Cyl(0.035, 0, 0.1, 10), Std('#d97706', 0.05, 0.6), add(hp, [0, 0.06, 0]));
    V(Sph(0.04, 10, 8), Std('#fbcfe8', 0, 0.6), add(hp, [0, 0.12, 0]));
    V(Sph(0.035, 10, 8), Std('#a16207', 0, 0.6), add(hp, [0, 0.18, 0]));
  } else if (hand === 'lightstick') {
    V(Cyl(0.012, 0.012, 0.14, 8), Std('#1e293b', 0.3, 0.4), add(hp, [0, 0.05, 0]));
    V(Sph(0.05, 12, 8), Std(hatCol, 0, 0.2, hatCol, 2.2), add(hp, [0, 0.16, 0]));
  } else if (hand === 'trophy') {
    const tg = Std('#fde047', 0.9, 0.2, '#f59e0b', 0.6);
    V(Box(0.08, 0.03, 0.08), Std('#78350f', 0.2, 0.5), add(hp, [0, 0.03, 0]));
    V(Cyl(0.012, 0.012, 0.05, 8), tg, add(hp, [0, 0.07, 0]));
    V(Cyl(0.065, 0.03, 0.1, 16), tg, add(hp, [0, 0.14, 0]));
    LR.forEach((x) => V(Tor(0.025, 0.007, 6, 12), tg, add(hp, [x * 0.065, 0.15, 0])));
  } else if (hand === 'net') {
    V(Cyl(0.008, 0.008, 0.5, 6), Std('#a16207', 0.1, 0.6), add(hp, [0, 0.2, 0]));
    V(Tor(0.09, 0.007, 6, 18), Std('#94a3b8', 0.7, 0.3), add(hp, [0, 0.54, 0]));
    const nm = new THREE.MeshStandardMaterial({ color: '#e0f2fe', transparent: true, opacity: 0.45 });
    V(Cyl(0.088, 0.01, 0.16, 12), nm, add(hp, [0, 0.54, -0.08]), [-90, 0, 0]);
  } else if (hand === 'coinbag') {
    const bg = Std('#a16207', 0.05, 0.7);
    V(Sph(0.08, 12, 10), bg, add(hp, [0, 0.02, 0]), undefined, [1, 1.1, 1]);
    V(Cyl(0.03, 0.04, 0.04, 10), bg, add(hp, [0, 0.11, 0]));
    V(Cyl(0.034, 0.034, 0.008, 14), Std('#fde047', 0.9, 0.2, '#f59e0b', 0.6), add(hp, [0, 0.02, 0.085]), [90, 0, 0]);
  } else if (hand === 'crystal') {
    V(Cyl(0.04, 0.05, 0.04, 12), Std('#fde047', 0.85, 0.25), add(hp, [0, 0.05, 0]));
    V(Sph(0.07, 16, 12), Std('#c084fc', 0.1, 0.05, '#a855f7', 1.4), add(hp, [0, 0.14, 0]));
  } else if (hand === 'microphone') {
    V(Cyl(0.016, 0.012, 0.14, 10), Std('#0f172a', 0.3, 0.4), add(hp, [0, 0.06, 0]));
    V(Sph(0.036, 12, 10), Std('#cbd5e1', 0.8, 0.3), add(hp, [0, 0.16, 0]));
  } else if (hand === 'umbrella') {
    V(Cyl(0.007, 0.007, 0.7, 6), Std('#334155', 0.4, 0.4), add(hp, [0, 0.32, 0]));
    V(Cyl(0, 0.32, 0.12, 12), Std(hatCol, 0.05, 0.5), add(hp, [0, 0.7, 0]));
  }

  // 🐾 펫 (12-06: 어깨 대신 발밑 옆에 서 있음 — 로비에서는 주인을 따라다님)
  const pv = petVisual(lk.pet);
  const sp: V3 = [0, 0, 0];
  const P = new THREE.Group();
  P.position.set(-0.45, 0, -0.35);
  P.scale.setScalar(1.7);
  root.add(P);
  if (pv?.kind === 'stand') {
    V(Cyl(0.06, 0.065, 0.015, 16), Std('#e2e8f0', 0.2, 0.2), sp, undefined, undefined, P);
    const pm = new THREE.MeshBasicMaterial({ transparent: true, side: THREE.DoubleSide, alphaTest: 0.05 });
    if (pv.img)
      new THREE.TextureLoader().load(pv.img, (t) => {
        t.colorSpace = THREE.SRGBColorSpace;
        pm.map = t;
        pm.needsUpdate = true;
      });
    // 뒤집힌 그룹 안이라 그림이 좌우 반전되지 않게 x 를 한 번 더 뒤집는다
    V(new THREE.PlaneGeometry(0.2, 0.26), pm, add(sp, [0, 0.14, 0]), undefined, [-1, 1, 1], P);
  } else if (pv?.kind === 'capsule') {
    const c = new THREE.Group();
    c.position.set(...add(sp, [0, 0.08, 0]));
    c.scale.setScalar(0.55);
    P.add(c);
    const r = 0.12, h = 0.26;
    V(Cyl(r, r * 0.88, h * 0.46, 22), Std(pv.color || '#10b981', 0.12, 0.26), [0, -h * 0.25, 0], undefined, undefined, c);
    V(Cyl(r * 0.9, r, h * 0.44, 22), Std('#f8fafc', 0.08, 0.22), [0, h * 0.24, 0], undefined, undefined, c);
    V(Cyl(r * 1.025, r * 1.025, h * 0.11, 22), Std('#1e293b', 0.3, 0.35), [0, 0, 0], undefined, undefined, c);
  } else if (pv?.kind === 'jackpot') {
    V(Box(0.16, 0.1, 0.06), Std('#dc2626', 0.4, 0.3), add(sp, [0, 0.05, 0]), undefined, undefined, P);
    for (let k = 0; k < 3; k++) V(Box(0.035, 0.05, 0.005), Std('#fde047', 0, 0.3, '#facc15', 1.4), add(sp, [-0.045 + k * 0.045, 0.055, 0.032]), undefined, undefined, P);
  }
}

function disposeTree(o: THREE.Object3D) {
  o.traverse((c) => {
    const m = c as THREE.Mesh;
    if (m.isMesh) {
      m.geometry.dispose();
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      mats.forEach((mt: any) => {
        mt.map?.dispose?.();
        mt.dispose();
      });
    }
  });
}

export default function AvatarPreview3D({ look, base, view }: { look: AvatarLook; base: string; view: { dir: 'front' | 'back' | 'side'; n: number } }) {
  const mountRef = useRef<HTMLDivElement>(null);
  const st = useRef<{ renderer: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.PerspectiveCamera; controls: OrbitControls; avatar: THREE.Group } | null>(null);

  useEffect(() => {
    const el = mountRef.current!;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    el.appendChild(renderer.domElement);
    renderer.domElement.style.touchAction = 'none';
    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xffffff, 0x334155, 1.6));
    const key = new THREE.DirectionalLight(0xffffff, 1.8);
    key.position.set(1.5, 2.5, 2);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0xc084fc, 1.1);
    rim.position.set(-2, 1.5, -2);
    scene.add(rim);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(0.42, 40), new THREE.MeshBasicMaterial({ color: 0xa855f7, transparent: true, opacity: 0.22 }));
    floor.rotation.x = -Math.PI / 2;
    scene.add(floor);
    const camera = new THREE.PerspectiveCamera(32, 1, 0.05, 50);
    camera.position.set(0, 0.75, 2.6);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 0.62, 0);
    controls.enablePan = false;
    controls.enableDamping = true;
    controls.minDistance = 1.0;
    controls.maxDistance = 4;
    controls.minPolarAngle = 0.05;
    controls.maxPolarAngle = Math.PI - 0.05; // 아래에서 올려다보기까지
    controls.update();
    const avatar = new THREE.Group();
    avatar.scale.x = -1; // Unity(왼손 좌표) → three(오른손 좌표)
    scene.add(avatar);
    st.current = { renderer, scene, camera, controls, avatar };

    const resize = () => {
      const w = el.clientWidth || 1, h = el.clientHeight || 1;
      renderer.setSize(w, h, false);
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    let raf = 0;
    const loop = () => {
      controls.update();
      renderer.render(scene, camera);
      raf = requestAnimationFrame(loop);
    };
    loop();
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      controls.dispose();
      disposeTree(scene);
      renderer.dispose();
      renderer.domElement.remove();
      st.current = null;
    };
  }, []);

  // 꾸미기가 바뀔 때마다 다시 그림
  useEffect(() => {
    const s = st.current;
    if (!s) return;
    disposeTree(s.avatar);
    s.avatar.clear();
    buildAvatar(s.avatar, base, look);
  }, [look, base]);

  // 정면 / 뒤 / 옆 바로 보기
  useEffect(() => {
    const s = st.current;
    if (!s || !view.n) return;
    const d = s.camera.position.distanceTo(s.controls.target);
    const a = view.dir === 'front' ? 0 : view.dir === 'back' ? Math.PI : Math.PI / 2;
    s.camera.position.set(Math.sin(a) * d, s.controls.target.y + 0.15, Math.cos(a) * d);
    s.controls.update();
  }, [view]);

  return <div ref={mountRef} className="w-full h-full cursor-grab active:cursor-grabbing" title="드래그해서 돌려 보기 · 휠/두 손가락으로 확대" />;
}
