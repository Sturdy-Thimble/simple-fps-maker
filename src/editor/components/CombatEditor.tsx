/**
 * COMBAT (owner 2026-12-12): a weapon's shots or swing in Game settings → Weapons ("Shots…" for guns, "Swing…" for melee
 * weapons). Guns: pellets, how far they stray, damage falling off with distance and bullets going on through enemies
 * (src/project/weaponMeta.ts; the game: runtime/game.ts resolveShot). Melee weapons: the swing's style, width, most
 * targets, knockback and stagger (game.ts strike and sweep). It shows the weapon as it comes with the creator's
 * changes; a number put back to how the weapon comes is not kept (`onChange` gives undefined for it).
 */
import { RotateCcw } from 'lucide-react';
import type { PackWeapon } from '../../assets/weaponPacks';
import {
  MELEE_LIMITS,
  MELEE_STYLES,
  MELEE_STYLE_IDS,
  PENETRATION_LIMITS,
  SHOT_LIMITS,
  falloffDefault,
  type FalloffMeta,
  type MeleeMeta,
  type MeleeStyle,
  type PenetrationMeta,
} from '../../project/weaponMeta';
import type { WeaponSettings } from '../../project/types';
import type { WeaponDef } from '../../runtime/weapons';
import { Toggle } from './controls';
import { NumBox } from './GameSettingsDialog';

type CombatPatch = Pick<WeaponSettings, 'pellets' | 'spread' | 'falloff' | 'penetration' | 'melee'>;

const NONE: PenetrationMeta = { enemies: 0, keep: 70, walls: 0 };
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const degrees = (rad: number) => Math.round(((rad * 180) / Math.PI) * 100) / 100;

/** The weapon's pellets, spread (degrees), falloff, penetration and swing as it comes (before the creator's changes). */
export function combatAsItComes(def: WeaponDef, pack: PackWeapon | undefined, range: number, pellets: number) {
  return {
    pellets: def.pellets,
    spread: degrees(def.spread),
    falloff: (pack?.falloff ?? falloffDefault(pellets, range)) || null,
    penetration: def.penetration ?? NONE,
    melee: def.melee,
  };
}

export function CombatEditor({
  w,
  ws,
  def,
  pack,
  onChange,
}: {
  w: string;
  ws: WeaponSettings;
  /** The weapon as the game makes it (src/runtime/weapons.ts), before the creator's changes. */
  def: WeaponDef;
  pack?: PackWeapon;
  onChange: (patch: CombatPatch, what: string) => void;
}) {
  if (def.melee) return <SwingEditor w={w} ws={ws} base={def.melee} onChange={onChange} />;
  const pellets = ws.pellets ?? def.pellets;
  const comes = combatAsItComes(def, pack, ws.range, pellets);
  const spread = ws.spread ?? comes.spread;
  const falloff: FalloffMeta | null = ws.falloff !== undefined ? ws.falloff : comes.falloff;
  const pen = ws.penetration ?? comes.penetration;
  // A number put back to how the weapon comes is forgotten.
  const set = <K extends keyof CombatPatch>(k: K, v: CombatPatch[K], what: string) =>
    onChange({ [k]: same(v, comes[k as keyof typeof comes]) ? undefined : v } as CombatPatch, what);
  const changed = ws.pellets !== undefined || ws.spread !== undefined || ws.falloff !== undefined || ws.penetration !== undefined;
  const fo = falloff ?? { start: Math.round(ws.range * 50) / 100, end: ws.range, min: 50 };
  return (
    <div className="gs-combat" data-testid={`gs-combat-${w}-editor`}>
      <div className="gs-archery-grid">
        <label data-tip="Pellets in each shot (a shotgun's spread; 1: one bullet or slug). Each pellet is its own hit.">
          <span>Pellets</span>
          <NumBox
            value={pellets}
            min={SHOT_LIMITS.pellets[0]}
            max={SHOT_LIMITS.pellets[1]}
            testId={`gs-combat-${w}-pellets`}
            onChange={(v) => set('pellets', v, 'pellets')}
          />
        </label>
        <label data-tip="How far each pellet or bullet may stray from where it is aimed (a wide or tight shotgun pattern).">
          <span>Spread</span>
          <NumBox
            value={spread}
            min={SHOT_LIMITS.spread[0]}
            max={SHOT_LIMITS.spread[1]}
            step={0.05}
            suffix="°"
            testId={`gs-combat-${w}-spread`}
            onChange={(v) => set('spread', v, 'spread')}
          />
        </label>
      </div>
      <Toggle
        checked={!!falloff}
        label="Damage falls off with distance"
        testId={`gs-combat-${w}-falloff`}
        onChange={(on) => set('falloff', on ? fo : null, on ? 'falloff on' : 'falloff off')}
      />
      {falloff && (
        <div className="gs-archery-grid">
          <label data-tip="Full damage up to this distance.">
            <span>Full damage to</span>
            <NumBox
              value={falloff.start}
              min={0}
              max={Math.max(0, falloff.end - 0.5)}
              step={0.5}
              suffix="cells"
              testId={`gs-combat-${w}-falloff-start`}
              onChange={(v) => set('falloff', { ...falloff, start: v }, 'falloff')}
            />
          </label>
          <label data-tip="From there it falls to its least at this distance.">
            <span>Least at</span>
            <NumBox
              value={falloff.end}
              min={falloff.start + 0.5}
              max={200}
              step={0.5}
              suffix="cells"
              testId={`gs-combat-${w}-falloff-end`}
              onChange={(v) => set('falloff', { ...falloff, end: v }, 'falloff')}
            />
          </label>
          <label data-tip="The damage left at that distance and beyond, in percent.">
            <span>Least damage</span>
            <NumBox
              value={falloff.min}
              min={0}
              max={100}
              suffix="%"
              testId={`gs-combat-${w}-falloff-min`}
              onChange={(v) => set('falloff', { ...falloff, min: v }, 'falloff')}
            />
          </label>
        </div>
      )}
      <div className="gs-archery-grid">
        <label data-tip="A bullet that hits an enemy goes on into the next ones behind it (0: it stops at the first). Never the same enemy twice; a boss stops it.">
          <span>Goes through</span>
          <NumBox
            value={pen.enemies}
            min={PENETRATION_LIMITS.enemies[0]}
            max={PENETRATION_LIMITS.enemies[1]}
            suffix="enemies"
            testId={`gs-combat-${w}-pierce`}
            onChange={(v) => set('penetration', { ...pen, enemies: v }, 'penetration')}
          />
        </label>
        <label data-tip="Damage it keeps for each enemy after the first, in percent.">
          <span>Keeps</span>
          <NumBox
            value={pen.keep}
            min={PENETRATION_LIMITS.keep[0]}
            max={PENETRATION_LIMITS.keep[1]}
            suffix="%"
            testId={`gs-combat-${w}-keep`}
            onChange={(v) => set('penetration', { ...pen, keep: v }, 'penetration')}
          />
        </label>
        <label data-tip="Cells of wall, floor or ceiling a bullet can go through (0: they stop it, as they stop every shot).">
          <span>Through walls</span>
          <NumBox
            value={pen.walls}
            min={PENETRATION_LIMITS.walls[0]}
            max={PENETRATION_LIMITS.walls[1]}
            step={0.05}
            suffix="cells"
            testId={`gs-combat-${w}-walls`}
            onChange={(v) => set('penetration', { ...pen, walls: v }, 'wall penetration')}
          />
        </label>
      </div>
      <p className="muted" data-testid={`gs-combat-${w}-summary`}>
        {pellets > 1 ? `${pellets} pellets of ${ws.damage} damage, each a hit of its own` : `One bullet of ${ws.damage} damage`}
        {falloff ? `; full damage up to ${falloff.start} cells, ${falloff.min} % at ${falloff.end}` : '; the same damage at any distance'}
        {pen.enemies > 0 ? `; goes through ${pen.enemies} more ${pen.enemies === 1 ? 'enemy' : 'enemies'} (${pen.keep} % each time)` : ''}
        {pen.walls > 0 ? ` and ${pen.walls} cells of wall` : ''}.
      </p>
      {changed && (
        <button
          className="btn btn-small"
          data-testid={`gs-combat-${w}-reset`}
          onClick={() => onChange({ pellets: undefined, spread: undefined, falloff: undefined, penetration: undefined }, 'shots as they come')}
        >
          <RotateCcw size={12} /> As it comes
        </button>
      )}
    </div>
  );
}

