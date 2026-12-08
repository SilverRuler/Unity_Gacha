/**
 * 🏛️ 3D 오락실 로비 ↔ Unity 브리지.
 * 크레인과 같은 Unity 인스턴스(shared)를 로비 컨테이너로 옮겨 붙이고 JsLobbyEnter 로 로비 모드로 바꾼다.
 * 간판·카펫·이름표 같은 글자 텍스처는 여기서 캔버스로 그려 blob URL 로 넘긴다 (Unity WebGL 은 한글 폰트가 없음).
 */
import { BOOTH_PLACE, LOBBY_DECOR, LOBBY_HALL, LOBBY_ZONES, cabinetPlace } from './lobbyLayout';
import { ensureShared, shared } from './unityCraneEngine';

export interface LobbyCabinetSpec {
  key: string;            // '0'..'16' (가챠판 인덱스) 또는 'medal' · 미니게임 'slot'|'janken'|'pachinko'|'roulette'
  kind: 'figure' | 'plush' | 'pusher' | 'capsule' | 'turntable' | 'gimmick' | 'medal' | 'slot' | 'janken' | 'pachinko' | 'roulette' | 'holdem' | 'darts' | 'bigdoll';
  row: 0 | 1;
  slot: number;           // 열 안의 순서 (0..8)
  accent: string;
  number: string;         // 간판 번호 (#1 ...)
  title: string;          // 간판 이름
  sub: string;            // 간판 아래줄 (보상 등)
  img?: string;           // 간판 썸네일
  isNew?: boolean;        // 🆕 NEW 표시 (신규 기계)
}

/** 시즌2 시스템 부스 — key 는 'booth:<kind>' (Unity 에서 기계와 같은 hover/pick/near 이벤트로 돌아온다) */
export type LobbyBoothKind = 'roulette' | 'ladder' | 'predict' | 'fame' | 'trade' | 'room' | 'hockey' | 'hoops' | 'pool';
export interface LobbyBoothSpec {
  key: string;
  kind: LobbyBoothKind;
  x: number;
  z: number;
  accent: string;
  icon: string;
  title: string;
  sub: string;
}
export const LOBBY_BOOTHS: LobbyBoothSpec[] = [
  // 2026-12-04 버튼 순서: 도감/업적 · 데일리 룰렛 · 우승 예측 · 모의투자 · 사다리타기 (3D 위치는 x/z 로 따로 정해짐)
  { key: 'booth:fame', kind: 'fame', x: 8.1, z: -3.4, accent: '#fbbf24', icon: '🏆', title: '도감/업적', sub: '도감 · 업적 · 랭킹' },
  { key: 'booth:roulette', kind: 'roulette', x: -10.0, z: 3.4, accent: '#f59e0b', icon: '🎡', title: '데일리 룰렛', sub: '하루 1번 무료!' },
  { key: 'booth:predict', kind: 'predict', x: -9.3, z: -3.4, accent: '#ec4899', icon: '🎯', title: '우승 예측', sub: '식사배틀 승자 맞히기' },
  { key: 'booth:trade', kind: 'trade', x: 8.1, z: 3.4, accent: '#22c55e', icon: '📈', title: '모의투자', sub: '주간 수익률 대결' },
  { key: 'booth:ladder', kind: 'ladder', x: -8.5, z: 3.4, accent: '#eab308', icon: '🪜', title: '사다리타기', sub: '커피 내기 한 판?' },
  // 12-05 🏠 마이룸 (로비 전용 — 게임 화면 윗줄에는 안 나온다)
  { key: 'booth:hockey', kind: 'hockey', x: 4.9, z: -2.6, accent: '#06b6d4', icon: '🏒', title: '에어하키', sub: '1:1 내기 대전 · AI 대전' },
  { key: 'booth:hoops', kind: 'hoops', x: 4.9, z: 2.6, accent: '#f97316', icon: '🏀', title: '농구 슈팅', sub: '30초 · 점수만큼 가챠권' },
  { key: 'booth:pool', kind: 'pool', x: 6.385, z: 2.6, accent: '#10b981', icon: '🎱', title: '당구', sub: '큐 10번 · 넣은 만큼 가챠권' },
  { key: 'booth:room', kind: 'room', x: -5.6, z: -3.8, accent: '#f97316', icon: '🏠', title: '마이룸', sub: '피규어 전시실 · 놀러 가기' },
];
export const isBoothKey = (k: string) => k.startsWith('booth:');

