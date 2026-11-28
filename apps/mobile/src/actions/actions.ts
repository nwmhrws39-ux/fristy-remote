import type { KeyName, Permission } from '@fristy/protocol';
import { connection } from '../connection/manager';
import { readFileJson, writeFileJson } from '../store/files';

/*
 * One-tap actions shared by Quick actions, the Shortcuts screen and Siri /
 * Back Tap links (fristy://…). Every action is an ordinary, permission-checked
 * call to the PC – nothing here can do more than the buttons in the app.
 */

export type PowerAct = 'lock' | 'sleep' | 'monitorOff' | 'monitorOn' | 'shutdown' | 'restart';
export type MediaAct = 'playPause' | 'next' | 'previous';
export type VolumeAct = 'up' | 'down' | 'mute';
export type Modifier = 'ctrl' | 'alt' | 'shift' | 'win';

export type QuickAction =
  | { kind: 'power'; action: PowerAct }
  | { kind: 'media'; action: MediaAct }
  | { kind: 'volume'; action: VolumeAct }
  | { kind: 'app'; id: string; label: string }
  | { kind: 'game'; id: string; label: string }
  | { kind: 'url'; url: string; label: string }
  | { kind: 'macro'; id: string; label: string }
  | { kind: 'keys'; key: KeyName; modifiers: Modifier[]; label: string };

export function permissionFor(a: QuickAction): Permission {
  switch (a.kind) {
    case 'power':
      return 'power';
    case 'media':
    case 'volume':
      return 'audio';
    case 'app':
    case 'url':
      return 'apps';
    case 'game':
      return 'games';
    case 'macro':
      return 'macros';
    case 'keys':
      return 'input';
  }
}

/** Actions that ask "are you sure?" first (and always when started from a link). */
export function needsConfirm(a: QuickAction): boolean {
  return (a.kind === 'power' && (a.action === 'shutdown' || a.action === 'restart' || a.action === 'sleep')) || a.kind === 'macro';
}

/** Actions that are safe to start from a link without asking (protective or harmless). */
export function safeFromLink(a: QuickAction): boolean {
  return (a.kind === 'power' && (a.action === 'lock' || a.action === 'monitorOff' || a.action === 'monitorOn')) || a.kind === 'media' || a.kind === 'volume';
}

export async function runAction(a: QuickAction): Promise<void> {
  switch (a.kind) {
    case 'power':
      await connection.call('power.action', { action: a.action, confirm: true });
      return;
    case 'media':
      await connection.call('audio.media', { action: a.action });
      return;
    case 'volume': {
      const st = await connection.call('audio.state', {});
      if (a.action === 'mute') await connection.call('audio.setMute', { muted: !st.muted });
      else await connection.call('audio.setVolume', { level: Math.max(0, Math.min(100, (st.volume ?? 50) + (a.action === 'up' ? 10 : -10))) });
      return;
    }
    case 'app':
      await connection.call('apps.launch', { appId: a.id });
      return;
    case 'game':
      await connection.call('games.launch', { gameId: a.id });
      return;
    case 'url':
      await connection.call('apps.openUrl', { url: a.url });
      return;
    case 'macro':
      await connection.call('macros.run', { macroId: a.id });
      return;
    case 'keys':
      await connection.call('input.key', { key: a.key, modifiers: a.modifiers });
      return;
  }
}

/* ---------------- Quick actions (saved on this phone) ---------------- */

const K = 'quick-actions.json';
export const DEFAULT_QUICK: QuickAction[] = [
  { kind: 'power', action: 'lock' },
  { kind: 'media', action: 'playPause' },
  { kind: 'volume', action: 'mute' },
  { kind: 'power', action: 'monitorOff' }
];
export const MAX_QUICK = 12;

export const loadQuick = () => readFileJson<QuickAction[]>(K, DEFAULT_QUICK);
export const saveQuick = (list: QuickAction[]) => writeFileJson(K, list.slice(0, MAX_QUICK));
export const sameAction = (a: QuickAction, b: QuickAction) => JSON.stringify(a) === JSON.stringify(b);

/* ---------------- Siri / Shortcuts / Back Tap links ---------------- */

/** Fixed link names → actions (plus fristy://app/<id>, fristy://game/<id>, fristy://macro/<id>). */
export const LINK_ACTIONS: Record<string, QuickAction> = {
  lock: { kind: 'power', action: 'lock' },
  sleep: { kind: 'power', action: 'sleep' },
  shutdown: { kind: 'power', action: 'shutdown' },
  restart: { kind: 'power', action: 'restart' },
  'monitor-off': { kind: 'power', action: 'monitorOff' },
  'monitor-on': { kind: 'power', action: 'monitorOn' },
  'play-pause': { kind: 'media', action: 'playPause' },
  next: { kind: 'media', action: 'next' },
  previous: { kind: 'media', action: 'previous' },
  mute: { kind: 'volume', action: 'mute' },
  'volume-up': { kind: 'volume', action: 'up' },
  'volume-down': { kind: 'volume', action: 'down' }
};

const ID = /^[A-Za-z0-9:_.-]{1,64}$/;

/** Parses fristy://<action> or fristy://<app|game|macro>/<id>. Anything else → null. */
export function parseActionLink(url: string): QuickAction | null {
  const m = /^fristy:\/\/([a-z-]+)(?:\/([^/?#]+))?\/?$/i.exec(url.trim());
  if (!m) return null;
  const name = m[1]!.toLowerCase();
  const arg = m[2] ? decodeURIComponent(m[2]) : null;
  if (!arg) return LINK_ACTIONS[name] ?? null;
  if (!ID.test(arg)) return null;
  if (name === 'app') return { kind: 'app', id: arg, label: arg };
  if (name === 'game') return { kind: 'game', id: arg, label: arg };
  if (name === 'macro') return { kind: 'macro', id: arg, label: arg };
  return null;
}

/* ---------------- Clipboard history (this phone only) ---------------- */

export const CLIP_FILE = 'clipboard-history.json';
const KC = CLIP_FILE;
export interface ClipItem {
  text: string;
  dir: 'toPc' | 'fromPc';
  at: number;
}
export const loadClips = () => readFileJson<ClipItem[]>(KC, []);
export async function addClip(item: Omit<ClipItem, 'at'>): Promise<ClipItem[]> {
  const list = (await loadClips()).filter((x) => x.text !== item.text);
  const next = [{ ...item, text: item.text.slice(0, 2000), at: Date.now() }, ...list].slice(0, 20);
  await writeFileJson(KC, next);
  return next;
}
export const clearClips = () => writeFileJson(KC, [] as ClipItem[]);