function SwingEditor({ w, ws, base, onChange }: { w: string; ws: WeaponSettings; base: MeleeMeta; onChange: (patch: CombatPatch, what: string) => void }) {
  const m = ws.melee ?? base;
  const set = (v: MeleeMeta, what: string) => onChange({ melee: same(v, base) ? undefined : v }, what);
  const num = (key: 'arc' | 'targets' | 'knockback' | 'stagger', label: string, tip: string, step: number, suffix?: string) => (
    <label data-tip={tip}>
      <span>{label}</span>
      <NumBox
        value={m[key]}
        min={MELEE_LIMITS[key][0]}
        max={MELEE_LIMITS[key][1]}
        step={step}
        suffix={suffix}
        testId={`gs-combat-${w}-${key}`}
        onChange={(v) => set({ ...m, [key]: v }, label.toLowerCase())}
      />
    </label>
  );
  return (
    <div className="gs-combat" data-testid={`gs-combat-${w}-editor`}>
      <div className="gs-archery-grid">
        <label data-tip="How it swings: each style comes with its own width, targets, knockback and stagger.">
          <span>Style</span>
          <select
            value={m.style}
            data-testid={`gs-combat-${w}-style`}
            onChange={(e) => {
              const st = e.target.value as MeleeStyle;
              const d = MELEE_STYLES[st];
              set(st === base.style ? base : { style: st, arc: d.arc, targets: d.targets, knockback: d.knockback, stagger: d.stagger }, 'swing style');
            }}
          >
            {MELEE_STYLE_IDS.map((id) => (
              <option key={id} value={id}>
                {MELEE_STYLES[id].name}
              </option>
            ))}
          </select>
        </label>
        {num('arc', 'Width', 'How wide the swing is: what is in reach across it can be hit (0: only what it is aimed at).', 5, '°')}
        {num('targets', 'Most enemies', 'The most enemies one swing hits; each is hit once.', 1)}
        {num('knockback', 'Knockback', 'How far an enemy it hits is pushed back (a boss stands its ground).', 0.05, 'cells')}
        {num('stagger', 'Stagger', 'The chance an enemy it hits flinches.', 1, '%')}
      </div>
      <p className="muted" data-testid={`gs-combat-${w}-summary`}>
        {MELEE_STYLES[m.style].note} Holding fire keeps swinging at its pace; letting go stops after the swing under way.
      </p>
      {ws.melee && (
        <button className="btn btn-small" data-testid={`gs-combat-${w}-reset`} onClick={() => onChange({ melee: undefined }, 'swing as it comes')}>
          <RotateCcw size={12} /> As it comes
        </button>
      )}
    </div>
  );
}
