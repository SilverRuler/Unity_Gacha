/**
 * 🗺️ 오락실 로비 배치 (12-05) — 일자 통로 대신 구역별 배치.
 *  Unity 월드 좌표 (x: 입구 -11 → 뒷벽 +11, z: ±8.2). yaw 0 = 기계가 +z 를 바라봄, 90 = +x, 180 = -z, -90 = -x.
 *  기계 앞(플레이어 서는 곳) = 바라보는 방향으로 0.95m.
 */
/** 12-08 로비 1.3배 확장: 배치도(상대 위치)는 그대로, 간격·통로만 넓힘. 기계 크기는 그대로.
 *  벽에 붙은 기계·장식은 벽과의 거리를 원래대로 유지(wk). 아래 좌표는 모두 "원래(1배) 좌표"로 적고 S 로 변환한다. */
export const LOBBY_SCALE = 1.3;
const S = LOBBY_SCALE;
const H0 = { xMin: -11, xMax: 11, zHalf: 8.2 };
export const LOBBY_HALL = { xMin: H0.xMin * S, xMax: H0.xMax * S, zHalf: H0.zHalf * S, scale: S };
/** 원래 좌표 → 확장 좌표. 벽에서 1.3m 안쪽이면 벽과의 간격 유지 */
function wx(x: number) { const g = H0.xMax - Math.abs(x); return g < 1.3 ? Math.sign(x) * (H0.xMax * S - g) : x * S; }
function wz(z: number) { const g = H0.zHalf - Math.abs(z); return g < 1.3 ? Math.sign(z) * (H0.zHalf * S - g) : z * S; }
function P(x: number, z: number, yaw: number, scale?: number): LobbyPlace { return { x: wx(x), z: wz(z), yaw, ...(scale ? { scale } : {}) }; }

export interface LobbyPlace { x: number; z: number; yaw: number; scale?: number }

const FIGURE_IDX = [0, 2, 3, 5, 6, 8, 9, 11];
const PLUSH_IDX = [1, 4, 7, 10, 12];

/** 기계 key → 자리 */
export function cabinetPlace(key: string): LobbyPlace | null {
  // 🗿 피규어 아일랜드: 가운데 등을 맞댄 2열 × 4대
  const fi = FIGURE_IDX.indexOf(Number(key));
  if (/^\d+$/.test(key) && fi >= 0) {
    const col = fi % 4, front = fi < 4;
    return { x: (-2.8 + col * 1.7) * S, z: front ? -0.6 : 0.6, yaw: front ? 180 : 0 }; // 등을 맞댄 간격은 유지
  }
  // 🧸 인형뽑기 원형 코너: 벽 쪽 반원, 모두 가운데를 바라봄
  const pi = PLUSH_IDX.indexOf(Number(key));
  if (/^\d+$/.test(key) && pi >= 0) {
    const cx = -0.25 * S, cz = 4.6 * S, R = 2.6 * S;
    const a = ((15 + pi * 37.5) * Math.PI) / 180;
    const x = cx + R * Math.cos(a), z = cz + R * Math.sin(a);
    return { x, z, yaw: (Math.atan2(cx - x, cz - z) * 180) / Math.PI };
  }
  switch (key) {
    case '13': return P(-3.0, -7.5, 0);    // 🪝 밀판 (아래 벽)
    case '14': return P(-1.2, -7.5, 0);    // 💊 캡슐토이
    case '15': return P(0.9, -6.6, 22);    // 🌀 회전판 — V 자로 마주 보게
    case '16': return P(3.0, -6.6, -22);   // 🌀 기믹
    case '19': return P(4.4, -5.4, -28);   // ⚖️ 아스카(시소)
    case '20': return P(-4.4, -5.4, 28);   // 🧲 오리히메(자석)
    // 🎰 뒤쪽 미니게임 카지노
    case 'holdem': return P(7.6, 0, -90);  // 무대 가운데, 입구를 바라봄
    case 'slot': return P(10.4, 3.6, -90);
    case 'janken': return P(10.4, 5.4, -90);
    case 'medal': return P(10.4, -3.6, -90);
    case 'roulette': return P(10.4, -5.4, -90);
    case 'pachinko': return P(7.6, 7.55, 180);
    case 'darts': return P(8.4, -7.55, 0);   // 12-06 뒤쪽 벽 (파친코 맞은편)
    case 'bigdoll': return P(-4.5, 7.45, 180); // 🧸 12-06 대형 인형 — 인형뽑기 존 왼쪽 벽
    case 'bigreze': return P(-5.85, 7.45, 180); // 🩱 12-06 레제 수영복(대형) — 란기쿠 바로 옆
    // 🎁 12-06 대형 인형 크레인 — 인형뽑기 존 오른쪽 뒷벽 (가운데 화분 x 4.5 를 사이에 두고)
    // 12-06: 대형 기계라 1.35배 크게 (벽에서 조금 앞으로)
    case '17': return P(3.2, 7.2, 180, 1.35); // 보아 핸콕(크레인)
    case '18': return P(5.8, 7.2, 180, 1.35); // 알베도(크레인)
  }
  return null;
}

