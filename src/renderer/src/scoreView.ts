import "./styles.css";
import {
  onScoreViewPort,
  type FromScoreView,
  type ToScoreView,
} from "./score/messages";
import { PerformanceCursor } from "./score/PerformanceCursor";
import { RangeSelection } from "./score/RangeSelection";
import { ScoreViewAdapter } from "./score/ScoreViewAdapter";

const root = document.getElementById("score");
if (!root) throw new Error("Missing #score element");

const scroller = document.createElement("div");
scroller.className = "score-scroller";
const busyBadge = document.createElement("div");
busyBadge.className = "score-busy";
busyBadge.textContent = "Updating score layout…";
busyBadge.hidden = true;
root.append(scroller, busyBadge);

let port: MessagePort | null = null;
const send = (message: FromScoreView) => port?.postMessage(message);

const adapter = new ScoreViewAdapter(scroller);
const cursor = new PerformanceCursor(adapter);
const rangeSelection = new RangeSelection(adapter, (boundary, index) =>
  send({ type: "pickRange", boundary, index }),
);
adapter.onBusyChanged((busy) => (busyBadge.hidden = !busy));

let loadGeneration = 0;

async function handle(message: ToScoreView): Promise<void> {
  switch (message.type) {
    case "load": {
      const generation = ++loadGeneration;
      const { scoreId } = message;
      try {
        const outcome = await adapter.load(message.musicXml, message.events);
        if (generation === loadGeneration) {
          send({ type: "rendered", scoreId, unmappedEvents: outcome.unmappedEvents });
        }
      } catch (error) {
        if (generation === loadGeneration) {
          send({
            type: "renderFailed",
            scoreId,
            message: error instanceof Error ? error.message : String(error),
          });
        }
      }
      break;
    }
    case "clear":
      loadGeneration++;
      adapter.clear();
      break;
    case "range":
      rangeSelection.render(message.view);
      break;
    case "cursor":
      cursor.show(message.index, message.status);
      break;
    case "scrollTo":
      adapter.scrollIntoView(message.index);
      break;
  }
}

onScoreViewPort((next) => {
  port?.close();
  port = next;
  next.onmessage = (event: MessageEvent<ToScoreView>) => void handle(event.data);
});

window.addEventListener("keydown", (event) => {
  if (event.code !== "Space") return;
  event.preventDefault();
  send({ type: "key", code: "Space" });
});
