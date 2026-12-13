/**
 * COMBAT (owner 2026-12-12) in the real window: Game settings → Weapons → "Shots…" and "Swing…" change the game's real
 * numbers (stored only when changed); in Playtest one shotgun blast hurts two enemies side by side, a sniper bullet goes
 * through three enemies in a line (not the fourth), a sword sweeps two enemies at once, and Quick Melee held keeps
 * swinging, then the gun is back; the exported game, opened offline, plays the same.
 */
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { collectErrors } from './helpers';

test.setTimeout(300_000);
const OUT = resolve('.agents/combat');

/** The checks, in whatever game is running (the editor's Playtest or the exported game): what each one did. */
async function fight(page: Page) {
  return page.evaluate(() => {
    const p = window.sfm.play;
    p.holdTime(true);
    const ids = p.state()!.enemies.map((e) => e.id);
    const hp = (id: string) => p.state()!.enemies.find((e) => e.id === id)!.health;
    const hps = (list: string[]) => list.map(hp);
    // Everyone out of the way at the hall's far end, then those a check needs where it needs them.
    const park = () => ids.forEach((id, i) => p.moveEnemy(id, 26.5, 3.5 + i));
    const ready = (weapon: string) => {
      park();
      p.give(weapon as never);
      p.simulate({ weapon: weapon as never }, 0.6);
      p.teleport(4.5, 8.5);
      p.face(0);
    };
    const shot = () => {
      p.simulate({ fire: true }, 1 / 60);
      p.simulate({}, 0.6);
    };
    const lost = (list: string[], before: number[]) => list.map((id, i) => before[i] - hp(id));

    // One shotgun blast, two enemies side by side.
    ready('shotgun');
    p.moveEnemy(ids[0], 8.5, 7.8);
    p.moveEnemy(ids[1], 8.5, 9.2);
    let before = hps(ids.slice(0, 2));
    shot();
    const shotgun = lost(ids.slice(0, 2), before);

    // A sniper bullet through a line of four: the first three are hurt.
    ready('sniper');
    ids.slice(0, 4).forEach((id, i) => p.moveEnemy(id, 7.5 + 2 * i, 8.5));
    before = hps(ids.slice(0, 4));
    shot();
    const sniper = lost(ids.slice(0, 4), before);

    // A sword sweeps two enemies in front at once.
    ready('arming_sword');
    p.moveEnemy(ids[0], 5.6, 7.9);
    p.moveEnemy(ids[1], 5.6, 9.1);
    before = hps(ids.slice(0, 2));
    shot();
    const sword = lost(ids.slice(0, 2), before);

    // Quick Melee held with the pistol in hand: the knife swings again and again, then the pistol is back.
    ready('pistol');
    p.moveEnemy(ids[0], 5.5, 8.5);
    before = hps(ids.slice(0, 1));
    const s0 = p.state()!.shots;
    p.simulate({ melee: true, meleeHeld: true } as never, 1 / 60);
    p.simulate({ meleeHeld: true } as never, 2);
    const swinging = p.state()!.quickMelee.swinging;
    const swings = p.state()!.shots - s0;
    p.simulate({}, 1);
    const quick = { swinging, swings, hurt: lost(ids.slice(0, 1), before)[0], weapon: p.state()!.weapon, after: p.state()!.quickMelee.swinging };
    return { shotgun, sniper, sword, quick };
  });
}

function judge(r: Awaited<ReturnType<typeof fight>>): void {
  expect(r.shotgun[0], 'the shotgun blast hurt the first').toBeGreaterThan(0);
  expect(r.shotgun[1], 'and the second').toBeGreaterThan(0);
  expect(r.sniper.slice(0, 3).every((d) => d > 0)).toBe(true);
  expect(r.sniper[3]).toBe(0);
  // Less each time it goes through.
  expect(r.sniper[1]).toBeLessThan(r.sniper[0]);
  expect(r.sniper[2]).toBeLessThan(r.sniper[1]);
  expect(r.sword.every((d) => d > 0)).toBe(true);
  expect(r.quick.swinging).toBe(true);
  expect(r.quick.swings).toBeGreaterThanOrEqual(3);
  expect(r.quick.hurt).toBeGreaterThan(0);
  expect(r.quick.weapon).toBe('pistol');
  expect(r.quick.after).toBe(false);
}

