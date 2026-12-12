/**
 * DF (owner 2026-12-12: "sometimes it doesn't save difficulty you put it on"). An exported game remembers the
 * difficulty the player picked on the title screen (not only inside a save), shows it again after a reload, plays on it
 * (the live start health is that level's), and a Continue keeps it. Every difficulty is tried.
 */
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { collectErrors } from './helpers';

const OUT = join(process.cwd(), '.agents', 'tidy', 'pw-files');
const DIFFS = ['easy', 'medium', 'hard', 'insane'] as const;

test('an exported game keeps the difficulty the player picked: after a reload, in play, and on Continue', async ({ page, browser }) => {
  test.setTimeout(240_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async () => {
    await window.sfm.newProject('Difficulty Kept', 'starter-room');
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  const startHealth = await page.evaluate(() => {
    const l = window.sfm.getProject()!.settings.difficulty.levels;
    return { easy: l.easy.startHealth, medium: l.medium.startHealth, hard: l.hard.startHealth, insane: l.insane.startHealth };
  });
  const out = await page.evaluate(() => window.sfm.exportGame());
  expect(out, 'export').toBeTruthy();
  mkdirSync(OUT, { recursive: true });
  const file = join(OUT, 'difficulty-kept.html');
  writeFileSync(file, Buffer.from(out!.base64, 'base64'));
  expect(errors).toEqual([]);

  const ctx = await browser.newContext();
  const game: Page = await ctx.newPage();
  const gameErrors = collectErrors(game);
  const open = async () => {
    await game.goto(pathToFileURL(file).href);
    await expect(game.getByTestId('title-screen')).toBeVisible({ timeout: 60_000 });
  };
  await open();
  // A fresh game shows the game's own default.
  await expect(game.getByTestId('title-difficulty-medium')).toHaveAttribute('aria-pressed', 'true');

  for (const d of DIFFS) {
    await open();
    await game.getByTestId(`title-difficulty-${d}`).click();
    // Reload with nothing saved (no game was started): the pick is still there.
    await open();
    for (const o of DIFFS) await expect(game.getByTestId(`title-difficulty-${o}`)).toHaveAttribute('aria-pressed', String(o === d));
    // Start: the live game runs that difficulty (its own start health), not just the label.
    await game.getByTestId('title-new').click();
    await expect.poll(() => game.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
    const st = await game.evaluate(() => window.sfm.play.state()!);
    expect(st.difficulty).toBe(d);
    expect(st.health).toBe(startHealth[d]);
    // Back to the title (reload): the picker and Continue both say the same difficulty.
    await open();
    await expect(game.getByTestId(`title-difficulty-${d}`)).toHaveAttribute('aria-pressed', 'true');
    await game.getByTestId('title-continue').click();
    await expect.poll(() => game.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
    expect((await game.evaluate(() => window.sfm.play.state()!)).difficulty).toBe(d);
  }
  expect(gameErrors).toEqual([]);
  await ctx.close();
});
