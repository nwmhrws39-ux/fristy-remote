import { useCallback, useEffect, useState } from 'react';
import { Alert, Linking, Text, View } from 'react-native';
import { Download, MonitorUp, RefreshCw } from 'lucide-react-native';
import type { PcUpdateState } from '@fristy/protocol';
import { font, radius, spacing } from '@fristy/ui';
import { useApp } from '../theme';
import { connection } from '../connection/manager';
import { useCan, useConnection } from '../connection/hooks';
import { Button, Card, Muted } from '../components/ui';
import { currentVersion } from '../admin/updates';
import { useUpdate } from '../admin/OwnerUi';

/** Polls the PC's update status while connected (null = unknown / older PC). */
export function usePcUpdate(intervalMs = 15_000) {
  const { status } = useConnection();
  const canMonitor = useCan('monitor');
  const [state, setState] = useState<PcUpdateState | null>(null);
  const [unsupported, setUnsupported] = useState(false);
  const refresh = useCallback(async () => {
    try {
      setState(await connection.call('app.update', {}));
      setUnsupported(false);
    } catch (e) {
      if (/unknown method/i.test((e as Error).message)) setUnsupported(true);
    }
  }, []);
  useEffect(() => {
    if (status !== 'online' || !canMonitor) return;
    void refresh();
    const id = setInterval(() => void refresh(), intervalMs);
    return () => clearInterval(id);
  }, [status, canMonitor, refresh, intervalMs]);
  return { state, unsupported, refresh, setState };
}

/** Dashboard card: shown only when the PC has (or needs) an update. */
export function PcUpdateCard() {
  const { c, t, row } = useApp();
  const { state } = usePcUpdate();
  const canPower = useCan('power');
  const [busy, setBusy] = useState(false);
  const [started, setStarted] = useState(false);
  if (!state || !['available', 'downloading', 'ready'].includes(state.status)) return null;
  const v = state.version ?? '';

  const install = () =>
    Alert.alert(t('pcupd.install'), `${t('pcupd.confirm', { v })}\n\n${state.needsApproval ? t('pcupd.approval') : ''}`, [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('pcupd.install'),
        onPress: async () => {
          setBusy(true);
          try {
            await connection.call('app.updateInstall', { confirm: true });
            setStarted(true);
          } catch (e) {
            Alert.alert(t('pcupd.title'), (e as Error).message);
          } finally {
            setBusy(false);
          }
        }
      }
    ]);

  return (
    <Card style={{ borderColor: state.required ? c.danger : c.accent }}>
      <View style={{ flexDirection: row, alignItems: 'center', gap: spacing.md }}>
        <View style={{ backgroundColor: c.accentSoft, borderRadius: 99, padding: 10 }}>
          <MonitorUp color={c.accent} size={22} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ color: c.text, fontWeight: '800', fontSize: font.body }}>{t('pcupd.title')}</Text>
          <Text style={{ color: c.textMuted, fontSize: font.small }}>
            {started
              ? t('pcupd.started')
              : state.status === 'ready'
                ? t('pcupd.ready', { v })
                : state.status === 'downloading'
                  ? t('pcupd.downloading', { v, p: state.percent ?? 0 })
                  : t('pcupd.available', { v })}
          </Text>
        </View>
      </View>
      {state.required && !started && <Text style={{ color: c.danger, fontWeight: '700', marginTop: spacing.sm }}>{t('pcupd.required')}</Text>}
      {state.status === 'downloading' && (
        <View style={{ height: 8, borderRadius: 4, backgroundColor: c.bgElevated, marginTop: spacing.md, overflow: 'hidden' }}>
          <View style={{ width: `${Math.max(3, state.percent ?? 0)}%`, height: '100%', backgroundColor: c.accent, borderRadius: 4 }} />
        </View>
      )}
      {state.status === 'ready' && !started && (
        <View style={{ marginTop: spacing.md, gap: spacing.sm }}>
          {canPower ? (
            <Button label={t('pcupd.install')} icon={<Download color="#fff" size={16} />} busy={busy} onPress={install} />
          ) : (
            <Muted>{t('pcupd.needPower', { perm: t('perm.power') })}</Muted>
          )}
          {state.needsApproval && <Text style={{ color: c.warning, fontSize: font.tiny }}>⚠️ {t('pcupd.approval')}</Text>}
        </View>
      )}
    </Card>
  );
}

/** Settings card: PC version + check now, and this phone's version (sideloaded apps update with Sideloadly). */
export function UpdatesCard() {
  const { c, t } = useApp();
  const conn = useConnection();
  const { state, unsupported, setState } = usePcUpdate(60_000);
  const phone = useUpdate();
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pcLine = !conn.accepted
    ? null
    : unsupported
      ? t('pcupd.oldPc')
      : !state
        ? '…'
        : state.status === 'disabled'
          ? t('pcupd.devBuild')
          : state.status === 'error'
            ? t('pcupd.error', { e: state.error ?? '' })
            : ['available', 'downloading', 'ready'].includes(state.status)
              ? state.status === 'ready'
                ? t('pcupd.ready', { v: state.version ?? '' })
                : t('pcupd.downloading', { v: state.version ?? '', p: state.percent ?? 0 })
              : state.held
                ? `${t('pcupd.upToDate', { v: state.current ?? '' })} · ${t('pcupd.held', { v: state.held })}`
                : t('pcupd.upToDate', { v: state.current ?? '' });
  return (
    <Card title={`⬆️ ${t('pcupd.updates')}`}>
      {pcLine && <Text style={{ color: c.text, marginBottom: spacing.sm }}>{pcLine}</Text>}
      {conn.accepted && !unsupported && state && state.status !== 'disabled' && (
        <Button
          variant="ghost"
          icon={<RefreshCw color={c.text} size={16} />}
          label={checking ? t('pcupd.checking') : t('pcupd.check')}
          busy={checking}
          onPress={async () => {
            setChecking(true);
            setError(null);
            try {
              setState(await connection.call('app.updateCheck', {}, 20_000));
            } catch (e) {
              setError((e as Error).message);
            } finally {
              setChecking(false);
            }
          }}
        />
      )}
      {error && <Text style={{ color: c.danger, fontSize: font.small }}>{error}</Text>}
      <View style={{ height: 1, backgroundColor: c.cardBorder, marginVertical: spacing.md }} />
      <Text style={{ color: c.text }}>{t('pcupd.phoneVersion', { v: currentVersion() })}</Text>
      <Text style={{ color: phone.latest && phone.required ? c.warning : c.textMuted, fontSize: font.small, marginTop: 2 }}>
        {phone.latest && phone.required ? t('pcupd.phoneNewer', { v: phone.latest }) : t('pcupd.phoneLatest')}
      </Text>
      {phone.url && phone.required && (
        <View style={{ marginTop: spacing.sm, borderRadius: radius.md }}>
          <Button variant="ghost" label={t('pcupd.download')} onPress={() => void Linking.openURL(phone.url!)} />
        </View>
      )}
    </Card>
  );
}
