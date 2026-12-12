/**
 * GM (owner, 2026-12-12): Game settings → Game mode in the real window. Its controls are the same settings as the other
 * tabs (both ways); a preset sets real rules; the themed loadout is held in Playtest with its blade on Quick Melee (the
 * G key swings it, then the bow is back); Reloading off shows one ammo count and R does nothing; gore off for everyone
 * locks the player's switch; everything is kept through save and reload and reaches the exported game.
 */
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { collectErrors } from './helpers';

test.setTimeout(300_000);
const OUT = resolve('.agents/game-mode');

async function modeTab(page: Page): Promise<void> {
  await page.getByTestId('open-game-mode').click();
  await expect(page.getByTestId('gs-mode')).toBeVisible();
}
async function tab(page: Page, name: string): Promise<void> {
  await page.getByTestId('game-settings-tabs').getByRole('radio', { name, exact: true }).click();
}
/** A switch: click its row (the box is hidden under the track). */
async function toggle(page: Page, id: string, on: boolean): Promise<void> {
  const box = page.getByTestId(id);
  if ((await box.isChecked()) !== on) await box.locator('xpath=..').click();
  await expect(box).toBeChecked({ checked: on });
}
const settings = (page: Page) => page.evaluate(() => window.sfm.getProject()!.settings);
async function playtest(page: Page): Promise<void> {
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect(page.getByTestId('play-view')).toBeVisible({ timeout: 60_000 });
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 60_000 }).toBeGreaterThan(2);
  await page.evaluate(() => {
    window.sfm.play.holdTime(true);
    window.sfm.play.face(0);
  });
}
async function stopPlaytest(page: Page): Promise<void> {
  await page.evaluate(() => window.sfm.play.stop());
  await expect(page.getByTestId('editor')).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(() => {
    localStorage.setItem('sfm.play.touch', 'off');
    localStorage.removeItem('sfm.play.keys');
    localStorage.removeItem('sfm.play.access');
  });
  await page.evaluate(async () => {
    const s = window.sfm;
    await s.newProject('Game mode', 'empty');
    s.createRoom(2, 2, 30, 6);
    s.placePlayerStart(4, 4);
    s.placeThing(5, 4, 'enemy_zombie');
    s.placeThing(30, 6, 'exit');
  });
  await expect(page.getByTestId('editor')).toBeVisible();
});

test('Game mode and the other tabs are the same settings, both ways; presets set real rules', async ({ page }) => {
  const errors = collectErrors(page);
  await modeTab(page);
  await expect(page.getByTestId('gm-preset').getByRole('radio', { name: 'Standard' })).toHaveAttribute('aria-checked', 'true');
  // Classic: no reloading, hip-fire, no recoil, and the Weapons and Aiming tabs show it.
  await page.getByTestId('gm-preset').getByRole('radio', { name: 'Classic' }).click();
  await expect(page.getByTestId('gm-reloading')).not.toBeChecked();
  await expect(page.getByTestId('gm-reloading-note')).toContainText('no magazines');
  expect((await settings(page)).reloading).toBe(false);
  await tab(page, 'Weapons');
  await expect(page.getByTestId('gs-view-kick')).not.toBeChecked();
  await tab(page, 'Aiming');
  await expect(page.getByTestId('gs-aim-mode').getByRole('radio', { name: 'Hip-fire only' })).toHaveAttribute('aria-checked', 'true');
  // Changed on another tab: Game mode shows it, and the preset is now Custom.
  await tab(page, 'Difficulty');
  await toggle(page, 'gs-stuck-help', false);
  await tab(page, 'Game mode');
  await expect(page.getByTestId('gm-stuck-help')).not.toBeChecked();
  await expect(page.getByTestId('gm-preset').getByRole('radio', { name: 'Custom' })).toHaveAttribute('aria-checked', 'true');
  // And the other way: Game mode's switch is the Difficulty tab's.
  await toggle(page, 'gm-stuck-help', true);
  await tab(page, 'Difficulty');
  await expect(page.getByTestId('gs-stuck-help')).toBeChecked();
  await tab(page, 'Game mode');
  // The quick melee weapon choice is hidden while Quick melee is off.
  await expect(page.getByTestId('gm-melee-weapon')).toBeVisible();
  await toggle(page, 'gm-quick-melee', false);
  await expect(page.getByTestId('gm-melee-weapon')).toHaveCount(0);
  await toggle(page, 'gm-quick-melee', true);
  // One undo step per change.
  await page.getByTestId('game-settings-done').click();
  await page.evaluate(() => window.sfm.undo());
  expect((await settings(page)).quickMelee).toBe(false);
  await page.evaluate(() => window.sfm.redo());
  expect('quickMelee' in (await settings(page))).toBe(false);
  expect(errors).toEqual([]);
});

