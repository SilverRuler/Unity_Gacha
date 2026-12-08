/**
 * 🔊 합성 효과음 (2026-12-08) — 파일 없이 Web Audio 로 바로 만든다.
 *  당구·블랙잭·맞고·알까기·섯다에서 사용. 끄기/켜기는 localStorage 'aial_sfx_off'.
 */
type Ctx = AudioContext;
let ac: Ctx | null = null;
let master: GainNode | null = null;
let noiseBuf: AudioBuffer | null = null;
const KEY = 'aial_sfx_off';
let off = typeof localStorage !== 'undefined' && localStorage.getItem(KEY) === '1';
const listeners = new Set<(on: boolean) => void>();

export const sfxOn = () => !off;
export function setSfxOn(on: boolean) {
  off = !on;
  try {
    localStorage.setItem(KEY, off ? '1' : '0');
  } catch {}
  listeners.forEach((f) => f(on));
}
export function onSfxChange(f: (on: boolean) => void) {
  listeners.add(f);
  return () => listeners.delete(f);
}

function ctx(): Ctx | null {
  if (off || typeof window === 'undefined') return null;
  if (!ac) {
    const C = window.AudioContext || (window as any).webkitAudioContext;
    if (!C) return null;
    ac = new C();
    master = ac.createGain();
    master.gain.value = 0.55;
    master.connect(ac.destination);
    noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ac.state === 'suspended') ac.resume().catch(() => {});
  return ac;
}

function env(c: Ctx, g: GainNode, t: number, peak: number, attack: number, decay: number) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
}
function tone(freq: number, dur: number, opt: { type?: OscillatorType; vol?: number; at?: number; to?: number; attack?: number } = {}) {
  const c = ctx();
  if (!c || !master) return;
  const t = c.currentTime + (opt.at || 0);
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = opt.type || 'sine';
  o.frequency.setValueAtTime(freq, t);
  if (opt.to) o.frequency.exponentialRampToValueAtTime(opt.to, t + dur);
  env(c, g, t, opt.vol ?? 0.3, opt.attack ?? 0.005, dur);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + dur + 0.05);
}
function noise(dur: number, opt: { type?: BiquadFilterType; freq?: number; to?: number; q?: number; vol?: number; at?: number; attack?: number } = {}) {
  const c = ctx();
  if (!c || !master || !noiseBuf) return;
  const t = c.currentTime + (opt.at || 0);
  const s = c.createBufferSource();
  s.buffer = noiseBuf;
  s.playbackRate.value = 0.8 + Math.random() * 0.4;
  const f = c.createBiquadFilter();
  f.type = opt.type || 'bandpass';
  f.frequency.setValueAtTime(opt.freq || 2000, t);
  if (opt.to) f.frequency.exponentialRampToValueAtTime(opt.to, t + dur);
  f.Q.value = opt.q ?? 1;
  const g = c.createGain();
  env(c, g, t, opt.vol ?? 0.3, opt.attack ?? 0.003, dur);
  s.connect(f).connect(g).connect(master);
  s.start(t, Math.random() * 0.5);
  s.stop(t + dur + 0.05);
}
const notes = (fs: number[], gap: number, opt: { type?: OscillatorType; vol?: number; dur?: number; at?: number } = {}) =>
  fs.forEach((f, i) => tone(f, opt.dur ?? 0.18, { type: opt.type || 'triangle', vol: opt.vol ?? 0.22, at: (opt.at || 0) + i * gap }));

