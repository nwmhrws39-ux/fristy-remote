import { useMemo, useState } from 'react';
import { AppWindow, Check, Globe, Plus, Search, ShieldCheck, Sparkles, Trash2 } from 'lucide-react';
import type { StringKey } from '@fristy/shared/src/i18n';
import { errorText, invoke } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { useAction, useIpc } from '../lib/hooks';
import { Badge, Button, Card, Empty, ErrorNote, Field, Modal, cx, inputClass } from '../components/ui';

interface AppRow {
  id: string;
  name: string;
  path: string;
  icon: string | null;
}
interface UrlRow {
  id: string;
  label: string;
  url: string;
}
interface InstalledApp {
  key: string;
  name: string;
  path: string;
  source: 'preset' | 'startmenu' | 'store';
  added: boolean;
}

/** Popular websites for one-click approval. */
const QUICK_SITES: { label: string; url: string }[] = [
  { label: 'YouTube', url: 'https://www.youtube.com/' },
  { label: 'Netflix', url: 'https://www.netflix.com/' },
  { label: 'Twitch', url: 'https://www.twitch.tv/' },
  { label: 'Spotify', url: 'https://open.spotify.com/' },
  { label: 'Disney+', url: 'https://www.disneyplus.com/' },
  { label: 'Prime Video', url: 'https://www.primevideo.com/' },
  { label: 'Google', url: 'https://www.google.com/' },
  { label: 'Gmail', url: 'https://mail.google.com/' },
  { label: 'Google Maps', url: 'https://maps.google.com/' },
  { label: 'WhatsApp Web', url: 'https://web.whatsapp.com/' },
  { label: 'ChatGPT', url: 'https://chatgpt.com/' },
  { label: 'Instagram', url: 'https://www.instagram.com/' },
  { label: 'TikTok', url: 'https://www.tiktok.com/' },
  { label: 'Facebook', url: 'https://www.facebook.com/' },
  { label: 'X', url: 'https://x.com/' },
  { label: 'Reddit', url: 'https://www.reddit.com/' },
  { label: 'Wikipedia', url: 'https://www.wikipedia.org/' },
  { label: 'ynet', url: 'https://www.ynet.co.il/' },
  { label: 'כאן', url: 'https://www.kan.org.il/' },
  { label: 'GitHub', url: 'https://github.com/' }
];

const hostOf = (u: string) => {
  try {
    return new URL(u).hostname.replace(/^www\./, '');
  } catch {
    return u;
  }
};

export function Apps() {
  const { t } = useI18n();
  const apps = useIpc<AppRow[]>('apps.list');
  const urls = useIpc<UrlRow[]>('urls.list');
  const act = useAction();
  const [label, setLabel] = useState('');
  const [url, setUrl] = useState('https://');
  const [picker, setPicker] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const approvedHosts = new Set((urls.data ?? []).map((u) => hostOf(u.url)));

  return (
    <div className="space-y-6">
      <header className="flex items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">{t('nav.apps')}</h1>
          <p className="mt-1 text-sm text-muted">{t('apps.hint')}</p>
        </div>
        <div className="flex shrink-0 gap-2">
          <Button variant="ghost" icon={<Sparkles className="size-4" />} onClick={() => setPicker(true)}>
            {t('apps.detect')}
          </Button>
          <Button icon={<Plus className="size-4" />} onClick={() => void act.run(() => invoke('apps.addDialog')).then(apps.reload)}>
            {t('apps.add')}
          </Button>
        </div>
      </header>
      <ErrorNote>{act.error || apps.error}</ErrorNote>
      {note && <div className="rounded-2xl border border-ok/40 bg-ok/10 p-3 text-sm text-ok">{note}</div>}

      <Card title={apps.data ? t('apps.count', { n: apps.data.length }) : undefined}>
        {apps.data?.length === 0 && <Empty icon={<AppWindow className="size-10" />}>{t('common.none')}</Empty>}
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {apps.data?.map((a) => (
            <div key={a.id} className="flex items-center gap-3 rounded-2xl border border-line bg-bg/40 p-3">
              {a.icon ? <img src={a.icon} alt="" className="size-9" /> : <AppWindow className="size-9 text-faint" />}
              <div className="min-w-0 flex-1">
                <div className="truncate font-semibold" dir="auto">
                  {a.name}
                </div>
                <div className="truncate text-xs text-faint" dir="ltr" title={a.path}>
                  {a.path.startsWith('aumid:') ? 'Microsoft Store' : a.path}
                </div>
              </div>
              <button className="rounded-xl p-2 text-faint hover:bg-bad/15 hover:text-bad" onClick={() => void invoke('apps.remove', { id: a.id }).then(apps.reload)} aria-label={t('apps.remove')}>
                <Trash2 className="size-4" />
              </button>
            </div>
          ))}
        </div>
      </Card>

      <Card title={t('apps.urls')}>
        <p className="mb-4 text-sm text-muted">{t('apps.urlsHint')}</p>
        <div className="mb-4">
          <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted">{t('apps.quickSites')}</div>
          <div className="flex flex-wrap gap-2">
            {QUICK_SITES.map((q) => {
              const on = approvedHosts.has(hostOf(q.url));
              return (
                <button
                  key={q.url}
                  disabled={on}
                  onClick={() => void act.run(() => invoke('urls.add', { label: q.label, url: q.url })).then(urls.reload)}
                  className={cx('flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm', on ? 'border-ok/40 text-ok' : 'border-line text-fg hover:border-accent hover:bg-accent/10')}
                >
                  {on ? <Check className="size-3.5" /> : <Plus className="size-3.5" />}
                  {q.label}
                </button>
              );
            })}
          </div>
        </div>
        <div className="mb-4 grid grid-cols-[1fr_2fr_auto] items-end gap-3">
          <Field label={t('apps.name')}>
            <input className={inputClass} value={label} maxLength={64} onChange={(e) => setLabel(e.target.value)} placeholder="YouTube" />
          </Field>
          <Field label={t('apps.url')}>
            <input className={inputClass} dir="ltr" value={url} onChange={(e) => setUrl(e.target.value)} />
          </Field>
          <Button
            disabled={!label.trim() || url.length < 10}
            onClick={() =>
              void act.run(() => invoke('urls.add', { label: label.trim(), url: url.trim() })).then(() => {
                setLabel('');
                setUrl('https://');
                void urls.reload();
              })
            }
          >
            {t('common.add')}
          </Button>
        </div>
        <div className="divide-y divide-line">
          {urls.data?.map((u) => (
            <div key={u.id} className="flex items-center gap-3 py-2.5">
              <Globe className="size-4 text-accent" />
              <span className="font-medium" dir="auto">
                {u.label}
              </span>
              <span className="flex-1 truncate text-xs text-faint" dir="ltr">
                {u.url}
              </span>
              <button className="rounded-xl p-2 text-faint hover:text-bad" onClick={() => void invoke('urls.remove', { id: u.id }).then(urls.reload)} aria-label={t('apps.remove')}>
                <Trash2 className="size-4" />
              </button>
            </div>
          ))}
        </div>
      </Card>

      {picker && (
        <AppPicker
          onClose={() => setPicker(false)}
          onAdded={(n) => {
            setPicker(false);
            setNote(t('apps.addedN', { n }));
            void apps.reload();
          }}
        />
      )}
    </div>
  );
}

