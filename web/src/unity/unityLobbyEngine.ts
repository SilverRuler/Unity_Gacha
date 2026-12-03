/**
 * 🏛️ 3D 오락실 로비 ↔ Unity 브리지 (4100 개발판).
 * 크레인과 같은 Unity 인스턴스(shared)를 로비 컨테이너로 옮겨 붙이고 JsLobbyEnter 로 로비 모드로 바꾼다.
 * 간판·카펫·이름표 같은 글자 텍스처는 여기서 캔버스로 그려 blob URL 로 넘긴다 (Unity WebGL 은 한글 폰트가 없음).
 */
import { ensureShared, shared } from './unityCraneEngine';

export interface LobbyCabinetSpec {
  key: string;            // '0'..'16' (가챠판 인덱스) 또는 'medal'
  kind: 'figure' | 'plush' | 'pusher' | 'capsule' | 'turntable' | 'gimmick' | 'medal';
  row: 0 | 1;
  slot: number;           // 열 안의 순서 (0..8)
  accent: string;
  number: string;         // 간판 번호 (#1 ...)
  title: string;          // 간판 이름
  sub: string;            // 간판 아래줄 (보상 등)
  img?: string;           // 간판 썸네일
}

export interface LobbyAvatarState {
  name: string;
  color: string;
  spot: 'play' | 'queue' | 'watch' | 'plaza';
  key?: string;
  n?: number;
}

export interface LobbyControl {
  setState: (s: { cabinets: { key: string; status: 'free' | 'busy' | 'off' | 'empty' }[]; avatars: LobbyAvatarState[] }) => void;
  cam: (dYaw: number, dPitch: number, zoom: number, panX: number, panY: number) => void;
  resetCam: () => void;
  point: (nx: number, ny: number, click: boolean) => void;
  focus: (key: string) => void;
}

export interface LobbyEngineOptions {
  container: HTMLDivElement;
  cabinets: LobbyCabinetSpec[];
  onReady: () => void;
  onHover: (key: string) => void;
  onPick: (key: string) => void;
  onArrive: (key: string) => void;
  onError: (msg: string) => void;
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

const tagCache = new Map<string, Promise<string>>();
function drawTag(name: string, color: string, spot: string): Promise<string> {
  const k = `${name}|${color}|${spot}`;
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
  g.strokeStyle = color;
  g.lineWidth = 6;
  g.stroke();
  const icon = spot === 'play' ? '🕹️' : spot === 'queue' ? '⏳' : spot === 'watch' ? '👀' : '🚶';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = '#ffffff';
  let size = 36;
  g.font = `900 ${size}px ${FONT}`;
  const text = `${icon} ${name}`;
  while (g.measureText(text).width > 280 && size > 18) {
    size -= 2;
    g.font = `900 ${size}px ${FONT}`;
  }
  g.fillText(text, 156, 42);
  const p = toBlobUrl(c);
  tagCache.set(k, p);
  return p;
}

export function startUnityLobbyEngine(o: LobbyEngineOptions): { control: LobbyControl; dispose: () => void } {
  let disposed = false;
  let entered = false;
  let enterPayload: string | null = null;
  let lastState: Parameters<LobbyControl['setState']>[0] | null = null;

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
      if (lastState) pushState(lastState);
    }
  };

  // 텍스처를 모두 그린 뒤 진입
  Promise.all([
    cached('carpet', drawCarpet),
    cached('sign', () => drawNeonSign(['AIAL ARCADE', '★ 크레인 · 메달 · 캡슐 · 회전판 · 기믹 ★'], 1024, 256, ['#f472b6', '#67e8f9'])),
    cached('welcome', () => drawNeonSign(['WELCOME!', 'AIAL 오락실에 오신 걸 환영합니다'], 1024, 170, ['#facc15', '#f9a8d4'])),
    Promise.all(o.cabinets.map((c) => cached(`mq|${c.key}|${c.title}|${c.sub}`, () => drawMarquee(c)))),
  ]).then(([carpet, sign, welcome, marquees]) => {
    if (disposed) return;
    enterPayload = JSON.stringify({
      carpet,
      sign,
      welcome,
      cabinets: o.cabinets.map((c, i) => ({ key: c.key, kind: c.kind, row: c.row, slot: c.slot, accent: c.accent, marquee: marquees[i] })),
    });
    if (shared.ready) doEnter();
  });

  const pushState = async (s: Parameters<LobbyControl['setState']>[0]) => {
    const avatars = await Promise.all(
      s.avatars.map(async (a) => ({ ...a, tag: await drawTag(a.name, a.color, a.spot) }))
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
