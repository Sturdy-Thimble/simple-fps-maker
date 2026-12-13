/**
 * The player's own choices (not the creator's): picture style, keyboard
 * layout, volumes, narration and on-screen controls. Kept in the browser, so
 * they are the same next time.
 */
import { useSyncExternalStore } from 'react';
import { CROSSHAIRS, type CrosshairStyle } from '../project/hud';
import { normalizeTouchLayout, type TouchLayout } from '../project/touch';
import type { Preset } from '../runtime/renderer';

/**
 * Keyboard layouts. Standard: Space jumps and the mouse shoots; the arrow keys
 * walk and turn. Alternative: Space shoots, V jumps, and the arrow keys look
 * around (up, down, left, right), so the game can be played on the keyboard
 * alone. V jumps in both, left click shoots and right click (or Q) aims in both.
 */
export type ControlScheme = 'standard' | 'alternative';

export const SCHEMES: { id: ControlScheme; name: string; note: string }[] = [
  { id: 'standard', name: 'Standard', note: 'Space or V to jump, left click to shoot, arrow keys to walk and turn.' },
  { id: 'alternative', name: 'Alternative', note: 'Space or left click to shoot, V to jump, arrow keys to look up, down, left and right.' },
];

/** What a key can do in the game (the player can change which keys do what). */
export type GameAction =
  | 'forward'
  | 'back'
  | 'left'
  | 'right'
  | 'turnLeft'
  | 'turnRight'
  | 'lookUp'
  | 'lookDown'
  | 'fire'
  | 'aim'
  | 'jump'
  | 'run'
  | 'down'
  | 'use'
  | 'reload'
  | 'melee'
  | 'flashlight'
  | 'nextWeapon'
  | 'wheel'
  | 'dual'
  | 'map'
  | 'journal'
  | 'inventory'
  | 'quickSave'
  | 'quickLoad';

export const GAME_ACTIONS: readonly { id: GameAction; name: string }[] = [
  { id: 'forward', name: 'Walk forward' },
  { id: 'back', name: 'Walk back' },
  { id: 'left', name: 'Step left' },
  { id: 'right', name: 'Step right' },
  { id: 'turnLeft', name: 'Turn left' },
  { id: 'turnRight', name: 'Turn right' },
  { id: 'lookUp', name: 'Look up' },
  { id: 'lookDown', name: 'Look down' },
  { id: 'fire', name: 'Shoot (also left click)' },
  { id: 'aim', name: 'Aim (also right click)' },
  { id: 'jump', name: 'Jump (swim up)' },
  { id: 'run', name: 'Run' },
  { id: 'down', name: 'Swim down' },
  { id: 'use', name: 'Use, open, read' },
  { id: 'reload', name: 'Reload' },
  { id: 'melee', name: 'Quick melee' },
  { id: 'flashlight', name: 'Flashlight' },
  { id: 'nextWeapon', name: 'Next weapon' },
  { id: 'wheel', name: 'Weapon wheel (hold)' },
  { id: 'dual', name: 'Dual-wield on/off' },
  { id: 'map', name: 'Map' },
  { id: 'journal', name: 'Journal' },
  { id: 'inventory', name: 'Inventory' },
  // SV (owner 2026-12-12): saving at once with no menu, on keys the player can change (F5 and F9 to begin with).
  { id: 'quickSave', name: 'Quicksave' },
  { id: 'quickLoad', name: 'Quickload' },
];

export type KeyBindings = Record<GameAction, string[]>;

/** Both layouts as key lists (key codes, as KeyboardEvent.code names them). */
export function schemeKeys(scheme: ControlScheme): KeyBindings {
  const alt = scheme === 'alternative';
  return {
    forward: alt ? ['KeyW'] : ['KeyW', 'ArrowUp'],
    back: alt ? ['KeyS'] : ['KeyS', 'ArrowDown'],
    left: ['KeyA'],
    right: ['KeyD'],
    turnLeft: ['ArrowLeft'],
    turnRight: ['ArrowRight'],
    lookUp: alt ? ['ArrowUp'] : [],
    lookDown: alt ? ['ArrowDown'] : [],
    fire: alt ? ['Space'] : [],
    aim: ['KeyQ'],
    jump: alt ? ['KeyV'] : ['Space', 'KeyV'],
    run: ['ShiftLeft', 'ShiftRight'],
    down: ['KeyC'],
    use: ['KeyE'],
    reload: ['KeyR'],
    // GM (owner 2026-12-12): Quick Melee, on a key no other action uses in either layout.
    melee: ['KeyG'],
    flashlight: ['KeyF'],
    nextWeapon: ['KeyT'],
    // ARSENAL (owner 2026-12-12): the weapon wheel (held) and dual-wielding, on keys no other action uses in either layout.
    wheel: ['KeyX'],
    dual: ['KeyB'],
    map: ['Tab', 'KeyM'],
    journal: ['KeyJ'],
    inventory: ['KeyI'],
    quickSave: ['F5'],
    quickLoad: ['F9'],
  };
}

