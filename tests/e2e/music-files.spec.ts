/**
 * MX (owner, 2026-12-12): music of your own and music in the new styles, in a real browser.
 * - Your own files: a WAV used on a map from the Music window, the file replaced by an OGG (undo and redo), an MP3 on a
 *   second map; saved, the page reloaded, each map still has its own music and plays its own file; the export carries
 *   both files.
 * - A tune in a new style, shaped in the maker (techno blended with metal, melody, drive, sections): used on the map,
 *   heard, its layers made in the game, kept through a reload, and played by the exported game.
 * The MP3 and OGG are short sine tones made for this test with ffmpeg (original, no licence needed).
 */
import { expect, test, type Page } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { collectErrors, newProject } from './helpers';
import { fileBytes, inside, openGame, untilPlaying } from './qa-save-helpers';

// 1.5 s of 440 Hz, MPEG-1 layer III, 22.05 kHz mono.
const MP3_B64 =
  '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' +
  'wykFAcwcHQYCK3RYlmTdGYdFBigtzVY0UKxYNmTA+Fw53Qgu//MyxOoPoPoUAP6EZDJoA3aBjgNi0nRFjFmDsAxoN/BuFbSCIm6YxofKLwZXyfcnzA0H0Qo5RJEB+XGem6aYypDCAlAnia/qZBrLdM' +
  'niiv/zMMTtDSBOHWrn9EBGJoXWLzP/LCYkGmBU9//ofgNKDsGjwlGHvEp0GnhvxEeBVwM9AlOg0eBYOrOiIseErhCCqg6JVuLVA0sNFvWCqv/zMMT5ExhWOH9eEAAOlfh1YaUqTEFNRTMuMTAwqqqq' +
  'qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqv/zMsTtHsGWdPGckACqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq' +
  'qqqqqqqqqqqqqqqqr/8zDEtA3IBVwLwBgAqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqo=';