test('loadout, Quick Melee key, Reloading off and gore off play for real, are kept after reload and reach the export', async ({ page, browser }) => {
  const errors = collectErrors(page);
  mkdirSync(OUT, { recursive: true });
  await modeTab(page);
  await page.getByTestId('gm-loadout').selectOption('medieval');
  await expect(page.getByTestId('gm-loadout-summary')).toContainText('In hand: Shortbow');
  await expect(page.getByTestId('gm-loadout-summary')).toContainText('Quick melee: Sword');
  await toggle(page, 'gm-reloading', false);
  await toggle(page, 'gm-gore', false);
  // The Weapons tab shows the same starting weapon.
  await tab(page, 'Weapons');
  await expect(page.getByTestId('gs-start-weapon')).toHaveValue('shortbow');
  await page.getByTestId('game-settings-done').click();

  await playtest(page);
  let s = await page.evaluate(() => window.sfm.play.state()!);
  expect(s.weapon).toBe('shortbow');
  expect(s.owned).toEqual(expect.arrayContaining(['shortbow', 'arming_sword']));
  expect(s.ammo ?? 0).toBeGreaterThan(0);
  expect(s.quickMelee.weapon).toBe('arming_sword');
  // Reloading off: one count on the HUD, R does nothing.
  await expect(page.getByTestId('play-reserve')).toHaveCount(0);
  await page.keyboard.press('KeyR');
  await page.evaluate(() => window.sfm.play.simulate({}, 0.2));
  expect((await page.evaluate(() => window.sfm.play.state()!)).reloading).toBe(false);
  // G: the sword swings at the zombie (its own damage), then the bow is back in hand.
  const full = s.enemies.find((e) => e.type === 'zombie')!.health;
  const shots = s.shots;
  await page.keyboard.press('KeyG');
  await page.evaluate(() => window.sfm.play.simulate({}, 1));
  s = await page.evaluate(() => window.sfm.play.state()!);
  expect(s.shots).toBe(shots + 1);
  expect(s.weapon).toBe('shortbow');
  expect(s.enemies.find((e) => e.type === 'zombie')!.health).toBeLessThan(full);
  // Gore off for everyone: the pause menu's switch is on and locked.
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('play-menu')).toBeVisible();
  await expect(page.getByTestId('play-no-gore')).toBeChecked();
  await expect(page.getByTestId('play-no-gore')).toBeDisabled();
  await expect(page.getByText('This game has blood and gore turned off for everyone.')).toBeVisible();
  // The keys list has Quick melee on G.
  await page.getByTestId('play-keys-open').click();
  await expect(page.getByTestId('play-key-melee')).toHaveText('G');
  await page.screenshot({ path: `${OUT}/pause-menu.png` });
  await page.getByTestId('play-resume').click();
  await stopPlaytest(page);

  // Saved and opened again: kept.
  expect(await page.evaluate(() => window.sfm.save())).toBe(true);
  const id = await page.evaluate(() => window.sfm.getProject()!.id);
  await page.reload();
  await expect(page.getByTestId('editor').or(page.getByTestId('home')).first()).toBeVisible({ timeout: 60_000 });
  await page.evaluate(async (pid) => window.sfm.openProject(pid), id);
  await expect(page.getByTestId('editor')).toBeVisible();
  const kept = await settings(page);
  expect({ reloading: kept.reloading, gore: kept.gore, start: kept.player.startWeapon, melee: kept.player.meleeWeapon }).toEqual({
    reloading: false,
    gore: false,
    start: 'shortbow',
    melee: 'arming_sword',
  });
  await modeTab(page);
  await expect(page.getByTestId('gm-loadout')).toHaveValue('medieval');
  await expect(page.getByTestId('gm-reloading')).not.toBeChecked();
  await page.screenshot({ path: `${OUT}/game-mode-tab.png` });
  await page.getByTestId('game-settings-done').click();

  // Exported, offline: the same rules.
  await page.getByTestId('export-button').click();
  await page.getByTestId('export-platform-html').click();
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 120_000 }), page.getByTestId('export-go').click()]);
  const file = resolve(OUT, 'Game mode.html');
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
  await game.evaluate(() => window.sfm.play.holdTime(true));
  let g = await game.evaluate(() => window.sfm.play.state()!);
  expect(g.weapon).toBe('shortbow');
  expect(g.quickMelee.weapon).toBe('arming_sword');
  await expect(game.getByTestId('play-reserve')).toHaveCount(0);
  const before = g.shots;
  await game.evaluate(() => window.sfm.play.simulate({ melee: true }, 1));
  g = await game.evaluate(() => window.sfm.play.state()!);
  expect(g.shots).toBe(before + 1);
  expect(g.weapon).toBe('shortbow');
  await game.keyboard.press('Escape');
  await expect(game.getByTestId('play-no-gore')).toBeDisabled();
  expect(gameErrors).toEqual([]);
  await ctx.close();
});
