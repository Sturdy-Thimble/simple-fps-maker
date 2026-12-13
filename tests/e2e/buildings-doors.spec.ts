/**
 * BD (owner, 2026-12-12): "to that list of buildings add hotel style ones too at 4-5 floors and make it to where when
 * you open doors they stay open and these buildings and other rooms have doors you can open and explore and the rooms
 * are populated with stuff you would find in those rooms". In the real window: a 5-floor hotel made in the Generate
 * window and kept; in Playtest a door opened stays open (Game mode: Doors stay open, on for a new project), off in the
 * Game mode tab it closes by itself again; its rooms furnished for what they are (screenshots); and the same door rule
 * in the exported game played offline.
 */
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { collectErrors, openTab } from './helpers';

test.setTimeout(480_000);
const OUT = resolve('.agents/buildings-doors');

/** A plain door on floor `f` of the open map and an open cell beside it to stand on, facing it. */
const doorSpot = (page: Page, f: number) =>
  page.evaluate((floor) => {
    const fl = window.sfm.getLevel()!.floors[floor];
    const W = fl.width;
    for (let i = 0; i < fl.cells.length; i++) {
      const c = fl.cells[i];
      if (c.kind !== 'floor' || !c.door || c.door.key || c.door.remote || c.secret) continue;
      const x = i % W;
      const y = Math.floor(i / W);
      for (const [dx, dy, face] of [
        [1, 0, 180],
        [-1, 0, 0],
        [0, 1, 270],
        [0, -1, 90],
      ]) {
        const n = fl.cells[(y + dy) * W + x + dx];
        const n2 = fl.cells[(y + 2 * dy) * W + x + 2 * dx];
        const busy = fl.things.some((t) => Math.floor(t.x) === x + dx && Math.floor(t.y) === y + dy);
        if (n?.kind === 'floor' && !n.door && n.stairs === undefined && n2?.kind === 'floor' && !busy)
          return { x, y, sx: x + dx * 1.2 + 0.5, sy: y + dy * 1.2 + 0.5, face, texture: c.door.texture };
      }
    }
    return null;
  }, f);

/** Open the door at the spot, walk back from it, then wait `secs`: how open it is. */
async function openAndWait(page: Page, spot: { x: number; y: number; sx: number; sy: number; face: number }, floor: number, secs: number) {
  return page.evaluate(
    ({ s, floor, secs }) => {
      const play = window.sfm.play;
      play.holdTime(true);
      // (The building's enemies are awake and shooting: the player is kept alive, so only the doors are tested.)
      const wait = (t: number) => {
        for (let k = 0; k < t / 0.5; k++) {
          play.setCondition(100, 100);
          play.simulate({}, 0.5);
        }
      };
      play.setCondition(100, 100);
      play.teleport(s.sx, s.sy, floor);
      play.face(s.face);
      const before = play.state()!;
      play.use(0.2);
      wait(1.5);
      const opened = play.state()!.doors.find((d) => d.x === s.x && d.y === s.y && d.floor === floor)!.open;
      const how = `player floor ${before.floor} at ${before.x.toFixed(2)},${before.y.toFixed(2)} z ${before.z} health ${before.health}; door ${s.x},${s.y} floor ${floor}`;
      // Step back away from the doorway (a door never closes on someone in it).
      play.teleport(s.sx + (s.sx - (s.x + 0.5)) * 1.5, s.sy + (s.sy - (s.y + 0.5)) * 1.5, floor);
      wait(secs);
      return { opened, how, after: play.state()!.doors.find((d) => d.x === s.x && d.y === s.y && d.floor === floor)!.open };
    },
    { s: spot, floor, secs },
  );
}

/** Take the enemies off the given floors of the open map (the editor's own commands). */
async function clearEnemies(page: Page, floors: number[]): Promise<void> {
  await page.evaluate((list) => {
    for (const f of list) {
      window.sfm.switchFloor(f);
      for (const t of window.sfm.things()) if (t.type.startsWith('enemy_')) window.sfm.removeThing(t.id);
    }
    window.sfm.switchFloor(0);
  }, floors);
}

async function playtest(page: Page): Promise<void> {
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect(page.getByTestId('play-view')).toBeVisible({ timeout: 60_000 });
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 60_000 }).toBeGreaterThan(2);
  await page.evaluate(() => window.sfm.play.holdTime(true));
}
async function stopPlaytest(page: Page): Promise<void> {
  await page.evaluate(() => window.sfm.play.stop());
  await expect(page.getByTestId('editor')).toBeVisible();
}