/** The keys in use: the layout's, with the player's own changes on top. */
export function bindingsOf(p: Pick<PlayerPrefs, 'scheme' | 'keys'>): KeyBindings {
  const base = schemeKeys(p.scheme);
  if (!p.keys) return base;
  const out = { ...base };
  for (const a of GAME_ACTIONS) if (p.keys[a.id]) out[a.id] = [...p.keys[a.id]!];
  // GM: an action the player's keys do not name yet (one added since, such as Quick melee's G) never takes a key they gave
  // to another action: theirs stays as they set it, and the new action waits for a key of its own.
  const own = new Set(GAME_ACTIONS.flatMap((a) => p.keys![a.id] ?? []));
  for (const a of GAME_ACTIONS) if (!p.keys[a.id]) out[a.id] = out[a.id].filter((c) => !own.has(c));
  return out;
}

/** The action a key does (the first one that lists it), or null. */
export function actionOfKey(b: KeyBindings, code: string): GameAction | null {
  for (const a of GAME_ACTIONS) if (b[a.id].includes(code)) return a.id;
  return null;
}

/**
 * Keys that cannot be game keys, and why. Ctrl never is: Ctrl+W closes the
 * browser tab (and Ctrl+R reloads it). Alt and the system key open menus; the
 * others already do something fixed.
 */
export function reservedKey(code: string): string | null {
  if (/^Control/.test(code)) return 'Ctrl cannot be a game key: Ctrl+W would close the tab.';
  if (/^(Meta|OS)/.test(code)) return 'The system key opens the computer’s menu.';
  if (/^Alt/.test(code)) return 'Alt opens the browser’s menu.';
  if (code === 'Escape' || code === 'Enter' || code === 'KeyP') return 'Esc, Enter and P pause the game.';
  // (SV: F5 and F9 are no longer kept back: they are Quicksave's and Quickload's own keys, which the player may move.)
  if (/^F(11|12)$/.test(code)) return 'F11 and F12 belong to the browser.';
  if (/^Digit\d$/.test(code)) return 'The number keys pick weapons.';
  if (code === 'ContextMenu' || code === 'CapsLock' || code === 'NumLock' || code === 'ScrollLock' || code === 'PrintScreen') return 'This key cannot be used.';
  return null;
}

const KEY_NAMES: Record<string, string> = {
  Space: 'Space',
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
  ShiftLeft: 'Left Shift',
  ShiftRight: 'Right Shift',
  Tab: 'Tab',
  Backquote: '`',
  Minus: '-',
  Equal: '=',
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Semicolon: ';',
  Quote: "'",
  Comma: ',',
  Period: '.',
  Slash: '/',
  Backspace: 'Backspace',
  Delete: 'Delete',
  Insert: 'Insert',
  Home: 'Home',
  End: 'End',
  PageUp: 'Page Up',
  PageDown: 'Page Down',
  IntlBackslash: '\\',
};

/** A key's name for people: "KeyW" → "W", "ArrowUp" → "↑", "Numpad8" → "Num 8". */
export function keyName(code: string): string {
  if (KEY_NAMES[code]) return KEY_NAMES[code];
  const m = /^(Key|Digit)(.)$/.exec(code);
  if (m) return m[2];
  const n = /^Numpad(.+)$/.exec(code);
  if (n) return `Num ${n[1].replace('Add', '+').replace('Subtract', '-').replace('Multiply', '*').replace('Divide', '/').replace('Decimal', '.')}`;
  return code;
}

/** HUD size, as the player likes it. */
export type HudSize = 'small' | 'normal' | 'large' | 'huge';
export const HUD_SIZES: readonly { id: HudSize; name: string; zoom: number }[] = [
  { id: 'small', name: 'Small', zoom: 0.8 },
  { id: 'normal', name: 'Normal', zoom: 1 },
  { id: 'large', name: 'Large', zoom: 1.25 },
  { id: 'huge', name: 'Huge', zoom: 1.5 },
];
/** HUD colours for colour blindness: normal, red-green safe (blue, orange), blue-yellow safe (cyan, pink, red). */
export type HudColors = 'normal' | 'redgreen' | 'blueyellow';
export const HUD_COLORS: readonly { id: HudColors; name: string }[] = [
  { id: 'normal', name: 'Normal' },
  { id: 'redgreen', name: 'Red-green safe' },
  { id: 'blueyellow', name: 'Blue-yellow safe' },
];

