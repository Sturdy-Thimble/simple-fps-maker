/**
 * SV (owner, 2026-12-12): saved games in the editor's Playtest and in an exported game opened offline: the quicksave
 * kept after closing and reopening the page, six manual slots with overwrite asked first, a damaged slot flagged, two
 * different exported games keeping their own saves, the Saving rule, and health never above 133.
 */
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { collectErrors } from './helpers';

const state = (p: Page) => p.evaluate(() => window.sfm.play.state()!);

async function makeProject(page: Page, name: string): Promise<string> {
  await page.evaluate(async (n) => {
    const sfm = window.sfm;
    await sfm.newProject(n, 'empty');
    sfm.createRoom(4, 4, 20, 10, { roomHeight: 32 });
    sfm.placePlayerStart(6, 8, 0);
    sfm.placeThing(20, 8, 'exit');
  }, name);
  await expect(page.getByTestId('editor')).toBeVisible();
  await page.evaluate(() => window.sfm.save());
  return page.evaluate(() => window.sfm.getProject()!.id);
}

async function openEditor(page: Page): Promise<void> {
  await page.addInitScript(() => localStorage.setItem('sfm.play.touch', 'off'));
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor')).first()).toBeVisible({ timeout: 60_000 });
}

async function playtest(page: Page): Promise<void> {
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
}

/** Put a raw record into a slot, as damaged storage would hold it. */
async function rawSlot(page: Page, key: string, text: string): Promise<void> {
  await page.evaluate(
    ({ key, text }) =>
      new Promise<void>((done, fail) => {
        const r = indexedDB.open('sfm-game-saves', 1);
        r.onupgradeneeded = () => r.result.createObjectStore('slots', { keyPath: 'key' });
        r.onerror = () => fail(r.error);
        r.onsuccess = () => {
          const db = r.result;
          const tx = db.transaction('slots', 'readwrite');
          tx.objectStore('slots').put({ key, z: 'none', text });
          tx.oncomplete = () => {
            db.close();
            done();
          };
          tx.onerror = () => fail(tx.error);
        };
      }),
    { key, text },
  );
}

async function exportHtml(page: Page, title: string): Promise<string> {
  const out = test.info().outputPath('exports');
  mkdirSync(out, { recursive: true });
  await page.getByTestId('export-button').click();
  await expect(page.getByTestId('export-dialog')).toBeVisible();
  await page.getByTestId('export-title').fill(title);
  await page.getByTestId('export-title').blur();
  await page.getByTestId('export-platform-html').click();
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 120_000 }), page.getByTestId('export-go').click()]);
  const file = resolve(out, `${title.replace(/\W+/g, '-')}-${Date.now()}.html`);
  await download.saveAs(file);
  await expect(page.getByTestId('export-done')).toContainText('Saved');
  await page.keyboard.press('Escape');
  return file;
}

test('Playtest: F5 keeps the game after the page is closed and opened again; F9 brings it back', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await openEditor(page);
  const id = await makeProject(page, 'Saves Playtest');
  await playtest(page);
  await page.evaluate(() => {
    window.sfm.play.holdTime(true);
    window.sfm.play.teleport(14.5, 9.5);
    window.sfm.play.setCondition(57);
  });
  await page.keyboard.press('F5');
  await expect(page.getByTestId('play-message')).toContainText('Game saved');
  const saved = await state(page);

  // Closed and opened again.
  await page.reload();
  await expect(page.getByTestId('editor').or(page.getByTestId('home')).first()).toBeVisible({ timeout: 60_000 });
  await page.evaluate(async (pid) => window.sfm.openProject(pid), id);
  await expect(page.getByTestId('editor')).toBeVisible();
  await playtest(page);
  const fresh = await state(page);
  expect(Math.hypot(fresh.x - saved.x, fresh.y - saved.y)).toBeGreaterThan(3);
  expect(fresh.health).toBe(100);
  await page.keyboard.press('F9');
  await expect(page.getByTestId('play-message')).toContainText('Game loaded');
  const back = await state(page);
  expect(Math.hypot(back.x - saved.x, back.y - saved.y)).toBeLessThan(0.3);
  expect(back.health).toBe(57);
  // The pause menu's Load game lists it in the quicksave's own slot; the manual slots are empty.
  await page.keyboard.press('Escape');
  await page.getByTestId('play-load-game').click();
  await expect(page.getByTestId('save-slot-quick')).toHaveAttribute('data-state', 'ok');
  await expect(page.getByTestId('save-slot-quick-info')).toContainText('Playtest');
  await expect(page.getByTestId('save-slot-slot-1')).toHaveAttribute('data-state', 'empty');
  expect(errors).toEqual([]);
});