// 2.5 s of 550 Hz, Ogg Vorbis, 22.05 kHz mono.
const OGG_B64 =
  'T2dnUwACAAAAAAAAAABukFp8AAAAAKUEhBMBHgF2b3JiaXMAAAAAASJWAAAAAAAAwF0AAAAAAACqAU9nZ1MAAAAAAAAAAAAAbpBafAEAAABIKIjlDj7///////////////+aA3ZvcmJpcwwAAABMYX' +
  'ZmNjMuMS4xMDIBAAAAHgAAAGVuY29kZXI9TGF2YzYzLjEuMTAyIGxpYnZvcmJpcwEFdm9yYmlzIkJDVgEACAAAgCAKGcaA0JBVAAAQAABCiEbGUKeUBJeChRBHxFCHkPNQaukgeEphyZj0FGsQQgjf' +
  'e8+99957IDRkFQAABABAGAUOYuAxCUIIoRjFCVGcKQhCCGE5CZZyHjoJQvcghBAu595y7r33HggNWQUAAAIAMAghhBBCCCGEEEIKKaUUUooppphiyjHHHHPMMcgggww66KSTTjKppJOOMsmoo9RaSi' +
  '3FFFNsucVYa60159xrUMoYY4wxxhhjjDHGGGOMMcYIQkNWAQAgAACEQQYZZBBCCCGFFFKKKaYcc8wxx4DQkFUAACAAgAAAAABHkRTJkRzJkSRJsiRL0iTP8izP8ixPEzVRU0VVdVXbtX3bl33bd3XZ' +
  't33ZdnVZl2VZd21bl3VX13Vd13Vd13Vd13Vd13Vd13UgNGQVACABAKAjOY4jOY4jOZIjKZIChIasAgBkAAAEAOAojuI4kiM5lmNJlqRJmuVZnuVpniZqogeEhqwCAAABAAQAAAAAAKAoiuIojiNJlq' +
  'VpmuepniiKpqqqommqqqqapmmapmmapmmapmmapmmapmmapmmapmmapmmapmmapmmaQGjIKgBAAgBAx3Ecx1Ecx3EcyZEkCQgNWQUAyAAACADAUBRHkRzLsSTN0izP8jTRMz1XlE3d1FUbCA1ZBQAA' +
  'AgAIAAAAAADA8RzP8RxP8iTP8hzP8SRP0jRN0zRN0zRN0zRN0zRN0zRN0zRN0zRN0zRN0zRN0zRN0zRN0zRN0zRN04DQkFUAAAIAACCIQoYxIDRkFQAABACAEKKRMdQpJcGlYCHEETHUIeQ8lFo6CJ' +
  '5SWDImPcUahBDC995z7733HggNWQUAAAEAEEaBgxh4TIIQQihGcUIUZwqCEEJYToKlnIdOgtA9CCGEy7m3nHvvvQdCQ1YBAIAAAAxCCCGEEEIIIYSQQkophZRiiimmmHLMMccccwwyyCCDDjrppJNM' +
  'Kumko0wy6ii1llJLMcUUW24x1lprzTn3GpQyxhhjjDHGGGOMMcYYY4wxgtCQVQAACAAAYZBBBhmEEEJIIYWUYoopxxxzzDEgNGQVAAAIACAAAADAUSRFciRHciRJkizJkjTJszzLszzL00RN1FRRVV' +
  '3Vdm3f9mXf9l1d9m1ftl1d1mVZ1l3b1mXd1XVd13Vd13Vd13Vd13Vd13UdCA1ZBQBIAADoSI7jSI7jSI7kSIqkAKEhqwAAGQAAAQA4iqM4juRIjuVYkiVpkmZ5lmd5mqeJmugBoSGrAABAAAABAAAA' +
  'AAAoiqI4iuNIkmVpmuZ5qieKoqmqqmiaqqqqpmmapmmapmmapmmapmmapmmapmmapmmapmmapmmapmmaJhAasgoAkAAA0HEcx3EUx3EcR3IkSQJCQ1YBADIAAAIAMBTFUSTHcixJszTLszxN9EzPFW' +
  'VTN3XVBkJDVgEAgAAAAgAAAAAAcDzHczzHkzzJszzHczzJkzRN0zRN0zRN0zRN0zRN0zRN0zRN0zRN0zRN0zRN0zRN0zRN0zRN0zRN0zQgNGQlAAAEAIAgx7SDJAmEoILkGcQcxKQZhaCC5DoGJcXk' +
  'IaegYuQ5yZhB5ILSRaYiCA1ZEQBEAQAAxiDGEHPIOSelkxQ556R0UhoIoaWOUmeptFpizCiV2lKtDYSOUkgto1RiLa121EqtJbYCAAACHAAAAiyEQkNWBABRAACEMUgppBRijDnIHESMMegYZIYxBi' +
  'FzTkHHHIVUKgcddVBSwxhzjkGooINUOkeVg1BSR50AAIAABwCAAAuh0JAVAUCcAIBBkjTN0jTPszTP8zxRVFVPFFXVEj3T9ExTVT3TVFVTNWVXVE1ZtjzRND3TVFXPNFVVNFXZNU3VdT1VtWXTVXVZ' +
  'dFXddm3Zt11ZFm5PVWVbVF1bN1VX1lVZtn1Xtm1fEkVVFVXVdT1VdV3VdXXbdF1d91RVdk3XlWXTdW3ZdWVbV2VZ+DVVlWXTdW3ZdF3ZdmVXt1VZ1m3RdX1dlWXhN2XZ92Vb131Zt5VhdF3bV2VZ90' +
  '1ZFn7ZloXd1XVfmERRVT1VlV1RVV3XdF1bV13XtjXVlF3TdW3ZVF1ZVmVZ911X1nVNVWXZlGXbNl1XllVZ9nVXlnVbdF1dN2VZ+FVX1nVXt41jtm1fGF1X901Z1n1VlnVf1nVhmHXb1zVV1X1Tdn3h' +
  'dGVd2H3fGGZdF47PdX1flW3hWGXZ+HXhF5Zb14Xfc11fV23ZGFbZNobd941h9n3jWHXbGGZbN7q6Thh+YThu3ziqti10dVtYXt026sZPuI3fqKmqr5uua/ymLPu6rNvCcPu+cnyu6/uqLBu/KtvCb+' +
  'u6cuy+T/lc1xdWWRaG1ZaFYdZ1YdmFYanaujK8um8cr60rw+0Ljd9XhqptG8ur28Iw+7bw28JvHLuxMwYAAAw4AAAEmFAGCg1ZEQDECQBYJMnzLMsSRcuyRFE0RVUVRVFVLU0zTU3zTFPTPNM0TVN1' +
  'RdNUXUvTTFPzNNPUPM00TdV0VdM0ZVM0Tdc1VdN2RVWVZdWVZVl1XV0WTdOVRdV0ZdNUXVl1XVdWXVeWJU0zTc3zTFPzPNM0VdOVTVN1XcvzVFPzRNP1RFFVVVNVXVNVZVfzPFP1RE81PVFUVdM1Zd' +
  'VUVVk2VdOWTVOVZdNVbdlVZVeWXdm2TVWVZVM1Xdl0Xdd2Xdd2XdkVdknTTFPzPNPUPE81TVN1XVNVXdnyPNX0RFFVNU80VVVVXdc0VVe2PM9UPVFUVU3UVNN0XVlWVVNWRdW0ZVVVddk0VVl2Zdm2' +
  'XdV1ZVNVXdlUXVk2VVN2XVe2ubIqq55pyrKpqrZsqqrsyrZt667r6raomrJrmqpsq6qqu7Jr674sy7Ysqqrrmq4qy6aqyrYsy7ouy7awq65r26bqyrory3RZtV3f9m266rq2r8qur7uybOuu7eqybt' +
  'u+75mmLJuqKdumqsqyLLu2bcuyL4ym6dqmq9qyqbqy7bqursuybNuiacqyqbqubaqmLMuybPuyLNu26sq67Nqy7buuLNuybQu77Aqzr7qyrbuybQurq9q27Ns+W1d1VQAAwIADAECACWWg0JCVAEAU' +
  'AABgDGOMQWiUcs45CI1SzjkHIXMOQgipZM5BCKGkzDkIpaSUOQehlJRCCKWk1FoIoZSUWisAAKDAAQAgwAZNicUBCg1ZCQCkAgAYHEfTTNN1ZdkYFssSRVWVZds2hsWyRFFVZdm2hWMTRVWVZdvWdT' +
  'RRVFVZtm3dV45TVWXZtn1dODJVVZZtW9d9I1WWbVvXhaGSKsu2beu+UUm2bV03huOoJNu27vu+cSzxhaGwLJXwlV84KoEAAPAEBwCgAhtWRzgpGgssNGQlAJABAAAYpJRRSimjlFJKKcaUUowJAAAY' +
  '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';

