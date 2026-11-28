import fs from 'node:fs';
import path from 'node:path';
import type { AppEntry } from '@fristy/protocol';
import { randomId } from '@fristy/shared';
import type { AppRow, Store, UrlRow } from '../db';
import type { Platform } from '../platform/types';
import { ProcessCache, processesForExecutable } from './processes';

export class AppError extends Error {
  constructor(
    readonly code: 'not_found' | 'forbidden' | 'bad_request',
    message: string
  ) {
    super(message);
  }
}

export interface AppPreset {
  key: string;
  name: string;
  candidates: string[];
  args: string[];
  processName: string | null;
}

/** Well-known install locations for popular applications. */
export function appPresets(env: NodeJS.ProcessEnv = process.env): AppPreset[] {
  const pf = env['ProgramFiles'] ?? 'C:\\Program Files';
  const pf86 = env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)';
  const local = env['LOCALAPPDATA'] ?? '';
  const roaming = env['APPDATA'] ?? '';
  const win = env['SystemRoot'] ?? 'C:\\Windows';
  const j = path.win32.join;
  const both = (rel: string) => [j(pf, rel), j(pf86, rel)];
  const office = (exe: string) => [...both(`Microsoft Office\\root\\Office16\\${exe}`), ...both(`Microsoft Office\\Office16\\${exe}`)];
  const vs = ['Community', 'Professional', 'Enterprise'].map((e) => j(pf, `Microsoft Visual Studio\\2022\\${e}\\Common7\\IDE\\devenv.exe`));
  const P = (key: string, name: string, candidates: string[], processName: string | null, args: string[] = []): AppPreset => ({ key, name, candidates, args, processName });
  return [
    // browsers
    P('chrome', 'Google Chrome', [...both('Google\\Chrome\\Application\\chrome.exe'), j(local, 'Google\\Chrome\\Application\\chrome.exe')], 'chrome'),
    P('edge', 'Microsoft Edge', both('Microsoft\\Edge\\Application\\msedge.exe'), 'msedge'),
    P('firefox', 'Firefox', both('Mozilla Firefox\\firefox.exe'), 'firefox'),
    P('brave', 'Brave', [...both('BraveSoftware\\Brave-Browser\\Application\\brave.exe'), j(local, 'BraveSoftware\\Brave-Browser\\Application\\brave.exe')], 'brave'),
    P('opera', 'Opera', [j(local, 'Programs\\Opera\\opera.exe')], 'opera'),
    P('operagx', 'Opera GX', [j(local, 'Programs\\Opera GX\\opera.exe')], 'opera'),
    P('vivaldi', 'Vivaldi', [j(local, 'Vivaldi\\Application\\vivaldi.exe')], 'vivaldi'),
    // chat
    P('discord', 'Discord', [j(local, 'Discord\\Update.exe')], 'Discord', ['--processStart', 'Discord.exe']),
    P('telegram', 'Telegram', [j(roaming, 'Telegram Desktop\\Telegram.exe')], 'Telegram'),
    P('whatsapp', 'WhatsApp', [j(local, 'WhatsApp\\WhatsApp.exe')], 'WhatsApp'),
    P('signal', 'Signal', [j(local, 'Programs\\signal-desktop\\Signal.exe')], 'Signal'),
    P('slack', 'Slack', [j(local, 'slack\\slack.exe')], 'slack'),
    P('zoom', 'Zoom', [j(roaming, 'Zoom\\bin\\Zoom.exe')], 'Zoom'),
    P('teamspeak', 'TeamSpeak', both('TeamSpeak 3 Client\\ts3client_win64.exe'), 'ts3client_win64'),
    // games & launchers
    P('steam', 'Steam', both('Steam\\steam.exe'), 'steam'),
    P('epic', 'Epic Games Launcher', [j(pf86, 'Epic Games\\Launcher\\Portal\\Binaries\\Win64\\EpicGamesLauncher.exe'), j(pf86, 'Epic Games\\Launcher\\Portal\\Binaries\\Win32\\EpicGamesLauncher.exe')], 'EpicGamesLauncher'),
    P('battlenet', 'Battle.net', both('Battle.net\\Battle.net Launcher.exe'), 'Battle.net'),
    P('eaapp', 'EA app', [j(pf, 'Electronic Arts\\EA Desktop\\EA Desktop\\EALauncher.exe')], 'EADesktop'),
    P('ubisoft', 'Ubisoft Connect', both('Ubisoft\\Ubisoft Game Launcher\\UbisoftConnect.exe'), 'UbisoftConnect'),
    P('gog', 'GOG Galaxy', both('GOG Galaxy\\GalaxyClient.exe'), 'GalaxyClient'),
    P('riot', 'Riot Client', ['C:\\Riot Games\\Riot Client\\RiotClientServices.exe'], 'RiotClientServices'),
    P('rockstar', 'Rockstar Games Launcher', both('Rockstar Games\\Launcher\\Launcher.exe'), 'Launcher'),
    P('minecraft', 'Minecraft Launcher', both('Minecraft Launcher\\MinecraftLauncher.exe'), 'MinecraftLauncher'),
    // media & creative
    P('spotify', 'Spotify', [j(roaming, 'Spotify\\Spotify.exe')], 'Spotify'),
    P('vlc', 'VLC', both('VideoLAN\\VLC\\vlc.exe'), 'vlc'),
    P('potplayer', 'PotPlayer', both('DAUM\\PotPlayer\\PotPlayerMini64.exe'), 'PotPlayerMini64'),
    P('itunes', 'iTunes', both('iTunes\\iTunes.exe'), 'iTunes'),
    P('obs', 'OBS Studio', [j(pf, 'obs-studio\\bin\\64bit\\obs64.exe')], 'obs64'),
    P('audacity', 'Audacity', both('Audacity\\Audacity.exe'), 'Audacity'),
    P('paintnet', 'Paint.NET', both('paint.net\\paintdotnet.exe'), 'paintdotnet'),
    // office & tools
    P('word', 'Microsoft Word', office('WINWORD.EXE'), 'WINWORD'),
    P('excel', 'Microsoft Excel', office('EXCEL.EXE'), 'EXCEL'),
    P('powerpoint', 'Microsoft PowerPoint', office('POWERPNT.EXE'), 'POWERPNT'),
    P('outlook', 'Microsoft Outlook', office('OUTLOOK.EXE'), 'OUTLOOK'),
    P('notepad', 'Notepad', [j(win, 'System32\\notepad.exe')], 'notepad'),
    P('calc', 'Calculator', [j(win, 'System32\\calc.exe')], 'CalculatorApp'),
    P('explorer', 'File Explorer', [j(win, 'explorer.exe')], null),
    P('notepadpp', 'Notepad++', both('Notepad++\\notepad++.exe'), 'notepad++'),
    P('7zip', '7-Zip', both('7-Zip\\7zFM.exe'), '7zFM'),
    P('winrar', 'WinRAR', both('WinRAR\\WinRAR.exe'), 'WinRAR'),
    P('qbittorrent', 'qBittorrent', both('qBittorrent\\qbittorrent.exe'), 'qbittorrent'),
    // development
    P('vscode', 'Visual Studio Code', [j(local, 'Programs\\Microsoft VS Code\\Code.exe'), j(pf, 'Microsoft VS Code\\Code.exe')], 'Code'),
    P('cursor', 'Cursor', [j(local, 'Programs\\cursor\\Cursor.exe')], 'Cursor'),
    P('visualstudio', 'Visual Studio 2022', vs, 'devenv'),
    P('postman', 'Postman', [j(local, 'Postman\\Postman.exe')], 'Postman')
  ];
}