/** Lists everything installed (popular apps, Start menu, Microsoft Store); nothing is added until selected. */
function AppPicker({ onClose, onAdded }: { onClose: () => void; onAdded: (n: number) => void }) {
  const { t } = useI18n();
  const list = useIpc<InstalledApp[]>('apps.scan');
  const [q, setQ] = useState('');
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (list.data ?? []).filter((a) => !needle || a.name.toLowerCase().includes(needle));
  }, [list.data, q]);
  const toggle = (k: string) =>
    setSel((s) => {
      const n = new Set(s);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });

  return (
    <Modal
      open
      onClose={onClose}
      title={`✨ ${t('apps.pickTitle')}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            busy={busy}
            disabled={sel.size === 0}
            onClick={() => {
              setBusy(true);
              setError(null);
              void invoke<number>('apps.addSelected', { keys: [...sel] })
                .then(onAdded, (e) => setError(errorText(e)))
                .finally(() => setBusy(false));
            }}
          >
            {t('apps.addSelected', { n: sel.size })}
          </Button>
        </>
      }
    >
      <div className="relative">
        <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-faint" />
        <input autoFocus className={cx(inputClass, 'ps-9')} placeholder={t('apps.search')} value={q} onChange={(e) => setQ(e.target.value)} dir="auto" />
      </div>
      <div className="mt-2 flex items-center justify-between text-xs">
        <span className="flex items-center gap-1 text-faint">
          <ShieldCheck className="size-3.5" /> {t('apps.safeNote')}
        </span>
        <span className="flex gap-3">
          <button className="text-accent hover:underline" onClick={() => setSel(new Set([...sel, ...shown.filter((a) => !a.added).map((a) => a.key)]))}>
            {t('apps.selectAll')}
          </button>
          <button className="text-muted hover:underline" onClick={() => setSel(new Set())}>
            {t('apps.clearSel')}
          </button>
        </span>
      </div>
      <ErrorNote>{error || list.error}</ErrorNote>
      <div className="mt-3 max-h-[55vh] space-y-1 overflow-y-auto pe-1">
        {!list.data && !list.error && <p className="py-8 text-center text-sm text-muted">{t('apps.scanning')}</p>}
        {list.data && shown.length === 0 && <p className="py-8 text-center text-sm text-muted">{t('apps.noResults')}</p>}
        {shown.map((a) => (
          <label
            key={a.key}
            className={cx('flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2 hover:bg-card', a.added && 'cursor-default opacity-50', sel.has(a.key) && 'bg-accent/10')}
          >
            <input type="checkbox" className="size-4 accent-[var(--fr-accent)]" disabled={a.added} checked={a.added || sel.has(a.key)} onChange={() => toggle(a.key)} />
            <AppWindow className="size-5 shrink-0 text-faint" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium" dir="auto">
                {a.name}
              </span>
              <span className="block truncate text-[11px] text-faint" dir="ltr">
                {a.path.startsWith('aumid:') ? a.path.slice(6) : a.path}
              </span>
            </span>
            {a.added ? <Badge tone="ok">{t('apps.already')}</Badge> : <Badge tone={a.source === 'preset' ? 'accent' : 'neutral'}>{t(`apps.src.${a.source}` as StringKey)}</Badge>}
          </label>
        ))}
      </div>
    </Modal>
  );
}