let lastClack = 0;
export const sfx = {
  /** 버튼 톡 */
  click: () => tone(1100, 0.04, { vol: 0.12, type: 'square' }),
  /** 카드 한 장 돌리기 (샤악) */
  deal: (at = 0) => noise(0.09, { freq: 3500, to: 1800, q: 0.8, vol: 0.22, at }),
  /** 카드 뒤집기 */
  flip: (at = 0) => {
    noise(0.05, { freq: 2500, q: 1.2, vol: 0.2, at });
    tone(700, 0.04, { vol: 0.08, at: at + 0.02 });
  },
  /** 섞기 (여러 장 촤라락) */
  shuffle: () => {
    for (let i = 0; i < 7; i++) noise(0.05, { freq: 2800 + Math.random() * 1500, q: 1, vol: 0.14, at: i * 0.045 });
  },
  /** 칩·가챠권 걸기 (찰캉) */
  chip: (at = 0) => {
    tone(2300, 0.05, { type: 'triangle', vol: 0.18, at });
    tone(3100, 0.06, { type: 'triangle', vol: 0.14, at: at + 0.045 });
  },
  /** 화투 내려치기 (딱!) */
  slap: (at = 0, strong = 1) => {
    noise(0.07, { type: 'lowpass', freq: 2600, vol: 0.5 * strong, at, attack: 0.001 });
    tone(170, 0.09, { vol: 0.35 * strong, at, to: 90 });
  },
  /** 쪽·뻑·따닥·싹쓸이 같은 특수 */
  special: (at = 0) => notes([784, 988, 1319], 0.07, { at, vol: 0.2, dur: 0.14 }),
  /** 고! */
  go: () => {
    tone(330, 0.12, { type: 'sawtooth', vol: 0.18 });
    tone(494, 0.22, { type: 'sawtooth', vol: 0.2, at: 0.12 });
  },
  /** 스톱 */
  stop: () => [523, 659, 784].forEach((f) => tone(f, 0.35, { type: 'triangle', vol: 0.15 })),
  /** 나무 말끼리 딱 (알까기) — v: 0~1 세기 */
  clack: (v = 1) => {
    const now = performance.now();
    if (now - lastClack < 35) return;
    lastClack = now;
    const k = Math.max(0.15, Math.min(1, v));
    noise(0.03, { freq: 1700 + Math.random() * 500, q: 6, vol: 0.45 * k, attack: 0.001 });
    tone(620 + Math.random() * 120, 0.06, { vol: 0.22 * k, to: 480 });
  },
  /** 손가락으로 튕기기 */
  flick: (v = 1) => {
    noise(0.04, { freq: 1200, q: 3, vol: 0.35 * v, attack: 0.001 });
    tone(260, 0.05, { vol: 0.2 * v });
  },
  /** 판 밖으로 떨어짐 */
  fall: (at = 0) => {
    tone(520, 0.32, { vol: 0.16, to: 110, at });
    tone(90, 0.12, { vol: 0.3, at: at + 0.3 });
  },
  /** 큐로 치기 */
  cue: (v = 1) => {
    noise(0.04, { type: 'lowpass', freq: 1500, vol: 0.4 * v, attack: 0.001 });
    tone(330, 0.05, { vol: 0.25 * v, to: 200 });
  },
  /** 당구공끼리 딱 */
  ball: (v = 1, at = 0) => {
    tone(2600 + Math.random() * 400, 0.03, { vol: 0.22 * v, at });
    noise(0.015, { type: 'highpass', freq: 3000, vol: 0.2 * v, at, attack: 0.001 });
  },
  /** 공이 구멍에 쏙 → 데구르 */
  pocket: () => {
    tone(130, 0.12, { vol: 0.35, to: 80 });
    noise(0.28, { type: 'lowpass', freq: 500, to: 200, vol: 0.18, at: 0.04 });
    notes([880, 1175], 0.06, { at: 0.12, vol: 0.12, dur: 0.1 });
  },
  /** 흰 공 빠짐 · 버스트 (부우) */
  buzz: () => tone(140, 0.35, { type: 'square', vol: 0.12, to: 100 }),
  /** 이김 */
  win: () => notes([523, 659, 784, 1047], 0.09, { vol: 0.22 }),
  /** 크게 이김 (블랙잭·38광땡·쓰리고 등) */
  bigwin: () => {
    notes([523, 659, 784, 1047, 1319], 0.08, { vol: 0.22 });
    for (let i = 0; i < 6; i++) tone(2000 + Math.random() * 1500, 0.08, { vol: 0.06, at: 0.45 + i * 0.06 });
  },
  /** 짐 */
  lose: () => notes([392, 330, 262], 0.16, { type: 'sine', vol: 0.2, dur: 0.25 }),
  /** 비김 */
  draw: () => notes([523, 523], 0.15, { type: 'sine', vol: 0.16 }),
  /** 가챠권 받음 (찰랑) */
  coin: (at = 0) => notes([1568, 2093], 0.07, { at, vol: 0.14, dur: 0.15 }),
  /** 차례 알림 */
  turn: () => tone(880, 0.08, { vol: 0.1 }),
};
