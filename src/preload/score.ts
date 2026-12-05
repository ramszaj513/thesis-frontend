import { ipcRenderer } from "electron";

declare const window: { postMessage(message: unknown, targetOrigin: string, transfer?: unknown[]): void };

const SCORE_VIEW_PORT = "score-view:port";

ipcRenderer.on(SCORE_VIEW_PORT, (event) => {
  window.postMessage(SCORE_VIEW_PORT, "*", event.ports);
});
