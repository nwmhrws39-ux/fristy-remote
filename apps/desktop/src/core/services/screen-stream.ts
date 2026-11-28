import type { ScreenFrame, StreamLevel } from '@fristy/protocol';

/*
 * Live screen stream: instead of the phone asking for every frame (one network
 * round trip per frame), the PC captures at a steady rate and pushes frames.
 * Flow control: at most WINDOW frames may be unacknowledged, so a slow link
 * never builds up a queue (that is what causes multi-second lag). In "auto"
 * mode resolution/quality step down when the window keeps filling up and step
 * back up when the link is fast, keeping the frame rate smooth.
 */

export const LEVELS: { level: StreamLevel; maxWidth: number; quality: number }[] = [
  { level: 'low', maxWidth: 960, quality: 55 },
  { level: 'medium', maxWidth: 1280, quality: 66 },
  { level: 'high', maxWidth: 1600, quality: 74 },
  { level: 'max', maxWidth: 1920, quality: 80 }
];

const WINDOW = 3;
/** acks missing this long are treated as lost (e.g. dropped by the network) */
const ACK_TIMEOUT_MS = 2500;
/** an unchanged screen is still re-sent this often so the phone knows the stream is alive */
const KEEPALIVE_MS = 1000;

export interface StreamOptions {
  displayId: string;
  fps: number;
  maxWidth: number;
  quality: number;
  auto: boolean;
}

export interface StreamDeps {
  grab(displayId: string, maxWidth: number, quality: number): Promise<Omit<ScreenFrame, 'ts'>>;
  push(frame: ScreenFrame & { seq: number; level: StreamLevel }): boolean;
  allowed(): boolean;
  activity(): void;
  /** relay links carry at most ≈1 MB per message */
  maxBytes: number;
  now?: () => number;
}

export class ScreenStream {
  private timer: NodeJS.Timeout | null = null;
  private seq = 0;
  private inflight = new Map<number, number>(); // seq -> sent at
  private step: number;
  private stalls = 0;
  private fastSeconds = 0;
  private windowStart: number;
  private rtts: number[] = [];
  private busy = false;
  private lastData = '';
  private lastSentAt = 0;
  stopped = false;
  /** frames pushed / skipped as unchanged / skipped because the link was full (for tests and diagnostics) */
  stats = { sent: 0, unchanged: 0, throttled: 0 };

  constructor(
    private opts: StreamOptions,
    private readonly d: StreamDeps
  ) {
    const now = (d.now ?? Date.now)();
    this.windowStart = now;
    // start at the level closest to what the phone asked for
    const idx = LEVELS.findIndex((l) => l.maxWidth >= opts.maxWidth);
    this.step = opts.auto ? Math.min(2, idx < 0 ? LEVELS.length - 1 : idx) : 0;
  }

  private get now() {
    return (this.d.now ?? Date.now)();
  }

  get level(): StreamLevel {
    return this.opts.auto ? LEVELS[this.step]!.level : this.opts.maxWidth <= 1024 ? 'low' : this.opts.maxWidth <= 1600 ? 'medium' : this.opts.maxWidth <= 2048 ? 'high' : 'max';
  }

  start() {
    this.schedule(0);
  }

  update(opts: StreamOptions) {
    this.opts = opts;
  }

  stop() {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  ack(seq: number) {
    const sent = this.inflight.get(seq);
    if (sent === undefined) return;
    this.inflight.delete(seq);
    this.rtts.push(this.now - sent);
    if (this.rtts.length > 30) this.rtts.shift();
  }

  private schedule(delay: number) {
    if (this.stopped) return;
    this.timer = setTimeout(() => void this.tick(), delay);
    this.timer.unref?.();
  }

  private adapt(now: number) {
    if (now - this.windowStart < 1000) return;
    this.windowStart = now;
    if (!this.opts.auto) return void (this.stalls = 0);
    const avgRtt = this.rtts.length ? this.rtts.reduce((a, b) => a + b, 0) / this.rtts.length : 0;
    const frameMs = 1000 / this.opts.fps;
    if (this.stalls >= 3 && this.step > 0) {
      this.step--;
      this.fastSeconds = 0;
      this.rtts = [];
    } else if (this.stalls === 0 && avgRtt > 0 && avgRtt < frameMs * 2) {
      if (++this.fastSeconds >= 3 && this.step < LEVELS.length - 1) {
        this.step++;
        this.fastSeconds = 0;
        this.rtts = [];
      }
    } else this.fastSeconds = 0;
    this.stalls = 0;
  }

  async tick() {
    if (this.stopped) return;
    const started = this.now;
    if (!this.d.allowed()) return this.stop();
    // forget acks that never came back
    for (const [seq, at] of this.inflight) if (started - at > ACK_TIMEOUT_MS) this.inflight.delete(seq);
    this.adapt(started);
    if (this.inflight.size >= WINDOW) {
      this.stalls++;
      this.stats.throttled++;
    } else if (!this.busy) {
      this.busy = true;
      try {
        const lvl = this.opts.auto ? LEVELS[this.step]! : { maxWidth: this.opts.maxWidth, quality: this.opts.quality, level: this.level };
        let frame = await this.d.grab(this.opts.displayId, lvl.maxWidth, lvl.quality);
        if (frame.data.length > this.d.maxBytes) frame = await this.d.grab(this.opts.displayId, Math.min(lvl.maxWidth, 1280), Math.min(lvl.quality, 55));
        if (this.stopped) return;
        const now = this.now;
        if (frame.data === this.lastData && now - this.lastSentAt < KEEPALIVE_MS) {
          this.stats.unchanged++;
        } else {
          const seq = ++this.seq;
          this.inflight.set(seq, now);
          if (!this.d.push({ ...frame, ts: now, seq, level: this.level })) return this.stop();
          this.lastData = frame.data;
          this.lastSentAt = now;
          this.stats.sent++;
          this.d.activity();
        }
      } catch {
        /* capture failed once (e.g. display changing) – try again next tick */
      } finally {
        this.busy = false;
      }
    }
    const frameMs = 1000 / this.opts.fps;
    this.schedule(Math.max(0, frameMs - (this.now - started)));
  }
}
