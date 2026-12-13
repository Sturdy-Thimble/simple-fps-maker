/**
 * ARSENAL (owner 2026-12-12: "make sure the hands look right"): a weapon picture held in one hand, for dual-wielding.
 *
 * The game's weapon pictures (built-in and weapon library) are drawn held the usual way: a long gun with both hands, the
 * trigger hand at the grip and the support hand on the pump or the foregrip. Held one in each hand, the support hand
 * must go, or four hands show. The pictures carry their hands as coded pixels (src/project/hands.ts: alpha 250…254), so
 * the support hand can be found: the hand shapes are joined up into pieces; the pieces reaching the bottom of the picture
 * are arms, the right-most is the trigger hand's (the guns point up and left, to the crosshair), and any other arm is the
 * support hand's; a loose piece (fingertips over the gun) belongs to the arm nearest it. The support hand's pixels are
 * taken out: where the weapon itself was behind them (weapon on both sides, close by) it is filled in from the weapon's
 * own pixels beside it, elsewhere it becomes see-through. A picture whose hands are one shape (a pistol in a two-handed
 * grip) or that has one arm stays as it is.
 */
import { WEAPON_FRAMES } from '../assets/builtin';
import { isLeftOut } from '../assets/leftOut';
import { handColors, paintHands, type HandSettings } from '../project/hands';
import { loadImage, type GameImage } from './textures';

const isHand = (a: number): boolean => a >= 250 && a <= 254;
/** Pieces smaller than this are specks (left as they are). */
const SPECK = 24;
/** How far (px) a filled pixel looks for the weapon on both of its sides. */
const REACH = 26;

/** The id of a picture's one-handed copy. */
export const oneHandId = (id: string): string => `${id}#1h`;

/**
 * Take the support hand out of a weapon picture's pixels (RGBA, coded hands not yet coloured), in place. Returns the
 * number of pixels taken out (0: nothing to do).
 */
export function oneHanded(data: Uint8ClampedArray, w: number, h: number): number {
  const label = new Int32Array(w * h).fill(-1);
  const pieces: { px: number[]; sx: number; bottom: boolean; x0: number; x1: number; y0: number; y1: number }[] = [];
  const stack: number[] = [];
  for (let start = 0; start < w * h; start++) {
    if (label[start] >= 0 || !isHand(data[start * 4 + 3])) continue;
    const id = pieces.length;
    const p = { px: [] as number[], sx: 0, bottom: false, x0: w, x1: 0, y0: h, y1: 0 };
    label[start] = id;
    stack.push(start);
    while (stack.length) {
      const i = stack.pop()!;
      const x = i % w;
      const y = (i - x) / w;
      p.px.push(i);
      p.sx += x;
      if (y >= h - 2) p.bottom = true;
      if (x < p.x0) p.x0 = x;
      if (x > p.x1) p.x1 = x;
      if (y < p.y0) p.y0 = y;
      if (y > p.y1) p.y1 = y;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if ((dx || dy) && nx >= 0 && ny >= 0 && nx < w && ny < h) {
            const j = ny * w + nx;
            if (label[j] < 0 && isHand(data[j * 4 + 3])) {
              label[j] = id;
              stack.push(j);
            }
          }
        }
    }
    pieces.push(p);
  }
  const arms = pieces.filter((p) => p.bottom && p.px.length >= SPECK);
  if (arms.length < 2) return 0;
  const cx = (p: (typeof pieces)[number]) => p.sx / p.px.length;
  const trigger = arms.reduce((a, b) => (cx(b) > cx(a) ? b : a));
  const drop = new Set(arms.filter((a) => a !== trigger));
  // Loose pieces go with the arm nearest them (by their boxes).
  const gap = (a: (typeof pieces)[number], b: (typeof pieces)[number]) =>
    Math.hypot(Math.max(0, a.x0 - b.x1, b.x0 - a.x1), Math.max(0, a.y0 - b.y1, b.y0 - a.y1));
  for (const p of pieces) {
    if (p.bottom || p.px.length < SPECK) continue;
    const near = arms.reduce((a, b) => (gap(p, b) < gap(p, a) ? b : a));
    if (drop.has(near)) drop.add(p);
  }
  const gone = new Uint8Array(w * h);
  let n = 0;
  for (const p of drop)
    for (const i of p.px) {
      gone[i] = 1;
      n++;
    }
  // The weapon behind them: filled from the nearest weapon pixels on both sides (left and right, else above and below).
  const weapon = (i: number) => !gone[i] && data[i * 4 + 3] > 0 && !isHand(data[i * 4 + 3]);
  const out = new Uint8ClampedArray(data);
  const look = (i: number, step: number, limit: number): number => {
    for (let k = 1, j = i + step; k <= REACH && limit-- > 0; k++, j += step) if (weapon(j)) return j;
    return -1;
  };
  for (let i = 0; i < w * h; i++) {
    if (!gone[i]) continue;
    const x = i % w;
    const y = (i - x) / w;
    let a = look(i, -1, x);
    let b = look(i, 1, w - 1 - x);
    if (a < 0 || b < 0) {
      a = look(i, -w, y);
      b = look(i, w, h - 1 - y);
    }
    if (a >= 0 && b >= 0) {
      const da = Math.abs(i - a) % w || Math.abs(i - a) / w;
      const db = Math.abs(b - i) % w || Math.abs(b - i) / w;
      const t = da / Math.max(1e-6, da + db);
      for (let c = 0; c < 3; c++) out[i * 4 + c] = Math.round(data[a * 4 + c] * (1 - t) + data[b * 4 + c] * t);
      out[i * 4 + 3] = 255;
    } else out[i * 4 + 3] = 0;
  }
  data.set(out);
  return n;
}

/**
 * The one-handed copies of a weapon's pictures (`${weapon}/${frame}#1h`), with the player's hand colours. Only the
 * pictures that change (a picture with one arm, or one hand shape, needs no copy: the game draws the original).
 */
export async function loadOneHandedImages(weapon: string, hands: HandSettings): Promise<GameImage[]> {
  if (typeof document === 'undefined') return [];
  const frames = WEAPON_FRAMES[weapon];
  if (!frames) return [];
  const colors = handColors(hands);
  const jobs = Object.entries(frames)
    .filter(([, f]) => !isLeftOut(f.url))
    .map(async ([frame, f]): Promise<GameImage | null> => {
      const img = await loadImage(f.url);
      if (!img) return null;
      const c = document.createElement('canvas');
      c.width = img.naturalWidth || img.width;
      c.height = img.naturalHeight || img.height;
      const g = c.getContext('2d', { willReadFrequently: true });
      if (!g || !c.width || !c.height) return null;
      g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, c.width, c.height);
      if (!oneHanded(d.data, c.width, c.height)) return null;
      paintHands(d.data, colors);
      g.putImageData(d, 0, 0);
      return { id: oneHandId(`${weapon}/${frame}`), source: c };
    });
  return (await Promise.all(jobs)).filter((x): x is GameImage => x !== null);
}
