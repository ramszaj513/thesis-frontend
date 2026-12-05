import { MessageChannelMain, WebContentsView, type BrowserWindow } from "electron";
import { join } from "node:path";
import { IpcChannel, type ScoreViewLayout } from "../../shared/ipc";

export function attachScoreView(window: BrowserWindow): void {
  const view = new WebContentsView({
    webPreferences: {
      preload: join(__dirname, "../preload/score.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  view.setBackgroundColor("#eef0f3");
  view.setVisible(false);
  window.contentView.addChildView(view);

  const contents = view.webContents;
  contents.setWindowOpenHandler(() => ({ action: "deny" }));
  contents.on("will-navigate", (event) => event.preventDefault());

  const loaded = { app: false, score: false };
  const connect = () => {
    if (!loaded.app || !loaded.score) return;
    const { port1, port2 } = new MessageChannelMain();
    window.webContents.postMessage(IpcChannel.ScoreViewPort, null, [port1]);
    contents.postMessage(IpcChannel.ScoreViewPort, null, [port2]);
    console.log(
      `[main] score view connected (app pid ${window.webContents.getOSProcessId()}, score pid ${contents.getOSProcessId()})`,
    );
  };
  window.webContents.on("did-start-loading", () => (loaded.app = false));
  window.webContents.on("did-finish-load", () => {
    loaded.app = true;
    connect();
  });
  contents.on("did-start-loading", () => (loaded.score = false));
  contents.on("did-finish-load", () => {
    loaded.score = true;
    connect();
  });

  window.webContents.ipc.on(IpcChannel.ScoreViewLayout, (_event, layout: unknown) => {
    if (!isLayout(layout)) return;
    const bounds = {
      x: Math.round(layout.x),
      y: Math.round(layout.y),
      width: Math.max(0, Math.round(layout.width)),
      height: Math.max(0, Math.round(layout.height)),
    };
    view.setBounds(bounds);
    view.setVisible(layout.visible && bounds.width > 0 && bounds.height > 0);
  });

  window.on("closed", () => {
    if (!contents.isDestroyed()) contents.close();
  });

  const devServerUrl = process.env["ELECTRON_RENDERER_URL"];
  if (devServerUrl) {
    void contents.loadURL(new URL("score.html", devServerUrl).toString());
  } else {
    void contents.loadFile(join(__dirname, "../renderer/score.html"));
  }
}

function isLayout(value: unknown): value is ScoreViewLayout {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    ["x", "y", "width", "height"].every((k) => typeof v[k] === "number" && Number.isFinite(v[k])) &&
    typeof v["visible"] === "boolean"
  );
}