test('Playtest: six manual slots: save, overwrite only after asking, load; a damaged slot is flagged, not hidden', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await openEditor(page);
  const id = await makeProject(page, 'Saves Slots');
  await playtest(page);
  await page.evaluate(() => {
    window.sfm.play.holdTime(true);
    window.sfm.play.teleport(10.5, 9.5);
    window.sfm.play.setCondition(80);
  });
  await page.keyboard.press('Escape');
  await page.getByTestId('play-save-game').click();
  await expect(page.getByTestId('save-slots').locator('li')).toHaveCount(6);
  await page.getByTestId('save-slot-slot-1-save').click();
  await expect(page.getByTestId('saves-status')).toContainText('Saved in Slot 1');
  await expect(page.getByTestId('save-slot-slot-1')).toHaveAttribute('data-state', 'ok');
  await expect(page.getByTestId('save-slot-slot-1-info')).toContainText('health 80');
  await page.getByTestId('save-close').click();
  await page.getByTestId('play-resume').click();

  // Changed, then saved over slot 1: asked first; Cancel keeps the old save.
  await page.evaluate(() => {
    window.sfm.play.teleport(17.5, 6.5);
    window.sfm.play.setCondition(40);
  });
  await page.keyboard.press('Escape');
  await page.getByTestId('play-save-game').click();
  await page.getByTestId('save-slot-slot-1-save').click();
  await expect(page.getByTestId('save-confirm')).toBeVisible();
  await page.getByTestId('save-confirm-no').click();
  await expect(page.getByTestId('save-confirm')).toHaveCount(0);
  await expect(page.getByTestId('save-slot-slot-1-info')).toContainText('health 80');
  await page.getByTestId('save-slot-slot-1-save').click();
  await page.getByTestId('save-confirm-yes').click();
  await expect(page.getByTestId('saves-status')).toContainText('Saved in Slot 1');
  await expect(page.getByTestId('save-slot-slot-1-info')).toContainText('health 40');
  // Another slot is untouched by it, and the quicksave slot is not offered for Save game.
  await page.getByTestId('save-slot-slot-2-save').click();
  await expect(page.getByTestId('save-slot-slot-2')).toHaveAttribute('data-state', 'ok');
  await expect(page.getByTestId('save-slot-quick')).toHaveCount(0);
  await page.getByTestId('save-close').click();
  await page.getByTestId('play-resume').click();

  // Somewhere else, then Load game from slot 1.
  await page.evaluate(() => {
    window.sfm.play.teleport(7.5, 7.5);
    window.sfm.play.setCondition(99);
  });
  await page.keyboard.press('Escape');
  await page.getByTestId('play-load-game').click();
  await page.getByTestId('save-slot-slot-1-load').click();
  await expect(page.getByTestId('play-message')).toContainText('Game loaded');
  const s = await state(page);
  expect(s.health).toBe(40);
  expect(Math.hypot(s.x - 17.5, s.y - 6.5)).toBeLessThan(0.3);

  // A damaged slot and one from a newer version: flagged with why, never loaded, never thrown away.
  await rawSlot(page, `editor/${id}/slot-3`, '{"format":"sfm-game-save","version":1,"game":');
  await rawSlot(page, `editor/${id}/slot-4`, JSON.stringify({ format: 'sfm-game-save', version: 99, game: { id, title: 'x' }, label: { map: 'Hall' } }));
  await page.keyboard.press('Escape');
  await page.getByTestId('play-load-game').click();
  await expect(page.getByTestId('save-slot-slot-3')).toHaveAttribute('data-state', 'corrupt');
  await expect(page.getByTestId('save-slot-slot-3-info')).toContainText('Damaged');
  await expect(page.getByTestId('save-slot-slot-3-load')).toHaveCount(0);
  await expect(page.getByTestId('save-slot-slot-4')).toHaveAttribute('data-state', 'newer');
  await expect(page.getByTestId('save-slot-slot-4-info')).toContainText('newer version');
  // Deleting asks first.
  await page.getByTestId('save-slot-slot-3-delete').click();
  await expect(page.getByTestId('save-confirm')).toContainText('Delete Slot 3');
  await page.getByTestId('save-confirm-yes').click();
  await expect(page.getByTestId('save-slot-slot-3')).toHaveAttribute('data-state', 'empty');
  await expect(page.getByTestId('save-slot-slot-1')).toHaveAttribute('data-state', 'ok');
  expect(errors).toEqual([]);
});