/** How big dialogue text and subtitles are. */
export type TextSize = 'small' | 'medium' | 'large';
/** How fast dialogue text types out. */
export type TextSpeed = 'slow' | 'normal' | 'fast' | 'instant';
/** Letters a second for each text speed (Infinity: all at once). */
export const TEXT_SPEEDS: Record<TextSpeed, number> = { slow: 22, normal: 45, fast: 90, instant: Infinity };

export interface PlayerPrefs {
  preset: Preset;
  scheme: ControlScheme;
  /** The Music switch. */
  music: boolean;
  /** On-screen controls: true/false once the player chose, null to follow the game (and the device). */
  touch: boolean | null;
  /** 0 to 1. */
  volMusic: number;
  volSfx: number;
  volVoice: number;
  /** Everything at once, 0 to 1: music, sound effects and voices follow it. */
  volMaster: number;
  /** Rain, wind, weather and other ambience, 0 to 1. */
  volAmbience: number;
  /** Environmental audio: reverb, reflections and echoes, percent (0 to 150; 100: as the game has them). */
  audioReverb: number;
  /** 3D sound: sounds come round corners from the opening, duller from behind, passing sounds change pitch. */
  audio3d: boolean;
  /** Audio quality ('auto': as the game is made). */
  audioQuality: AudioQualityPref;
  /** Play narration (recordings and the device voice). */
  narration: boolean;
  /** The player's own on-screen control layout (null: the creator's). */
  layout: TouchLayout | null;
  /** The view bobs while walking. */
  bob: boolean;
  /** Show the words of spoken lines (on by default). */
  subtitles: boolean;
  textSize: TextSize;
  textSpeed: TextSpeed;
  /** The player's own keys (on top of the layout), or null: the layout as it is. */
  keys: Partial<KeyBindings> | null;
  /** Mouse look speed, in percent (100: as it comes). */
  mouse: number;
  /** Moving the mouse up looks down. */
  invertY: boolean;
  /** Turning and looking with keys, in percent. */
  turnSpeed: number;
  /** Brightness, in percent (100: as the game was made); lifts or darkens the shadows. */
  brightness: number;
  hudSize: HudSize;
  hudColors: HudColors;
  /** A high-contrast HUD: solid black boxes, white text, thicker lines. */
  contrast: boolean;
  /** Calmer screen: no shaking, softer flashes and tints. */
  calm: boolean;
  /** Disable Gore: no blood or gore effects (family-friendly; off by default). */
  noGore: boolean;
  /** Paintball Mode: guns, bows and plasma shoot blue and green paint balls, only the look (family-friendly; off by default). */
  paintball: boolean;
  /** Press to aim, press again to stop (instead of holding). */
  toggleAim: boolean;
  /** Press to run, press again to walk (instead of holding). */
  toggleRun: boolean;
  /** The player's crosshair ('game': as the game sets it) and its colour (null: the game's). */
  crosshair: 'game' | CrosshairStyle;
  crosshairColor: string | null;
  /** ARSENAL: while the weapon wheel is open the game goes on (default), slows down or stops (playing alone only). */
  wheelTime: WheelTime;
}

/** ARSENAL: what the game does while the weapon wheel is open. */
export type WheelTime = 'normal' | 'slow' | 'pause';
export const WHEEL_TIMES: readonly { id: WheelTime; name: string }[] = [
  { id: 'normal', name: 'Keep playing' },
  { id: 'slow', name: 'Slow motion' },
  { id: 'pause', name: 'Pause' },
];

/** The player's audio quality choice: the game's, or their own (a slower computer: 'low'). */
export type AudioQualityPref = 'auto' | 'low' | 'medium' | 'high';
export const AUDIO_QUALITY_PREFS: readonly AudioQualityPref[] = ['auto', 'low', 'medium', 'high'];

const LS = {
  preset: 'sfm.play.preset',
  touch: 'sfm.play.touch',
  scheme: 'sfm.play.controls',
  music: 'sfm.play.music',
  volumes: 'sfm.play.volumes',
  narration: 'sfm.play.narration',
  layout: 'sfm.play.layout',
  bob: 'sfm.play.bob',
  text: 'sfm.play.text',
  keys: 'sfm.play.keys',
  access: 'sfm.play.access',
  audio: 'sfm.play.audio',
};

