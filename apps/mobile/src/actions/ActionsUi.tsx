import { useCallback, useEffect, useState, type ComponentType } from 'react';
import { Alert, Linking, Modal, Pressable, ScrollView, Text, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import {
  AppWindow,
  ArrowLeftRight,
  Camera,
  ClipboardCopy,
  ClipboardPaste,
  Copy,
  FastForward,
  Gamepad2,
  Globe,
  Keyboard,
  Languages,
  Lock,
  Monitor,
  MonitorOff,
  Moon,
  Pause,
  Pencil,
  Plus,
  Power,
  RotateCcw,
  Rewind,
  Scissors,
  Volume1,
  Volume2,
  VolumeX,
  X,
  Zap,
  type LucideProps
} from 'lucide-react-native';
import type { KeyName, Permission } from '@fristy/protocol';
import type { StringKey } from '@fristy/shared';
import { font, radius, spacing } from '@fristy/ui';
import { useApp } from '../theme';
import { connection } from '../connection/manager';
import { useCan, useConnection } from '../connection/hooks';
import { Card, Muted, Title, haptic } from '../components/ui';
import {
  LINK_ACTIONS,
  MAX_QUICK,
  loadQuick,
  needsConfirm,
  parseActionLink,
  permissionFor,
  runAction,
  safeFromLink,
  sameAction,
  saveQuick,
  type Modifier,
  type QuickAction
} from './actions';

type Icon = ComponentType<LucideProps>;

/* ---------------- labels & icons ---------------- */

export const SHORTCUTS: { group: 'kb.groupEdit' | 'kb.groupWindows' | 'kb.groupBrowser'; label: StringKey; key: KeyName; mods: Modifier[]; icon: Icon; confirm?: boolean }[] = [
  { group: 'kb.groupEdit', label: 'kb.copy', key: 'c', mods: ['ctrl'], icon: Copy },
  { group: 'kb.groupEdit', label: 'kb.paste', key: 'v', mods: ['ctrl'], icon: ClipboardPaste },
  { group: 'kb.groupEdit', label: 'kb.cut', key: 'x', mods: ['ctrl'], icon: Scissors },
  { group: 'kb.groupEdit', label: 'kb.undo', key: 'z', mods: ['ctrl'], icon: RotateCcw },
  { group: 'kb.groupEdit', label: 'kb.redo', key: 'y', mods: ['ctrl'], icon: RotateCcw },
  { group: 'kb.groupEdit', label: 'kb.selectAll', key: 'a', mods: ['ctrl'], icon: ClipboardCopy },
  { group: 'kb.groupEdit', label: 'kb.save', key: 's', mods: ['ctrl'], icon: ClipboardCopy },
  { group: 'kb.groupEdit', label: 'kb.find', key: 'f', mods: ['ctrl'], icon: Keyboard },
  { group: 'kb.groupEdit', label: 'kb.enter', key: 'enter', mods: [], icon: Keyboard },
  { group: 'kb.groupEdit', label: 'kb.escape', key: 'escape', mods: [], icon: X },
  { group: 'kb.groupWindows', label: 'kb.altTab', key: 'tab', mods: ['alt'], icon: ArrowLeftRight },
  { group: 'kb.groupWindows', label: 'kb.desktop', key: 'd', mods: ['win'], icon: Monitor },
  { group: 'kb.groupWindows', label: 'kb.minimize', key: 'm', mods: ['win'], icon: Monitor },
  { group: 'kb.groupWindows', label: 'kb.taskView', key: 'tab', mods: ['win'], icon: AppWindow },
  { group: 'kb.groupWindows', label: 'kb.explorer', key: 'e', mods: ['win'], icon: AppWindow },
  { group: 'kb.groupWindows', label: 'kb.settings', key: 'i', mods: ['win'], icon: AppWindow },
  { group: 'kb.groupWindows', label: 'kb.snip', key: 's', mods: ['win', 'shift'], icon: Camera },
  { group: 'kb.groupWindows', label: 'kb.printScreen', key: 'printScreen', mods: [], icon: Camera },
  { group: 'kb.groupWindows', label: 'kb.clipHistory', key: 'v', mods: ['win'], icon: ClipboardPaste },
  { group: 'kb.groupWindows', label: 'kb.language', key: 'space', mods: ['win'], icon: Languages },
  { group: 'kb.groupWindows', label: 'kb.closeWindow', key: 'f4', mods: ['alt'], icon: X, confirm: true },
  { group: 'kb.groupBrowser', label: 'kb.newTab', key: 't', mods: ['ctrl'], icon: Plus },
  { group: 'kb.groupBrowser', label: 'kb.closeTab', key: 'w', mods: ['ctrl'], icon: X },
  { group: 'kb.groupBrowser', label: 'kb.reopenTab', key: 't', mods: ['ctrl', 'shift'], icon: RotateCcw },
  { group: 'kb.groupBrowser', label: 'kb.nextTab', key: 'tab', mods: ['ctrl'], icon: ArrowLeftRight },
  { group: 'kb.groupBrowser', label: 'kb.refresh', key: 'f5', mods: [], icon: RotateCcw },
  { group: 'kb.groupBrowser', label: 'kb.fullscreen', key: 'f11', mods: [], icon: Monitor }
];

const POWER_LABEL: Record<string, StringKey> = { lock: 'qa.lock', sleep: 'qa.sleep', monitorOff: 'qa.monitorOff', monitorOn: 'qa.monitorOn', shutdown: 'qa.shutdown', restart: 'qa.restart' };
const MEDIA_LABEL: Record<string, StringKey> = { playPause: 'qa.playPause', next: 'qa.next', previous: 'qa.previous' };
const VOLUME_LABEL: Record<string, StringKey> = { up: 'qa.volUp', down: 'qa.volDown', mute: 'qa.mute' };

export function actionLabel(a: QuickAction, t: (k: StringKey) => string): string {
  switch (a.kind) {
    case 'power':
      return t(POWER_LABEL[a.action]!);
    case 'media':
      return t(MEDIA_LABEL[a.action]!);
    case 'volume':
      return t(VOLUME_LABEL[a.action]!);
    case 'keys': {
      const s = SHORTCUTS.find((x) => x.key === a.key && x.mods.join() === a.modifiers.join());
      return s ? t(s.label) : a.label;
    }
    default:
      return a.label;
  }
}

function actionIcon(a: QuickAction): Icon {
  switch (a.kind) {
    case 'power':
      return { lock: Lock, sleep: Moon, monitorOff: MonitorOff, monitorOn: Monitor, shutdown: Power, restart: RotateCcw }[a.action];
    case 'media':
      return { playPause: Pause, next: FastForward, previous: Rewind }[a.action];
    case 'volume':
      return { up: Volume2, down: Volume1, mute: VolumeX }[a.action];
    case 'app':
      return AppWindow;
    case 'game':
      return Gamepad2;
    case 'url':
      return Globe;
    case 'macro':
      return Zap;
    case 'keys':
      return SHORTCUTS.find((x) => x.key === a.key && x.mods.join() === a.modifiers.join())?.icon ?? Keyboard;
  }
}

/** Link that starts this action from Siri / Shortcuts / Back Tap. */
export function actionLink(a: QuickAction): string | null {
  const fixed = Object.entries(LINK_ACTIONS).find(([, v]) => sameAction(v, a))?.[0];
  if (fixed) return `fristy://${fixed}`;
  if (a.kind === 'app' || a.kind === 'game' || a.kind === 'macro') return `fristy://${a.kind}/${encodeURIComponent(a.id)}`;
  return null;
}

/** Runs an action with haptics, a confirmation where needed and a short result note. */
export function useRunAction() {
  const { t, prefs } = useApp();
  const [note, setNote] = useState<string | null>(null);
  const run = useCallback(
    (a: QuickAction, confirmFirst = needsConfirm(a)) => {
      const name = actionLabel(a, t);
      const go = async () => {
        haptic(prefs.haptics, 'medium');
        try {
          await runAction(a);
          setNote(t('siri.done', { name }));
        } catch (e) {
          setNote(t('siri.failed', { name, e: (e as Error).message }));
        }
        setTimeout(() => setNote(null), 3000);
      };
      if (confirmFirst) Alert.alert(name, t('qa.confirm', { name }), [{ text: t('common.cancel'), style: 'cancel' }, { text: t('common.confirm'), onPress: () => void go() }]);
      else void go();
    },
    [t, prefs.haptics]
  );
  return { run, note };
}

/* ---------------- Quick actions card (dashboard) ---------------- */

export function QuickActionsCard() {
  const { c, t, row } = useApp();
  const conn = useConnection();
  const perms = conn.accepted?.permissions ?? [];
  const [list, setList] = useState<QuickAction[] | null>(null);
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [copied, setCopied] = useState(false);
  const { run, note } = useRunAction();
  useEffect(() => {
    void loadQuick().then(setList);
  }, []);
  const update = (next: QuickAction[]) => {
    setList(next);
    void saveQuick(next);
  };
  if (!list || conn.status !== 'online') return null;
  const usable = (a: QuickAction) => perms.includes(permissionFor(a));

  return (
    <Card
      title={`⚡ ${t('qa.title')}`}
      right={
        <Pressable onPress={() => setEditing((e) => !e)} hitSlop={10} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          <Pencil color={c.accent} size={14} />
          <Text style={{ color: c.accent, fontWeight: '700', fontSize: font.small }}>{editing ? t('qa.done') : t('qa.edit')}</Text>
        </Pressable>
      }
    >
      {list.length === 0 && !editing && <Muted>{t('qa.empty')}</Muted>}
      <View style={{ flexDirection: row, flexWrap: 'wrap', gap: spacing.sm }}>
        {list.map((a, i) => {
          const I = actionIcon(a);
          const ok = usable(a);
          return (
            <Pressable
              key={i}
              disabled={!editing && !ok}
              onPress={() => (editing ? update(list.filter((_, j) => j !== i)) : run(a))}
              onLongPress={async () => {
                const link = actionLink(a);
                if (!link) return;
                await Clipboard.setStringAsync(link);
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
              }}
              style={({ pressed }) => ({
                width: '23%',
                aspectRatio: 1,
                borderRadius: radius.lg,
                alignItems: 'center',
                justifyContent: 'center',
                gap: 4,
                padding: 4,
                backgroundColor: pressed ? c.accent : c.bgElevated,
                borderWidth: 1,
                borderColor: editing ? c.danger + '88' : c.cardBorder,
                opacity: ok || editing ? 1 : 0.35
              })}
            >
              {({ pressed }) => (
                <>
                  <I color={pressed ? '#fff' : c.accent} size={22} />
                  <Text numberOfLines={2} style={{ color: pressed ? '#fff' : c.text, fontSize: 10, fontWeight: '700', textAlign: 'center' }}>
                    {actionLabel(a, t)}
                  </Text>
                  {editing && (
                    <View style={{ position: 'absolute', top: 3, right: 3, backgroundColor: c.danger, borderRadius: 99, padding: 2 }}>
                      <X color="#fff" size={10} />
                    </View>
                  )}
                </>
              )}
            </Pressable>
          );
        })}
        {editing && list.length < MAX_QUICK && (
          <Pressable
            onPress={() => setAdding(true)}
            style={{ width: '23%', aspectRatio: 1, borderRadius: radius.lg, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderStyle: 'dashed', borderColor: c.accent }}
          >
            <Plus color={c.accent} size={24} />
            <Text style={{ color: c.accent, fontSize: 10, fontWeight: '700' }}>{t('qa.add')}</Text>
          </Pressable>
        )}
      </View>
      {(note || copied) && <Text style={{ color: c.textMuted, fontSize: font.small, marginTop: spacing.sm }}>{copied ? t('siri.copied') : note}</Text>}
      <AddActionModal
        visible={adding}
        perms={perms}
        onClose={() => setAdding(false)}
        onPick={(a) => {
          if (!list.some((x) => sameAction(x, a))) update([...list, a]);
          setAdding(false);
        }}
      />
    </Card>
  );
}

function AddActionModal({ visible, perms, onClose, onPick }: { visible: boolean; perms: readonly Permission[]; onClose: () => void; onPick: (a: QuickAction) => void }) {
  const { c, t } = useApp();
  const [apps, setApps] = useState<QuickAction[]>([]);
  const [games, setGames] = useState<QuickAction[]>([]);
  const [urls, setUrls] = useState<QuickAction[]>([]);
  const [macros, setMacros] = useState<QuickAction[]>([]);
  useEffect(() => {
    if (!visible) return;
    if (perms.includes('apps')) {
      void connection.call('apps.list', {}).then((l) => setApps(l.map((x) => ({ kind: 'app', id: x.id, label: x.name.slice(0, 40) }))), () => undefined);
      void connection.call('apps.urls', {}).then((l) => setUrls(l.map((x) => ({ kind: 'url', url: x.url, label: x.label.slice(0, 40) }))), () => undefined);
    }
    if (perms.includes('games')) void connection.call('games.list', {}).then((l) => setGames(l.map((x) => ({ kind: 'game', id: x.id, label: x.name.slice(0, 40) }))), () => undefined);
    if (perms.includes('macros')) void connection.call('macros.list', {}).then((l) => setMacros(l.map((x) => ({ kind: 'macro', id: x.id, label: x.name.slice(0, 40) }))), () => undefined);
  }, [visible, perms]);

  const groups: { title: StringKey; items: QuickAction[] }[] = [
    { title: 'qa.cat.power', items: (['lock', 'monitorOff', 'monitorOn', 'sleep', 'restart', 'shutdown'] as const).map((action) => ({ kind: 'power', action })) },
    { title: 'qa.cat.media', items: (['playPause', 'next', 'previous'] as const).map((action) => ({ kind: 'media', action })) },
    { title: 'qa.cat.volume', items: (['up', 'down', 'mute'] as const).map((action) => ({ kind: 'volume', action })) },
    { title: 'qa.cat.apps', items: apps },
    { title: 'qa.cat.games', items: games },
    { title: 'qa.cat.urls', items: urls },
    { title: 'qa.cat.macros', items: macros },
    { title: 'qa.cat.keys', items: SHORTCUTS.filter((s) => !s.confirm).map((s) => ({ kind: 'keys', key: s.key, modifiers: s.mods, label: t(s.label) })) }
  ];

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: c.bg }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: spacing.lg }}>
          <Text style={{ color: c.text, fontSize: font.h1, fontWeight: '800' }}>{t('qa.addTitle')}</Text>
          <Pressable onPress={onClose} hitSlop={12} accessibilityLabel={t('common.close')}>
            <X color={c.text} size={22} />
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={{ padding: spacing.lg, paddingTop: 0, paddingBottom: 60 }}>
          {groups
            .filter((g) => g.items.length && perms.includes(permissionFor(g.items[0]!)))
            .map((g) => (
              <View key={g.title} style={{ marginBottom: spacing.lg }}>
                <Text style={{ color: c.textMuted, fontWeight: '800', fontSize: font.tiny, letterSpacing: 1, marginBottom: spacing.sm }}>{t(g.title).toUpperCase()}</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {g.items.map((a, i) => {
                    const I = actionIcon(a);
                    return (
                      <Pressable
                        key={i}
                        onPress={() => onPick(a)}
                        style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 9, borderRadius: radius.pill, backgroundColor: pressed ? c.accentSoft : c.card, borderWidth: 1, borderColor: c.cardBorder })}
                      >
                        <I color={c.accent} size={15} />
                        <Text style={{ color: c.text, fontWeight: '600', fontSize: font.small }}>{actionLabel(a, t)}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            ))}
        </ScrollView>
      </View>
    </Modal>
  );
}

