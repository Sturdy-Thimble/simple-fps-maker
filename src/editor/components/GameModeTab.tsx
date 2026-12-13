/**
 * GM (owner, 2026-12-12): Game settings → Game mode, the one place for the game's rules: content (gore, paintball),
 * combat (reloading, Quick Melee, recoil, aiming), the starting loadout, difficulty and help, and enemies. Every
 * control here changes the same setting the other tabs show (Difficulty, Weapons, Aiming, Power-ups): there is no
 * second copy, so a change here is seen there and the other way round. A preset only sets real rules (gameMode.ts).
 */
import { DIFFICULTIES, LIMITS, WEAPON_IDS, ALL_WEAPON_IDS, handWeapon, isMelee, startWeapons } from '../../project/rules';
import { doorsStayOpenOn } from '../../project/gameMode';
import {
  FALLBACK_MELEE,
  GAME_MODE_PRESETS,
  LOADOUTS,
  goreOn,
  loadoutOf,
  meleeFor,
  paintballOn,
  presetOf,
  quickMeleeOn,
  reloadingOn,
  resolveLoadout,
  savingOf,
  SAVING_RULES,
  withLoadout,
  withSaving,
  withPreset,
  withRule,
  type GameModePreset,
  type SwitchRule,
} from '../../project/gameMode';
import type { AimMode } from '../../project/aiming';
import { weaponThing } from '../../project/things';
import type { DifficultyRules, GameSettings, WeaponId } from '../../project/types';
import { store } from '../store';
import { Segmented, Toggle } from './controls';
import { NumBox } from './GameSettingsDialog';
import { ProjectRespawnChoice } from './CheckpointPanel';

type OtherTab = 'difficulty' | 'weapons' | 'aiming' | 'powerups';

const AIM_MODES: { value: AimMode; label: string }[] = [
  { value: 'off', label: 'Hip-fire only' },
  { value: 'hold', label: 'Hold to aim' },
  { value: 'toggle', label: 'Press to aim' },
];

/** The enemy numbers shown here, for the difficulty the game starts on (each difficulty's own: the Difficulty tab). */
const ENEMY_ROWS: { key: keyof DifficultyRules; label: string; hint: string }[] = [
  { key: 'enemyAggression', label: 'Aggression', hint: 'How quickly enemies react and how often they attack.' },
  { key: 'enemySight', label: 'Sight', hint: 'How far enemies can see the player.' },
  { key: 'enemySpeed', label: 'Speed', hint: 'How fast enemies move.' },
  { key: 'enemyDamage', label: 'Damage', hint: 'How hard enemies hit.' },
];

/** Close-up weapons to choose Quick Melee's from: those it starts with, the game's own, then the weapon library's. */
function meleeChoices(settings: GameSettings): { name: string; ids: WeaponId[] }[] {
  const start = startWeapons(settings).filter((w) => isMelee(w));
  const own = WEAPON_IDS.filter((w) => isMelee(w) && !start.includes(w));
  const lib = ALL_WEAPON_IDS.filter((w) => !WEAPON_IDS.includes(w) && isMelee(w) && !start.includes(w));
  return [
    { name: 'Close-up weapons it starts with', ids: start },
    { name: "The game's own", ids: own },
    { name: 'Weapon library', ids: lib },
  ].filter((g) => g.ids.length);
}

