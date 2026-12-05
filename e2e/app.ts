import { _electron as electron, expect, type ElectronApplication, type Page } from '@playwright/test';
import { resolve } from 'node:path';

export const SMALL_SCORE = resolve('samples/arpeggio-study.musicxml');
export const LARGE_SCORE = resolve('samples/mozart_fantasie_475.musicxml');

export interface App {
  electronApp: ElectronApplication;
  main: Page;
  score: Page;
}

export async function launchApp(): Promise<App> {
  const { ELECTRON_RENDERER_URL: _devServer, ...inherited } = process.env;
  const env = { ...inherited, SCORE_FOLLOWER_BACKEND: 'demo' } as Record<string, string>;

  const electronApp = await electron.launch({ args: ['.'], env });
  const main = await pageEndingWith(electronApp, 'index.html');
  const score = await pageEndingWith(electronApp, 'score.html');
  return { electronApp, main, score };
}

export async function openScore({ electronApp, main, score }: App, path: string): Promise<void> {
  await electronApp.evaluate(({ dialog }, filePath) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [filePath] });
  }, path);

  await main.getByRole('button', { name: 'Open score…' }).click();
  await expect(score.locator('.score-stage svg').first()).toBeVisible({ timeout: 30_000 });
  await expect(startButton(main)).toBeEnabled({ timeout: 30_000 });
}

export function startButton(main: Page) {
  return main.getByRole('button', { name: 'Start' });
}

export function sessionState(main: Page) {
  return main.locator('.status-bar .state');
}

async function pageEndingWith(electronApp: ElectronApplication, suffix: string): Promise<Page> {
  const find = () => electronApp.context().pages().find((page) => page.url().endsWith(suffix));
  await expect.poll(() => find() !== undefined, { timeout: 15_000 }).toBe(true);
  const page = find()!;
  await page.waitForLoadState('domcontentloaded');
  return page;
}
