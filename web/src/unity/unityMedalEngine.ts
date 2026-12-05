/**
 * 🪙 메달 푸셔(미니게임) ↔ Unity 브리지.
 * 크레인과 같은 Unity 인스턴스(shared)를 이 컨테이너로 옮겨 붙이고, JsMedalEnter 로 메달 기기 모드로 바꾼다.
 * 해제(dispose) 시 JsMedalExit 로 크레인 스테이지를 되돌린다.
 */
import { ensureShared, shared } from './unityCraneEngine';

export interface MedalPrizeView {
  id: string;
  type: string;
  rarity?: 'gold' | 'rainbow';
  p?: number[];
  q?: number[];
}
export interface MedalField {
  medals: number[][];
  prizes: MedalPrizeView[];
  /** 스냅샷 당시 밀판 위상 (복원 시 메달이 밀판과 겹쳐 튀는 것 방지) */
  pp?: number;
}

export interface MedalEngineOptions {
  container: HTMLDivElement;
  onReady: () => void;
  onOut: (ret: number, lost: number) => void;
  onPrize: (id: string, rarity?: string) => void;
  onError: (msg: string) => void;
  playTone: (freq: number, dur?: number, type?: OscillatorType, gain?: number) => void;
  /** 🎬 리플레이 재생이 끝남 */
  onReplayEnd?: () => void;
}

export interface MedalControl {
  enter: (field: MedalField) => void;
  run: (on: boolean) => void;
  drop: () => void;
  setPrizes: (prizes: MedalPrizeView[]) => void;
  setCamera: (view: 'front' | 'top') => void;
  snapshot: () => Promise<{ medals: number[][]; prizes: { id: string; p: number[]; q: number[] }[]; pp?: number } | null>;
  /** 지금 즉시(동기) 스냅샷 — 탭을 떠나며 엔진을 정리하기 직전에 정확한 최종 필드를 저장하는 용도 */
  snapshotNow: () => { medals: number[][]; prizes: { id: string; p: number[]; q: number[] }[]; pp?: number } | null;
  /** 🎬 최근 12초 녹화본 (동기) — 당첨 직후 서버에 올린다 */
  grabReplay: () => any | null;
  /** 🎬 녹화본 재생 (enter 대신) */
  replay: (rec: any) => void;
}

// 메달 푸셔 백보드 (캔버스로 그려 blob URL 로 전달)
let backboardUrl: Promise<string> | null = null;
function medalBackboard(): Promise<string> {
  if (backboardUrl) return backboardUrl;
  backboardUrl = new Promise((resolve) => {
    const c = document.createElement('canvas');
    c.width = 1024;
    c.height = 564;
    const g = c.getContext('2d')!;
    const bg = g.createLinearGradient(0, 0, 0, c.height);
    bg.addColorStop(0, '#3b0764');
    bg.addColorStop(0.55, '#1e1b4b');
    bg.addColorStop(1, '#0c0a2a');
    g.fillStyle = bg;
    g.fillRect(0, 0, c.width, c.height);
    // 방사형 햇살
    g.save();
    g.translate(c.width / 2, c.height * 0.42);
    for (let i = 0; i < 24; i++) {
      g.rotate((Math.PI * 2) / 24);
      g.fillStyle = i % 2 ? 'rgba(250,204,21,0.07)' : 'rgba(236,72,153,0.06)';
      g.beginPath();
      g.moveTo(0, 0);
      g.lineTo(900, -70);
      g.lineTo(900, 70);
      g.closePath();
      g.fill();
    }
    g.restore();
    // 별
    for (let i = 0; i < 40; i++) {
      g.fillStyle = `rgba(255,255,255,${0.25 + Math.random() * 0.6})`;
      const x = Math.random() * c.width, y = Math.random() * c.height, r = Math.random() * 2.4 + 0.6;
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    }
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const neon = (text: string, y: number, size: number, color: string, glow: string) => {
      g.font = `900 ${size}px system-ui, "Malgun Gothic", sans-serif`;
      g.shadowColor = glow;
      g.shadowBlur = size * 0.45;
      g.fillStyle = color;
      g.fillText(text, c.width / 2, y);
      g.shadowBlur = size * 0.15;
      g.fillText(text, c.width / 2, y);
      g.shadowBlur = 0;
    };
    neon('MEDAL', 150, 150, '#fef08a', '#f59e0b');
    neon('PUSHER', 290, 150, '#fef08a', '#f59e0b');
    neon('🪙 메달 푸셔 🪙', 400, 54, '#f9a8d4', '#ec4899');
    g.fillStyle = 'rgba(15,23,42,0.75)';
    g.fillRect(150, 448, 724, 64);
    g.strokeStyle = '#22d3ee';
    g.lineWidth = 4;
    g.strokeRect(150, 448, 724, 64);
    neon('캡슐을 떨어뜨리면 SOL 당첨!', 481, 38, '#a5f3fc', '#06b6d4');
    c.toBlob((b) => resolve(b ? URL.createObjectURL(b) : ''), 'image/png');
  });
  return backboardUrl;
}

