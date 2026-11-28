import fs from 'node:fs';
import path from 'node:path';
import type { GameEntry, GameSource } from '@fristy/protocol';
import { randomId } from '@fristy/shared';
import type { GameRow, LaunchKind, Store } from '../db';
import type { Platform } from '../platform/types';
import type { FristyLauncherClient } from '../integrations/fristy-launcher';
import { ProcessCache, processesForExecutable, processesInDirectory } from './processes';

export class GameError extends Error {
  constructor(
    readonly code: 'not_found' | 'bad_request' | 'forbidden',
    message: string
  ) {
    super(message);
  }
}

/**
 * Only official launcher protocols are ever opened. They hand the launch to
 * the store client, which keeps DRM, account authentication and updates intact.
 */
export const LAUNCHER_URI_PATTERNS: RegExp[] = [
  /^steam:\/\/rungameid\/\d{1,10}$/,
  /^com\.epicgames\.launcher:\/\/apps\/[A-Za-z0-9_.-]+%3A[A-Za-z0-9_.-]+%3A[A-Za-z0-9_.-]+\?action=launch&silent=true$/,
  /^uplay:\/\/launch\/\d{1,10}\/0$/,
  /^battlenet:\/\/[A-Za-z0-9]{1,16}$/,
  /^origin2:\/\/game\/launch\?offerIds=[A-Za-z0-9.:,_-]{1,256}$/
];

export function isAllowedLaunchUri(uri: string): boolean {
  return LAUNCHER_URI_PATTERNS.some((re) => re.test(uri));
}

const TICK_MS = 5000;

/** Riot Client is started with a product and patchline – nothing else is ever passed. */
const RIOT_ARG = /^--launch-(product|patchline)=[a-z_]{1,32}$/;

