/**
 * ENV (owner, 2026-12-13: map, campaign, horde and multiplayer generator overhaul), through the real UI: the Generate
 * window's Describe the map box (the owner's own example sentence sets the choices and makes the map), its Environment
 * section (liquids, pits, underground, players), the line saying what was made, and a kept map keeping its liquids and
 * the levels under it after a save and reload.
 */
import { expect, test, type Page } from '@playwright/test';
import { collectErrors, openTab } from './helpers';

const seg = (page: Page, id: string, label: string | RegExp) => page.getByTestId(id).locator('button[role="radio"]', { hasText: label });

async function waitMade(page: Page): Promise<void> {
  await expect(page.getByTestId('gen-generate')).toHaveText(/^\s*Generate\s*$/, { timeout: 180_000 });
  await expect(page.getByTestId('gen-summary')).toBeVisible();
}
const levelFacts = (page: Page) =>
  page.evaluate(() => {
    const lv = window.sfm.getLevel()!;
    const cells = lv.floors.flatMap((f) => f.cells);
    return {
      floors: lv.floors.length,
      below: lv.floors.filter((f) => f.elevation < 0).length,
      water: cells.filter((c) => c.kind === 'floor' && c.water).length,
      hazard: cells.filter((c) => c.kind === 'floor' && c.hazard && c.hazard !== 'none').length,
    };
  });

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(() => localStorage.setItem('sfm.play.touch', 'off'));
});

test('Describe the map: the owner example sets size, floors, underground, liquids and pits, and the map is made with them', async ({ page }) => {
  test.setTimeout(600_000);
  const errors = collectErrors(page);
  await page.evaluate(async () => window.sfm.newProject('Describe generator', 'empty'));
  await expect(page.getByTestId('editor')).toBeVisible();
  await openTab(page, 'maps');
  await page.getByTestId('generate-map').click();
  await expect(page.getByTestId('generate-dialog')).toBeVisible();
  await waitMade(page);
  // The Environment section is there with its defaults: some liquids, no pits, nothing underground.
  await expect(seg(page, 'gen-liquids', 'Some')).toHaveAttribute('aria-checked', 'true');
  await expect(seg(page, 'gen-pits', 'Off')).toHaveAttribute('aria-checked', 'true');
  await expect(seg(page, 'gen-underground', 'Off')).toHaveAttribute('aria-checked', 'true');
  // UPF: new maps get whole upper floors; a first map is Large.
  await expect(seg(page, 'gen-upper', 'Whole floors')).toHaveAttribute('aria-checked', 'true');
  await expect(seg(page, 'gen-size', 'Large')).toHaveAttribute('aria-checked', 'true');

  await page
    .getByTestId('gen-describe')
    .fill(
      'Generate a massive five-floor corporate skyscraper with underground laboratories, flooded maintenance corridors, toxic waste pits, rooftop access, and interconnected office floors.',
    );
  await page.getByTestId('gen-describe-read').click();
  const understood = page.getByTestId('gen-understood');
  await expect(understood).toContainText('Floors: 5');
  await expect(understood).toContainText('Underground');
  await expect(understood).toContainText('toxic waste');
  await expect(understood).toContainText('Pits');
  await waitMade(page);
  // The choices below follow the description.
  await expect(page.getByTestId('gen-structure-building')).toHaveAttribute('aria-checked', 'true');
  await expect(seg(page, 'gen-pits', 'Some')).toHaveAttribute('aria-checked', 'true');
  await expect(seg(page, 'gen-underground', 'Basement')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('gen-liquid-toxic')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('gen-failed')).toHaveCount(0);
  const made = (await page.getByTestId('gen-env-result').textContent()) ?? '';
  // (The notes line is there only when a map has notes: read it only then, or the read waits out the whole test.)
  const notes = (await page.getByTestId('gen-env-notes').count()) ? await page.getByTestId('gen-env-notes').textContent() : '';
  console.log('made:', made, '| notes:', notes);
  expect(made).toMatch(/Liquids:|pit|Under the map/);

  await page.getByTestId('gen-keep').click();
  await expect(page.getByTestId('generate-dialog')).toHaveCount(0);
  const kept = await levelFacts(page);
  console.log('kept map:', JSON.stringify(kept));
  expect(kept.floors).toBeGreaterThanOrEqual(5);
  expect(kept.water + kept.hazard).toBeGreaterThan(0);

  // A save and reload keeps the floors, the levels under the map and the liquids.
  const keptId = await page.evaluate(() => window.sfm.getLevel()!.id);
  expect(await page.evaluate(() => window.sfm.save())).toBe(true);
  await page.reload();
  await expect(page.getByTestId('editor')).toBeVisible({ timeout: 60_000 });
  const after = await page.evaluate((id) => {
    const lv = window.sfm.getProject()!.levels.find((l) => l.id === id)!;
    const cells = lv.floors.flatMap((f) => f.cells);
    return {
      floors: lv.floors.length,
      below: lv.floors.filter((f) => f.elevation < 0).length,
      water: cells.filter((c) => c.kind === 'floor' && c.water).length,
      hazard: cells.filter((c) => c.kind === 'floor' && c.hazard && c.hazard !== 'none').length,
    };
  }, keptId);
  expect(after).toEqual(kept);
  expect(errors).toEqual([]);
});

test('versus maps: Players is offered and Underground is not; deathmatch with liquids passes', async ({ page }) => {
  test.setTimeout(400_000);
  const errors = collectErrors(page);
  await page.evaluate(async () => window.sfm.newProject('Versus generator', 'empty'));
  await expect(page.getByTestId('editor')).toBeVisible();
  await openTab(page, 'maps');
  await page.getByTestId('generate-map').click();
  await expect(page.getByTestId('generate-dialog')).toBeVisible();
  await waitMade(page);
  await seg(page, 'gen-mode', /^Deathmatch$/).click();
  await expect(page.getByTestId('gen-players')).toBeVisible();
  await expect(page.getByTestId('gen-underground')).toHaveCount(0);
  await expect(page.getByTestId('gen-upper')).toHaveCount(0);
  await page.getByTestId('gen-players').selectOption('8');
  await page.getByTestId('gen-generate').click();
  await waitMade(page);
  await expect(page.getByTestId('gen-failed')).toHaveCount(0);
  // Back to a campaign: Underground is offered again and Players is not.
  await seg(page, 'gen-mode', 'Campaign').click();
  await expect(page.getByTestId('gen-underground')).toBeVisible();
  await expect(page.getByTestId('gen-players')).toHaveCount(0);
  expect(errors).toEqual([]);
});
