import type { AppController } from "../controllers/AppController";
import {
  onScoreViewPort,
  type FromScoreView,
  type ToScoreView,
} from "../score/messages";
import type { RangeSelectionView } from "../score/RangeSelection";
import { effectiveRange, isSessionActive, type AppState } from "../state/AppState";
import type { Store } from "../state/Store";
import { el, setVisible } from "../util/dom";

export class ScorePanelView {
  readonly element: HTMLElement;

  private readonly placeholder: HTMLElement;
  private port: MessagePort | null = null;
  private sentScoreId: string | null = null;
  private sentRangeKey = "";
  private sentCursorKey = "";
  private sentLayoutKey = "";

  constructor(
    private readonly store: Store<AppState>,
    private readonly controller: AppController,
  ) {
    this.placeholder = el(
      "div",
      { className: "score-placeholder" },
      el("div", { className: "placeholder-staff" }),
      el("div", { className: "placeholder-title" }, "Open a score to begin"),
      el("div", { className: "placeholder-text" }, "Uncompressed MusicXML (.musicxml or .xml)"),
      el("button", { className: "button strong", onclick: () => void controller.openScore() }, "Open score…"),
    );
    this.element = el("main", { className: "score-panel" }, this.placeholder);

    onScoreViewPort((port) => this.connect(port));

    const reportLayout = () => this.reportLayout(this.store.get());
    new ResizeObserver(reportLayout).observe(this.element);
    window.addEventListener("resize", reportLayout);

    store.subscribe((state, previous) => this.render(state, previous));
  }

  private connect(port: MessagePort): void {
    this.port?.close();
    this.port = port;
    port.onmessage = (event: MessageEvent<FromScoreView>) => this.handle(event.data);
    this.sentScoreId = null;
    this.sentRangeKey = "";
    this.sentCursorKey = "";
    const state = this.store.get();
    this.render(state, state);
  }

  private handle(message: FromScoreView): void {
    switch (message.type) {
      case "rendered":
        this.controller.onScoreRendered(message.scoreId, { unmappedEvents: message.unmappedEvents });
        break;
      case "renderFailed":
        this.controller.onScoreRenderFailed(message.scoreId, new Error(message.message));
        break;
      case "pickRange":
        this.controller.pickRangeBoundary(message.boundary, message.index);
        break;
      case "key":
        void this.controller.toggleSession();
        break;
    }
  }

  private send(message: ToScoreView): void {
    this.port?.postMessage(message);
  }

  private reportLayout(state: AppState): void {
    const rect = this.element.getBoundingClientRect();
    const layout = {
      x: Math.round(rect.left),
      y: Math.round(rect.top),
      width: Math.round(rect.width),
      height: Math.round(rect.height),
      visible: state.score !== null && this.element.isConnected,
    };
    const key = JSON.stringify(layout);
    if (key === this.sentLayoutKey) return;
    this.sentLayoutKey = key;
    window.api.scoreView.setLayout(layout);
  }

  private render(state: AppState, previous: AppState): void {
    setVisible(this.placeholder, state.score === null);
    this.reportLayout(state);
    if (!this.port) return;

    const score = state.score;
    if (!score) {
      if (this.sentScoreId !== null) {
        this.sentScoreId = null;
        this.send({ type: "clear" });
      }
    } else if (score.scoreId !== this.sentScoreId && state.scoreView !== "empty") {
      this.sentScoreId = score.scoreId;
      this.send({ type: "load", scoreId: score.scoreId, musicXml: score.musicXml, events: score.events });
    }

    const view: RangeSelectionView = {
      range: state.scoreView === "ready" ? effectiveRange(state) : null,
      isWholePiece: state.range === null,
      lastIndex: (score?.events.length ?? 1) - 1,
      enabled: state.scoreView === "ready" && !isSessionActive(state),
    };
    const rangeKey = JSON.stringify(view);
    if (rangeKey !== this.sentRangeKey) {
      this.sentRangeKey = rangeKey;
      this.send({ type: "range", view });
    }

    const index = state.scoreView === "ready" ? (state.position?.eventIndex ?? null) : null;
    const status = state.position?.status;
    const cursorKey = `${index}:${status}`;
    if (cursorKey !== this.sentCursorKey) {
      this.sentCursorKey = cursorKey;
      this.send({ type: "cursor", index, status });
    }
    if (index !== null && state.autoScroll && state.position !== previous.position) {
      this.send({ type: "scrollTo", index });
    }
    if (state.session.state === "preparing" && previous.session.state !== "preparing" && state.autoScroll) {
      const range = effectiveRange(state);
      if (range) this.send({ type: "scrollTo", index: range.start });
    }
  }
}