export interface LobbyAvatarState {
  name: string;
  color: string;
  /** me = 이 기기에서 조작하는 내 캐릭터, free = 방향키로 돌아다니는 다른 사람 (x/z/yaw) */
  spot: 'play' | 'queue' | 'watch' | 'plaza' | 'free' | 'me';
  /** 12-07 🪙 SOL 상점 이름표 꾸미기 (gold · neon · fire · ice · sakura · rainbow) */
  tagStyle?: string;
  /** 12-07 🏆 시즌 1~3위 메달 (👑🥈🥉) — 이름 앞에 */
  rankIcon?: string;
  key?: string;
  n?: number;
  x?: number;
  z?: number;
  yaw?: number;
  /** 말풍선 (채팅) — sayId 가 바뀔 때만 새로 띄운다 */
  say?: string;
  sayId?: string;
  /** 장착한 칭호 (이름표에 표시) */
  title?: string;  /** 👗 치장실 꾸미기 (Unity 로 그대로 전달) */
  look?: Record<string, string>;
}

export interface LobbyControl {
  setState: (s: { cabinets: { key: string; status: 'free' | 'busy' | 'off' | 'empty' }[]; avatars: LobbyAvatarState[] }) => void;
  cam: (dYaw: number, dPitch: number, zoom: number, panX: number, panY: number) => void;
  resetCam: () => void;
  point: (nx: number, ny: number, click: boolean) => void;
  focus: (key: string) => void;
  /** 내 캐릭터 (빈 문자열 = 구경만) */
  setMe: (name: string) => void;
  /** 방향 입력 -1~1 (y+ = 화면 안쪽) */
  move: (x: number, y: number, run?: boolean) => void;
  /** 12-05: 그 사람 옆으로 순간이동 */
  goTo: (name: string) => void;
  /** 근처 기계/부스를 바라보게 */
  faceNear: () => void;
  /** 12-05 감정표현 (wave|dance|cheer|sad|thumbs|heart) */
  emote: (name: string, emote: string) => void;
  /** 12-05 📺 전광판 한 화면 */
  board: (page: BoardPage) => void;
  /** 12-05 🎉 축하 연출 (level 2 = 대박) */
  celebrate: (name: string, level: number) => void;
  /** 12-05 🏠 마이룸 */
  enterRoom: (room: RoomSpec) => void;
  exitRoom: () => void;
  /** 12-05 🏒 에어하키 */
  hockeyStart: (o: { mode: 'ai' | 'pvp'; side: 1 | 2; meColor: string; oppColor: string }) => void;
  hockeyInput: (nx: number, ny: number) => void;
  hockeyRemote: (o: unknown) => void;
  hockeyGoalAck: (n: number) => void;
  hockeyExit: () => void;
  /** 12-06 🏀 농구 */
  hoopsStart: () => void;
  hoopsShoot: (dx: number, dy: number) => void;
  hoopsExit: () => void;
  /** 🦘 12-08 점프 */
  jump: () => void;
  poolStart: () => void;
  poolPointer: (nx: number, ny: number, phase: 0 | 1 | 2) => void;
  poolExit: () => void;
  /** 12-06 🎁 로비 선물상자 (null = 치움) */
  treasure: (g: { id: string; x: number; z: number } | null) => void;
  /** 12-06 ⭕❌ OX 퀴즈 바닥 원 */
  quiz: (q: { on: boolean; o?: unknown; x?: unknown; reveal?: string }) => void;
}

export interface BoardPage {
  title: string;
  accent: string;
  rows: { left: string; right?: string; hi?: boolean }[];
  big?: string;
}
export interface RoomSpec {
  owner: string;
  color: string;
  title?: string;
  look?: Record<string, string>;
  items: { key: string; kind: 'stand' | 'capsule' | 'jackpot' | 'bigdoll' | 'empty'; img?: string; color?: string; rarity?: string }[];
  trophies: number;
}
export const EMOTES: { k: string; icon: string; t: string }[] = [
  { k: 'wave', icon: '👋', t: '인사' },
  { k: 'dance', icon: '💃', t: '춤' },
  { k: 'cheer', icon: '🎉', t: '환호' },
  { k: 'thumbs', icon: '👍', t: '최고' },
  { k: 'heart', icon: '❤️', t: '하트' },
  { k: 'sad', icon: '😭', t: '좌절' },
];