/** 부스 자리 — 입구 광장 양옆 서비스 카운터 */
export const BOOTH_PLACE: Record<string, LobbyPlace> = {
  'booth:roulette': P(-9.2, 3.8, 180),
  'booth:ladder': P(-7.4, 3.8, 180),
  'booth:fame': P(-5.6, 3.8, 180),
  'booth:predict': P(-9.2, -3.8, 0),
  'booth:trade': P(-7.4, -3.8, 0),
  'booth:room': P(-5.6, -3.8, 0),
  'booth:hockey': P(4.9, -2.6, 0),
  'booth:hoops': P(4.9, 2.6, 180),
  'booth:pool': P(6.385, 2.6, 180), // 🎱 12-08 농구 슈팅 오른쪽
};

/** 바닥 구역 + 천장에 매다는 간판 */
export interface LobbyZone { key: string; x: number; z: number; w: number; d: number; color: string; title: string; sub: string }
export const LOBBY_ZONES: LobbyZone[] = [
  { key: 'figure', x: -0.25 * S, z: 0 * S, w: 7.6 * S, d: 4.4 * S, color: '#22d3ee', title: '🗿 피규어 존', sub: '크레인으로 피규어를!' },
  { key: 'plush', x: -0.25 * S, z: 5.9 * S, w: 6.8 * S, d: 4.1 * S, color: '#f472b6', title: '🧸 인형뽑기 존', sub: '빙 둘러 한 판씩' },
  { key: 'special', x: 0 * S, z: -6.6 * S, w: 7.8 * S, d: 2.9 * S, color: '#a3e635', title: '🌀 밀판·캡슐·특수', sub: '밀어 넣고, 돌리고!' },
  { key: 'casino', x: 8.3 * S, z: 0 * S, w: 5.2 * S, d: 15.8 * S, color: '#fbbf24', title: '🎰 미니게임 카지노', sub: '홀덤 · 777 · 짱켄 · 다트' },
  { key: 'plaza', x: -8.6 * S, z: 0 * S, w: 4.4 * S, d: 15.8 * S, color: '#a855f7', title: '🎫 이벤트 부스', sub: '룰렛 · 사다리 · 예측 · 투자' },
];

/** 장식 (부딪힘 판정 있음) */
export interface LobbyDecor { type: 'pillar' | 'plant' | 'bench' | 'vending' | 'sofa'; x: number; z: number; yaw: number; color?: string }
export const LOBBY_DECOR: LobbyDecor[] = [
  { type: 'pillar', x: wx(4.5), z: wz(4.2), yaw: 0, color: '#e879f9' },
  { type: 'pillar', x: wx(4.5), z: wz(-4.2), yaw: 0, color: '#38bdf8' },
  { type: 'plant', x: wx(-10.4), z: wz(7.6), yaw: 0 },
  { type: 'plant', x: wx(-10.4), z: wz(-7.6), yaw: 0 },
  { type: 'plant', x: wx(10.4), z: wz(7.6), yaw: 0 },
  { type: 'plant', x: wx(10.4), z: wz(-7.6), yaw: 0 },
  { type: 'plant', x: wx(4.5), z: wz(7.6), yaw: 0 },
  { type: 'bench', x: wx(-8.3), z: wz(6.8), yaw: 180, color: '#7c3aed' },
  { type: 'bench', x: wx(-8.3), z: wz(-6.8), yaw: 0, color: '#7c3aed' },
  { type: 'vending', x: wx(-5.6), z: wz(-7.75), yaw: 0, color: '#ef4444' },
  { type: 'vending', x: wx(-4.75), z: wz(-7.75), yaw: 0, color: '#2563eb' },
  { type: 'sofa', x: wx(6.3), z: wz(-6.9), yaw: 0, color: '#be185d' },
  { type: 'sofa', x: wx(5.4), z: wz(-5.4), yaw: 90, color: '#be185d' },
];