/** A mono 16-bit WAV of a tone. */
function wav(seconds: number, freq = 330): Buffer {
  const rate = 8000;
  const n = Math.round(seconds * rate);
  const b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0);
  b.writeUInt32LE(36 + n * 2, 4);
  b.write('WAVE', 8);
  b.write('fmt ', 12);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate * 2, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36);
  b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin((2 * Math.PI * freq * i) / rate) * 8000), 44 + i * 2);
  return b;
}

/** Every looping sound the page starts, by its length in seconds (a music file plays as one looping buffer). */
async function noteLoops(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (this: AudioBufferSourceNode, ...a: Parameters<AudioBufferSourceNode['start']>) {
      const w = window as unknown as { loops?: number[] };
      if (this.loop && this.buffer) (w.loops ??= []).push(this.buffer.duration);
      return start.apply(this, a);
    };
  });
}
const loops = (page: Page) => page.evaluate(() => (window as unknown as { loops?: number[] }).loops ?? []);
const clearLoops = (page: Page) => page.evaluate(() => ((window as unknown as { loops?: number[] }).loops = []));
const near = (xs: number[], s: number) => xs.some((x) => Math.abs(x - s) < 0.12);

const mapMusic = (page: Page, levelId?: string) =>
  page.evaluate((lid) => {
    const p = window.sfm.getProject()!;
    const l = lid ? p.levels.find((x) => x.id === lid)! : window.sfm.getLevel()!;
    const a = p.assets.find((x) => x.id === l.environment.music);
    return a ? { id: a.id, name: a.name, kind: a.kind, mime: a.mime, file: a.file ?? null, duration: a.duration ?? null, recipe: a.recipe ?? null } : null;
  }, levelId);
const soundCount = (page: Page) => page.evaluate(() => window.sfm.getProject()!.assets.filter((a) => a.kind === 'sound').length);

async function choose(page: Page, button: string, file: { name: string; mimeType: string; buffer: Buffer }): Promise<void> {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByTestId(button).click()]);
  await chooser.setFiles(file);
}

