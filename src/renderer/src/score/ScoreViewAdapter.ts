import {
  OpenSheetMusicDisplay,
  SkyBottomLineBatchCalculatorBackendType,
  type MusicSystem,
} from "opensheetmusicdisplay";
import { Emitter } from "../../../shared/Emitter";
import type { ScoreEvent } from "../../../shared/protocol";

export interface EventBox {
  x: number;
  top: number;
  height: number;
}

export interface RenderOutcome {
  unmappedEvents: number[];
}

const TICKS_PER_QUARTER = 960;

export class ScoreViewAdapter {
  readonly stage: HTMLDivElement;
  readonly overlay: HTMLDivElement;

  private readonly osmdHost: HTMLDivElement;
  private osmd: OpenSheetMusicDisplay | null = null;
  private events: readonly ScoreEvent[] = [];
  private boxes: (EventBox | undefined)[] = [];
  private renderedWidth = 0;
  private previewScale = 1;
  private resizeTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly emitter = new Emitter<{ layoutChanged: void; busy: boolean }>();

  constructor(private readonly scrollContainer: HTMLElement) {
    this.stage = document.createElement("div");
    this.stage.className = "score-stage";
    this.osmdHost = document.createElement("div");
    this.osmdHost.className = "score-osmd-host";
    this.overlay = document.createElement("div");
    this.overlay.className = "score-overlay";
    this.stage.append(this.osmdHost, this.overlay);
    scrollContainer.append(this.stage);

    new ResizeObserver(() => this.onResize()).observe(scrollContainer);
  }

  onLayoutChanged(listener: () => void): () => void {
    return this.emitter.on("layoutChanged", listener);
  }

  onBusyChanged(listener: (busy: boolean) => void): () => void {
    return this.emitter.on("busy", listener);
  }

  get hasScore(): boolean {
    return this.osmd !== null;
  }

  async load(
    musicXml: string,
    events: readonly ScoreEvent[],
  ): Promise<RenderOutcome> {
    this.clear();
    const osmd = new OpenSheetMusicDisplay(this.osmdHost, {
      backend: "svg",
      autoResize: false,
      drawTitle: true,
      drawPartNames: false,
      followCursor: false,
      preferredSkyBottomLineBatchCalculatorBackend:
        SkyBottomLineBatchCalculatorBackendType.Plain,
    });
    osmd.EngravingRules.AlwaysSetPreferredSkyBottomLineBackendAutomatically = false;
    this.osmd = osmd;
    this.events = events;
    await osmd.load(musicXml);
    return this.whileBusy(() => {
      if (this.osmd !== osmd) throw new Error("Score load was superseded");
      return this.renderAndMap();
    });
  }

  clear(): void {
    if (this.resizeTimer) clearTimeout(this.resizeTimer);
    this.resizeTimer = null;
    this.setPreviewScale(1);
    this.renderedWidth = 0;
    this.osmd?.clear();
    this.osmd = null;
    this.osmdHost.replaceChildren();
    this.events = [];
    this.boxes = [];
  }

  boxOf(eventIndex: number): EventBox | undefined {
    return this.boxes[eventIndex];
  }

  eventAtClient(clientX: number, clientY: number): number | null {
    const rect = this.stage.getBoundingClientRect();
    return this.nearestEvent(
      (clientX - rect.left) / this.previewScale,
      (clientY - rect.top) / this.previewScale,
    );
  }

  nearestEvent(x: number, y: number): number | null {
    let best: number | null = null;
    let bestScore = Number.POSITIVE_INFINITY;
    this.boxes.forEach((box, index) => {
      if (!box) return;
      const dy =
        y < box.top
          ? box.top - y
          : y > box.top + box.height
            ? y - (box.top + box.height)
            : 0;
      const score = dy * 10_000 + Math.abs(x - box.x);
      if (score < bestScore) {
        bestScore = score;
        best = index;
      }
    });
    return best;
  }

  scrollIntoView(eventIndex: number): void {
    const box = this.boxes[eventIndex];
    if (!box) return;
    const container = this.scrollContainer;
    const top = box.top + this.stage.offsetTop;
    const margin = 24;
    const visibleTop = container.scrollTop + margin;
    const visibleBottom = container.scrollTop + container.clientHeight - margin;
    if (top < visibleTop || top + box.height > visibleBottom) {
      container.scrollTo({
        top: Math.max(0, top - container.clientHeight / 3),
        behavior: "smooth",
      });
    }
  }

  private onResize(): void {
    if (!this.osmd || this.renderedWidth === 0) return;
    const width = this.stage.clientWidth;
    if (this.resizeTimer) clearTimeout(this.resizeTimer);
    this.resizeTimer = null;

    if (Math.abs(width - this.renderedWidth) < 2) {
      this.setPreviewScale(1);
      return;
    }
    this.setPreviewScale(width / this.renderedWidth);
    this.resizeTimer = setTimeout(() => {
      this.resizeTimer = null;
      this.relayout();
    }, 250);
  }

