/**
 * 🗺️ 오락실 로비 배치 (12-05) — 일자 통로 대신 구역별 배치.
 *  Unity 월드 좌표 (x: 입구 -11 → 뒷벽 +11, z: ±8.2). yaw 0 = 기계가 +z 를 바라봄, 90 = +x, 180 = -z, -90 = -x.
 *  기계 앞(플레이어 서는 곳) = 바라보는 방향으로 0.95m.
 */
export const LOBBY_HALL = { xMin: -11, xMax: 11, zHalf: 8.2 };

export interface LobbyPlace { x: number; z: number; yaw: number; scale?: number }

const FIGURE_IDX = [0, 2, 3, 5, 6, 8, 9, 11];
const PLUSH_IDX = [1, 4, 7, 10, 12];

/** 기계 key → 자리 */
export function cabinetPlace(key: string): LobbyPlace | null {
  // 🗿 피규어 아일랜드: 가운데 등을 맞댄 2열 × 4대
  const fi = FIGURE_IDX.indexOf(Number(key));
  if (/^\d+$/.test(key) && fi >= 0) {
    const col = fi % 4, front = fi < 4;
    return { x: -2.8 + col * 1.7, z: front ? -0.6 : 0.6, yaw: front ? 180 : 0 };
  }
  // 🧸 인형뽑기 원형 코너: 벽 쪽 반원, 모두 가운데를 바라봄
  const pi = PLUSH_IDX.indexOf(Number(key));
  if (/^\d+$/.test(key) && pi >= 0) {
    const cx = -0.25, cz = 4.6, R = 2.6;
    const a = ((15 + pi * 37.5) * Math.PI) / 180;
    const x = cx + R * Math.cos(a), z = cz + R * Math.sin(a);
    return { x, z, yaw: (Math.atan2(cx - x, cz - z) * 180) / Math.PI };
  }
  switch (key) {
    case '13': return { x: -3.0, z: -7.5, yaw: 0 };    // 🪝 밀판 (아래 벽)
    case '14': return { x: -1.2, z: -7.5, yaw: 0 };    // 💊 캡슐토이
    case '15': return { x: 0.9, z: -6.6, yaw: 22 };    // 🌀 회전판 — V 자로 마주 보게
    case '16': return { x: 3.0, z: -6.6, yaw: -22 };   // 🌀 기믹
    // 🎰 뒤쪽 미니게임 카지노
    case 'holdem': return { x: 7.6, z: 0, yaw: -90 };  // 무대 가운데, 입구를 바라봄
    case 'slot': return { x: 10.4, z: 3.6, yaw: -90 };
    case 'janken': return { x: 10.4, z: 5.4, yaw: -90 };
    case 'medal': return { x: 10.4, z: -3.6, yaw: -90 };
    case 'roulette': return { x: 10.4, z: -5.4, yaw: -90 };
    case 'pachinko': return { x: 7.6, z: 7.55, yaw: 180 };
    case 'darts': return { x: 8.4, z: -7.55, yaw: 0 };   // 12-06 뒤쪽 벽 (파친코 맞은편)
    case 'bigdoll': return { x: -4.5, z: 7.45, yaw: 180 }; // 🧸 12-06 대형 인형 — 인형뽑기 존 왼쪽 벽
    case 'bigreze': return { x: -5.85, z: 7.45, yaw: 180 }; // 🩱 12-06 레제 수영복(대형) — 란기쿠 바로 옆
    // 🎁 12-06 대형 인형 크레인 — 인형뽑기 존 오른쪽 뒷벽 (가운데 화분 x 4.5 를 사이에 두고)
    // 12-06: 대형 기계라 1.35배 크게 (벽에서 조금 앞으로)
    case '17': return { x: 3.2, z: 7.2, yaw: 180, scale: 1.35 }; // 보아 핸콕(크레인)
    case '18': return { x: 5.8, z: 7.2, yaw: 180, scale: 1.35 }; // 알베도(크레인)
  }
  return null;
}

/** 부스 자리 — 입구 광장 양옆 서비스 카운터 */
export const BOOTH_PLACE: Record<string, LobbyPlace> = {
  'booth:roulette': { x: -9.2, z: 3.8, yaw: 180 },
  'booth:ladder': { x: -7.4, z: 3.8, yaw: 180 },
  'booth:fame': { x: -5.6, z: 3.8, yaw: 180 },
  'booth:predict': { x: -9.2, z: -3.8, yaw: 0 },
  'booth:trade': { x: -7.4, z: -3.8, yaw: 0 },
  'booth:room': { x: -5.6, z: -3.8, yaw: 0 },
  'booth:hockey': { x: 4.9, z: -2.6, yaw: 0 },
  'booth:hoops': { x: 4.9, z: 2.6, yaw: 180 },
};

/** 바닥 구역 + 천장에 매다는 간판 */
export interface LobbyZone { key: string; x: number; z: number; w: number; d: number; color: string; title: string; sub: string }
export const LOBBY_ZONES: LobbyZone[] = [
  { key: 'figure', x: -0.25, z: 0, w: 7.6, d: 4.4, color: '#22d3ee', title: '🗿 피규어 존', sub: '크레인으로 피규어를!' },
  { key: 'plush', x: -0.25, z: 5.9, w: 6.8, d: 4.1, color: '#f472b6', title: '🧸 인형뽑기 존', sub: '빙 둘러 한 판씩' },
  { key: 'special', x: 0, z: -6.6, w: 7.8, d: 2.9, color: '#a3e635', title: '🌀 밀판·캡슐·특수', sub: '밀어 넣고, 돌리고!' },
  { key: 'casino', x: 8.3, z: 0, w: 5.2, d: 15.8, color: '#fbbf24', title: '🎰 미니게임 카지노', sub: '홀덤 · 777 · 짱켄 · 다트' },
  { key: 'plaza', x: -8.6, z: 0, w: 4.4, d: 15.8, color: '#a855f7', title: '🎫 이벤트 부스', sub: '룰렛 · 사다리 · 예측 · 투자' },
];

/** 장식 (부딪힘 판정 있음) */
export interface LobbyDecor { type: 'pillar' | 'plant' | 'bench' | 'vending' | 'sofa'; x: number; z: number; yaw: number; color?: string }
export const LOBBY_DECOR: LobbyDecor[] = [
  { type: 'pillar', x: 4.5, z: 4.2, yaw: 0, color: '#e879f9' },
  { type: 'pillar', x: 4.5, z: -4.2, yaw: 0, color: '#38bdf8' },
  { type: 'plant', x: -10.4, z: 7.6, yaw: 0 },
  { type: 'plant', x: -10.4, z: -7.6, yaw: 0 },
  { type: 'plant', x: 10.4, z: 7.6, yaw: 0 },
  { type: 'plant', x: 10.4, z: -7.6, yaw: 0 },
  { type: 'plant', x: 4.5, z: 7.6, yaw: 0 },
  { type: 'bench', x: -8.3, z: 6.8, yaw: 180, color: '#7c3aed' },
  { type: 'bench', x: -8.3, z: -6.8, yaw: 0, color: '#7c3aed' },
  { type: 'vending', x: -5.6, z: -7.75, yaw: 0, color: '#ef4444' },
  { type: 'vending', x: -4.75, z: -7.75, yaw: 0, color: '#2563eb' },
  { type: 'sofa', x: 6.3, z: -6.9, yaw: 0, color: '#be185d' },
  { type: 'sofa', x: 5.4, z: -5.4, yaw: 90, color: '#be185d' },
];