/** Reload the page (memory gone) and open the saved project again (the app may already have reopened it). */
async function reopen(page: Page): Promise<void> {
  const id = await page.evaluate(() => window.sfm.getProject()!.id);
  await page.reload();
  await expect(page.getByTestId('editor').or(page.getByTestId('home')).first()).toBeVisible({ timeout: 60_000 });
  await page.evaluate(async (pid) => window.sfm.openProject(pid), id);
  await expect(page.getByTestId('editor')).toBeVisible();
  expect(await page.evaluate(() => window.sfm.getProject()!.id)).toBe(id);
}

async function playMap(page: Page, levelId: string): Promise<number[]> {
  await page.evaluate((id) => window.sfm.switchMap(id), levelId);
  await clearLoops(page);
  expect(await page.evaluate(() => window.sfm.play.start(20_000))).toBe(true);
  await expect
    .poll(() => page.evaluate(() => [window.sfm.play.state()!.audio.music, window.sfm.play.state()!.audio.musicLayer]), { timeout: 20_000 })
    .toEqual(['playing', -1]);
  const heard = await loops(page);
  await page.evaluate(() => window.sfm.play.stop());
  return heard;
}

test('your own music files: a WAV from the Music window, replaced by an OGG, an MP3 on another map; saved, reloaded, each map plays its own', async ({
  page,
}, info) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  await noteLoops(page);
  await page.goto('/');
  await newProject(page, 'MX Own Music', 'starter-room');
  const m1 = await page.evaluate(() => window.sfm.getLevel()!.id);

  // Map 1: a WAV of your own, from the Music window's strip.
  await page.getByTestId('prop-music-browse').click();
  const dialog = page.getByTestId('music-dialog');
  await expect(dialog).toBeVisible();
  await expect(page.getByTestId('music-replace-file')).toHaveCount(0);
  await choose(page, 'music-own-file', { name: 'Theme One.wav', mimeType: 'audio/wav', buffer: wav(0.6) });
  await expect.poll(() => mapMusic(page)).toMatchObject({ name: 'Theme One', kind: 'sound', mime: 'audio/wav' });
  await expect(page.getByTestId('music-now-map')).toContainText('Theme One');
  await expect(page.getByTestId('music-now-map')).toContainText('(a sound file)');
  await expect(page.getByTestId('music-note')).toContainText('now plays on this map');
  const wavMusic = (await mapMusic(page))!;
  // One undo step: the sound and the map's music go together, and come back together.
  await page.evaluate(() => window.sfm.undo());
  expect([await mapMusic(page), await soundCount(page)]).toEqual([null, 0]);
  await page.evaluate(() => window.sfm.redo());
  expect(await mapMusic(page)).toEqual(wavMusic);

  // Listen to the file from the strip.
  await page.getByTestId('music-now-map-listen-file').click();
  await expect(page.getByTestId('music-now-map-listen-file')).toHaveAttribute('aria-label', 'Stop');
  await page.getByTestId('music-now-map-listen-file').click();

  // Replace the file: the same sound (same id, still on the map) now plays the OGG; no second sound is left behind.
  await choose(page, 'music-replace-file', { name: 'Night Loop.ogg', mimeType: 'audio/ogg', buffer: Buffer.from(OGG_B64, 'base64') });
  await expect.poll(() => mapMusic(page).then((m) => m?.mime)).toBe('audio/ogg');
  const oggMusic = (await mapMusic(page))!;
  expect(oggMusic).toMatchObject({ id: wavMusic.id, name: 'Night Loop', kind: 'sound' });
  expect(oggMusic.file).not.toBe(wavMusic.file);
  expect(oggMusic.duration).toBeCloseTo(2.5, 1);
  expect(await soundCount(page)).toBe(1);
  await expect(page.getByTestId('music-note')).toContainText('The file is replaced');
  // Undo puts the WAV back (one step), redo the OGG.
  await page.evaluate(() => window.sfm.undo());
  expect(await mapMusic(page)).toEqual(wavMusic);
  expect(await soundCount(page)).toBe(1);
  await page.evaluate(() => window.sfm.redo());
  expect(await mapMusic(page)).toEqual(oggMusic);
  await dialog.screenshot({ path: info.outputPath('music-own-file.png') });
  await page.getByTestId('music-done').click();

  // Map 2: an MP3 of its own.
  const m2 = await page.evaluate(() => window.sfm.newMap({ name: 'Second' }).id);
  await page.evaluate((id) => window.sfm.switchMap(id), m2);
  await page.getByTestId('prop-music-browse').click();
  await expect(page.getByTestId('music-now-map')).toContainText('No music');
  await choose(page, 'music-own-file', { name: 'Battle.mp3', mimeType: 'audio/mpeg', buffer: Buffer.from(MP3_B64, 'base64') });
  await expect.poll(() => mapMusic(page)).toMatchObject({ name: 'Battle', kind: 'sound', mime: 'audio/mpeg' });
  const mp3Music = (await mapMusic(page))!;
  expect(mp3Music.id).not.toBe(oggMusic.id);
  await page.getByTestId('music-done').click();
  // Each map has its own.
  expect(await mapMusic(page, m1)).toEqual(oggMusic);
  expect(await mapMusic(page, m2)).toEqual(mp3Music);

  // Saved, the page reloaded, the project opened again: still each map's own music, and the files are there.
  expect(await page.evaluate(() => window.sfm.save())).toBe(true);
  await reopen(page);
  expect(await mapMusic(page, m1)).toEqual(oggMusic);
  expect(await mapMusic(page, m2)).toEqual(mp3Music);
  expect(await soundCount(page)).toBe(2);
  // In the game, each map plays its own file (by its length: the OGG 2.5 s, the MP3 1.5 s; the old WAV 0.6 s never).
  const heard1 = await playMap(page, m1);
  expect(near(heard1, 2.5), `map 1 loops ${heard1}`).toBe(true);
  expect(near(heard1, 0.6) || near(heard1, 1.5), `map 1 loops ${heard1}`).toBe(false);
  const heard2 = await playMap(page, m2);
  expect(near(heard2, 1.5), `map 2 loops ${heard2}`).toBe(true);
  expect(near(heard2, 2.5), `map 2 loops ${heard2}`).toBe(false);

  // The exported game carries both files, under the names the maps use.
  const f = await page.evaluate(() => window.sfm.exportGame({}));
  expect(f, JSON.stringify(await page.evaluate(() => window.sfm.lastError()))).toBeTruthy();
  const path = info.outputPath('MX Own Music.html');
  writeFileSync(path, Buffer.from(f!.base64, 'base64'));
  const g = await inside(fileBytes(path));
  expect(g.project.levels.find((l) => l.id === m1)!.environment.music).toBe(oggMusic.id);
  expect(g.project.levels.find((l) => l.id === m2)!.environment.music).toBe(mp3Music.id);
  expect(g.files.has(oggMusic.file!), 'the OGG').toBe(true);
  expect(g.files.has(mp3Music.file!), 'the MP3').toBe(true);
  expect(g.files.has(wavMusic.file!), 'the replaced WAV is not exported').toBe(false);
  expect(errors).toEqual([]);
});

