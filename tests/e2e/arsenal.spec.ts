/**
 * ARSENAL (owner, 2026-12-12, master prompt Parts 3, 9 and 19): dual-wielding and the weapon wheel in the real window.
 * A second pistol offers the choice (nothing changes until the player picks); B holds the two, one on each side of the
 * screen; fire alternates; aiming zooms the camera with the crosshair (no sights), at the zoom set in Game settings →
 * Aiming; a reload takes both down; the wheel (hold X) lists both ways and takes out what is picked; no shot while it
 * is open; number keys still work; a quick save keeps it. Then the exported game, offline: the same.
 * Screenshots in .agents/arsenal/ (looked at by eye for the left/right placement and the zoom).
 */
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { collectErrors } from './helpers';

test.setTimeout(400_000);
const OUT = resolve('.agents/arsenal');

const state = (page: Page) => page.evaluate(() => window.sfm.play.state()!);
const sim = (page: Page, controls: Record<string, unknown>, seconds: number) =>
  page.evaluate(([c, s]) => window.sfm.play.simulate(c as never, s as number), [controls, seconds] as const);
async function walkOnto(page: Page, x: number, y: number): Promise<void> {
  await page.evaluate(([px, py]) => window.sfm.play.teleport(px, py), [x, y] as const);
  await sim(page, {}, 0.1);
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
    await s.newProject('Arsenal', 'empty');
    s.createRoom(2, 2, 30, 7);
    s.placePlayerStart(4, 5);
    s.placeThing(8, 5, 'weapon_pistol');
    s.placeThing(12, 5, 'weapon_shotgun');
    s.placeThing(14, 5, 'weapon_shotgun');
    s.placeThing(18, 5, 'weapon_rifle');
    s.placeThing(20, 5, 'weapon_rifle');
    s.placeThing(30, 7, 'exit');
  });
  await expect(page.getByTestId('editor')).toBeVisible();
});