/**
 * Programs that are never offered by detection, even though the PC owner could
 * still add them by hand: shells and script hosts (they would turn "launch an
 * app" into "run any command") and remote-access tools.
 */
const NEVER_OFFER = /^(cmd|powershell|powershell_ise|pwsh|wt|windowsterminal|bash|wsl|wslg|git-bash|mshta|wscript|cscript|regedit|rundll32|msiexec|reg|taskmgr|mmc|psr|mstsc|quickassist|servermanager|dfrgui|anydesk|teamviewer|rustdesk|ultraviewer|parsec)\.exe$/i;
const NOT_AN_APP = /uninstall|uninst|הסרת|readme|read me|release notes|license|documentation|help\b|manual|website|support|safe mode|debug/i;

export interface InstalledApp {
  /** stable key for selection in the UI */
  key: string;
  name: string;
  /** executable path, or "aumid:<AppUserModelID>" for Microsoft Store apps */
  path: string;
  args: string[];
  processName: string | null;
  source: 'preset' | 'startmenu' | 'store';
  added: boolean;
}

/** Splits a Windows command-line argument string (quotes respected). */
export function splitArgs(s: string): string[] {
  const out: string[] = [];
  const re = /"([^"]*)"|(\S+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s)) && out.length < 16) out.push(m[1] ?? m[2]!);
  return out;
}

