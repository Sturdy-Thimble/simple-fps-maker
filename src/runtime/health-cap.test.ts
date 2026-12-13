// SV (owner, 2026-12-12): "player health never exceeds exactly 133": packs and healing items fill up to 133, power-ups
// stop at it, difficulty start health cannot pass it, saves and carried health load at it, multiplayer fighters too.
import { describe, expect, it } from 'vitest';
import { createLevel, defaultSettings } from '../project/defaults';
import { HEALTH_CAP, capHealth } from '../project/health';
import { setMapPlayerStart } from '../project/maps';
import { createRoom, placeThing } from '../project/ops';
import { headlessGame } from '../project/playable/headless';
import { DEFAULT_POWERS, POWERS } from '../project/powers';
import { LIMITS, normalizeRules } from '../project/rules';
import { emptyStory } from '../project/story';
import type { Floor, GameSettings, Level, ThingType } from '../project/types';
import { DEFAULT_MULTIPLAYER } from '../project/multiplayer';
import type { Game, PlayerCarry } from './game';
import type { MatchSetup, RosterEntry } from './match';

const LOOK = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' };

/** A hall with one item at (10, 5) and the exit at the far end; the start at (3, 5). */
function hall(item: Exclude<ThingType, 'player_start'> | null): Level {
  const base = createLevel('health-cap', 30, 12);
  let f: Floor = createRoom({ ...base.floors[0], things: [] }, { x: 0, y: 0, w: 28, h: 12 }, LOOK);
  f = placeThing(f, 'exit', { x: 25, y: 5 }, 0, 'exit');
  if (item) f = placeThing(f, item, { x: 10, y: 5 }, 0, 'item');
  return setMapPlayerStart({ ...base, floors: [f] }, f.id, { x: 3, y: 5 }, 0);
}

function game(level: Level, edit: (s: GameSettings) => void = () => {}, carry: PlayerCarry | null = null): Game {
  const s: GameSettings = { ...defaultSettings('', 'x') };
  s.difficulty = { ...s.difficulty, default: 'medium' };
  edit(s);
  const g = headlessGame(level, { settings: s, story: emptyStory(), ...(carry ? { carry } : {}) });
  g.simulate({}, 0.2);
  return g;
}
function take(g: Game): boolean {
  g.teleport(10.5, 5.5, 0);
  g.simulate({}, 0.3);
  return !!g.state().pickups.find((p) => p.type !== 'exit' && Math.floor(p.x) === 10 && Math.floor(p.y) === 5)?.taken;
}

describe('the health cap: one shared number', () => {
  it('is 133, and every creator setting that sets health stops there', () => {
    expect(HEALTH_CAP).toBe(133);
    expect(capHealth(200)).toBe(133);
    expect(capHealth(57)).toBe(57);
    expect(LIMITS.startHealth[1]).toBe(HEALTH_CAP);
    for (const id of ['mega', 'health_bonus', 'berserk'] as const) {
      const max = POWERS.find((p) => p.id === id)!.fields.find((f) => f.key === 'max')!;
      expect(max.max, id).toBe(HEALTH_CAP);
      expect(DEFAULT_POWERS[id].max, id).toBeLessThanOrEqual(HEALTH_CAP);
    }
    expect(DEFAULT_POWERS.mega.max).toBe(HEALTH_CAP);
    expect(DEFAULT_POWERS.health_bonus.max).toBe(HEALTH_CAP);
    // Armor is not changed.
    expect(POWERS.find((p) => p.id === 'armor_bonus')!.fields.find((f) => f.key === 'max')!.max).toBe(200);
    expect(DEFAULT_POWERS.armor_bonus.max).toBe(200);
  });

  it('an older project with 200 loads as 133 (power-ups and every difficulty start health); the default start stays 100', () => {
    const r = normalizeRules({
      powerups: { mega: { amount: 200, max: 200 }, health_bonus: { amount: 2, max: 200 }, berserk: { seconds: 30, amount: 4, max: 200 } },
      difficulty: { default: 'medium', levels: { easy: { startHealth: 200 }, hard: { startHealth: 150 }, insane: { startHealth: 50 } } },
    });
    expect(r.powerups.mega.max).toBe(133);
    expect(r.powerups.mega.amount).toBe(133);
    expect(r.powerups.health_bonus.max).toBe(133);
    expect(r.powerups.berserk.max).toBe(133);
    expect(r.difficulty.levels.easy.startHealth).toBe(133);
    expect(r.difficulty.levels.hard.startHealth).toBe(133);
    expect(r.difficulty.levels.insane.startHealth).toBe(50);
    expect(r.difficulty.levels.medium.startHealth).toBe(100);
    expect(normalizeRules({}).difficulty.levels.medium.startHealth).toBe(100);
  });
});