export function startUnityMedalEngine(o: MedalEngineOptions): { control: MedalControl; dispose: () => void } {
  let disposed = false;
  let pendingEnter: MedalField | null = null;
  let entered = false;
  let snapWaiters: Array<(v: any) => void> = [];
  let capturing = false;
  let captured: any = null;

  const send = (method: string, arg?: string) => {
    if (!shared.instance || !shared.ready || disposed) return false;
    try {
      shared.instance.SendMessage('Game', method, arg ?? '');
      return true;
    } catch (e) {
      console.error('[UnityMedal] SendMessage 실패', method, e);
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

  let bbUrl = '';
  let pendingReplay: any = null;
  const doEnter = () => {
    if (pendingReplay) {
      if (send('JsMedalReplay', JSON.stringify({ ...pendingReplay, base: window.location.origin, backboard: bbUrl }))) {
        pendingReplay = null;
        entered = true;
      }
      return;
    }
    if (!pendingEnter) return;
    const f = pendingEnter;
    if (send('JsMedalEnter', JSON.stringify({ base: window.location.origin, backboard: bbUrl, medals: f.medals || [], prizes: f.prizes || [], ...(typeof f.pp === 'number' ? { pp: f.pp } : {}) }))) {
      pendingEnter = null;
      entered = true;
    }
  };
  // 백보드 그림이 준비된 뒤 진입 (첫 진입만 수십 ms 지연)
  let bbReady = false;
  medalBackboard().then((u) => {
    bbUrl = u;
    bbReady = true;
    if (shared.ready && (pendingEnter || pendingReplay)) doEnter();
  });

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
        if (bbReady) doEnter();
        break;
      case 'medal_ready':
        o.onReady();
        break;
      case 'medal_out':
        o.onOut(Number(data?.ret) || 0, Number(data?.lost) || 0);
        break;
      case 'medal_prize':
        o.onPrize(String(data?.id || ''), data?.rarity || undefined);
        break;
      case 'medal_replay':
        if (capturing) captured = data;
        break;
      case 'medal_replay_end':
        o.onReplayEnd?.();
        break;
      case 'medal_field': {
        if (capturing) captured = data;
        const ws = snapWaiters;
        snapWaiters = [];
        ws.forEach((w) => w(data));
        break;
      }
      case 'tone': {
        const [f, d, ty, g] = String(payload).split('|');
        o.playTone(Number(f), Number(d), (ty || 'sine') as OscillatorType, Number(g) || undefined);
        break;
      }
    }
  };
  shared.handler = handler;

  const control: MedalControl = {
    enter: (field) => {
      pendingEnter = field;
      if (shared.ready && bbReady) doEnter();
    },
    run: (on) => {
      send('JsMedalRun', on ? '1' : '0');
    },
    drop: () => {
      send('JsMedalDrop');
    },
    setPrizes: (prizes) => {
      send('JsMedalSetPrizes', JSON.stringify(prizes || []));
    },
    setCamera: (view) => {
      send('JsSetCamera', view);
    },
    snapshotNow: () => {
      if (!entered) return null;
      capturing = true;
      captured = null;
      try {
        send('JsMedalSnapshot'); // Unity SendMessage → AialEmit 는 동기 호출이라 바로 값이 들어온다
      } finally {
        capturing = false;
      }
      return captured;
    },
    grabReplay: () => {
      if (!entered) return null;
      capturing = true;
      captured = null;
      try {
        send('JsMedalReplayGrab');
      } finally {
        capturing = false;
      }
      return captured && Array.isArray(captured.frames) ? captured : null;
    },
    replay: (rec) => {
      pendingReplay = rec;
      pendingEnter = null;
      if (shared.ready && bbReady) doEnter();
    },
    snapshot: () =>
      new Promise((resolve) => {
        if (!entered) return resolve(null);
        let done = false;
        const finish = (v: any) => {
          if (done) return;
          done = true;
          clearTimeout(t);
          resolve(v);
        };
        const t = setTimeout(() => finish(null), 1500);
        // ⚠️ 대기자를 먼저 등록한 뒤 보낸다: Unity 의 응답(medal_field)은 SendMessage 안에서 동기로 돌아오므로,
        //    예전처럼 보낸 뒤에 등록하면 응답을 항상 놓쳐 필드가 서버에 한 번도 저장되지 않았다 (12-03 버그).
        snapWaiters.push(finish);
        if (!send('JsMedalSnapshot')) {
          snapWaiters = snapWaiters.filter((w) => w !== finish);
          finish(null);
        }
      }),
  };

  const dispose = () => {
    send('JsMedalRun', '0');
    send('JsMedalExit');
    disposed = true;
    snapWaiters.forEach((w) => w(null));
    snapWaiters = [];
    if (shared.handler === handler) shared.handler = null;
    shared.onLoadError = null;
    if (wrap.parentNode === o.container) o.container.removeChild(wrap);
  };

  // 디버그/테스트용 읽기 전용 훅: 현재 필드 스냅샷 (서버 저장 없음)
  (window as any).__aialMedalSnapshot = () => control.snapshotNow();
  return { control, dispose };
}