const emojiCache = new Map<string, Promise<string>>();
function drawEmoji(e: string): Promise<string> {
  const hit = emojiCache.get(e);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = 'rgba(255,255,255,0.92)';
  g.beginPath();
  g.arc(64, 64, 58, 0, Math.PI * 2);
  g.fill();
  g.font = `76px "Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(e, 64, 70);
  const p = toBlobUrl(c);
  emojiCache.set(e, p);
  return p;
}

let lastBoardUrl = '';
function drawBoard(pg: BoardPage): Promise<string> {
  const W = 1024, H = 367;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  g.fillStyle = '#05030f';
  g.fillRect(0, 0, W, H);
  // LED 점 무늬
  g.fillStyle = 'rgba(255,255,255,0.035)';
  for (let y = 2; y < H; y += 6) for (let x = 2; x < W; x += 6) g.fillRect(x, y, 2, 2);
  g.textBaseline = 'middle';
  g.shadowColor = pg.accent;
  g.shadowBlur = 18;
  g.fillStyle = pg.accent;
  g.font = `900 46px ${FONT}`;
  g.textAlign = 'left';
  g.fillText(pg.title, 34, 44);
  g.shadowBlur = 0;
  g.fillStyle = pg.accent;
  g.fillRect(34, 76, W - 68, 3);
  if (pg.big) {
    g.textAlign = 'center';
    g.shadowColor = '#facc15';
    g.shadowBlur = 24;
    g.fillStyle = '#fef08a';
    let size = 76;
    g.font = `900 ${size}px ${FONT}`;
    while (g.measureText(pg.big).width > W - 80 && size > 34) g.font = `900 ${(size -= 4)}px ${FONT}`;
    g.fillText(pg.big, W / 2, 175);
    g.shadowBlur = 0;
  }
  const rows = pg.rows.slice(0, pg.big ? 2 : 5);
  const y0 = pg.big ? 262 : 118, lh = pg.big ? 46 : 50;
  rows.forEach((r, i) => {
    const y = y0 + i * lh;
    g.font = `${r.hi ? 900 : 700} 34px ${FONT}`;
    g.textAlign = 'left';
    g.fillStyle = r.hi ? '#fef08a' : '#e2e8f0';
    let t = r.left;
    while (g.measureText(t).width > W - (r.right ? 330 : 80) && t.length > 4) t = t.slice(0, -2) + '…';
    g.fillText(t, 40, y);
    if (r.right) {
      g.textAlign = 'right';
      g.fillStyle = r.hi ? '#facc15' : '#94a3b8';
      g.fillText(r.right, W - 40, y);
    }
  });
  return toBlobUrl(c);
}

export interface LobbyEngineOptions {
  container: HTMLDivElement;
  cabinets: LobbyCabinetSpec[];
  onReady: () => void;
  onHover: (key: string) => void;
  onPick: (key: string) => void;
  onArrive: (key: string) => void;
  onError: (msg: string) => void;
  /** 내 캐릭터 위치 (움직일 때 ~6회/초, 멈춰 있으면 2초마다) */
  onMe?: (p: { x: number; z: number; yaw: number }) => void;
  /** 내 캐릭터 근처의 기계/부스 키 (없으면 '') */
  onNear?: (key: string) => void;
  /** 🏒 에어하키 이벤트 (hockey_state · hockey_score · hockey_over · hockey_ready) */
  onHockey?: (type: string, data: any) => void;
  /** 🏀 농구 이벤트 (hoops_state · hoops_goal · hoops_over) */
  onHoops?: (type: string, data: any) => void;
  /** 🎱 당구 이벤트 (pool_state · pool_pot · pool_over) */
  onPool?: (type: string, data: any) => void;
}

const toBlobUrl = (c: HTMLCanvasElement) =>
  new Promise<string>((resolve) => c.toBlob((b) => resolve(b ? URL.createObjectURL(b) : c.toDataURL('image/png')), 'image/png'));
const FONT = 'system-ui, "Malgun Gothic", "Apple SD Gothic Neo", sans-serif';

function loadImg(src?: string): Promise<HTMLImageElement | null> {
  if (!src) return Promise.resolve(null);
  return new Promise((resolve) => {
    const im = new Image();
    im.crossOrigin = 'anonymous';
    im.onload = () => resolve(im);
    im.onerror = () => resolve(null);
    im.src = src;
  });
}

// 같은 그림은 한 번만 그린다 (로비 재입장 시 Unity 텍스처 캐시가 바로 맞도록 같은 blob URL 재사용)
const artCache = new Map<string, Promise<string>>();
const cached = (key: string, make: () => Promise<string>) => {
  let p = artCache.get(key);
  if (!p) {
    p = make();
    artCache.set(key, p);
  }
  return p;
};

async function drawMarquee(s: LobbyCabinetSpec): Promise<string> {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 168;
  const g = c.getContext('2d')!;
  const bg = g.createLinearGradient(0, 0, 512, 168);
  bg.addColorStop(0, '#0b0720');
  bg.addColorStop(1, s.accent);
  g.fillStyle = bg;
  g.fillRect(0, 0, 512, 168);
  g.strokeStyle = '#fef08a';
  g.lineWidth = 8;
  g.strokeRect(6, 6, 500, 156);
  // 전구 테두리
  for (let i = 0; i < 22; i++) {
    g.fillStyle = i % 2 ? '#fde047' : '#f472b6';
    g.beginPath();
    g.arc(18 + i * 22.5, 14, 4, 0, Math.PI * 2);
    g.arc(18 + i * 22.5, 154, 4, 0, Math.PI * 2);
    g.fill();
  }
  const im = await loadImg(s.img);
  if (im) {
    g.save();
    g.beginPath();
    g.roundRect(22, 28, 112, 112, 16);
    g.clip();
    g.fillStyle = '#0f172a';
    g.fillRect(22, 28, 112, 112);
    const r = Math.min(112 / im.width, 112 / im.height);
    g.drawImage(im, 22 + (112 - im.width * r) / 2, 28 + (112 - im.height * r) / 2, im.width * r, im.height * r);
    g.restore();
  }
  const x0 = im ? 150 : 30;
  g.textBaseline = 'middle';
  g.fillStyle = '#fde047';
  g.font = `900 34px ${FONT}`;
  g.shadowColor = '#000';
  g.shadowBlur = 6;
  g.fillText(s.number, x0, 52);
  g.fillStyle = '#ffffff';
  let size = 40;
  g.font = `900 ${size}px ${FONT}`;
  while (g.measureText(s.title).width > 490 - x0 && size > 22) {
    size -= 2;
    g.font = `900 ${size}px ${FONT}`;
  }
  g.fillText(s.title, x0, 96);
  g.fillStyle = '#a7f3d0';
  g.font = `bold 22px ${FONT}`;
  g.fillText(s.sub, x0, 134);
  return toBlobUrl(c);
}

function drawCarpet(): Promise<string> {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#1a1340';
  g.fillRect(0, 0, 256, 256);
  const cols = ['#22d3ee', '#f472b6', '#facc15', '#a78bfa', '#34d399'];
  let seed = 7;
  const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
  for (let i = 0; i < 26; i++) {
    g.strokeStyle = cols[i % cols.length];
    g.fillStyle = cols[(i + 2) % cols.length];
    g.globalAlpha = 0.55;
    g.lineWidth = 4;
    const x = rnd() * 256, y = rnd() * 256, r = 6 + rnd() * 10, t = i % 4;
    g.beginPath();
    if (t === 0) g.arc(x, y, r, 0, Math.PI * 2);
    else if (t === 1) { g.moveTo(x, y - r); g.lineTo(x + r, y + r); g.lineTo(x - r, y + r); g.closePath(); }
    else if (t === 2) { g.moveTo(x - r, y); g.quadraticCurveTo(x, y - r * 1.4, x + r, y); g.quadraticCurveTo(x + r * 1.6, y + r, x + r * 2, y); }
    else { g.rect(x - r / 2, y - r / 2, r, r); }
    if (t === 3) g.fill(); else g.stroke();
  }
  g.globalAlpha = 1;
  return toBlobUrl(c);
}

function drawNeonSign(lines: [string, string], w: number, h: number, colors: [string, string]): Promise<string> {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  g.fillStyle = '#0b0720';
  g.fillRect(0, 0, w, h);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const neon = (text: string, y: number, size: number, col: string) => {
    g.font = `900 ${size}px ${FONT}`;
    g.shadowColor = col;
    g.shadowBlur = size * 0.5;
    g.fillStyle = col;
    g.fillText(text, w / 2, y);
    g.shadowBlur = size * 0.15;
    g.fillStyle = '#ffffff';
    g.fillText(text, w / 2, y);
  };
  neon(lines[0], h * 0.38, h * 0.36, colors[0]);
  neon(lines[1], h * 0.78, h * 0.2, colors[1]);
  return toBlobUrl(c);
}

async function drawBoothSign(b: LobbyBoothSpec): Promise<string> {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 180;
  const g = c.getContext('2d')!;
  const bg = g.createLinearGradient(0, 0, 512, 180);
  bg.addColorStop(0, '#0b0720');
  bg.addColorStop(1, b.accent);
  g.fillStyle = bg;
  g.fillRect(0, 0, 512, 180);
  g.strokeStyle = '#fef9c3';
  g.lineWidth = 8;
  g.strokeRect(6, 6, 500, 168);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.shadowColor = '#000';
  g.shadowBlur = 8;
  g.fillStyle = '#ffffff';
  g.font = `900 58px ${FONT}`;
  g.fillText(`${b.icon} ${b.title}`, 256, 72);
  g.fillStyle = '#fef08a';
  g.font = `bold 30px ${FONT}`;
  g.fillText(b.sub, 256, 135);
  return toBlobUrl(c);
}

const tagCache = new Map<string, Promise<string>>();
/** 12-07 이름표 꾸미기 — 테두리 그라데이션 · 글자색 · 빛 */
const TAG_STYLES: Record<string, { stops: string[]; text: string; titleColor: string; glow?: string; deco?: string }> = {
  gold: { stops: ['#fde047', '#f59e0b', '#fde047'], text: '#fef3c7', titleColor: '#fde047', glow: '#f59e0b' },
  neon: { stops: ['#22d3ee', '#a855f7', '#22d3ee'], text: '#e0f2fe', titleColor: '#67e8f9', glow: '#22d3ee' },
  fire: { stops: ['#facc15', '#f97316', '#ef4444'], text: '#fff7ed', titleColor: '#fdba74', glow: '#f97316', deco: '🔥' },
  ice: { stops: ['#e0f2fe', '#38bdf8', '#e0f2fe'], text: '#f0f9ff', titleColor: '#bae6fd', glow: '#38bdf8', deco: '❄️' },
  sakura: { stops: ['#fbcfe8', '#f472b6', '#fbcfe8'], text: '#fdf2f8', titleColor: '#f9a8d4', glow: '#f472b6', deco: '🌸' },
  rainbow: { stops: ['#ef4444', '#f97316', '#facc15', '#22c55e', '#3b82f6', '#a855f7'], text: '#ffffff', titleColor: '#fde68a', glow: '#a855f7', deco: '🌈' },
};

function drawTag(name: string, color: string, spot: string, title?: string, style?: string, rankIcon?: string): Promise<string> {
  const st = style ? TAG_STYLES[style] : undefined;
  const k = `${name}|${color}|${spot}|${title || ''}|${st ? style : ''}|${rankIcon || ''}`;
  const hit = tagCache.get(k);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = 312;
  c.height = 80;
  const g = c.getContext('2d')!;
  g.fillStyle = 'rgba(2,6,23,0.88)';
  g.beginPath();
  g.roundRect(4, 4, 304, 72, 36);
  g.fill();
  if (st) {
    const grad = g.createLinearGradient(4, 0, 308, 0);
    st.stops.forEach((c0, i) => grad.addColorStop(i / Math.max(1, st.stops.length - 1), c0));
    g.save();
    if (st.glow) { g.shadowColor = st.glow; g.shadowBlur = 14; }
    g.strokeStyle = grad;
    g.lineWidth = 8;
    g.stroke();
    g.restore();
  } else {
    g.strokeStyle = color;
    g.lineWidth = 6;
    g.stroke();
  }
  const icon = spot === 'play' ? '🕹️' : spot === 'queue' ? '⏳' : spot === 'watch' ? '👀' : spot === 'me' ? '⭐' : '🚶';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = st ? st.text : '#ffffff';
  let size = 36;
  g.font = `900 ${size}px ${FONT}`;
  const text = `${rankIcon ? `${rankIcon} ` : `${icon} `}${name}${st?.deco ? ` ${st.deco}` : ''}`;
  if (title) {
    // 칭호: 위에 작게, 이름은 아래
    g.fillStyle = st ? st.titleColor : '#fcd34d';
    let ts = 22;
    g.font = `900 ${ts}px ${FONT}`;
    while (g.measureText(`「${title}」`).width > 270 && ts > 14) g.font = `900 ${(ts -= 2)}px ${FONT}`;
    g.fillText(`「${title}」`, 156, 25);
    g.fillStyle = st ? st.text : '#ffffff';
    size = 28;
    g.font = `900 ${size}px ${FONT}`;
    while (g.measureText(text).width > 280 && size > 16) g.font = `900 ${(size -= 2)}px ${FONT}`;
    g.fillText(text, 156, 55);
  } else {
    while (g.measureText(text).width > 280 && size > 18) {
      size -= 2;
      g.font = `900 ${size}px ${FONT}`;
    }
    g.fillText(text, 156, 42);
  }
  const p = toBlobUrl(c);
  tagCache.set(k, p);
  return p;
}

// 채팅 말풍선 (512×160, 최대 2줄)
const bubbleCache = new Map<string, Promise<string>>();
function drawBubble(id: string, text: string, color: string): Promise<string> {
  const hit = bubbleCache.get(id);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 160;
  const g = c.getContext('2d')!;
  g.fillStyle = 'rgba(255,255,255,0.97)';
  g.beginPath();
  g.roundRect(6, 6, 500, 122, 34);
  g.fill();
  g.beginPath();
  g.moveTo(236, 126);
  g.lineTo(256, 154);
  g.lineTo(276, 126);
  g.fill();
  g.strokeStyle = color;
  g.lineWidth = 6;
  g.beginPath();
  g.roundRect(6, 6, 500, 122, 34);
  g.stroke();
  g.fillStyle = '#0f172a';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  let size = 40;
  const lines: string[] = [];
  const wrap = () => {
    lines.length = 0;
    g.font = `800 ${size}px ${FONT}`;
    let cur = '';
    for (const ch of text) {
      if (g.measureText(cur + ch).width > 460) {
        lines.push(cur);
        cur = ch;
      } else cur += ch;
    }
    if (cur) lines.push(cur);
  };
  wrap();
  while (lines.length > 2 && size > 22) {
    size -= 3;
    wrap();
  }
  if (lines.length > 2) {
    lines.length = 2;
    lines[1] = lines[1].slice(0, -1) + '…';
  }
  const lh = size * 1.12;
  lines.forEach((l, i) => g.fillText(l, 256, 67 + (i - (lines.length - 1) / 2) * lh));
  const p = toBlobUrl(c);
  bubbleCache.set(id, p);
  if (bubbleCache.size > 120) bubbleCache.delete(bubbleCache.keys().next().value as string);
  return p;
}

export function startUnityLobbyEngine(o: LobbyEngineOptions): { control: LobbyControl; dispose: () => void } {
  let disposed = false;
  let entered = false;
  let enterPayload: string | null = null;
  let lastState: Parameters<LobbyControl['setState']>[0] | null = null;
  let meName = '';

  const send = (method: string, arg?: string) => {
    if (!shared.instance || !shared.ready || disposed) return false;
    try {
      shared.instance.SendMessage('Game', method, arg ?? '');
      return true;
    } catch (e) {
      console.error('[UnityLobby] SendMessage 실패', method, e);
      return false;
    }
  };

  const wrap = ensureShared();
  o.container.innerHTML = '';
  if (getComputedStyle(o.container).position === 'static') o.container.style.position = 'relative';
  o.container.appendChild(wrap);
  if (shared.error) o.onError(shared.error);
  shared.onLoadError = (msg) => {
    if (!disposed) o.onError(msg);
  };

  const doEnter = () => {
    if (!enterPayload || entered) return;
    if (send('JsLobbyEnter', enterPayload)) {
      entered = true;
      send('JsLobbyMe', meName);
      if (lastState) pushState(lastState);
    }
  };

  // 텍스처를 모두 그린 뒤 진입
  Promise.all([
    cached('carpet', drawCarpet),
    cached('sign', () => drawNeonSign(['AIAL ARCADE', '★ 크레인 · 메달 · 캡슐 · 회전판 · 기믹 ★'], 1024, 256, ['#f472b6', '#67e8f9'])),
    cached('welcome', () => drawNeonSign(['WELCOME!', 'AIAL 오락실에 오신 걸 환영합니다'], 1024, 170, ['#facc15', '#f9a8d4'])),
    Promise.all(o.cabinets.map((c) => cached(`mq|${c.key}|${c.title}|${c.sub}`, () => drawMarquee(c)))),
    Promise.all(LOBBY_BOOTHS.map((b) => cached(`booth|${b.key}|${b.title}|${b.sub}`, () => drawBoothSign(b)))),
    Promise.all(LOBBY_ZONES.map((z) => cached(`zone|${z.key}|${z.title}|${z.sub}`, () => drawBoothSign({ key: z.key, kind: 'fame', x: 0, z: 0, accent: z.color, icon: '', title: z.title, sub: z.sub })))),
  ]).then(([carpet, sign, welcome, marquees, boothSigns, zoneSigns]) => {
    if (disposed) return;
    enterPayload = JSON.stringify({
      carpet,
      sign,
      welcome,
      // 12-05: 구역별 배치 — 자리(x/z/yaw)가 있으면 Unity 가 row/slot 대신 그걸 쓴다
      hall: LOBBY_HALL,
      cabinets: o.cabinets.map((c, i) => ({ key: c.key, kind: c.kind, row: c.row, slot: c.slot, accent: c.accent, marquee: marquees[i], ...(c.kind === 'bigdoll' && c.img ? { img: new URL(c.img, location.href).href } : {}), ...(cabinetPlace(c.key) || {}) })),
      booths: LOBBY_BOOTHS.map((b, i) => ({ key: b.key, kind: b.kind, accent: b.accent, sign: boothSigns[i], ...(BOOTH_PLACE[b.key] || { x: b.x, z: b.z }) })),
      zones: LOBBY_ZONES.map((z, i) => ({ x: z.x, z: z.z, w: z.w, d: z.d, color: z.color, sign: zoneSigns[i] })),
      decor: LOBBY_DECOR,
    });
    if (shared.ready) doEnter();
  });

  const pushState = async (s: Parameters<LobbyControl['setState']>[0]) => {
    const avatars = await Promise.all(
      s.avatars.map(async (a) => ({
        ...a,
        tag: await drawTag(a.name, a.color, a.spot, a.title, a.tagStyle, a.rankIcon),
        say: a.say && a.sayId ? await drawBubble(a.sayId, a.say, a.color) : undefined,
      }))
    );
    if (disposed || !entered) return;
    send('JsLobbyState', JSON.stringify({ cabinets: s.cabinets, avatars }));
  };

  const handler = (type: string, payload: string) => {
    if (disposed) return;
    let data: any = null;
    try {
      data = payload ? JSON.parse(payload) : null;
    } catch {
      data = payload;
    }
    switch (type) {
      case 'ready':
        doEnter();
        break;
      case 'lobby_ready':
        o.onReady();
        break;
      case 'lobby_hover':
        o.onHover(String(data?.key || ''));
        break;
      case 'lobby_pick':
        o.onPick(String(data?.key || ''));
        break;
      case 'lobby_arrive':
        o.onArrive(String(data?.key || ''));
        break;
      case 'lobby_near':
        o.onNear?.(String(data?.key || ''));
        break;
      case 'hockey_state':
      case 'hockey_score':
      case 'hockey_over':
      case 'hockey_ready':
        o.onHockey?.(type, data);
        break;
      case 'hoops_state':
      case 'hoops_goal':
      case 'hoops_over':
        o.onHoops?.(type, data);
        break;
      case 'pool_state':
      case 'pool_pot':
      case 'pool_over':
        o.onPool?.(type, data);
        break;
      case 'lobby_me':
        if (data && Number.isFinite(data.x)) o.onMe?.({ x: Number(data.x), z: Number(data.z), yaw: Number(data.yaw) || 0 });
        break;
    }
  };
  shared.handler = handler;

  const f = (n: number) => (Number.isFinite(n) ? n.toFixed(3) : '0');
  const control: LobbyControl = {
    setState: (s) => {
      lastState = s;
      if (entered) pushState(s);
    },
    cam: (dYaw, dPitch, zoom, panX, panY) => {
      send('JsLobbyCam', `${f(dYaw)}|${f(dPitch)}|${f(zoom)}|${f(panX)}|${f(panY)}`);
    },
    resetCam: () => {
      send('JsLobbyCam', 'reset');
    },
    point: (nx, ny, click) => {
      send('JsLobbyPoint', `${f(nx)}|${f(ny)}|${click ? 1 : 0}`);
    },
    focus: (key) => {
      send('JsLobbyFocus', key);
    },
    setMe: (name) => {
      meName = name || '';
      if (entered) send('JsLobbyMe', meName);
    },
    move: (x, y, run) => {
      send('JsLobbyMove', `${f(x)}|${f(y)}|${run ? 1 : 0}`);
    },
    faceNear: () => {
      send('JsLobbyFaceNear');
    },
    goTo: (name) => {
      send('JsLobbyGoTo', name);
    },
    emote: (name, emote) => {
      const e = EMOTES.find((x) => x.k === emote);
      if (!e || !entered) return;
      drawEmoji(e.icon).then((img) => send('JsLobbyEmote', JSON.stringify({ name, emote, img })));
    },
    board: (pg) => {
      if (!entered) return;
      drawBoard(pg).then((url) => {
        if (disposed) return;
        send('JsLobbyBoard', url);
        if (lastBoardUrl) setTimeout(((u) => () => URL.revokeObjectURL(u))(lastBoardUrl), 5000);
        lastBoardUrl = url;
      });
    },
    celebrate: (name, level) => {
      if (!entered) return;
      drawEmoji('🎉').then((img) => send('JsLobbyCelebrate', JSON.stringify({ name, level, img })));
    },
    enterRoom: async (r) => {
      if (!entered) return;
      const [sign, tag] = await Promise.all([
        drawNeonSign([`${r.owner}의 방`, '🏠 MY ROOM · 피규어 전시실'], 1024, 256, ['#fde68a', '#f9a8d4']),
        drawTag(r.owner, r.color, 'plaza', r.title),
      ]);
      if (disposed) return;
      send('JsRoomEnter', JSON.stringify({ owner: r.owner, color: r.color, look: r.look, items: r.items, trophies: r.trophies, sign, tag, wall: '#312e81' }));
    },
    exitRoom: () => {
      send('JsRoomExit');
    },
    hockeyStart: (h) => {
      send('JsHockeyStart', JSON.stringify(h));
    },
    hockeyInput: (nx, ny) => {
      send('JsHockeyInput', `${f(nx)}|${f(ny)}`);
    },
    hockeyRemote: (r) => {
      send('JsHockeyRemote', JSON.stringify(r));
    },
    hockeyGoalAck: (n) => {
      send('JsHockeyGoalAck', String(n));
    },
    hockeyExit: () => {
      send('JsHockeyExit');
    },
    hoopsStart: () => {
      send('JsHoopsStart', '{}');
    },
    hoopsShoot: (dx, dy) => {
      send('JsHoopsShoot', `${f(dx)}|${f(dy)}`);
    },
    hoopsExit: () => {
      send('JsHoopsExit');
    },
    jump: () => {
      send('JsLobbyJump');
    },
    poolStart: () => {
      send('JsPoolStart', '{}');
    },
    poolPointer: (nx, ny, phase) => {
      send('JsPoolPointer', `${f(nx)}|${f(ny)}|${phase}`);
    },
    poolExit: () => {
      send('JsPoolExit');
    },
    quiz: (q) => {
      send('JsLobbyQuiz', JSON.stringify(q));
    },
    treasure: (gift) => {
      send('JsLobbyTreasure', gift ? JSON.stringify(gift) : '{}');
    },
  };

  const dispose = () => {
    send('JsLobbyExit');
    disposed = true;
    if (shared.handler === handler) shared.handler = null;
    shared.onLoadError = null;
    if (wrap.parentNode === o.container) o.container.removeChild(wrap);
  };

  return { control, dispose };
}