test('Saving rule "checkpoints only": no quicksave, no Save game, and the keys say why', async ({ page }) => {
  const errors = collectErrors(page);
  await openEditor(page);
  await makeProject(page, 'Saves Rule');
  await page.evaluate(() => window.sfm.setGameSettings({ saving: 'checkpoints' } as never));
  expect(await page.evaluate(() => window.sfm.gameSettings().saving)).toBe('checkpoints');
  await playtest(page);
  await page.keyboard.press('F5');
  await expect(page.getByTestId('play-message')).toContainText('checkpoints only');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('play-saves-off')).toBeVisible();
  await expect(page.getByTestId('play-save-game')).toHaveCount(0);
  await expect(page.getByTestId('play-quicksave')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('exported games, offline: the quicksave is kept after closing; Load game on the title screen; two games never share saves', async ({ browser }) => {
  test.setTimeout(240_000);
  const ctx = await browser.newContext({ acceptDownloads: true });
  const page = await ctx.newPage();
  await openEditor(page);
  await makeProject(page, 'Saves Game One');
  const one = await exportHtml(page, 'Saves Game One');
  await makeProject(page, 'Saves Game Two');
  const two = await exportHtml(page, 'Saves Game Two');
  await ctx.close();

  const off = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await off.setOffline(true);
  await off.addInitScript(() => localStorage.setItem('sfm.play.touch', 'off'));
  const start = async (file: string): Promise<Page> => {
    const g = await off.newPage();
    await g.goto(pathToFileURL(file).href);
    await expect(g.getByTestId('title-screen')).toBeVisible({ timeout: 60_000 });
    return g;
  };
  // Game one: play, F5, close the page.
  let g = await start(one);
  const errors = collectErrors(g);
  await expect(g.getByTestId('title-load-game')).toHaveCount(0);
  await g.getByTestId('title-new').click();
  await expect.poll(() => g.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  await g.evaluate(() => {
    window.sfm.play.holdTime(true);
    window.sfm.play.teleport(15.5, 9.5);
    window.sfm.play.setCondition(61);
  });
  await g.keyboard.press('F5');
  await expect(g.getByTestId('play-message')).toContainText('Game saved');
  expect(errors).toEqual([]);
  await g.close();

  // Opened again: Load game on the title screen puts the player back.
  g = await start(one);
  const errors2 = collectErrors(g);
  await expect(g.getByTestId('title-load-game')).toBeVisible();
  await g.getByTestId('title-load-game').click();
  await expect(g.getByTestId('save-slot-quick')).toHaveAttribute('data-state', 'ok');
  await g.getByTestId('save-slot-quick-load').click();
  await expect.poll(() => g.evaluate(() => window.sfm.play.state()?.health ?? 0)).toBe(61);
  const s = await state(g);
  expect(Math.hypot(s.x - 15.5, s.y - 9.5)).toBeLessThan(0.3);
  expect(errors2).toEqual([]);
  await g.close();

  // Game two (same browser, same file:// storage): no saves of its own, and game one's are not offered.
  const g2 = await start(two);
  const errors3 = collectErrors(g2);
  await expect(g2.getByTestId('title-new')).toBeVisible();
  await expect(g2.getByTestId('title-load-game')).toHaveCount(0);
  await g2.getByTestId('title-new').click();
  await expect.poll(() => g2.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  await g2.keyboard.press('F9');
  await expect(g2.getByTestId('play-message')).toContainText('Nothing saved yet');
  await g2.keyboard.press('Escape');
  await g2.getByTestId('play-load-game').click();
  await expect(g2.getByTestId('save-slot-quick')).toHaveAttribute('data-state', 'empty');
  expect(errors3).toEqual([]);
  await off.close();
});

test('health never goes above 133 in play: setCondition(200), a mega health and a health pack', async ({ page }) => {
  const errors = collectErrors(page);
  await openEditor(page);
  await makeProject(page, 'Health Cap');
  await page.evaluate(() => {
    window.sfm.placeThing(10, 8, 'power_mega');
    window.sfm.placeThing(13, 8, 'pickup_health');
  });
  await playtest(page);
  const s = await page.evaluate(() => {
    const p = window.sfm.play;
    p.holdTime(true);
    p.setCondition(200);
    const set = p.state()!.health;
    p.setCondition(50);
    p.teleport(10.5, 8.5);
    p.simulate({}, 0.3);
    const mega = p.state()!.health;
    p.setCondition(125);
    p.teleport(13.5, 8.5);
    p.simulate({}, 0.3);
    return { set, mega, pack: p.state()!.health };
  });
  expect(s).toEqual({ set: 133, mega: 133, pack: 133 });
  await expect(page.getByTestId('play-health')).toContainText('133');
  expect(errors).toEqual([]);
});
