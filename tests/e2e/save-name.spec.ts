/**
 * SAVE (owner, 2026-12-12: "When a user changes the game or project name and saves it, the saved file can continue
 * using the default name 'My Game' ... backing up the project can cause the correct name to be preserved, while an
 * ordinary save does not"): the game's name and the project's stay together through Save, reopening, Backup, renaming
 * and Save As; a project saved before the fix with "My Game" and its own game title is saved by its title.
 */
import { expect, test, type Page } from '@playwright/test';
import { collectErrors } from './helpers';

test.setTimeout(180_000);

const names = (page: Page) => page.evaluate(() => window.sfm.listProjects().map((p) => p.name));
const current = (page: Page) => page.evaluate(() => ({ name: window.sfm.getProject()!.name, title: window.sfm.getProject()!.settings.title }));

async function reopen(page: Page, id: string) {
  await page.reload();
  await expect(page.getByTestId('editor').or(page.getByTestId('home')).first()).toBeVisible({ timeout: 60_000 });
  await page.evaluate(async (pid) => window.sfm.openProject(pid), id);
  await expect(page.getByTestId('editor')).toBeVisible();
}

test('the game name and the project name stay together: Save, reopen, Backup, rename, Save As', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async () => window.sfm.newProject('My Game', 'starter-room'));
  await expect(page.getByTestId('editor')).toBeVisible();

  // Change the game's name where creators do (Map properties → Game title), then an ordinary Save.
  const box = page.getByTestId('prop-game-title');
  await box.fill('Projectile Fest');
  await box.press('Enter');
  await page.getByTestId('save-button').click();
  await expect.poll(() => current(page)).toEqual({ name: 'Projectile Fest', title: 'Projectile Fest' });
  await expect(page.locator('.tb-project-name')).toHaveText('Projectile Fest');
  await expect.poll(() => names(page)).toContain('Projectile Fest');
  expect(await names(page)).not.toContain('My Game');
  // The backup file is named the same, without needing a backup first.
  expect((await page.evaluate(() => window.sfm.backupFile())).name).toBe('Projectile Fest.sfm');

  // Reopened: still that name.
  const id = await page.evaluate(() => window.sfm.getProject()!.id);
  await reopen(page, id);
  expect(await current(page)).toEqual({ name: 'Projectile Fest', title: 'Projectile Fest' });

  // Renamed again with the name at the top right, saved again.
  await page.locator('.tb-project-name').click();
  await page.getByRole('dialog').locator('input.text-input').fill('Projectile Fest II');
  await page.getByTestId('prompt-ok').click();
  await page.getByTestId('save-button').click();
  await expect.poll(() => names(page)).toContain('Projectile Fest II');
  expect(await current(page)).toEqual({ name: 'Projectile Fest II', title: 'Projectile Fest II' });

  // Save As: a separate project; the original is still there, as it was.
  await page.getByTestId('save-as-button').click();
  await page.getByRole('dialog').locator('input.text-input').fill('PF Demo');
  await page.getByTestId('prompt-ok').click();
  await expect.poll(() => current(page)).toEqual({ name: 'PF Demo', title: 'PF Demo' });
  const after = await names(page);
  expect(after).toContain('PF Demo');
  expect(after).toContain('Projectile Fest II');
  expect(after.filter((n) => n === 'PF Demo')).toHaveLength(1);

  // Backup, then restore it (Open → Import): the restored project keeps the name.
  const backup = await page.evaluate(() => window.sfm.backupFile());
  expect(backup.name).toBe('PF Demo.sfm');
  const restored = await page.evaluate(async (b64) => window.sfm.importBackup(b64), backup.base64);
  expect(restored).toBeTruthy();
  await expect(page.getByTestId('editor')).toBeVisible();
  expect((await current(page)).title).toBe('PF Demo');
  expect((await current(page)).name).toMatch(/^PF Demo/);

  // The exported game is named after it too.
  const game = await page.evaluate(async () => (await window.sfm.exportGame())?.name ?? null);
  expect(game).toBe('PF Demo.html');
  expect(errors).toEqual([]);
});