/* ---------------- Keyboard shortcuts screen ---------------- */

export function ShortcutsScreen() {
  const { c, t, row } = useApp();
  const conn = useConnection();
  const can = useCan('input');
  const inputOn = conn.accepted?.host.inputEnabled ?? false;
  const { run, note } = useRunAction();
  const [added, setAdded] = useState(false);
  const groups = ['kb.groupEdit', 'kb.groupWindows', 'kb.groupBrowser'] as const;
  return (
    <ScrollView contentContainerStyle={{ padding: spacing.lg, paddingBottom: 120 }}>
      <Title sub={t('kb.hint')}>{t('kb.title')}</Title>
      {conn.status === 'online' && (!can || !inputOn) && <Text style={{ color: c.warning, marginBottom: spacing.md }}>{can ? t('kb.inputOff') : `${t('perm.input')} – ${t('common.disabled')}`}</Text>}
      {(note || added) && <Text style={{ color: c.textMuted, marginBottom: spacing.sm }}>{added ? t('kb.added') : note}</Text>}
      {groups.map((g) => (
        <View key={g} style={{ marginBottom: spacing.lg }}>
          <Text style={{ color: c.textMuted, fontWeight: '800', fontSize: font.tiny, letterSpacing: 1, marginBottom: spacing.sm }}>{t(g).toUpperCase()}</Text>
          <View style={{ flexDirection: row, flexWrap: 'wrap', gap: spacing.sm }}>
            {SHORTCUTS.filter((s) => s.group === g).map((s) => {
              const a: QuickAction = { kind: 'keys', key: s.key, modifiers: s.mods, label: t(s.label) };
              const combo = [...s.mods.map((m) => ({ ctrl: 'Ctrl', alt: 'Alt', shift: 'Shift', win: 'Win' })[m]), s.key.length === 1 ? s.key.toUpperCase() : s.key === 'printScreen' ? 'PrtSc' : s.key.toUpperCase()].join('+');
              return (
                <Pressable
                  key={s.label}
                  disabled={!can || !inputOn}
                  onPress={() => (s.confirm ? Alert.alert(t(s.label), t('kb.closeConfirm'), [{ text: t('common.cancel'), style: 'cancel' }, { text: t('common.confirm'), onPress: () => run(a, false) }]) : run(a, false))}
                  onLongPress={async () => {
                    if (s.confirm) return;
                    const list = await loadQuick();
                    if (!list.some((x) => sameAction(x, a))) await saveQuick([...list, a]);
                    setAdded(true);
                    setTimeout(() => setAdded(false), 2000);
                  }}
                  style={({ pressed }) => ({
                    width: '31.5%',
                    paddingVertical: 14,
                    paddingHorizontal: 6,
                    borderRadius: radius.lg,
                    alignItems: 'center',
                    gap: 6,
                    backgroundColor: pressed ? c.accent : c.card,
                    borderWidth: 1,
                    borderColor: c.cardBorder,
                    opacity: can && inputOn ? 1 : 0.4
                  })}
                >
                  {({ pressed }) => (
                    <>
                      <s.icon color={pressed ? '#fff' : c.accent} size={20} />
                      <Text numberOfLines={2} style={{ color: pressed ? '#fff' : c.text, fontWeight: '700', fontSize: 11, textAlign: 'center' }}>
                        {t(s.label)}
                      </Text>
                      <Text style={{ color: pressed ? '#ffffffaa' : c.textFaint, fontSize: 9 }}>{combo}</Text>
                    </>
                  )}
                </Pressable>
              );
            })}
          </View>
        </View>
      ))}
    </ScrollView>
  );
}

