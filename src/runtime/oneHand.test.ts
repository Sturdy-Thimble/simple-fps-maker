// ARSENAL (owner, 2026-12-12: "make sure the hands look right"): a long gun held in one hand for dual-wielding loses its
// support hand (the arm on the muzzle side), keeps its trigger hand, and the weapon behind the support hand is filled in.
import { describe, expect, it } from 'vitest';
import { oneHanded, oneHandId } from './oneHand';

const W = 40;
const H = 20;
/** A test picture: '.' see-through, 'g' the weapon (grey), 'h' a coded hand pixel (alpha 254). */
function picture(rows: string[]): Uint8ClampedArray {
  const d = new Uint8ClampedArray(W * H * 4);
  rows.forEach((row, y) =>
    [...row].forEach((ch, x) => {
      const i = (y * W + x) * 4;
      if (ch === 'g') d.set([90, 90, 90, 255], i);
      if (ch === 'h') d.set([200, 200, 200, 254], i);
    }),
  );
  return d;
}
const at = (d: Uint8ClampedArray, x: number, y: number) => [...d.slice((y * W + x) * 4, (y * W + x) * 4 + 4)];
const blank = '.'.repeat(W);

describe('a weapon picture held in one hand', () => {
  it('takes out the support arm (left), keeps the trigger hand (right), fills the weapon where the hand covered it', () => {
    const rows = Array.from({ length: H }, () => blank);
    // A gun bar across rows 6..8; the support hand covers columns 8..11 of it; its arm runs down to the bottom.
    for (let y = 6; y <= 8; y++) rows[y] = '....gggg' + 'hhhh' + 'g'.repeat(24) + '....';
    for (let y = 9; y < H; y++) rows[y] = '........' + 'hhhh' + '.'.repeat(16) + 'hhhh' + '....';
    // Loose fingertips over the gun near the support hand.
    rows[5] = '.........hh' + '.'.repeat(29);
    const d = picture(rows);
    const n = oneHanded(d, W, H);
    expect(n).toBeGreaterThan(0);
    // Where the hand covered the gun: the gun again, opaque.
    expect(at(d, 9, 7)).toEqual([90, 90, 90, 255]);
    // The arm below the gun: see-through.
    expect(at(d, 9, 15)[3]).toBe(0);
    // The fingertips: gone.
    expect(at(d, 9, 5)[3]).toBe(0);
    // The trigger hand's arm: still a coded hand pixel (coloured later as every hand is).
    expect(at(d, 29, 15)[3]).toBe(254);
  });

  it('leaves a picture with one arm, or one hand shape (a two-handed pistol grip), as it is', () => {
    const rows = Array.from({ length: H }, () => blank);
    for (let y = 6; y <= 8; y++) rows[y] = '....' + 'g'.repeat(20) + '.'.repeat(16);
    for (let y = 9; y < H; y++) rows[y] = '..........' + 'h'.repeat(12) + '.'.repeat(18);
    const d = picture(rows);
    const before = [...d];
    expect(oneHanded(d, W, H)).toBe(0);
    expect([...d]).toEqual(before);
  });

  it('the copies have their own ids', () => {
    expect(oneHandId('shotgun/idle')).toBe('shotgun/idle#1h');
  });
});
