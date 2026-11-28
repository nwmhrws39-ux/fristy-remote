import { useEffect, useState } from 'react';
import { ActivityIndicator, Image, Pressable, View, type GestureResponderEvent, type LayoutChangeEvent } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import type { DisplayInfo, ScreenFrame } from '@fristy/protocol';
import { connection } from '../connection/manager';
import { useConnection } from '../connection/hooks';
import { useApp } from '../theme';

export const QUALITY = {
  auto: { maxWidth: 0, quality: 0 }, // adaptive – see useScreenStream
  low: { maxWidth: 1024, quality: 60 },
  medium: { maxWidth: 1600, quality: 74 },
  high: { maxWidth: 2048, quality: 84 },
  max: { maxWidth: 2560, quality: 92 }
} as const;
export type Quality = keyof typeof QUALITY;

/** Steps the adaptive mode moves between (lowest → highest). */
const LADDER: Exclude<Quality, 'auto'>[] = ['low', 'medium', 'high', 'max'];

export function useDisplays(enabled: boolean) {
  const { status } = useConnection();
  const [displays, setDisplays] = useState<DisplayInfo[] | null>(null);
  const [displayId, setDisplayId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!enabled || status !== 'online') return;
    connection
      .call('screen.displays', {})
      .then((d) => {
        setDisplays(d);
        setDisplayId((cur) => (cur && d.some((x) => x.id === cur) ? cur : ((d.find((x) => x.primary) ?? d[0])?.id ?? null)));
        setError(null);
      })
      .catch((e: Error) => setError(e.message));
  }, [enabled, status]);
  return { displays, displayId, setDisplayId, error };
}

/**
 * Live view of the PC screen at up to 30 fps. Newer PCs push frames
 * (screen.streamStart) and the phone acknowledges each one, so frames never
 * wait for a network round trip and no lag builds up; in "auto" the PC adapts
 * resolution/quality to keep the frame rate smooth. Older PCs fall back to
 * pulling frames with two requests in flight.
 */
export function useScreenStream(enabled: boolean, displayId: string | null, quality: Quality) {
  const { status } = useConnection();
  const [frame, setFrame] = useState<ScreenFrame | null>(null);
  const [fps, setFps] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [level, setLevel] = useState<Exclude<Quality, 'auto'>>('high');
  const [streaming, setStreaming] = useState(false);
  useEffect(() => {
    if (!enabled || !displayId || status !== 'online') return;
    let alive = true;
    let latest = 0;
    let lastFrameAt = Date.now();
    const times: number[] = [];
    const show = (f: ScreenFrame) => {
      if (f.ts <= latest) return;
      latest = f.ts;
      lastFrameAt = Date.now();
      setFrame(f);
      setError(null);
      const now = Date.now();
      times.push(now);
      while (times.length && now - times[0]! > 2000) times.shift();
      setFps(times.length / 2);
    };

    /* ---- push mode ---- */
    const preset = quality === 'auto' ? { maxWidth: 1600, quality: 74 } : QUALITY[quality];
    const start = () => connection.call('screen.streamStart', { displayId, fps: 30, maxWidth: preset.maxWidth, quality: preset.quality, auto: quality === 'auto' });
    const off = connection.onScreenFrame((f) => {
      if (!alive) return;
      connection.notify('screen.streamAck', { seq: f.seq });
      if (f.level) setLevel(f.level);
      show(f);
    });
    let watchdog: ReturnType<typeof setInterval> | null = null;

    /* ---- pull mode (older PCs) ---- */
    let step = LADDER.indexOf('high');
    const durations: number[] = [];
    const pullPreset = () => (quality === 'auto' ? QUALITY[LADDER[step]!] : QUALITY[quality]);
    const adapt = (ms: number) => {
      if (quality !== 'auto') return;
      durations.push(ms);
      if (durations.length < 6) return;
      const avg = durations.reduce((a, b) => a + b, 0) / durations.length;
      durations.length = 0;
      if (avg > 450 && step > 0) step--;
      else if (avg < 160 && step < LADDER.length - 1) step++;
      else return;
      setLevel(LADDER[step]!);
    };
    const worker = async () => {
      while (alive) {
        const started = Date.now();
        try {
          const f = await connection.call('screen.frame', { displayId, ...pullPreset() }, 20_000);
          if (!alive) break;
          adapt(Date.now() - started);
          show(f);
        } catch (e) {
          if (!alive) break;
          setError((e as Error).message);
          await new Promise((r) => setTimeout(r, 1500));
        }
      }
    };
    let second: ReturnType<typeof setTimeout> | null = null;

    void start().then(
      () => {
        if (!alive) return;
        setStreaming(true);
        // restart the stream if it went quiet (e.g. the PC restarted it after a hiccup)
        watchdog = setInterval(() => {
          if (alive && Date.now() - lastFrameAt > 4000) {
            lastFrameAt = Date.now();
            void start().catch((e: Error) => setError(e.message));
          }
        }, 2000);
      },
      (e: Error) => {
        if (!alive) return;
        if (/unknown method/i.test(e.message)) {
          setStreaming(false);
          void worker();
          second = setTimeout(() => void worker(), 120);
        } else setError(e.message);
      }
    );

    return () => {
      alive = false;
      off();
      if (watchdog) clearInterval(watchdog);
      if (second) clearTimeout(second);
      connection.notify('screen.streamStop', {});
    };
  }, [enabled, displayId, quality, status]);
  return { frame, fps, error, level: quality === 'auto' ? level : quality, streaming };
}