test('shots and swings: set in Game settings, played in Playtest and in the exported game offline', async ({ page, browser }) => {
  mkdirSync(OUT, { recursive: true });
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(() => {
    localStorage.setItem('sfm.play.touch', 'off');
    localStorage.removeItem('sfm.play.keys');
  });
  await page.evaluate(async () => {
    const s = window.sfm;
    await s.newProject('Combat', 'empty');
    s.createRoom(2, 2, 26, 12, { roomHeight: 16 });
    s.placePlayerStart(4, 8, 0);
    for (const y of [3, 4, 5, 6]) s.placeThing(26, y, 'enemy_zombie', { angle: 180 });
    s.placeThing(26, 12, 'exit');
    // The weapons the checks use lie in a far corner, so the exported game keeps their pictures and sounds.
    for (const [x, w] of [
      [21, 'shotgun'],
      [22, 'sniper'],
      [23, 'arming_sword'],
    ] as const)
      s.placeThing(x, 12, `weapon_${w}`);
    // Tough targets that stay put and do no harm: the numbers are the weapons' alone.
    s.setGameSettings({ enemies: { zombie: { health: 5000, damage: 0, speed: 0 } }, weapons: { sniper: { spread: 0 } } } as never);
  });
  await expect(page.getByTestId('editor')).toBeVisible();

  // Game settings → Weapons: the shotgun's Shots… (16 pellets, 15° spread), the sniper's penetration, the knife's swing.
  await page.getByTestId('open-game-mode').click();
  await page.getByTestId('game-settings-tabs').getByRole('radio', { name: 'Weapons', exact: true }).click();
  await page.getByTestId('gs-weapon-shotgun-combat').click();
  await expect(page.getByTestId('gs-combat-shotgun-editor')).toBeVisible();
  await expect(page.getByTestId('gs-combat-shotgun-pellets')).toHaveValue('7');
  await page.getByTestId('gs-combat-shotgun-pellets').fill('16');
  await page.getByTestId('gs-combat-shotgun-pellets').press('Enter');
  await page.getByTestId('gs-combat-shotgun-spread').fill('15');
  await page.getByTestId('gs-combat-shotgun-spread').press('Enter');
  await expect(page.getByTestId('gs-combat-shotgun-summary')).toContainText('16 pellets');
  await expect(page.getByTestId('gs-combat-shotgun-summary')).toContainText('full damage up to 12 cells');
  await page.getByTestId('gs-weapon-sniper-combat').click();
  await expect(page.getByTestId('gs-combat-sniper-pierce')).toHaveValue('2');
  await expect(page.getByTestId('gs-combat-sniper-keep')).toHaveValue('70');
  await page.getByTestId('gs-weapon-knife-combat').click();
  await expect(page.getByTestId('gs-combat-knife-style')).toHaveValue('slash');
  await page.screenshot({ path: `${OUT}/weapons-shots.png` });
  await page.getByTestId('game-settings-done').click();
  const ws = await page.evaluate(() => window.sfm.getProject()!.settings.weapons);
  expect(ws.shotgun).toMatchObject({ pellets: 16, spread: 15 });
  // Only what was changed is kept: the knife and the pistol have none of the new numbers.
  for (const k of ['pellets', 'spread', 'falloff', 'penetration', 'melee']) {
    expect(k in ws.knife, `knife.${k}`).toBe(false);
    expect(k in ws.pistol, `pistol.${k}`).toBe(false);
  }

  // The editor's Playtest.
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect(page.getByTestId('play-view')).toBeVisible({ timeout: 60_000 });
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 60_000 }).toBeGreaterThan(2);
  judge(await fight(page));
  await page.evaluate(() => window.sfm.play.stop());
  await expect(page.getByTestId('editor')).toBeVisible();

  // Exported, offline: the same.
  await page.getByTestId('export-button').click();
  await page.getByTestId('export-platform-html').click();
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 120_000 }), page.getByTestId('export-go').click()]);
  const file = resolve(OUT, 'Combat.html');
  await download.saveAs(file);
  expect(errors).toEqual([]);

  const ctx = await browser.newContext({ viewport: { width: 1400, height: 860 } });
  await ctx.setOffline(true);
  const game = await ctx.newPage();
  const gameErrors = collectErrors(game);
  await game.addInitScript(() => localStorage.setItem('sfm.play.touch', 'off'));
  await game.goto(pathToFileURL(file).href);
  await expect(game.getByTestId('title-screen')).toBeVisible({ timeout: 60_000 });
  for (let k = 0; k < 40; k++) {
    const running = await game.evaluate(() => (window.sfm.play.state()?.frames ?? 0) > 2 && !document.querySelector('[data-testid="title-screen"]'));
    if (running) break;
    for (const b of ['title-new', 'episode-card-go', 'story-next']) {
      const el = game.getByTestId(b);
      if (await el.isVisible().catch(() => false)) await el.click().catch(() => {});
    }
    await game.waitForTimeout(250);
  }
  const exported = await fight(game);
  judge(exported);
  expect(gameErrors).toEqual([]);
  await ctx.close();
});