/** Lower-case, no symbols – used to match a game name with a Steam catalog entry. */
export function normalizeGameName(n: string): string {
  return n
    .toLowerCase()
    .replace(/[™®©]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

const STEAM_HEADER = (appid: number | string) => `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/header.jpg`;

/** Image shipped with a game (e.g. Xbox store logo) as a data URL, if small enough. */
function fileToDataUrl(file: string): string | null {
  try {
    const ext = path.extname(file).toLowerCase();
    const type = ext === '.png' ? 'image/png' : ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : null;
    if (!type) return null;
    const st = fs.statSync(file);
    if (!st.isFile() || st.size > 300_000) return null;
    return `data:${type};base64,${fs.readFileSync(file).toString('base64')}`;
  } catch {
    return null;
  }
}

export class GameService {
  private running = new Map<string, number>(); // gameId -> since
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly store: Store,
    private readonly platform: Platform,
    private readonly procs: ProcessCache,
    private readonly onLaunched: (game: GameRow) => void = () => undefined,
    private readonly launcher: FristyLauncherClient | null = null
  ) {}

  startTracking() {
    if (this.timer) return;
    this.timer = setInterval(() => void this.tick().catch(() => undefined), TICK_MS);
    this.timer.unref();
    void this.tick().catch(() => undefined);
  }

  stopTracking() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private matchRunning(g: GameRow, procs: Awaited<ReturnType<ProcessCache['list']>>): number[] {
    if (g.launchKind === 'exe') return processesForExecutable(procs, g.launchTarget, null).map((p) => p.pid);
    if (g.installDir) return processesInDirectory(procs, g.installDir).map((p) => p.pid);
    return [];
  }

  /** Detects running games, accumulates playtime and emits launch events. */
  async tick() {
    const procs = await this.procs.list();
    const now = Date.now();
    for (const g of this.store.listGames()) {
      const isRunning = this.matchRunning(g, procs).length > 0;
      const since = this.running.get(g.id);
      if (isRunning && since === undefined) {
        this.running.set(g.id, now);
        this.store.markGamePlayed(g.id);
        this.onLaunched(g);
      } else if (isRunning && since !== undefined) {
        this.store.addPlaytime(g.id, TICK_MS / 1000);
      } else if (!isRunning && since !== undefined) {
        this.running.delete(g.id);
      }
    }
  }

  currentGame(): { id: string; name: string } | null {
    const [id] = [...this.running.entries()].sort((a, b) => b[1] - a[1])[0] ?? [];
    if (!id) return null;
    const g = this.store.getGame(id);
    return g ? { id: g.id, name: g.name } : null;
  }

  async list(): Promise<GameEntry[]> {
    return this.store.listGames().map((g) => ({
      id: g.id,
      name: g.name,
      source: g.source as GameSource,
      artworkUrl: g.artworkUrl,
      favorite: g.favorite,
      running: this.running.has(g.id),
      lastPlayed: g.lastPlayed,
      playtimeSec: g.playtimeSec
    }));
  }

  async launch(gameId: string) {
    const g = this.store.getGame(gameId);
    if (!g || g.hidden) throw new GameError('not_found', 'game not found');
    switch (g.launchKind) {
      case 'uri':
        if (!isAllowedLaunchUri(g.launchTarget)) throw new GameError('forbidden', 'launch target is not an official launcher protocol');
        await this.platform.openUri(g.launchTarget);
        break;
      case 'exe': {
        if (!fs.existsSync(g.launchTarget)) throw new GameError('not_found', 'game executable not found');
        const args = g.source === 'riot' && g.launchArgs.length && g.launchArgs.every((a) => RIOT_ARG.test(a)) ? g.launchArgs : [];
        await this.platform.launchExecutable(g.launchTarget, args, path.dirname(g.launchTarget));
        break;
      }
      case 'aumid':
        await this.platform.launchAumid(g.launchTarget);
        break;
      case 'fristy':
        if (!this.launcher) throw new GameError('bad_request', 'FRISTY Launcher integration is disabled');
        await this.launcher.launch(g.launchTarget);
        break;
    }
    this.procs.invalidate();
    this.store.markGamePlayed(g.id);
    return { ok: true as const };
  }

  async close(gameId: string) {
    const g = this.store.getGame(gameId);
    if (!g) throw new GameError('not_found', 'game not found');
    this.procs.invalidate();
    const pids = this.matchRunning(g, await this.procs.list());
    if (!pids.length) return { closed: 0 };
    // Ask nicely first; the remote user already confirmed, so force after a timeout.
    const closed = await this.platform.closeProcesses(pids, true);
    this.procs.invalidate();
    return { closed };
  }

  favorite(gameId: string, favorite: boolean) {
    if (!this.store.getGame(gameId)) throw new GameError('not_found', 'game not found');
    this.store.setGameFavorite(gameId, favorite);
    return { ok: true as const };
  }

  /* ---- owner-side management ---- */

  /** Set by the core: lets missing pictures be looked up in the public Steam catalog (null = off). */
  artworkFetch: typeof fetch | null = null;
  private lookingUp = false;

  async rescan(): Promise<number> {
    const found = await this.platform.scanGames();
    for (const g of found) {
      const { artworkFile, ...rest } = g;
      this.store.upsertGame({ ...rest, artworkUrl: g.artworkUrl ?? (artworkFile ? fileToDataUrl(artworkFile) : null), manual: false });
    }
    void this.lookupArtwork();
    if (this.launcher) {
      try {
        for (const g of await this.launcher.listGames()) {
          this.store.upsertGame({
            id: `fristy:${g.id}`,
            name: g.name,
            source: 'fristy',
            launchKind: 'fristy',
            launchTarget: g.id,
            installDir: g.installDir,
            artworkUrl: g.artworkUrl,
            manual: false
          });
        }
      } catch {
        /* launcher not running – ignore */
      }
    }
    return found.length;
  }

  /**
   * Finds a picture for games that have none by searching the public Steam store
   * for the exact game name (only the name is sent). Each game is tried once.
   */
  async lookupArtwork(limit = 60): Promise<number> {
    const fetchImpl = this.artworkFetch;
    if (!fetchImpl || this.lookingUp) return 0;
    this.lookingUp = true;
    let found = 0;
    try {
      const todo = this.store.listGames(true).filter((g) => !g.artworkUrl && !g.artworkChecked).slice(0, limit);
      for (const g of todo) {
        const url = await this.steamArtwork(fetchImpl, g.name).catch(() => undefined);
        if (url === undefined) continue; // network problem – try again next time
        this.store.setGameArtwork(g.id, url, true);
        if (url) found++;
      }
    } finally {
      this.lookingUp = false;
    }
    return found;
  }

  private async steamArtwork(fetchImpl: typeof fetch, name: string): Promise<string | null> {
    const res = await fetchImpl(`https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(name)}&l=english&cc=US`, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(`steam ${res.status}`);
    const body = (await res.json()) as { items?: { id?: number; name?: string }[] };
    const want = normalizeGameName(name);
    const hit = (body.items ?? []).find((i) => typeof i.id === 'number' && normalizeGameName(i.name ?? '') === want);
    return hit ? STEAM_HEADER(hit.id!) : null;
  }

  /** Owner picked their own picture (data URL already resized by the app) or cleared it. */
  setArtwork(gameId: string, dataUrl: string | null) {
    if (!this.store.getGame(gameId)) throw new GameError('not_found', 'game not found');
    if (dataUrl !== null && !/^data:image\/(jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(dataUrl)) throw new GameError('bad_request', 'invalid image');
    this.store.setGameArtwork(gameId, dataUrl, true);
    return { ok: true as const };
  }

  addManual(input: { name: string; kind: LaunchKind; target: string; source?: GameSource; artworkUrl?: string | null }): GameRow {
    const name = input.name.trim().slice(0, 96);
    if (!name) throw new GameError('bad_request', 'name is required');
    let installDir: string | null = null;
    if (input.kind === 'exe') {
      if (!/\.exe$/i.test(input.target) || !fs.existsSync(input.target)) throw new GameError('bad_request', 'select an existing .exe file');
      installDir = path.dirname(input.target);
    } else if (input.kind === 'uri') {
      if (!isAllowedLaunchUri(input.target)) throw new GameError('bad_request', 'only official launcher URIs are allowed');
    } else if (input.kind === 'aumid') {
      if (!/^[A-Za-z0-9._-]{1,128}_[a-z0-9]{13}![A-Za-z0-9._-]{1,64}$/.test(input.target)) {
        throw new GameError('bad_request', 'invalid AppUserModelID (example: Microsoft.MinecraftUWP_8wekyb3d8bbwe!App)');
      }
    } else {
      throw new GameError('bad_request', 'unsupported launch type');
    }
    const artwork = input.artworkUrl && /^https:\/\//.test(input.artworkUrl) ? input.artworkUrl : null;
    const row = {
      id: `manual:${randomId(6)}`,
      name,
      source: input.source ?? (input.kind === 'aumid' ? 'xbox' : 'manual'),
      launchKind: input.kind,
      launchTarget: input.target,
      installDir,
      artworkUrl: artwork,
      manual: true
    };
    this.store.upsertGame(row);
    return this.store.getGame(row.id)!;
  }
}