const AUMID_RE = /^aumid:[A-Za-z0-9._-]{1,128}_[a-z0-9]{13}![A-Za-z0-9._-]{1,64}$/;
export const isStoreApp = (p: string) => p.startsWith('aumid:');

/** Hostname allow-list check for "open approved website". */
export function isApprovedUrl(url: string, approved: UrlRow[]): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
  if (u.username || u.password) return false;
  return approved.some((a) => {
    try {
      const host = new URL(a.url).hostname.toLowerCase();
      const h = u.hostname.toLowerCase();
      return h === host || h.endsWith('.' + host);
    } catch {
      return false;
    }
  });
}

export class AppService {
  constructor(
    private readonly store: Store,
    private readonly platform: Platform,
    private readonly procs: ProcessCache,
    private readonly iconFor: (exe: string) => Promise<string | null> = async () => null
  ) {}

  async list(): Promise<AppEntry[]> {
    const procs = await this.procs.list();
    return this.store.listApps().map((a) => ({
      id: a.id,
      name: a.name,
      icon: a.icon,
      favorite: a.favorite,
      running: processesForExecutable(procs, a.path, a.processName).length > 0
    }));
  }

  async launch(appId: string) {
    const app = this.store.getApp(appId);
    if (!app) throw new AppError('not_found', 'application is not on the approved list');
    if (isStoreApp(app.path)) {
      await this.platform.launchAumid(app.path.slice('aumid:'.length));
      this.procs.invalidate();
      return { ok: true as const };
    }
    if (!fs.existsSync(app.path)) throw new AppError('not_found', 'application executable no longer exists');
    await this.platform.launchExecutable(app.path, app.args, path.dirname(app.path));
    this.procs.invalidate();
    return { ok: true as const };
  }

  async close(appId: string) {
    const app = this.store.getApp(appId);
    if (!app) throw new AppError('not_found', 'application is not on the approved list');
    const pids = processesForExecutable(await this.procs.list(), app.path, app.processName).map((p) => p.pid);
    const closed = await this.platform.closeProcesses(pids, false);
    this.procs.invalidate();
    return { closed };
  }

  favorite(appId: string, favorite: boolean) {
    if (!this.store.getApp(appId)) throw new AppError('not_found', 'application not found');
    this.store.setAppFavorite(appId, favorite);
    return { ok: true as const };
  }

  /* ---- owner-side management (desktop UI only, never callable remotely) ---- */

  async addExecutable(exePath: string, name?: string, args: string[] = [], processName: string | null = null): Promise<AppRow> {
    if (!/\.exe$/i.test(exePath) || !fs.existsSync(exePath)) throw new AppError('bad_request', 'select an existing .exe file');
    const row: AppRow = {
      id: randomId(8),
      name: (name ?? path.basename(exePath, path.extname(exePath))).slice(0, 64),
      path: exePath,
      args: args.slice(0, 16).map((a) => a.slice(0, 256)),
      processName,
      icon: await this.iconFor(exePath),
      favorite: false
    };
    this.store.upsertApp(row);
    return row;
  }