export function GameModeTab({ settings, onTab }: { settings: GameSettings; onTab: (tab: OtherTab) => void }) {
  const update = (label: string, fn: (s: GameSettings) => GameSettings) => store.updateGameSettings(label, fn);
  const rule = (r: SwitchRule, on: boolean, label: string) => update(label, (s) => withRule(s, r, on));
  const preset = presetOf(settings);
  const loadout = loadoutOf(settings);
  const start = startWeapons(settings);
  const inHand = handWeapon(start.length ? start : ['knife'], settings.player.startWeapon);
  const quick = quickMeleeOn(settings);
  // What Quick Melee swings at the start of a map with the game's own start weapons (the runtime's choice, gameMode.ts).
  const swings = meleeFor([...start, ...(settings.player.meleeWeapon ? [settings.player.meleeWeapon] : [])], settings.player.meleeWeapon) ?? FALLBACK_MELEE;
  const startsOn = settings.difficulty.default;
  const lv = settings.difficulty.levels[startsOn];
  const presetNote = GAME_MODE_PRESETS.find((p) => p.id === preset)?.note;

  return (
    <div className="gs-body" data-testid="gs-mode">
      <p className="muted">The rules of your game in one place. Each one is the same setting as on the other tabs: change it here or there, both show it.</p>

      <h3 className="gs-sub">Preset</h3>
      <Segmented<GameModePreset | 'custom'>
        value={preset}
        testId="gm-preset"
        ariaLabel="Game mode preset"
        options={[
          ...GAME_MODE_PRESETS.map((p) => ({ value: p.id as GameModePreset | 'custom', label: p.name, tip: p.note })),
          { value: 'custom', label: 'Custom', tip: 'Your own mix: change any rule below.' },
        ]}
        onChange={(v) => {
          if (v === 'custom') return;
          const p = GAME_MODE_PRESETS.find((x) => x.id === v)!;
          update(`Game mode: ${p.name}`, (s) => withPreset(s, v));
        }}
      />
      <p className="muted" data-testid="gm-preset-note">
        {presetNote ?? 'Custom: your own mix of the rules below. Pick a preset to set them all at once; every rule stays yours to change.'}
      </p>

      <h3 className="gs-sub">Content</h3>
      <div className="gs-toggles">
        <Toggle
          checked={goreOn(settings)}
          label="Blood and gore"
          testId="gm-gore"
          onChange={(on) => rule('gore', on, on ? 'Turn on blood and gore' : 'Turn off blood and gore')}
        />
        <Toggle
          checked={paintballOn(settings)}
          label="Paintball for everyone"
          testId="gm-paintball"
          onChange={(on) => rule('paintball', on, on ? 'Paintball for everyone' : 'Paintball: each player chooses')}
        />
      </div>
      <p className="muted">
        {goreOn(settings)
          ? 'Players can still turn blood off for themselves (Options: Disable Gore).'
          : 'No blood, gore or gibs for anyone: the pause menu shows it locked.'}{' '}
        {paintballOn(settings)
          ? 'Every shot is a blue or green paint ball, with paint splats instead of blood; damage stays the same.'
          : 'Players can still turn on Paintball Mode for themselves.'}
      </p>

      {/* BD (owner, 2026-12-12): "when you open doors they stay open". */}
      <h3 className="gs-sub">Doors</h3>
      <div className="gs-toggles">
        <Toggle
          checked={doorsStayOpenOn(settings)}
          label="Doors stay open"
          testId="gm-doors-stay-open"
          onChange={(on) => rule('doorsStayOpen', on, on ? 'Doors stay open' : 'Doors close by themselves')}
        />
      </div>
      <p className="muted" data-testid="gm-doors-note">
        {doorsStayOpenOn(settings)
          ? 'A door opened by a player or an enemy stays open (a locked door too, once its key opens it). Doors worked by a switch or a button still open and close by it, and your map events still shut the doors they shut.'
          : 'Doors close by themselves a few seconds after they open, as in older games.'}
      </p>

      <h3 className="gs-sub">Combat</h3>
      <div className="gs-toggles">
        <Toggle
          checked={reloadingOn(settings)}
          label="Reloading"
          testId="gm-reloading"
          onChange={(on) => rule('reloading', on, on ? 'Turn on reloading' : 'Classic: no reloading')}
        />
        <Toggle
          checked={quick}
          label="Quick melee"
          testId="gm-quick-melee"
          onChange={(on) => rule('quickMelee', on, on ? 'Turn on quick melee' : 'Turn off quick melee')}
        />
        <Toggle
          checked={settings.viewKick !== false}
          label="Shots kick the view (recoil)"
          testId="gm-view-kick"
          onChange={(on) => rule('viewKick', on, on ? 'Shots kick the view' : 'Shots do not kick the view')}
        />
      </div>
      <p className="muted" data-testid="gm-reloading-note">
        {reloadingOn(settings)
          ? 'Guns have magazines: R reloads, and an empty magazine reloads by itself.'
          : 'Classic: no magazines and no reloading. Guns fire straight from their ammunition until it runs out; the HUD shows one count. Bots play the same way.'}
      </p>
      {quick && (
        <p className="muted">
          The Quick melee key (G, R3 on a controller, the sword button on a phone) swings the close-up weapon once, then the gun is back in hand at once.
        </p>
      )}
      <div className="gs-row">
        <span className="gs-label">Aiming</span>
        <Segmented
          value={settings.aim.mode}
          options={AIM_MODES}
          testId="gm-aim-mode"
          onChange={(v) => update(v === 'off' ? 'Hip-fire only' : 'Turn aiming on', (s) => ({ ...s, aim: { ...s.aim, mode: v } }))}
        />
        {settings.aim.mode !== 'off' && (
          <button className="link-btn" onClick={() => onTab('aiming')}>
            More aiming settings
          </button>
        )}
      </div>

      <h3 className="gs-sub">Starting loadout</h3>
      <label
        className="gs-start-weapon"
        data-tip="A theme's gun or bow in hand and its close-up weapon for Quick Melee, both real weapons with their own looks and sounds."
      >
        <span>Loadout</span>
        <select
          className="select"
          data-testid="gm-loadout"
          value={loadout}
          onChange={(e) => {
            const id = e.target.value;
            const l = LOADOUTS.find((x) => x.id === id);
            update(l ? `Loadout: ${l.name}` : 'Loadout: automatic', (s) => withLoadout(s, id));
          }}
        >
          <option value="auto">Automatic (each map's own start, else the weapons ticked on the Weapons tab)</option>
          {LOADOUTS.map((l) => {
            const r = resolveLoadout(l);
            return (
              <option key={l.id} value={l.id}>
                {l.name}
                {r.ranged !== l.ranged || r.melee !== l.melee ? ` (not in this game: ${weaponThing(r.ranged).name} and ${weaponThing(r.melee).name})` : ''}
              </option>
            );
          })}
          {loadout === 'custom' && <option value="custom">Your own choice</option>}
        </select>
      </label>
      {quick && (
        <label className="gs-start-weapon" data-tip="The close-up weapon Quick Melee swings. It is always carried while Quick melee is on.">
          <span>Quick melee weapon</span>
          <select
            className="select"
            data-testid="gm-melee-weapon"
            value={settings.player.meleeWeapon ?? ''}
            onChange={(e) => {
              const w = e.target.value as WeaponId | '';
              if (!w)
                update('Quick melee weapon: automatic', (s) => {
                  const { meleeWeapon: _was, ...player } = s.player;
                  return { ...s, player };
                });
              else update(`Quick melee with the ${weaponThing(w).name.toLowerCase()}`, (s) => ({ ...s, player: { ...s.player, meleeWeapon: w } }));
            }}
          >
            <option value="">Automatic (the best close-up weapon carried, else the knife)</option>
            {meleeChoices(settings).map((g) => (
              <optgroup key={g.name} label={g.name}>
                {g.ids.map((w) => (
                  <option key={w} value={w}>
                    {weaponThing(w).name}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
      )}
      <p className="muted" data-testid="gm-loadout-summary">
        Starts with: {start.map((w) => weaponThing(w).name).join(', ') || 'the knife (nothing is ticked)'}. In hand: {weaponThing(inHand).name}.
        {quick && <> Quick melee: {weaponThing(swings).name}.</>}{' '}
        <button className="link-btn" onClick={() => onTab('weapons')}>
          Choose the starting weapons
        </button>
      </p>
      <p className="muted">
        A generated map with its own themed start (a sword and a bow on an ancient map) keeps it; the loadout&rsquo;s two weapons come along too.
      </p>

      <h3 className="gs-sub">Difficulty and help</h3>
      <div className="gs-row">
        <span className="gs-label">The game starts on</span>
        <Segmented
          value={startsOn}
          testId="gm-default-difficulty"
          options={DIFFICULTIES.map((d) => ({ value: d, label: settings.difficulty.levels[d].name }))}
          onChange={(d) => update('Change starting difficulty', (s) => ({ ...s, difficulty: { ...s.difficulty, default: d } }))}
        />
      </div>
      <div className="gs-toggles">
        <Toggle
          checked={settings.difficulty.playerChooses}
          label="Players choose the difficulty"
          testId="gm-player-chooses"
          onChange={(on) =>
            update(on ? 'Let players choose difficulty' : 'Fix the difficulty', (s) => ({ ...s, difficulty: { ...s.difficulty, playerChooses: on } }))
          }
        />
        <Toggle
          checked={settings.stuckHelp !== false}
          label="Help when stuck"
          testId="gm-stuck-help"
          onChange={(on) => rule('stuckHelp', on, on ? 'Turn on help when stuck' : 'Turn off help when stuck')}
        />
        <Toggle
          checked={settings.preventResourceSoftlocks === true}
          label="Prevent resource softlocks"
          testId="gm-prevent-softlocks"
          onChange={(on) => rule('preventResourceSoftlocks', on, on ? 'Turn on prevent resource softlocks' : 'Turn off prevent resource softlocks')}
        />
      </div>
      <ProjectRespawnChoice testId="gm-checkpoint-respawn" />
      {/* SV (owner 2026-12-12): how players keep their progress: checkpoints and saves (as always), or only one of them. */}
      <div className="gs-row">
        <span className="gs-label">Saving</span>
        <Segmented
          value={savingOf(settings)}
          testId="gm-saving"
          ariaLabel="Saving"
          options={SAVING_RULES.map((r) => ({ value: r.value, label: r.label, tip: r.note }))}
          onChange={(v) => update(`Saving: ${SAVING_RULES.find((r) => r.value === v)!.label.toLowerCase()}`, (s) => withSaving(s, v))}
        />
      </div>
      <p className="muted" data-testid="gm-saving-note">
        {SAVING_RULES.find((r) => r.value === savingOf(settings))!.note}
      </p>
      <p className="muted">
        <button className="link-btn" onClick={() => onTab('difficulty')}>
          Each difficulty&rsquo;s numbers
        </button>
      </p>

      <h3 className="gs-sub">Enemies on {lv.name}</h3>
      <div className="gs-grid">
        {ENEMY_ROWS.map((r) => (
          <label key={r.key} className="gs-field" data-tip={r.hint}>
            <span>{r.label}</span>
            <NumBox
              value={lv[r.key] as number}
              min={LIMITS.percent[0]}
              max={LIMITS.percent[1]}
              suffix="%"
              testId={`gm-enemy-${r.key}`}
              onChange={(v) =>
                update(`Change enemy ${r.label.toLowerCase()} on ${lv.name}`, (s) => ({
                  ...s,
                  difficulty: {
                    ...s.difficulty,
                    levels: { ...s.difficulty.levels, [startsOn]: { ...s.difficulty.levels[startsOn], [r.key]: v } },
                  },
                }))
              }
            />
          </label>
        ))}
      </div>
      <div className="gs-toggles">
        <Toggle
          checked={settings.hazardEnemies}
          label="Enemies get hurt by floors that hurt"
          testId="gm-hazard-enemies"
          onChange={(v) => update(`Enemies hurt by floors: ${v ? 'on' : 'off'}`, (s) => ({ ...s, hazardEnemies: v }))}
        />
      </div>
    </div>
  );
}