/** Stand in front of the first piece of `art` on floor `f`, facing it, and take a picture. */
async function lookAt(page: Page, f: number, arts: string[], name: string): Promise<boolean> {
  const spot = await page.evaluate(
    ({ floor, arts }) => {
      const fl = window.sfm.getLevel()!.floors[floor];
      const W = fl.width;
      const free = (x: number, y: number) => {
        const c = fl.cells[Math.floor(y) * W + Math.floor(x)];
        return !!c && c.kind === 'floor' && !c.door && !fl.things.some((t) => Math.floor(t.x) === Math.floor(x) && Math.floor(t.y) === Math.floor(y));
      };
      for (const art of arts)
        for (const t of fl.things.filter((q) => q.props.art === art)) {
          const a = (t.angle * Math.PI) / 180;
          for (const d of [2.6, 2.1, 1.6]) {
            const x = t.x + Math.cos(a) * d;
            const y = t.y + Math.sin(a) * d;
            if (free(x, y)) return { x, y, face: (t.angle + 180) % 360 };
          }
        }
      return null;
    },
    { floor: f, arts },
  );
  if (!spot) return false;
  await page.evaluate(
    ({ s, floor }) => {
      window.sfm.play.teleport(s.x, s.y, floor);
      window.sfm.play.face(s.face, 0);
      window.sfm.play.simulate({}, 0.3);
    },
    { s: spot, floor: f },
  );
  await page.screenshot({ path: `${OUT}/${name}.png` });
  return true;
}

test('a 5-floor hotel from the Generate window: its rooms have doors that stay open, and are furnished for what they are; the rule switches off', async ({
  page,
}) => {
  const errors = collectErrors(page);
  mkdirSync(OUT, { recursive: true });
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(() => localStorage.setItem('sfm.play.touch', 'off'));
  await page.evaluate(async () => window.sfm.newProject('Hotel test', 'empty'));
  await openTab(page, 'maps');
  await page.getByTestId('generate-map').click();
  await expect(page.getByTestId('gen-summary')).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('gen-theme-urban').click();
  await page.getByTestId('gen-structure-building').click();
  await page.getByTestId('gen-floors').getByText('5', { exact: true }).click();
  await page.getByTestId('gen-size').getByText('Medium').click();
  if (!(await page.getByTestId('gen-place').isVisible())) await page.getByTestId('gen-more').click();
  await page.getByTestId('gen-place').selectOption('hotel');
  await page.getByTestId('gen-generate').click();
  await expect(page.getByTestId('gen-structure-result')).toContainText('Single building: 5 floors', { timeout: 90_000 });
  await page.getByTestId('gen-keep').click();
  await expect(page.getByTestId('generate-dialog')).toBeHidden({ timeout: 30_000 });
  const names = await page.evaluate(() => window.sfm.getLevel()!.floors.map((f) => f.name));
  expect(names.slice(1)).toEqual([
    'Floor 2: Guest rooms',
    'Floor 3: Guest rooms and housekeeping',
    'Floor 4: Guest rooms',
    'Floor 5: Suites, bar and restaurant',
  ]);

  // A new project's game has Doors stay open on (Game settings → Game mode).
  expect(await page.evaluate(() => window.sfm.gameSettings().doorsStayOpen)).toBe(true);
  await page.getByTestId('open-game-mode').click();
  await expect(page.getByTestId('gs-mode')).toBeVisible();
  await expect(page.getByTestId('gm-doors-stay-open')).toBeChecked();
  await expect(page.getByTestId('gm-doors-note')).toContainText('stays open');
  await page.getByTestId('game-settings-done').click();

  // (The enemies of the two floors whose doors are tried are taken off: one standing in a doorway holds its door open
  // whatever the rule, as it always has.)
  await clearEnemies(page, [0, 1]);
  // In Playtest: a door on the ground floor opened stays open long after the 4 seconds it used to wait.
  const ground = (await doorSpot(page, 0))!;
  expect(ground).not.toBeNull();
  await playtest(page);
  const r = await openAndWait(page, ground, 0, 9);
  expect(r.opened).toBeGreaterThan(0.9);
  expect(r.after, 'still open 9 s later').toBeGreaterThan(0.9);
  // A door on a floor above too.
  const up = await doorSpot(page, 1);
  if (up) {
    const u = await openAndWait(page, up, 1, 9);
    expect([u.opened > 0.9, u.after > 0.9], u.how).toEqual([true, true]);
  }
  // Its rooms, as the player sees them.
  expect(await lookAt(page, 1, ['bed_double'], 'guest-room')).toBe(true);
  await lookAt(page, 2, ['cabinet_steel', 'mattress', 'lockers'], 'housekeeping');
  await lookAt(page, 4, ['counter', 'cafe_table'], 'bar');
  await lookAt(page, 4, ['bed_double', 'sofa'], 'suite');
  await lookAt(page, 0, ['reception_desk', 'counter', 'bed_double'], 'ground');
  await stopPlaytest(page);

  // Switched off in the Game mode tab: doors close by themselves again (as in older games).
  await page.getByTestId('open-game-mode').click();
  await page.getByTestId('gm-doors-stay-open').locator('xpath=..').click();
  await expect(page.getByTestId('gm-doors-stay-open')).not.toBeChecked();
  await expect(page.getByTestId('gm-doors-note')).toContainText('close by themselves');
  await page.getByTestId('game-settings-done').click();
  expect(await page.evaluate(() => 'doorsStayOpen' in window.sfm.getProject()!.settings)).toBe(false);
  await playtest(page);
  const off = await openAndWait(page, ground, 0, 9);
  expect(off.opened).toBeGreaterThan(0.9);
  expect(off.after, 'closed by itself').toBeLessThan(0.1);
  await stopPlaytest(page);
  // And on again.
  await page.getByTestId('open-game-mode').click();
  await page.getByTestId('gm-doors-stay-open').locator('xpath=..').click();
  await expect(page.getByTestId('gm-doors-stay-open')).toBeChecked();
  await page.getByTestId('game-settings-done').click();
  expect(await page.evaluate(() => window.sfm.getProject()!.settings.doorsStayOpen)).toBe(true);
  expect(errors).toEqual([]);
});