function get(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function put(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* storage blocked: the choice lasts until the page closes */
  }
}

const clamp01 = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : d);

/**
 * AU (owner, 2026-12-12: "music … needs to automatically be quieter"): the music volume a player starts with, under
 * the sound effects (1). Measured as the game plays them, the music at 1 was louder than most effects (a calm layer
 * about −23 LUFS against −25 for a pistol, −25 for an enemy's shout, −32 for being hurt); at 0.6, with the quieter
 * tunes, it sits about 7 dB lower. A volume the player set is kept as they set it.
 */
export const DEFAULT_MUSIC_VOLUME = 0.6;
/** The sound effects' starting volume. */
export const DEFAULT_SFX_VOLUME = 1;

function read(): PlayerPrefs {
  const p = get(LS.preset);
  const t = get(LS.touch);
  let vol: Record<string, unknown> = {};
  try {
    vol = JSON.parse(get(LS.volumes) ?? '{}') ?? {};
  } catch {
    vol = {};
  }
  let layout: TouchLayout | null = null;
  try {
    const raw = get(LS.layout);
    layout = raw ? normalizeTouchLayout(JSON.parse(raw)) : null;
  } catch {
    layout = null;
  }
  let text: Record<string, unknown> = {};
  try {
    text = JSON.parse(get(LS.text) ?? '{}') ?? {};
  } catch {
    text = {};
  }
  let keys: Partial<KeyBindings> | null = null;
  try {
    const raw = JSON.parse(get(LS.keys) ?? 'null');
    if (raw && typeof raw === 'object') {
      keys = {};
      for (const a of GAME_ACTIONS) {
        const v = (raw as Record<string, unknown>)[a.id];
        if (Array.isArray(v)) keys[a.id] = v.filter((c): c is string => typeof c === 'string' && !reservedKey(c)).slice(0, 3);
      }
    }
  } catch {
    keys = null;
  }
  let acc: Record<string, unknown> = {};
  try {
    acc = JSON.parse(get(LS.access) ?? '{}') ?? {};
  } catch {
    acc = {};
  }
  let aud: Record<string, unknown> = {};
  try {
    aud = JSON.parse(get(LS.audio) ?? '{}') ?? {};
  } catch {
    aud = {};
  }
  const pct = (v: unknown, lo: number, hi: number, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v))) : d);
  return {
    keys,
    mouse: pct(acc.mouse, 10, 400, 100),
    invertY: acc.invertY === true,
    turnSpeed: pct(acc.turnSpeed, 25, 300, 100),
    brightness: pct(acc.brightness, 50, 200, 100),
    hudSize: HUD_SIZES.some((h) => h.id === acc.hudSize) ? (acc.hudSize as HudSize) : 'normal',
    hudColors: HUD_COLORS.some((h) => h.id === acc.hudColors) ? (acc.hudColors as HudColors) : 'normal',
    contrast: acc.contrast === true,
    calm: acc.calm === true,
    noGore: acc.noGore === true,
    paintball: acc.paintball === true,
    toggleAim: acc.toggleAim === true,
    toggleRun: acc.toggleRun === true,
    crosshair: acc.crosshair === 'game' || CROSSHAIRS.some((c) => c.id === acc.crosshair) ? (acc.crosshair as PlayerPrefs['crosshair']) : 'game',
    crosshairColor: typeof acc.crosshairColor === 'string' && /^#[0-9a-f]{6}$/i.test(acc.crosshairColor) ? acc.crosshairColor : null,
    wheelTime: WHEEL_TIMES.some((w) => w.id === acc.wheelTime) ? (acc.wheelTime as WheelTime) : 'normal',
    preset: p === 'dos' || p === 'enhanced' || p === 'hires' ? p : 'enhanced',
    scheme: get(LS.scheme) === 'alternative' ? 'alternative' : 'standard',
    music: get(LS.music) !== 'off',
    touch: t === 'on' ? true : t === 'off' ? false : null,
    volMusic: clamp01(vol.music, DEFAULT_MUSIC_VOLUME),
    volSfx: clamp01(vol.sfx, DEFAULT_SFX_VOLUME),
    volVoice: clamp01(vol.voice, 1),
    volMaster: clamp01(vol.master, 1),
    volAmbience: clamp01(vol.ambience, 1),
    audioReverb: pct(aud.reverb, 0, 150, 100),
    audio3d: aud.spatial !== false,
    audioQuality: AUDIO_QUALITY_PREFS.includes(aud.quality as AudioQualityPref) ? (aud.quality as AudioQualityPref) : 'auto',
    narration: get(LS.narration) !== 'off',
    layout,
    bob: get(LS.bob) !== 'off',
    subtitles: text.subtitles !== false,
    textSize: text.size === 'small' || text.size === 'large' ? text.size : 'medium',
    textSpeed: text.speed === 'slow' || text.speed === 'fast' || text.speed === 'instant' ? text.speed : 'normal',
  };
}

