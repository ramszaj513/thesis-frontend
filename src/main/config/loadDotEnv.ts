import { app } from 'electron';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

export function loadDotEnv(path: string = join(app.getAppPath(), '.env')): void {
  if (!existsSync(path)) {
    console.warn(`[main] no .env file at ${path} - copy .env.example to .env`);
    return;
  }
  process.loadEnvFile(path);
}