  /**
   * Everything installed that could be added: well-known presets, every Start
   * menu shortcut to a program, and Microsoft Store apps. Nothing is added
   * until the PC owner selects it.
   */
  async scanInstalled(): Promise<InstalledApp[]> {
    const existing = new Set(this.store.listApps().map((a) => a.path.toLowerCase()));
    const out = new Map<string, InstalledApp>();
    const push = (a: Omit<InstalledApp, 'added' | 'key'>) => {
      const file = path.win32.basename(a.path);
      if (!isStoreApp(a.path) && (NEVER_OFFER.test(file) || !/\.exe$/i.test(file))) return;
      if (NOT_AN_APP.test(a.name)) return;
      const key = a.path.toLowerCase();
      if (out.has(key)) return;
      out.set(key, { ...a, key, added: existing.has(key) });
    };
    for (const p of appPresets()) {
      const found = p.candidates.find((c) => c && fs.existsSync(c));
      if (found) push({ name: p.name, path: found, args: p.args, processName: p.processName, source: 'preset' });
    }
    for (const a of await this.platform.scanInstalledApps().catch(() => [])) {
      const store = a.path.startsWith('aumid:');
      if (store ? !AUMID_RE.test(a.path) : !fs.existsSync(a.path)) continue;
      push({
        name: a.name.slice(0, 64),
        path: a.path,
        args: store ? [] : splitArgs(a.args).slice(0, 16),
        processName: store ? null : path.win32.basename(a.path).replace(/\.exe$/i, ''),
        source: store ? 'store' : 'startmenu'
      });
    }
    return [...out.values()].sort((x, y) => x.name.localeCompare(y.name, undefined, { sensitivity: 'base' }));
  }

  /** Adds the apps the owner selected from scanInstalled(). Only re-scanned entries are accepted. */
  async addSelected(keys: string[]): Promise<number> {
    const wanted = new Set(keys.map((k) => k.toLowerCase()));
    let added = 0;
    for (const a of await this.scanInstalled()) {
      if (!wanted.has(a.key) || a.added) continue;
      const iconSource = a.path.toLowerCase().endsWith('\\discord\\update.exe') ? path.join(path.dirname(a.path), 'app.ico') : a.path;
      this.store.upsertApp({
        id: randomId(10),
        name: a.name,
        path: a.path,
        args: a.args,
        processName: a.processName,
        icon: isStoreApp(a.path) ? null : await this.iconFor(fs.existsSync(iconSource) ? iconSource : a.path),
        favorite: false
      });
      added++;
    }
    return added;
  }

  /** Adds every preset whose executable is installed and not yet added. */
  async addDetectedPresets(): Promise<number> {
    const existing = new Set(this.store.listApps().map((a) => a.path.toLowerCase()));
    let added = 0;
    for (const p of appPresets()) {
      const found = p.candidates.find((c) => c && fs.existsSync(c));
      if (!found || existing.has(found.toLowerCase())) continue;
      const iconSource = p.key === 'discord' ? path.join(path.dirname(found), 'app.ico') : found;
      this.store.upsertApp({
        id: p.key,
        name: p.name,
        path: found,
        args: p.args,
        processName: p.processName,
        icon: await this.iconFor(fs.existsSync(iconSource) ? iconSource : found),
        favorite: false
      });
      added++;
    }
    return added;
  }

  urls() {
    return this.store.listUrls();
  }

  async openUrl(url: string) {
    if (!isApprovedUrl(url, this.store.listUrls())) throw new AppError('forbidden', 'this website is not on the approved list');
    await this.platform.openUrl(new URL(url).toString());
    return { ok: true as const };
  }
}