/** Fast cursor-only updates (no image), so the pointer moves smoothly between frames. */
export function useCursor(enabled: boolean, displayId: string | null) {
  // (callers pass enabled=false while a stream is active – every streamed frame carries the cursor)
  const { status } = useConnection();
  const [cursor, setCursor] = useState<{ x: number; y: number } | null>(null);
  useEffect(() => {
    if (!enabled || !displayId || status !== 'online') return;
    let alive = true;
    void (async () => {
      while (alive) {
        const t = Date.now();
        try {
          const c = await connection.call('screen.cursor', { displayId }, 5000);
          if (alive) setCursor(c);
        } catch {
          /* keep last */
        }
        await new Promise((r) => setTimeout(r, Math.max(0, 60 - (Date.now() - t))));
      }
    })();
    return () => {
      alive = false;
    };
  }, [enabled, displayId, status]);
  return cursor;
}

/**
 * Two stacked images: a new frame decodes in the hidden one and only then
 * replaces the visible one – no blank flashes between frames.
 */
function BufferedImage({ uri }: { uri: string }) {
  const [slots, setSlots] = useState<{ a: string; b: string | null; front: 'a' | 'b' }>({ a: uri, b: null, front: 'a' });
  useEffect(() => {
    setSlots((s) => (s.front === 'a' ? { ...s, b: uri } : { ...s, a: uri }));
  }, [uri]);
  const style = { position: 'absolute' as const, top: 0, left: 0, width: '100%' as const, height: '100%' as const };
  const layer = (name: 'a' | 'b') => {
    const src = slots[name];
    if (!src) return null;
    const front = slots.front === name;
    return (
      <Image
        key={name}
        source={{ uri: src }}
        style={[style, { opacity: front ? 1 : 0, zIndex: front ? 1 : 0 }]}
        resizeMode="stretch"
        fadeDuration={0}
        onLoad={() => {
          if (!front) setSlots((s) => (s[name] === src ? { ...s, front: name } : s));
        }}
      />
    );
  };
  return (
    <>
      {layer('a')}
      {layer('b')}
    </>
  );
}

function CursorArrow({ size = 22 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M4 2 L4 19 L8.5 14.8 L11.6 21.5 L14.4 20.2 L11.3 13.6 L17.5 13.6 Z" fill="#fff" stroke="#000" strokeWidth={1.4} strokeLinejoin="round" />
    </Svg>
  );
}

/**
 * Shows a frame with the PC's mouse cursor drawn on top. Optional taps report
 * normalized coordinates (0..1) for click-at-position.
 */
export function FrameView({
  frame,
  cursor,
  width,
  onTap,
  onLongTap
}: {
  frame: ScreenFrame | null;
  cursor: { x: number; y: number } | null | undefined;
  width?: number | `${number}%`;
  onTap?: (x: number, y: number) => void;
  onLongTap?: (x: number, y: number) => void;
}) {
  const { c } = useApp();
  const [box, setBox] = useState({ w: 0, h: 0 });
  const aspect = frame ? frame.w / frame.h : 16 / 9;
  const pos = cursor ?? frame?.cursor ?? null;
  const norm = (e: GestureResponderEvent) => ({
    x: Math.min(1, Math.max(0, e.nativeEvent.locationX / Math.max(1, box.w))),
    y: Math.min(1, Math.max(0, e.nativeEvent.locationY / Math.max(1, box.h)))
  });
  return (
    <Pressable
      disabled={!onTap && !onLongTap}
      onPress={(e) => {
        const p = norm(e);
        onTap?.(p.x, p.y);
      }}
      onLongPress={(e) => {
        const p = norm(e);
        onLongTap?.(p.x, p.y);
      }}
      onLayout={(e: LayoutChangeEvent) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
      style={{ width: width ?? '100%', aspectRatio: aspect, backgroundColor: '#000' }}
    >
      {frame ? (
        <BufferedImage uri={`data:image/jpeg;base64,${frame.data}`} />
      ) : (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <ActivityIndicator color={c.accent} />
        </View>
      )}
      {pos && box.w > 0 && (
        <View pointerEvents="none" style={{ position: 'absolute', left: pos.x * box.w - 3, top: pos.y * box.h - 2 }}>
          <CursorArrow />
        </View>
      )}
    </Pressable>
  );
}