test('Playtest: the choice, two pistols left and right, alternating fire, the zoom, the reload, the wheel, number keys, quick save', async ({ page }) => {
  const errors = collectErrors(page);
  mkdirSync(OUT, { recursive: true });
  // Game settings → Aiming: the zoom with two weapons, beside the aiming settings.
  await page.getByTestId('open-game-mode').click();
  await page.getByTestId('game-settings-tabs').getByRole('radio', { name: 'Aiming', exact: true }).click();
  await expect(page.getByTestId('gs-aim-dual')).toBeVisible();
  await page.getByTestId('gs-aim-dualZoom').fill('1.6');
  await page.getByTestId('gs-aim-dualZoom').press('Enter');
  await page.getByTestId('game-settings-done').click();
  expect((await page.evaluate(() => window.sfm.getProject()!.settings.aim)).dualZoom).toBe(1.6);

  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect(page.getByTestId('play-view')).toBeVisible({ timeout: 60_000 });
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 60_000 }).toBeGreaterThan(2);
  await page.evaluate(() => {
    window.sfm.play.holdTime(true);
    window.sfm.play.face(0);
  });
  await sim(page, { weapon: 'pistol' }, 0.5);
  let s = await state(page);
  expect(s.weapon).toBe('pistol');
  await page.screenshot({ path: `${OUT}/a1-one-pistol.png` });
  const oneFrame = s.viewFrame;

  // A second pistol: the choice, and nothing changed.
  await walkOnto(page, 8.5, 5.5);
  await expect(page.getByTestId('dual-offer')).toBeVisible();
  await expect(page.getByTestId('dual-offer')).toContainText('A second pistol');
  await expect(page.getByTestId('dual-offer-yes')).toContainText('B');
  s = await state(page);
  expect(s.dual!.active).toBe(false);
  expect(s.dual!.twins).toEqual(['pistol']);
  await page.screenshot({ path: `${OUT}/a2-offer.png` });

  // B: two pistols.
  await page.keyboard.press('KeyB');
  await sim(page, {}, 0.5);
  s = await state(page);
  expect(s.dual!.active).toBe(true);
  await expect(page.getByTestId('dual-offer')).toHaveCount(0);
  await expect(page.getByTestId('play-weapon')).toHaveText('Pistol ×2');
  await expect(page.getByTestId('play-ammo-left')).toContainText('12');
  expect(s.dual!.frames[0]).toMatch(/^pistol\//);
  expect(s.dual!.frames[1]).toMatch(/^pistol\//);
  await page.screenshot({ path: `${OUT}/a3-two-pistols.png` });

  // Fire: right, then left, each its own shot.
  await sim(page, { fire: true }, 0.03);
  await page.screenshot({ path: `${OUT}/a4-right-fires.png` });
  // (The hands take turns 0.24 s apart, 0.8 of the pistol's wait (INT-3); the right one's next shot is at 0.48 s.)
  await sim(page, { fire: true }, 0.25);
  s = await state(page);
  expect(s.dual!.right).toBe(11);
  expect(s.dual!.left).toBe(11);
  await page.screenshot({ path: `${OUT}/a5-left-fires.png` });
  // Let go: it stops.
  const shots = s.shots;
  await sim(page, {}, 0.5);
  expect((await state(page)).shots).toBe(shots);

  // Aim: the camera zooms (1.6, as set), no sights; the crosshair stays.
  await sim(page, { aim: true }, 0.6);
  s = await state(page);
  expect(s.aim.t).toBe(0);
  expect(s.aim.zoom).toBeCloseTo(1.6, 5);
  await expect(page.getByTestId('play-crosshair')).toBeVisible();
  expect(s.dual!.frames[0]).toMatch(/^pistol\//);
  await page.screenshot({ path: `${OUT}/a6-zoom.png` });
  await sim(page, {}, 0.6);
  expect((await state(page)).aim.zoom).toBe(1);

  // Reload: both down out of view, both filled.
  await sim(page, { reload: true }, 0.5);
  expect((await state(page)).reloading).toBe(true);
  await page.screenshot({ path: `${OUT}/a7-reload.png` });
  await sim(page, {}, 1.5);
  s = await state(page);
  expect(s.reloading).toBe(false);
  expect([s.dual!.left, s.dual!.right]).toEqual([12, 12]);

  // The wheel: hold X. Both ways of the pistol, no shot while open; pick one pistol, let go.
  await page.keyboard.down('KeyX');
  await expect(page.getByTestId('weapon-wheel')).toBeVisible();
  await expect(page.getByTestId('wheel-entry-pistol')).toBeVisible();
  await expect(page.getByTestId('wheel-entry-pistol+2')).toHaveClass(/lit/);
  await expect(page.getByTestId('wheel-pick-name')).toHaveText('Pistol ×2');
  await page.screenshot({ path: `${OUT}/a8-wheel.png` });
  const before = (await state(page)).shots;
  await sim(page, { fire: true }, 0.4);
  expect((await state(page)).shots).toBe(before);
  await page.getByTestId('wheel-entry-pistol').click();
  await expect(page.getByTestId('wheel-pick-name')).toHaveText('Pistol');
  await page.keyboard.up('KeyX');
  await expect(page.getByTestId('weapon-wheel')).toHaveCount(0);
  await sim(page, {}, 0.5);
  s = await state(page);
  expect(s.dual!.active).toBe(false);
  expect(s.weapon).toBe('pistol');
  await expect(page.getByTestId('play-ammo-left')).toHaveCount(0);
  // The one-weapon view as before.
  expect(s.viewFrame).toBe(oneFrame);
  await page.screenshot({ path: `${OUT}/a9-one-pistol-again.png` });

  // Two shotguns and two rifles (eligible as they come).
  await walkOnto(page, 12.5, 5.5);
  await sim(page, {}, 0.5);
  await walkOnto(page, 14.5, 5.5);
  await expect(page.getByTestId('dual-offer')).toContainText('shotgun');
  await page.keyboard.press('KeyB');
  await sim(page, {}, 0.6);
  s = await state(page);
  expect(s.weapon).toBe('shotgun');
  expect(s.dual!.active).toBe(true);
  await page.screenshot({ path: `${OUT}/a10-two-shotguns.png` });
  const s0 = s.shots;
  // (Shotgun: the left one at 0.76 s, 0.8 of its 0.95 s wait (INT-3); the right one's next at 1.52 s.)
  await sim(page, { fire: true }, 0.9);
  expect((await state(page)).shots - s0).toBe(2);
  await sim(page, {}, 1);
  await walkOnto(page, 18.5, 5.5);
  await sim(page, {}, 0.5);
  await walkOnto(page, 20.5, 5.5);
  await page.keyboard.press('KeyB');
  await sim(page, {}, 0.6);
  s = await state(page);
  expect(s.weapon).toBe('rifle');
  expect(s.dual!.active).toBe(true);
  await page.screenshot({ path: `${OUT}/a11-two-rifles.png` });

  // Number keys as before: 2 is the pistol (one, as chosen), 3 the shotguns (two, as chosen).
  await page.keyboard.press('Digit2');
  await sim(page, {}, 0.5);
  s = await state(page);
  expect(s.weapon).toBe('pistol');
  expect(s.dual!.active).toBe(false);
  await page.keyboard.press('Digit3');
  await sim(page, {}, 0.5);
  s = await state(page);
  expect(s.weapon).toBe('shotgun');
  expect(s.dual!.active).toBe(true);

  // Quick save keeps it: F5, change to one shotgun, F9: two again.
  await page.keyboard.press('F5');
  await page.keyboard.press('KeyB');
  await sim(page, {}, 0.5);
  expect((await state(page)).dual!.active).toBe(false);
  await page.keyboard.press('F9');
  await sim(page, {}, 0.3);
  s = await state(page);
  expect(s.dual!.active).toBe(true);
  expect(s.dual!.twins).toEqual(['pistol', 'shotgun', 'rifle']);

  // The keys list: X and B; the weapon wheel option.
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('play-menu')).toBeVisible();
  await page.getByTestId('play-keys-open').click();
  await expect(page.getByTestId('play-key-wheel')).toHaveText('X');
  await expect(page.getByTestId('play-key-dual')).toHaveText('B');
  await expect(page.getByTestId('play-wheel-time')).toHaveValue('normal');
  await page.getByTestId('play-resume').click();
  await page.evaluate(() => window.sfm.play.stop());
  await expect(page.getByTestId('editor')).toBeVisible();
  expect(errors).toEqual([]);
});

