import { IpcChannel } from "../../../shared/ipc";
import type { ScoreEvent, TrackingStatus } from "../../../shared/protocol";
import type { RangeSelectionView } from "./RangeSelection";

export type ToScoreView =
  | { type: "load"; scoreId: string; musicXml: string; events: ScoreEvent[] }
  | { type: "clear" }
  | { type: "range"; view: RangeSelectionView }
  | { type: "cursor"; index: number | null; status: TrackingStatus | undefined }
  | { type: "scrollTo"; index: number };

export type FromScoreView =
  | { type: "rendered"; scoreId: string; unmappedEvents: number[] }
  | { type: "renderFailed"; scoreId: string; message: string }
  | { type: "pickRange"; boundary: "start" | "end"; index: number }
  | { type: "key"; code: "Space" };

export function onScoreViewPort(listener: (port: MessagePort) => void): void {
  window.addEventListener("message", (event) => {
    if (event.source !== window || event.data !== IpcChannel.ScoreViewPort) return;
    const port = event.ports[0];
    if (port) listener(port);
  });
}
