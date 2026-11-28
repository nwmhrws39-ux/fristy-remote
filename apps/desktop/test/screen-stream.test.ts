import { describe, expect, it } from 'vitest';
import { ScreenStream } from '../src/core/services/screen-stream';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function setup(opts: Partial<{ ack: boolean; changing: boolean; auto: boolean }> = {}) {
  let n = 0;
  let allowed = true;
  const pushed: { seq: number; level: string; w: number }[] = [];
  const s: ScreenStream = new ScreenStream(
    { displayId: 'd', fps: 30, maxWidth: 1600, quality: 74, auto: opts.auto ?? true },
    {
      grab: async (_id, w) => ({ w, h: 100, data: opts.changing === false ? 'same' : `frame-${n++}` }),
      push: (f) => {
        pushed.push({ seq: f.seq, level: f.level, w: f.w });
        if (opts.ack !== false) setTimeout(() => s.ack(f.seq), 5);
        return true;
      },
      allowed: () => allowed,
      activity: () => undefined,
      maxBytes: 1_000_000
    }
  );
  return { s, pushed, deny: () => (allowed = false) };
}

describe('screen stream', () => {
  it('pushes about 30 frames per second on a fast link', async () => {
    const { s, pushed } = setup();
    s.start();
    await wait(1000);
    s.stop();
    expect(pushed.length).toBeGreaterThanOrEqual(24);
    expect(pushed.length).toBeLessThanOrEqual(32);
  });

  it('never has more than 3 unacknowledged frames (no lag builds up) and lowers quality on a slow link', async () => {
    const { s, pushed } = setup({ ack: false });
    s.start();
    await wait(2300);
    s.stop();
    // without acks only the window is sent until the 2.5 s ack timeout
    expect(pushed.length).toBe(3);
    expect(s.stats.throttled).toBeGreaterThan(20);
    expect(s.level).not.toBe('high');
  });

  it('does not resend an unchanged screen (except a keep-alive)', async () => {
    const { s, pushed } = setup({ changing: false });
    s.start();
    await wait(1300);
    s.stop();
    expect(pushed.length).toBeLessThanOrEqual(3);
    expect(s.stats.unchanged).toBeGreaterThan(20);
  });

  it('stops as soon as screen viewing is no longer allowed', async () => {
    const { s, pushed, deny } = setup();
    s.start();
    await wait(200);
    deny();
    await wait(100);
    const count = pushed.length;
    await wait(300);
    expect(pushed.length).toBe(count);
    expect(s.stopped).toBe(true);
  });
});