test('the exported game, offline: a door of a generated building opened stays open', async ({ page, browser }) => {
  const errors = collectErrors(page);
  mkdirSync(OUT, { recursive: true });
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async () => {
    await window.sfm.newProject('Hotel export', 'starter-room');
    window.sfm.generateMap({ structure: 'building', floors: 4, place: 'hotel', theme: 'urban', size: 'medium', code: 'BLD-HOT-4' });
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  // (The generated hotel becomes the start map: the Maps panel's menu.)
  await openTab(page, 'maps');
  await page.getByTestId('map-row').nth(1).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Make this the start map' }).click();
  const hotelId = await page.evaluate(() => window.sfm.getProject()!.levels[1].id);
  expect(await page.evaluate(() => window.sfm.getProject()!.settings.startLevelId)).toBe(hotelId);
  await page.evaluate((id) => window.sfm.switchMap(id), hotelId);
  expect(await page.evaluate(() => window.sfm.getLevel()!.floors.length)).toBe(4);
  const spot = (await doorSpot(page, 0))!;
  expect(spot).not.toBeNull();
  await clearEnemies(page, [0]);
  await page.getByTestId('export-button').click();
  await page.getByTestId('export-platform-html').click();
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 180_000 }), page.getByTestId('export-go').click()]);
  const file = resolve(OUT, 'Hotel export.html');
  await download.saveAs(file);
  expect(errors).toEqual([]);

  const ctx = await browser.newContext({ viewport: { width: 1400, height: 860 } });
  await ctx.setOffline(true);
  const game = await ctx.newPage();
  const gameErrors = collectErrors(game);
  await game.addInitScript(() => localStorage.setItem('sfm.play.touch', 'off'));
  await game.goto(pathToFileURL(file).href);
  await expect(game.getByTestId('title-screen')).toBeVisible({ timeout: 90_000 });
  for (let k = 0; k < 60; k++) {
    const running = await game.evaluate(() => (window.sfm.play.state()?.frames ?? 0) > 2 && !document.querySelector('[data-testid="title-screen"]'));
    if (running) break;
    for (const b of ['title-new', 'episode-card-go', 'story-next']) {
      const el = game.getByTestId(b);
      if (await el.isVisible().catch(() => false)) await el.click().catch(() => {});
    }
    await game.waitForTimeout(250);
  }
  const r = await openAndWait(game, spot, 0, 9);
  expect(r.opened).toBeGreaterThan(0.9);
  expect(r.after, 'still open 9 s later in the exported game').toBeGreaterThan(0.9);
  await game.screenshot({ path: `${OUT}/exported-door.png` });
  expect(gameErrors).toEqual([]);
  await ctx.close();
});