/** The options kept together in one stored entry. */
const ACCESS_KEYS = [
  'mouse',
  'invertY',
  'turnSpeed',
  'brightness',
  'hudSize',
  'hudColors',
  'contrast',
  'calm',
  'noGore',
  'paintball',
  'toggleAim',
  'toggleRun',
  'crosshair',
  'crosshairColor',
  'wheelTime',
] as const satisfies readonly (keyof PlayerPrefs)[];

let current = read();
const listeners = new Set<() => void>();

export function prefs(): PlayerPrefs {
  return current;
}

/** How loud spoken lines and narration play: the voice volume under the master volume. */
export const voiceVolume = (p: Pick<PlayerPrefs, 'volVoice' | 'volMaster'>): number => p.volVoice * p.volMaster;

/** The player's environmental audio choices, as the game takes them. */
export const audioPrefsOf = (p: Pick<PlayerPrefs, 'audioReverb' | 'audio3d' | 'audioQuality' | 'volAmbience'>) => ({
  reverb: p.audioReverb / 100,
  spatial: p.audio3d,
  quality: p.audioQuality,
  ambience: p.volAmbience,
});

export function setPrefs(patch: Partial<PlayerPrefs>): void {
  current = { ...current, ...patch };
  if ('preset' in patch) put(LS.preset, current.preset);
  if ('scheme' in patch) put(LS.scheme, current.scheme);
  if ('music' in patch) put(LS.music, current.music ? 'on' : 'off');
  if ('touch' in patch) put(LS.touch, current.touch === null ? null : current.touch ? 'on' : 'off');
  if ('volMusic' in patch || 'volSfx' in patch || 'volVoice' in patch || 'volMaster' in patch || 'volAmbience' in patch)
    put(
      LS.volumes,
      JSON.stringify({ music: current.volMusic, sfx: current.volSfx, voice: current.volVoice, master: current.volMaster, ambience: current.volAmbience }),
    );
  if ('audioReverb' in patch || 'audio3d' in patch || 'audioQuality' in patch)
    put(LS.audio, JSON.stringify({ reverb: current.audioReverb, spatial: current.audio3d, quality: current.audioQuality }));
  if ('narration' in patch) put(LS.narration, current.narration ? 'on' : 'off');
  if ('layout' in patch) put(LS.layout, current.layout ? JSON.stringify(current.layout) : null);
  if ('bob' in patch) put(LS.bob, current.bob ? 'on' : 'off');
  if ('subtitles' in patch || 'textSize' in patch || 'textSpeed' in patch)
    put(LS.text, JSON.stringify({ subtitles: current.subtitles, size: current.textSize, speed: current.textSpeed }));
  if ('keys' in patch) put(LS.keys, current.keys ? JSON.stringify(current.keys) : null);
  if (ACCESS_KEYS.some((k) => k in patch)) put(LS.access, JSON.stringify(Object.fromEntries(ACCESS_KEYS.map((k) => [k, current[k]]))));
  for (const l of listeners) l();
}

export function usePrefs(): PlayerPrefs {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );
}

/**
 * Is this a phone, a tablet or another touch device? Any of: a coarse pointer, the browser saying it is mobile, a phone or
 * tablet user agent, an iPad asking for the desktop site (it says Macintosh but has touch points), or touch points with no
 * fine pointer. A desktop with a mouse and a touch screen is not one (its controls show when the screen is touched).
 */
export function touchDevice(): boolean {
  if (coarsePointer()) return true;
  if (typeof navigator === 'undefined') return false;
  const n = navigator as Navigator & { userAgentData?: { mobile?: boolean } };
  if (n.userAgentData?.mobile) return true;
  const ua = n.userAgent ?? '';
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(ua)) return true;
  const points = n.maxTouchPoints ?? 0;
  if (/Macintosh/i.test(ua) && points > 1) return true;
  return points > 0 && typeof matchMedia !== 'undefined' && !matchMedia('(any-pointer: fine)').matches;
}

/** Is this a touch screen (no mouse)? */
export function coarsePointer(): boolean {
  return typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
}
