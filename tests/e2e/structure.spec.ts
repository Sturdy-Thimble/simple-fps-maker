/**
 * STRUCT (owner, 2026-12-12: "Single Building / Town / City", "Test 1–5 floor buildings, towns and cities in the engine;
 * save and reopen"): a building of 4 floors made in the Generate window is kept, saved, reopened, and climbed in the
 * game one staircase at a time; a town and a city are made, saved, reopened and started.
 */
import { expect, test, type Page } from '@playwright/test';
import { collectErrors, openTab } from './helpers';

test.setTimeout(240_000);

/** For each floor below the top: one staircase on it (foot and top cells), from the map's own stair cells. */
const flights = (page: Page) =>
  page.evaluate(() => {
    const l = window.sfm.getLevel()!;
    const out: { floor: number; foot: [number, number]; top: [number, number] }[] = [];
    l.floors.forEach((f, k) => {
      if (k === l.floors.length - 1) return;
      const by = new Map<number, { x: number; y: number; h: number }[]>();
      f.cells.forEach((c, i) => {
        if (c.kind !== 'floor' || c.stairs === undefined) return;
        const list = by.get(c.stairs) ?? [];
        list.push({ x: i % f.width, y: Math.floor(i / f.width), h: c.floorHeight });
        by.set(c.stairs, list);
      });
      // The staircase that climbs highest on this floor (it reaches the floor above).
      const best = [...by.values()].sort((a, b) => Math.max(...b.map((s) => s.h)) - Math.max(...a.map((s) => s.h)))[0];
      if (!best) return;
      best.sort((a, b) => a.h - b.h);
      out.push({ floor: k, foot: [best[0].x, best[0].y], top: [best[best.length - 1].x, best[best.length - 1].y] });
    });
    return out;
  });

async function reopen(page: Page, levelId: string) {
  const id = await page.evaluate(() => window.sfm.getProject()!.id);
  await page.getByTestId('save-button').click();
  await expect(page.getByTestId('save-status')).toHaveText('All changes saved');
  await page.reload();
  await expect(page.getByTestId('editor').or(page.getByTestId('home')).first()).toBeVisible({ timeout: 60_000 });
  await page.evaluate(async (pid) => window.sfm.openProject(pid), id);
  await expect(page.getByTestId('editor')).toBeVisible();
  await page.evaluate((lid) => window.sfm.switchMap(lid), levelId);
}

test('Single building: 4 floors from the Generate window, kept, saved, reopened, and climbed in the game', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async () => window.sfm.newProject('Tower test', 'empty'));
  await openTab(page, 'maps');
  await page.getByTestId('generate-map').click();
  await expect(page.getByTestId('gen-summary')).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('gen-structure-building').click();
  await page.getByTestId('gen-floors').getByText('4', { exact: true }).click();
  await page.getByTestId('gen-size').getByText('Medium').click();
  await expect(page.getByTestId('gen-setting-by-structure')).toBeVisible();
  await page.getByTestId('gen-generate').click();
  await expect(page.getByTestId('gen-structure-result')).toContainText('Single building: 4 floors', { timeout: 60_000 });
  await page.getByTestId('gen-keep').click();
  await expect(page.getByTestId('generate-dialog')).toBeHidden({ timeout: 30_000 });
  const levelId = await page.evaluate(() => window.sfm.getLevel()!.id);
  expect(await page.evaluate(() => window.sfm.getLevel()!.floors.length)).toBe(4);

  await reopen(page, levelId);
  expect(await page.evaluate(() => window.sfm.getLevel()!.floors.length)).toBe(4);

  // In the game: from each floor, up its stairs to the next one.
  const steps = await flights(page);
  expect(steps.map((s) => s.floor)).toEqual([0, 1, 2]);
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  for (const s of steps) {
    const reached = await page.evaluate((st) => {
      const play = window.sfm.play;
      play.holdTime(true);
      play.teleport(st.foot[0] + 0.5, st.foot[1] + 0.5, st.floor);
      play.face((Math.atan2(st.top[1] - st.foot[1], st.top[0] - st.foot[0]) * 180) / Math.PI);
      let g = play.state()!;
      for (let t = 0; t < 40 && g.floor <= st.floor; t++) g = play.simulate({ forward: 1 }, 0.1);
      return { floor: g.floor, z: g.z };
    }, s);
    expect(reached.floor, `walking up the stairs from floor ${s.floor + 1}`).toBe(s.floor + 1);
  }
  await page.evaluate(() => window.sfm.play.stop());
  expect(errors).toEqual([]);
});

test('Town and City: made, saved, reopened and started', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async () => window.sfm.newProject('Streets test', 'empty'));
  for (const structure of ['town', 'city'] as const) {
    const made = await page.evaluate(
      (s) => window.sfm.generateMap({ structure: s, size: 'medium', code: `E2E-${s.toUpperCase()}`, theme: 'military' } as never),
      structure,
    );
    expect(made).toBeTruthy();
    const levelId = await page.evaluate(() => window.sfm.getLevel()!.id);
    const before = await page.evaluate(() => ({ floors: window.sfm.getLevel()!.floors.length, w: window.sfm.getLevel()!.width }));
    expect(before.floors).toBeGreaterThanOrEqual(2);
    if (structure === 'city') expect(before.w).toBeGreaterThanOrEqual(80); // a city is Large at least
    await reopen(page, levelId);
    expect(await page.evaluate(() => ({ floors: window.sfm.getLevel()!.floors.length, w: window.sfm.getLevel()!.width }))).toEqual(before);
    expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
    await page.evaluate(() => window.sfm.play.simulate({ forward: 1 }, 1));
    await page.evaluate(() => window.sfm.play.stop());
  }
  expect(errors).toEqual([]);
});

// SET (owner, 2026-12-12: "unable to change the setting when setting it to building"): with Single building picked,
// the settings a building can be made as stay pickable and stay picked through Generate; the others are greyed out
// with the reason on hover; the window says what the map is made as.
test('Single building: a setting it can be made as is picked, kept through Generate; the rest are greyed out', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async () => window.sfm.newProject('Setting test', 'empty'));
  await openTab(page, 'maps');
  await page.getByTestId('generate-map').click();
  await expect(page.getByTestId('gen-summary')).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('gen-structure-building').click();
  for (const s of ['indoor', 'fortress', 'ruins', 'mixed']) await expect(page.getByTestId(`gen-setting-${s}`), s).toBeEnabled();
  for (const s of ['caves', 'wilderness', 'town']) {
    await expect(page.getByTestId(`gen-setting-${s}`), s).toBeDisabled();
    expect(await page.getByTestId(`gen-setting-${s}`).getAttribute('data-tip'), s).toMatch(/\S/);
  }
  await page.getByTestId('gen-setting-fortress').click();
  await expect(page.getByTestId('gen-setting-fortress')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('gen-setting-by-structure')).toContainText('Made as fortress');
  await page.getByTestId('gen-setting-ruins').click();
  await expect(page.getByTestId('gen-setting-ruins')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('gen-setting-fortress')).toHaveAttribute('aria-checked', 'false');
  await page.getByTestId('gen-generate').click();
  await expect(page.getByTestId('gen-structure-result')).toContainText('Single building', { timeout: 60_000 });
  // (Still the one picked after the map is made: the window never quietly puts another back.)
  await expect(page.getByTestId('gen-setting-ruins')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('gen-setting-by-structure')).toContainText('Made as ruins');
  expect(errors).toEqual([]);
});
