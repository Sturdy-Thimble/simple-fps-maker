/**
 * ARENA: horde supplies gathered at the arena's supply points. The map's health and ammunition (as many as the
 * difficulty gives: nothing is added or taken away) are moved from all over the floor to a few stockpiles spread round
 * the arena (3 to 5 by size), each with a mix of both, on walkable level ground round its point. Weapons, armour, the
 * power-up and the last-stand cache stay where they were put.
 */
import type { Floor, Thing } from '../../types';
import type { P } from './board';

const GATHERED = /^(pickup_health|pickup_medkit|ammo_)/;

/** Move the floor's health and ammunition to the supply points (a floor without points is returned as it was). */
export function gatherSupplies(f: Floor, points: P[]): Floor {
  if (!points.length) return f;
  const W = f.width;
  const H = f.height;
  const taken = new Uint8Array(W * H);
  const items: Thing[] = [];
  for (const t of f.things) {
    if (GATHERED.test(t.type) && !t.id.startsWith('thg_fallback')) items.push(t);
    // (Where a supply lies now is not free either: one that finds no room stays there.)
    taken[Math.floor(t.y) * W + Math.floor(t.x)] = 1;
  }
  if (!items.length) return f;
  // Each point's free cells, nearest first: walking from it (steps of up to 2), on its level, within 5 cells.
  const spots = points.map((p) => {
    const s = p.y * W + p.x;
    const level = f.cells[s]?.floorHeight ?? 0;
    const out: number[] = [];
    const seen = new Uint8Array(W * H);
    const q = [s];
    seen[s] = 1;
    for (let h = 0; h < q.length; h++) {
      const c = q[h];
      const x = c % W;
      const y = (c - x) / W;
      const cell = f.cells[c];
      if (!taken[c] && cell.stairs == null && !cell.door && cell.floorHeight === level) out.push(c);
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const X = x + dx;
        const Y = y + dy;
        if (X < 0 || Y < 0 || X >= W || Y >= H || Math.hypot(X - p.x, Y - p.y) > 5) continue;
        const j = Y * W + X;
        const n = f.cells[j];
        if (seen[j] || n.kind !== 'floor' || Math.abs(n.floorHeight - cell.floorHeight) > 2) continue;
        seen[j] = 1;
        q.push(j);
      }
    }
    return out;
  });
  // A mix at every point: the items in type order, dealt round the points in turn.
  // SUP (owner, 2026-12-14: no excessively clustered pickups): a stockpile, not a heap: each item first on a free cell
  // with no other gathered item beside it (a step apart), at its point or the next; only a point with no such cell left
  // packs them side by side, as before.
  const order = [...items].sort((a, b) => a.type.localeCompare(b.type) || a.id.localeCompare(b.id));
  const moved = new Map<string, { x: number; y: number }>();
  const gathered = new Uint8Array(W * H);
  const apart = (c: number) => {
    const x = c % W;
    const y = (c - x) / W;
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const X = x + dx;
        const Y = y + dy;
        if (X >= 0 && Y >= 0 && X < W && Y < H && gathered[Y * W + X]) return false;
      }
    return true;
  };
  const deal = (list: Thing[]) => {
    const free = taken.slice();
    gathered.fill(0);
    moved.clear();
    let packed = 0;
    list.forEach((t, k) => {
      for (const spaced of [true, false])
        for (let tries = 0; tries < points.length; tries++) {
          const j = (k + tries) % points.length;
          const c = spots[j].find((x) => !free[x] && (!spaced || apart(x)));
          if (c === undefined) continue;
          free[c] = 1;
          gathered[c] = 1;
          if (!spaced) packed++;
          moved.set(t.id, { x: (c % W) + 0.5, y: Math.floor(c / W) + 0.5 });
          return;
        }
    });
    return packed;
  };
  const packed = deal(order);
  // (Too many to lie a step apart: pairs of health packs become medkits, the same health, as fitBudget does; dealt again.)
  const packs = order.filter((t) => t.type === 'pickup_health');
  const pairs = Math.min(packed, Math.floor(packs.length / 2));
  if (!pairs) return { ...f, things: f.things.map((t) => (moved.has(t.id) ? { ...t, ...moved.get(t.id)! } : t)) };
  const merged = new Set(packs.slice(0, pairs).map((t) => t.id));
  const gone = new Set(packs.slice(pairs, 2 * pairs).map((t) => t.id));
  const kept = f.things.filter((t) => !gone.has(t.id)).map((t) => (merged.has(t.id) ? { ...t, type: 'pickup_medkit' as const } : t));
  deal([...kept.filter((t) => order.some((x) => x.id === t.id))].sort((a, b) => a.type.localeCompare(b.type) || a.id.localeCompare(b.id)));
  return { ...f, things: kept.map((t) => (moved.has(t.id) ? { ...t, ...moved.get(t.id)! } : t)) };
}
