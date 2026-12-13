/**
 * EX (owner 2026-12-12: "explosive weapon variety"): the library's explosives in the real window. In Playtest a stick of
 * dynamite flies with its own picture and goes off when its fuse burns down; a demolition charge sticks to a wall and goes
 * off on the aim control; the swarm launcher fires five rockets a round. A map with a proximity mine and dynamite lying
 * on it, exported as one HTML file and played offline: both are picked up, the mine settles and arms, showing its own
 * pictures (so the export kept them), and nothing logs an error.
 */
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { collectErrors } from './helpers';

test.setTimeout(300_000);
const OUT = resolve('.agents/explosives');

type Shot = {
  kind: string;
  x: number;
  y: number;
  z: number;
  weapon?: string;
  picture?: string;
  charge?: { rest: boolean; stuck: string | null; armed: boolean };
};
const shots = (page: Page) => page.evaluate(() => window.sfm.play.state()!.shotsFlying as Shot[]);

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(() => {
    localStorage.setItem('sfm.play.touch', 'off');
    localStorage.removeItem('sfm.play.keys');
  });
  await page.evaluate(async () => {
    const s = window.sfm;
    await s.newProject('Explosives', 'empty');
    s.createRoom(2, 2, 30, 8);
    s.placePlayerStart(4, 5);
    s.placeThing(6, 5, 'weapon_proximity_mine' as never);
    s.placeThing(7, 5, 'weapon_dynamite' as never);
    s.placeThing(30, 8, 'exit');
  });
  await expect(page.getByTestId('editor')).toBeVisible();
});

test('the explosives play in Playtest, and in an exported game played offline with their own pictures', async ({ page, browser }) => {
  const errors = collectErrors(page);
  mkdirSync(OUT, { recursive: true });
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect(page.getByTestId('play-view')).toBeVisible({ timeout: 60_000 });
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 60_000 }).toBeGreaterThan(2);
  await page.evaluate(() => window.sfm.play.holdTime(true));

  // Dynamite: its own picture in flight; still there after 2 s, gone after its 2.6 s fuse.
  await page.evaluate(() => {
    window.sfm.play.give('dynamite' as never);
    window.sfm.play.simulate({ weapon: 'dynamite' as never }, 0.8);
    window.sfm.play.face(0, -0.1);
    window.sfm.play.simulate({ fire: true }, 0.03);
  });
  await expect.poll(async () => (await shots(page)).find((s) => s.weapon === 'dynamite')?.picture ?? '', { timeout: 20_000 }).toMatch(/^charge_dynamite_f/);
  await page.evaluate(() => window.sfm.play.simulate({}, 1.9));
  expect((await shots(page)).filter((s) => s.charge)).toHaveLength(1);
  await page.screenshot({ path: `${OUT}/dynamite.png` });
  await page.evaluate(() => window.sfm.play.simulate({}, 1));
  expect((await shots(page)).filter((s) => s.charge)).toHaveLength(0);

  // A demolition charge on the north wall, set off by the aim control.
  await page.evaluate(() => {
    window.sfm.play.give('demolition_charge' as never);
    window.sfm.play.simulate({ weapon: 'demolition_charge' as never }, 0.8);
    window.sfm.play.teleport(10.5, 4.5);
    window.sfm.play.face(270, 0.4);
    window.sfm.play.simulate({ fire: true }, 0.03);
    window.sfm.play.simulate({}, 1);
  });
  const stuck = (await shots(page)).filter((s) => s.charge);
  expect(stuck).toHaveLength(1);
  expect(stuck[0].charge!.stuck).toBe('surface');
  await page.screenshot({ path: `${OUT}/charge-on-wall.png` });
  await page.evaluate(() => window.sfm.play.simulate({ aim: true }, 0.2));
  await page.evaluate(() => window.sfm.play.simulate({}, 0.4));
  expect((await shots(page)).filter((s) => s.charge)).toHaveLength(0);

  // The swarm launcher: five rockets for one round.
  await page.evaluate(() => {
    window.sfm.play.give('swarm_launcher' as never);
    window.sfm.play.simulate({ weapon: 'swarm_launcher' as never }, 0.8);
    window.sfm.play.teleport(4.5, 5.5);
    window.sfm.play.face(0, 0);
    window.sfm.play.simulate({ fire: true }, 0.03);
  });
  expect((await shots(page)).filter((s) => s.weapon === 'swarm_launcher')).toHaveLength(5);
  await page.screenshot({ path: `${OUT}/swarm.png` });
  await page.evaluate(() => window.sfm.play.stop());
  await expect(page.getByTestId('editor')).toBeVisible();

  // Exported as one HTML file, played offline.
  await page.getByTestId('export-button').click();
  await page.getByTestId('export-platform-html').click();
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 120_000 }), page.getByTestId('export-go').click()]);
  const file = resolve(OUT, 'Explosives.html');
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
  // Walk over the two pickups: both weapons are carried.
  const owned = await game.evaluate(() => {
    window.sfm.play.teleport(6.5, 5.5);
    window.sfm.play.simulate({}, 0.3);
    window.sfm.play.teleport(7.5, 5.5);
    window.sfm.play.simulate({}, 0.3);
    return window.sfm.play.state()!.owned as string[];
  });
  expect(owned).toEqual(expect.arrayContaining(['proximity_mine', 'dynamite']));
  // The mine: thrown down, it settles and arms, and shows its own laid picture (kept by the export).
  await game.evaluate(() => {
    window.sfm.play.teleport(4.5, 5.5);
    window.sfm.play.simulate({ weapon: 'proximity_mine' as never }, 0.8);
    window.sfm.play.face(0, -0.5);
    window.sfm.play.simulate({ fire: true }, 0.03);
    window.sfm.play.simulate({}, 2);
  });
  let mine: Shot | undefined;
  await expect
    .poll(
      async () => {
        mine = (await shots(game)).find((s) => s.weapon === 'proximity_mine');
        return mine?.picture ?? '';
      },
      { timeout: 20_000 },
    )
    .toMatch(/^charge_proximity_mine_r/);
  expect(mine!.charge).toMatchObject({ rest: true, armed: true });
  await game.screenshot({ path: `${OUT}/export-mine.png` });
  // The dynamite too.
  await game.evaluate(() => {
    window.sfm.play.simulate({ weapon: 'dynamite' as never }, 0.8);
    window.sfm.play.face(0, 0);
    window.sfm.play.simulate({ fire: true }, 0.03);
  });
  await expect.poll(async () => (await shots(game)).find((s) => s.weapon === 'dynamite')?.picture ?? '', { timeout: 20_000 }).toMatch(/^charge_dynamite_f/);
  expect(gameErrors).toEqual([]);
  await ctx.close();
});