test('a tune in a new style, shaped in the maker: on the map, heard, made in the game, kept through a reload, played by the exported game', async ({
  page,
  browser,
}, info) => {
  test.setTimeout(240_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await newProject(page, 'MX New Style', 'starter-room');
  await page.getByTestId('prop-music-browse').click();
  const dialog = page.getByTestId('music-dialog');
  await dialog.getByRole('radio', { name: 'Make your own' }).click();
  await expect(page.getByTestId('music-maker')).toBeVisible();

  // The new styles are in the Style list, each with its note.
  const styles = await page
    .getByTestId('music-genre')
    .locator('option')
    .evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value));
  for (const g of [
    'chiptune',
    'sixteen-bit',
    'boomer',
    'synthwave',
    'techno',
    'trance',
    'dnb',
    'metal',
    'thrash',
    'hiphop',
    'trap',
    'cinematic',
    'orchestral',
    'ambient',
  ])
    expect(styles).toContain(g);
  await page.getByTestId('music-genre').selectOption('techno');
  await expect(page.getByTestId('music-genre-note')).toContainText('four-on-the-floor');

  // Shape it: blended with metal, a busier melody, some drive, three sections.
  await page.getByTestId('music-shape-open').click();
  await expect(page.getByTestId('music-melody-state')).toHaveText('(automatic)');
  await page.getByTestId('music-blend').selectOption('metal');
  await page.getByTestId('music-melody').fill('80');
  await page.getByTestId('music-drive').fill('60');
  await page.getByTestId('music-sections').getByRole('radio', { name: '3' }).click();
  await expect(page.getByTestId('music-melody-auto')).toBeVisible();
  // A style cannot be blended with itself: metal is not offered while metal is the style.
  await page.getByTestId('music-genre').selectOption('metal');
  await expect(page.getByTestId('music-blend')).toHaveValue('none');
  await expect(page.getByTestId('music-blend').locator('option[value="metal"]')).toHaveCount(0);
  await page.getByTestId('music-genre').selectOption('techno');
  await page.getByTestId('music-blend').selectOption('metal');
  await dialog.screenshot({ path: info.outputPath('music-shape.png') });

  // Hear it (made first, then playing; the same button stops it).
  const listen = page.getByTestId('music-maker-listen');
  await listen.click();
  await expect(listen).toHaveText(/Stop/, { timeout: 30_000 });
  await listen.click();

  // On the map.
  await page.getByTestId('music-maker-use').click();
  const tune = await page.evaluate(() => {
    const p = window.sfm.getProject()!;
    const a = p.assets.find((x) => x.id === window.sfm.getLevel()!.environment.music)!;
    return { id: a.id, kind: a.kind, recipe: a.recipe! };
  });
  expect(tune.kind).toBe('music');
  expect(tune.recipe).toMatchObject({ genre: 'techno', blend: 'metal', melody: 0.8, drive: 0.6, sections: 3, vary: 1 });
  await page.getByTestId('music-done').click();

  // In the game: made when the map starts, calm layer first, then every layer ready.
  expect(await page.evaluate(() => window.sfm.play.start(20_000))).toBe(true);
  await expect
    .poll(() => page.evaluate(() => [window.sfm.play.state()!.audio.music, window.sfm.play.state()!.audio.layersReady]), { timeout: 60_000 })
    .toEqual(['playing', true]);
  expect(await page.evaluate(() => window.sfm.play.state()!.audio.musicLayer)).toBeGreaterThanOrEqual(0);
  await page.evaluate(() => window.sfm.play.stop());

  // Kept through a reload, exactly.
  expect(await page.evaluate(() => window.sfm.save())).toBe(true);
  await reopen(page);
  const again = await page.evaluate((id) => window.sfm.getProject()!.assets.find((a) => a.id === id)?.recipe, tune.id);
  expect(again).toEqual(tune.recipe);

  // The exported game makes and plays it too.
  const f = await page.evaluate(() => window.sfm.exportGame({}));
  expect(f, JSON.stringify(await page.evaluate(() => window.sfm.lastError()))).toBeTruthy();
  const path = info.outputPath('MX New Style.html');
  writeFileSync(path, Buffer.from(f!.base64, 'base64'));
  expect((await inside(fileBytes(path))).project.assets.find((a) => a.id === tune.id)?.recipe).toEqual(tune.recipe);
  const { game, errors: gameErrors, requests, close } = await openGame(browser, path);
  await game.getByTestId('title-new').click();
  await untilPlaying(game);
  await expect.poll(() => game.evaluate(() => window.sfm.play.state()!.audio.music), { timeout: 60_000 }).toBe('playing');
  expect(await game.evaluate(() => window.sfm.play.state()!.audio.musicLayer)).toBeGreaterThanOrEqual(0);
  await close();
  expect(gameErrors).toEqual([]);
  expect(requests).toEqual([]);
  expect(errors).toEqual([]);
});

test('scripts see the new styles: musicStyles lists them, makeMusic names a new-style tune after its style (MX-5)', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  const r = await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Script styles', 'empty');
    const styles = sfm.musicStyles();
    const id = sfm.makeMusic({ genre: 'techno', mood: 'driving', seed: 3 });
    return {
      first: styles.genres.length,
      added: styles.added.map((g) => g.id),
      name: sfm.getProject()!.assets.find((a) => a.id === id)?.name ?? null,
    };
  });
  expect(r.first).toBe(9);
  expect(r.added).toEqual(expect.arrayContaining(['techno', 'synthwave', 'metal', 'trap', 'orchestral', 'ambient']));
  expect(r.name).toBe('Techno (driving)');
  expect(errors).toEqual([]);
});