  private async relayout(): Promise<void> {
    const osmd = this.osmd;
    if (!osmd) return;
    await this.whileBusy(() => {
      if (this.osmd !== osmd) return;
      if (Math.abs(this.stage.clientWidth - this.renderedWidth) < 2) {
        this.setPreviewScale(1);
        return;
      }
      const anchor = this.captureScrollAnchor();
      try {
        this.renderAndMap();
      } catch (error) {
        console.error("Score re-layout failed", error);
      } finally {
        this.setPreviewScale(1);
      }
      this.restoreScrollAnchor(anchor);
    });
  }

  private async whileBusy<T>(work: () => T): Promise<T> {
    this.stage.classList.add("busy");
    this.emitter.emit("busy", true);
    await nextPaint();
    try {
      return work();
    } finally {
      this.stage.classList.remove("busy");
      this.emitter.emit("busy", false);
    }
  }

  private setPreviewScale(scale: number): void {
    this.previewScale = scale;
    const transform = scale === 1 ? "" : `scale(${scale})`;
    this.osmdHost.style.transform = transform;
    this.overlay.style.transform = transform;
    this.scrollContainer.classList.toggle("relayout-pending", scale !== 1);
  }

  private captureScrollAnchor(): { index: number; offset: number } | null {
    const container = this.scrollContainer;
    if (container.scrollTop <= 0) return null;
    const stageTop = this.stage.offsetTop;
    const visibleTop = (container.scrollTop - stageTop) / this.previewScale;
    const index = this.boxes.findIndex(
      (box) => box !== undefined && box.top + box.height > visibleTop,
    );
    const box = this.boxes[index];
    if (!box) return null;
    return {
      index,
      offset: box.top * this.previewScale + stageTop - container.scrollTop,
    };
  }

  private restoreScrollAnchor(
    anchor: { index: number; offset: number } | null,
  ): void {
    const box = anchor ? this.boxes[anchor.index] : undefined;
    if (!anchor || !box) return;
    this.scrollContainer.scrollTop = Math.max(
      0,
      box.top + this.stage.offsetTop - anchor.offset,
    );
  }

  private renderAndMap(): RenderOutcome {
    const osmd = this.osmd!;
    this.renderedWidth = this.stage.clientWidth;
    osmd.render();

    const positions = collectPositions(osmd);

    const unmappedEvents: number[] = [];
    this.boxes = this.events.map((event) => {
      const box = positions.get(
        positionKey(event.measureIndex, event.offsetInMeasureQ),
      );
      if (!box) unmappedEvents.push(event.index);
      return box;
    });

    this.emitter.emit("layoutChanged", undefined);
    return { unmappedEvents };
  }
}

function collectPositions(osmd: OpenSheetMusicDisplay): Map<string, EventBox> {
  const unit = 10 * osmd.zoom;
  const positions = new Map<string, EventBox>();

  osmd.GraphicSheet.MeasureList.forEach((staves, measureIndex) => {
    const xByKey = new Map<string, number>();
    let system: MusicSystem | undefined;
    for (const measure of staves) {
      if (!measure?.ParentStaff.isVisible()) continue;
      system ??= measure.ParentMusicSystem;
      for (const entry of measure.staffEntries) {
        const key = positionKey(
          measureIndex,
          entry.relInMeasureTimestamp.RealValue * 4,
        );
        const x = entry.PositionAndShape.AbsolutePosition.x;
        const previous = xByKey.get(key);
        if (previous === undefined || x < previous) xByKey.set(key, x);
      }
    }

    const firstLine = system?.StaffLines[0];
    const lastLine = system?.StaffLines[system.StaffLines.length - 1];
    if (!system || !firstLine || !lastLine) return;
    const systemY = system.PositionAndShape.AbsolutePosition.y;
    const top = systemY + firstLine.PositionAndShape.RelativePosition.y;
    const bottom =
      systemY + lastLine.PositionAndShape.RelativePosition.y + lastLine.StaffHeight;

    for (const [key, x] of xByKey) {
      positions.set(key, {
        x: x * unit,
        top: top * unit,
        height: (bottom - top) * unit,
      });
    }
  });

  return positions;
}

function nextPaint(): Promise<void> {
  return new Promise((resolve) =>
    requestAnimationFrame(() => setTimeout(resolve, 0)),
  );
}

function positionKey(measureIndex: number, offsetQuarters: number): string {
  return `${measureIndex}:${Math.round(offsetQuarters * TICKS_PER_QUARTER)}`;
}
