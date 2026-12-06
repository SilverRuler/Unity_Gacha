import { useEffect, useRef } from 'react';
import * as THREE from 'three';

/**
 * 🧸 대형 피규어 3D 뷰어 (2026-12-06, 란기쿠 · 레제)
 *  - /assets/rangiku_bigdoll_geo.json : 누끼 이미지로 만든 앞/뒤 부푼 면 (산드로네 인형과 같은 방식, 키 1.0 · 앞 = +z)
 *  - 앞면 = rangiku_bigdoll.png, 뒷면 = rangiku_bigdoll_back.png (뒤통수는 머리카락으로)
 *  - 마우스/손가락을 좌우로 끌면 360° 회전 (위아래 시점은 고정). 놓으면 관성으로 조금 더 돈다.
 */
// base = 'rangiku_bigdoll' | 'reze_bigdoll' → /assets/<base>.png · <base>_back.png · <base>_geo.json
type Part = { positions: number[]; uvs: number[]; indices: number[] };
type Geo = { front: Part; back: Part; w: number; h: number };
const geoCache = new Map<string, Promise<Geo>>();
const loadGeo = (url: string) => {
  let p = geoCache.get(url);
  if (!p) {
    p = fetch(url).then((r) => r.json());
    p.catch(() => geoCache.delete(url));
    geoCache.set(url, p);
  }
  return p;
};

function makeGeometry(p: Part) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p.positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(p.uvs, 2));
  g.setIndex(p.indices);
  g.computeVertexNormals();
  return g;
}

export function BigDoll3D({ base = 'rangiku_bigdoll', className = '', sway = true }: { base?: string; className?: string; sway?: boolean }) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const swayRef = useRef(sway);
  swayRef.current = sway;

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    let disposed = false;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setClearColor(0x000000, 0);
    mount.appendChild(renderer.domElement);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.touchAction = 'pan-y';
    renderer.domElement.style.cursor = 'grab';

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(28, 1, 0.05, 20);
    scene.add(new THREE.HemisphereLight(0xfff1f7, 0x3b0a3a, 1.25));
    const key = new THREE.DirectionalLight(0xffffff, 1.35);
    key.position.set(-1.2, 2.0, 2.2);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0xf9a8d4, 0.9);
    rim.position.set(1.6, 1.2, -1.8);
    scene.add(rim);
    const fill = new THREE.DirectionalLight(0xffe4e6, 0.45);
    fill.position.set(1.5, 0.6, 1.5);
    scene.add(fill);

    const pivot = new THREE.Group();
    scene.add(pivot);
    const tl = new THREE.TextureLoader();
    const tex = (url: string) => {
      const t = tl.load(url);
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 4;
      return t;
    };
    const mats: THREE.Material[] = [];
    const geos: THREE.BufferGeometry[] = [];
    loadGeo(`/assets/${base}_geo.json`)
      .then((d) => {
        if (disposed) return;
        for (const [part, url] of [
          [d.front, `/assets/${base}.png`],
          [d.back, `/assets/${base}_back.png`],
        ] as const) {
          const g = makeGeometry(part);
          const m = new THREE.MeshStandardMaterial({ map: tex(url), alphaTest: 0.5, roughness: 0.88, metalness: 0, side: THREE.FrontSide });
          geos.push(g);
          mats.push(m);
          pivot.add(new THREE.Mesh(g, m));
        }
      })
      .catch(() => {});

    // 크기 맞춤: 키 1.0 인형이 세로로 꽉 차게
    const fit = () => {
      const w = mount.clientWidth || 1, h = mount.clientHeight || 1;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      const halfH = 0.56, halfW = 0.42;
      const t = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
      const dist = Math.max(halfH / t, halfW / (t * camera.aspect)) + 0.1;
      camera.position.set(0, 0.52, dist);
      camera.lookAt(0, 0.5, 0);
      camera.updateProjectionMatrix();
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(mount);

    // 좌우 드래그 회전
    let yaw = 0, vel = 0, dragging = false, lastX = 0, lastT = 0, touched = false;
    const el = renderer.domElement;
    const down = (e: PointerEvent) => {
      dragging = true;
      touched = true;
      lastX = e.clientX;
      lastT = performance.now();
      vel = 0;
      el.setPointerCapture(e.pointerId);
      el.style.cursor = 'grabbing';
    };
    const move = (e: PointerEvent) => {
      if (!dragging) return;
      const now = performance.now();
      const dx = e.clientX - lastX;
      const dyaw = dx * 0.012;
      yaw += dyaw;
      vel = dyaw / Math.max(1, now - lastT);
      lastX = e.clientX;
      lastT = now;
    };
    const up = (e: PointerEvent) => {
      dragging = false;
      el.style.cursor = 'grab';
      try {
        el.releasePointerCapture(e.pointerId);
      } catch {
        /* 이미 해제 */
      }
    };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);

    let raf = 0, prev = performance.now();
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const dt = Math.min(50, now - prev);
      prev = now;
      if (!dragging) {
        yaw += vel * dt;
        vel *= Math.pow(0.9, dt / 16);
        if (Math.abs(vel) < 1e-5) vel = 0;
      }
      // 처음엔(아직 안 만졌을 때) 살짝 좌우로 흔들려 3D 임을 보여 줌
      const idle = !touched && swayRef.current ? Math.sin(now / 1400) * 0.35 : 0;
      pivot.rotation.y = yaw + idle;
      pivot.position.y = swayRef.current ? Math.sin(now / 900) * 0.004 : 0;
      renderer.render(scene, camera);
    };
    raf = requestAnimationFrame(loop);

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      ro.disconnect();
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => {
        (m as THREE.MeshStandardMaterial).map?.dispose();
        m.dispose();
      });
      renderer.dispose();
      el.remove();
    };
  }, [base]);

  return <div ref={mountRef} className={className} />;
}