test('the exported game, offline: two pistols, the zoom as set, and the wheel', async ({ page, browser }) => {
  const errors = collectErrors(page);
  mkdirSync(OUT, { recursive: true });
  await page.evaluate(() => window.sfm.setGameSettings({ aim: { dualZoom: 1.6 } }));
  await page.getByTestId('export-button').click();
  await page.getByTestId('export-platform-html').click();
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 120_000 }), page.getByTestId('export-go').click()]);
  const file = resolve(OUT, 'Arsenal.html');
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
  await game.evaluate(() => {
    window.sfm.play.holdTime(true);
    window.sfm.play.face(0);
  });
  await sim(game, { weapon: 'pistol' }, 0.5);
  await walkOnto(game, 8.5, 5.5);
  await expect(game.getByTestId('dual-offer')).toBeVisible();
  await game.keyboard.press('KeyB');
  await sim(game, {}, 0.5);
  let s = await state(game);
  expect(s.dual!.active).toBe(true);
  expect(s.dual!.frames[0]).toMatch(/^pistol\//);
  await game.screenshot({ path: `${OUT}/b1-export-two-pistols.png` });
  // (Left at 0.24 s, the right's next at 0.48 s: INT-3.)
  await sim(game, { fire: true }, 0.32);
  s = await state(game);
  expect([s.dual!.left, s.dual!.right]).toEqual([11, 11]);
  await sim(game, { aim: true }, 0.6);
  s = await state(game);
  expect(s.aim.t).toBe(0);
  expect(s.aim.zoom).toBeCloseTo(1.6, 5);
  await expect(game.getByTestId('play-crosshair')).toBeVisible();
  await game.screenshot({ path: `${OUT}/b2-export-zoom.png` });
  await sim(game, {}, 0.6);
  await game.keyboard.down('KeyX');
  await expect(game.getByTestId('weapon-wheel')).toBeVisible();
  await expect(game.getByTestId('wheel-entry-pistol+2')).toBeVisible();
  await game.screenshot({ path: `${OUT}/b3-export-wheel.png` });
  // Another weapon carried (the start's): picked on the wheel, it comes out.
  const other = s.owned.find((w) => w !== 'pistol')!;
  expect(other).toBeTruthy();
  await game.getByTestId(`wheel-entry-${other}`).click();
  await game.keyboard.up('KeyX');
  await sim(game, {}, 0.5);
  expect((await state(game)).weapon).toBe(other);
  expect(gameErrors).toEqual([]);
  await ctx.close();
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });

  test('the weapon button: a tap is the next weapon as before; held, the weapon wheel opens and the finger picks', async ({ page }) => {
    const errors = collectErrors(page);
    mkdirSync(OUT, { recursive: true });
    await page.evaluate(() => localStorage.setItem('sfm.play.touch', 'on'));
    expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
    await expect(page.getByTestId('play-view')).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId('touch-controls')).toBeVisible();
    await page.evaluate(() => window.sfm.play.holdTime(true));
    await sim(page, { weapon: 'pistol' }, 0.5);
    const button = (await page.getByTestId('touch-switch').boundingBox())!;
    const cx = button.x + button.width / 2;
    const cy = button.y + button.height / 2;
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x: number, y: number) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 9 }] });
    // A tap: the next weapon.
    await touch('touchStart', cx, cy);
    await touch('touchEnd', cx, cy);
    await sim(page, {}, 0.5);
    expect((await state(page)).weapon).not.toBe('pistol');
    await sim(page, { weapon: 'pistol' }, 0.5);
    // Held: the wheel.
    await touch('touchStart', cx, cy);
    await expect(page.getByTestId('weapon-wheel')).toBeVisible();
    await page.screenshot({ path: `${OUT}/c1-phone-wheel.png` });
    // The finger moves up (the first entry, at the top: the knife), then lets go.
    const entries = (await state(page)).wheel!.entries;
    expect(entries[0].id).toBe('knife');
    await touch('touchMove', cx, cy - 20);
    await touch('touchMove', cx, cy - 60);
    await expect(page.getByTestId('wheel-pick-name')).toHaveText('Knife');
    await touch('touchEnd', cx, cy - 60);
    await expect(page.getByTestId('weapon-wheel')).toHaveCount(0);
    await sim(page, {}, 0.5);
    expect((await state(page)).weapon).toBe('knife');
    expect(errors).toEqual([]);
  });
});