describe('the health cap in the game', () => {
  it('starts at the difficulty start health (100), and a start above the cap set without the loader still starts at 133', () => {
    expect(game(hall(null)).state().health).toBe(100);
    const g = game(hall(null), (s) => {
      s.difficulty = { ...s.difficulty, levels: { ...s.difficulty.levels, medium: { ...s.difficulty.levels.medium, startHealth: 200 } } };
    });
    expect(g.state().health).toBe(133);
  });

  it('health packs, medkits and vials fill up to 133, never past it; at 133 they are left for later', () => {
    for (const t of ['pickup_health', 'pickup_medkit', 'pickup_vial'] as const) {
      const g = game(hall(t));
      g.setCondition(131);
      expect(take(g), t).toBe(true);
      expect(g.state().health, t).toBe(133);
      const full = game(hall(t));
      full.setCondition(133);
      expect(take(full), `${t} at 133`).toBe(false);
      expect(full.state().health).toBe(133);
      // Above 100 (the old full health) a pack is still taken: 133 is the new maximum.
      const mid = game(hall(t));
      mid.setCondition(100);
      expect(take(mid), `${t} at 100`).toBe(true);
      expect(mid.state().health).toBeGreaterThan(100);
      expect(mid.state().health).toBeLessThanOrEqual(133);
    }
  });

  it('Mega health and the Health bonus stop at 133, even with an "Up to" of 200 that never went through the loader', () => {
    const mega = game(hall('power_mega'));
    expect(take(mega)).toBe(true);
    expect(mega.state().health).toBe(133);
    const old = game(hall('power_mega'), (s) => {
      s.powerups = { ...s.powerups, mega: { seconds: 0, amount: 200, max: 200 } };
    });
    old.setCondition(50);
    expect(take(old)).toBe(true);
    expect(old.state().health).toBe(133);
    const full = game(hall('power_mega'), (s) => {
      s.powerups = { ...s.powerups, mega: { seconds: 0, amount: 200, max: 200 } };
    });
    full.setCondition(133);
    expect(take(full), 'mega at 133 is left').toBe(false);
    const bonus = game(hall('power_health_bonus'), (s) => {
      s.powerups = { ...s.powerups, health_bonus: { seconds: 0, amount: 50, max: 200 } };
    });
    bonus.setCondition(120);
    take(bonus);
    expect(bonus.state().health).toBe(133);
  });

  it('Berserk heals to its "Heals to", at most 133', () => {
    const g = game(hall('power_berserk'), (s) => {
      s.powerups = { ...s.powerups, berserk: { ...s.powerups.berserk, max: 200 } };
    });
    g.setCondition(40);
    expect(take(g)).toBe(true);
    expect(g.state().health).toBe(133);
  });

  it('nothing sets more: setCondition, the health field itself, health carried from the last map', () => {
    const g = game(hall(null));
    g.setCondition(500);
    expect(g.state().health).toBe(133);
    g.health = 999;
    expect(g.health).toBe(133);
    g.health = 60;
    expect(g.health).toBe(60);
    const carried = game(hall(null), () => {}, {
      health: 200,
      armor: 50,
      owned: ['knife', 'pistol'],
      mags: { pistol: 12 } as PlayerCarry['mags'],
      reserve: { bullets: 50, shells: 0, rockets: 0 } as PlayerCarry['reserve'],
      weapon: 'pistol',
    });
    expect(carried.state().health).toBe(133);
    expect(carried.state().armor).toBe(50);
  });

  it('a bot in co-op: Mega health with an "Up to" of 200 takes it to 133 at most; a Horde-style refill is 133 too', () => {
    const roster: RosterEntry[] = [
      { slot: 0, name: 'Me', color: 0, team: -1, bot: false },
      { slot: 1, name: 'Bot', color: 1, team: -1, bot: true },
    ];
    const m: MatchSetup = {
      mode: 'coop',
      role: 'host',
      online: false,
      localSlot: 0,
      roster,
      settings: { ...structuredClone(DEFAULT_MULTIPLAYER), enabled: true },
    };
    const s: GameSettings = { ...defaultSettings('', 'x') };
    s.powerups = { ...s.powerups, mega: { seconds: 0, amount: 200, max: 200 } };
    const g = headlessGame(hall('power_mega'), { match: m, settings: s, story: emptyStory() });
    g.simulate({}, 0.2);
    const bot = g.fighters.find((f) => f.kind === 'bot')!;
    expect(bot).toBeTruthy();
    bot.health = 50;
    bot.p.x = 10.5;
    bot.p.y = 5.5;
    g.simulate({}, 0.05);
    expect(g.state().pickups.find((p) => Math.floor(p.x) === 10)?.taken).toBe(true);
    expect(bot.health).toBe(133);
    // The player's own health in co-op is held the same way.
    g.setCondition(300);
    expect(g.state().health).toBe(133);
  });

  it('a quick save holding more than 133 (an older save) loads at 133', () => {
    const g = game(hall(null));
    g.setCondition(90);
    const save = g.snapshot()!;
    g.setCondition(20);
    expect(g.restore({ ...save, health: 200 })).toBe(true);
    expect(g.state().health).toBe(133);
  });
});
