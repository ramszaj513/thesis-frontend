import { expect, test } from '@playwright/test';
import { LARGE_SCORE, launchApp, openScore, sessionState, SMALL_SCORE, startButton, type App } from './app';

let app: App;

test.beforeEach(async () => {
  app = await launchApp();
});

test.afterEach(async () => {
  await app.electronApp.close();
});

test('opens a score and enables Start', async () => {
  const { main } = app;

  await openScore(app, SMALL_SCORE);

  await expect(sessionState(main)).toHaveText('Ready');
  await expect(main.locator('.status-bar .section')).toContainText('Whole piece');
});

test('follows a demo performance and can be stopped', async () => {
  const { main, score } = app;
  await openScore(app, SMALL_SCORE);

  await startButton(main).click();
  await expect(sessionState(main)).toHaveAttribute('data-state', 'tracking');

  const cursor = score.locator('.performance-cursor');
  await expect(cursor).toBeVisible();
  const firstPosition = await cursor.getAttribute('style');
  await expect.poll(() => cursor.getAttribute('style')).not.toBe(firstPosition);

  await main.getByRole('button', { name: 'Stop' }).click();
  await expect(sessionState(main)).toHaveAttribute('data-state', 'ready');
});

test('clicking a note sets the start of the section', async () => {
  const { main, score } = app;
  await openScore(app, SMALL_SCORE);

  await score.locator('.vf-stavenote').nth(6).click();

  await expect(main.locator('.status-bar .section')).toContainText(/m\. \d+, beat [\d.]+ →/);
});

test('Space starts and stops a session while the score has focus', async () => {
  const { main, score } = app;
  await openScore(app, SMALL_SCORE);

  await score.keyboard.press('Space');
  await expect(sessionState(main)).toHaveAttribute('data-state', 'tracking');

  await score.keyboard.press('Space');
  await expect(sessionState(main)).toHaveAttribute('data-state', 'ready');
});

test('the toolbar stays responsive while a large score is re-laid out', async () => {
  const { electronApp, main } = app;
  await openScore(app, LARGE_SCORE);

  await electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setSize(1000, 860));
  await main.waitForTimeout(500);

  const clickedAt = Date.now();
  await main.getByRole('button', { name: 'Log' }).click();
  await expect(main.locator('.diagnostics')).toBeVisible();
  expect(Date.now() - clickedAt).toBeLessThan(1_000);
});