/* ---------------- Siri & Back Tap (settings) ---------------- */

export function SiriCard() {
  const { c, t } = useApp();
  const [copied, setCopied] = useState<string | null>(null);
  return (
    <Card title={`🗣️ ${t('siri.title')}`}>
      <Muted>{t('siri.hint')}</Muted>
      <View style={{ marginTop: spacing.md, gap: 6 }}>
        {Object.entries(LINK_ACTIONS).map(([name, a]) => (
          <Pressable
            key={name}
            onPress={async () => {
              await Clipboard.setStringAsync(`fristy://${name}`);
              setCopied(name);
              setTimeout(() => setCopied(null), 1500);
            }}
            style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: 10, borderRadius: radius.md, backgroundColor: pressed ? c.accentSoft : c.bgElevated })}
          >
            <Text style={{ color: c.text, flex: 1, fontWeight: '600' }}>{actionLabel(a, t)}</Text>
            <Text style={{ color: c.textMuted, fontSize: font.tiny }}>{copied === name ? t('siri.copied') : `fristy://${name}`}</Text>
            <Copy color={c.textMuted} size={14} />
          </Pressable>
        ))}
      </View>
      <Text style={{ color: c.textFaint, fontSize: font.tiny, marginTop: spacing.md }}>{t('siri.more')}</Text>
      <Text style={{ color: c.warning, fontSize: font.tiny, marginTop: 4 }}>{t('siri.confirmNote')}</Text>
    </Card>
  );
}

