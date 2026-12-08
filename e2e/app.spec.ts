import { expect, test } from '@playwright/test';
import { IpcChannel } from '../src/shared/ipc';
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

test('opens the refreshed input menu over a loaded score and preserves selection after renumbering', async () => {
  const { electronApp, main } = app;
  await openScore(app, SMALL_SCORE);
  const trigger = main.getByRole('button', { name: 'Input device' });
  await expect(trigger).toHaveText('Default input');

  type MenuItem = { label: string; enabled: boolean; checked: boolean };
  type TestGlobals = typeof globalThis & { inputMenus: MenuItem[][] };
  await electronApp.evaluate(({ ipcMain, Menu }, channel) => {
    const menus: MenuItem[][] = [];
    (globalThis as TestGlobals).inputMenus = menus;
    const popup = Menu.prototype.popup;
    Menu.prototype.popup = function (options) {
      menus.push(this.items.map(({ label, enabled, checked }) => ({ label, enabled, checked })));
      popup.call(this, options);
      setTimeout(() => {
        if (menus.length === 2) this.items[1]?.click();
        this.closePopup(options?.window);
      }, 100);
    };
    ipcMain.removeHandler(channel);
    let opens = 0;
    ipcMain.handle(channel, (_event, method: string) => {
      if (method !== 'audio.listDevices') throw new Error(`Unexpected method ${method}`);
      opens++;
      const usb = { id: opens === 2 ? 3 : 7, name: 'USB Piano', channels: 2,
        defaultSampleRate: 48_000, isDefault: false, hostApi: 'Windows WASAPI' };
      const builtin = { ...usb, id: 3, name: 'Built-in Mic', isDefault: true };
      return { ok: true, value: { devices: opens === 1 ? [] : [
        { ...builtin, id: opens === 2 ? 0 : 3 }, usb,
      ] } };
    });
  }, IpcChannel.BackendInvoke);

  const menus = () => electronApp.evaluate(() => (globalThis as TestGlobals).inputMenus);
  await trigger.click();
  await expect.poll(menus).toEqual([[{ label: 'No input devices', enabled: false, checked: false }]]);
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');

  await trigger.press('Enter');
  await expect(trigger).toHaveText('USB Piano');
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');

  await trigger.click();
  await expect.poll(async () => (await menus())[2]).toEqual([
    { label: 'Built-in Mic — Windows WASAPI', enabled: true, checked: false },
    { label: 'USB Piano — Windows WASAPI', enabled: true, checked: true },
  ]);
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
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