/* ---------------- fristy:// links (Siri, Shortcuts, Back Tap) ---------------- */

/**
 * Runs actions opened via fristy://… once the PC is connected. Protective or
 * harmless actions (lock, screen off/on, media, volume) run straight away;
 * everything else asks first.
 */
export function ActionLinkHandler() {
  const { c, t } = useApp();
  const conn = useConnection();
  const { run, note } = useRunAction();
  const [pending, setPending] = useState<QuickAction | null>(null);

  useEffect(() => {
    const take = (url: string | null | undefined) => {
      const a = url ? parseActionLink(url) : null;
      if (a) setPending(a);
    };
    void Linking.getInitialURL().then(take);
    const sub = Linking.addEventListener('url', (e) => take(e.url));
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (!pending || conn.status !== 'online') return;
    const a = pending;
    setPending(null);
    run(a, !safeFromLink(a));
  }, [pending, conn.status, run]);

  const text = pending ? t('siri.waiting') : note;
  if (!text) return null;
  return (
    <View pointerEvents="none" style={{ position: 'absolute', top: 60, left: 16, right: 16, alignItems: 'center', zIndex: 50 }}>
      <View style={{ backgroundColor: c.bgElevated, borderColor: c.accent, borderWidth: 1, borderRadius: radius.pill, paddingHorizontal: 16, paddingVertical: 10 }}>
        <Text style={{ color: c.text, fontWeight: '700' }}>{text}</Text>
      </View>
    </View>
  );
}
