import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import type { ScannedGame } from '../types';
import {
  BATTLENET_PRODUCTS,
  ROCKSTAR_TITLES,
  parseEpicManifest,
  parseRegQuery,
  parseSteamManifest,
  slug,
  steamLibraryPaths
} from './parsers';

const execFileAsync = promisify(execFile);

async function regQuery(key: string, recursive = true): Promise<Map<string, Record<string, string>>> {
  try {
    const { stdout } = await execFileAsync('reg.exe', ['query', key, ...(recursive ? ['/s'] : [])], {
      windowsHide: true,
      maxBuffer: 16 * 1024 * 1024
    });
    return parseRegQuery(stdout);
  } catch {
    return new Map();
  }
}

async function exists(p: string): Promise<boolean> {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

/* ---------------- Steam ---------------- */

export async function scanSteam(): Promise<ScannedGame[]> {
  const reg = await regQuery('HKCU\\Software\\Valve\\Steam', false);
  let steamPath = [...reg.values()][0]?.['SteamPath'];
  if (!steamPath) steamPath = 'C:\\Program Files (x86)\\Steam';
  steamPath = path.win32.normalize(steamPath);
  let libraries = [steamPath];
  try {
    libraries = [...new Set([steamPath, ...steamLibraryPaths(await fs.readFile(path.join(steamPath, 'steamapps', 'libraryfolders.vdf'), 'utf8'))])];
  } catch {
    /* Steam not installed or no libraries file */
  }
  const games: ScannedGame[] = [];
  for (const lib of libraries) {
    const appsDir = path.join(lib, 'steamapps');
    let files: string[] = [];
    try {
      files = (await fs.readdir(appsDir)).filter((f) => /^appmanifest_\d+\.acf$/.test(f));
    } catch {
      continue;
    }
    for (const f of files) {
      try {
        const m = parseSteamManifest(await fs.readFile(path.join(appsDir, f), 'utf8'));
        if (!m) continue;
        games.push({
          id: `steam:${m.appid}`,
          name: m.name,
          source: 'steam',
          launchKind: 'uri',
          launchTarget: `steam://rungameid/${m.appid}`,
          installDir: path.join(appsDir, 'common', m.installdir),
          artworkUrl: `https://cdn.cloudflare.steamstatic.com/steam/apps/${m.appid}/header.jpg`
        });
      } catch {
        /* skip unreadable manifest */
      }
    }
  }
  return games;
}

/* ---------------- Epic Games ---------------- */

export async function scanEpic(): Promise<ScannedGame[]> {
  const dir = path.join(process.env.ProgramData ?? 'C:\\ProgramData', 'Epic', 'EpicGamesLauncher', 'Data', 'Manifests');
  let files: string[] = [];
  try {
    files = (await fs.readdir(dir)).filter((f) => f.endsWith('.item'));
  } catch {
    return [];
  }
  const games: ScannedGame[] = [];
  for (const f of files) {
    try {
      const m = parseEpicManifest(await fs.readFile(path.join(dir, f), 'utf8'));
      if (!m) continue;
      games.push({
        id: `epic:${m.appName}`,
        name: m.displayName,
        source: 'epic',
        launchKind: 'uri',
        launchTarget: m.launchUri,
        installDir: m.installLocation,
        artworkUrl: null
      });
    } catch {
      /* skip */
    }
  }
  return games;
}

/* ---------------- Ubisoft Connect ---------------- */

export async function scanUbisoft(): Promise<ScannedGame[]> {
  const reg = await regQuery('HKLM\\SOFTWARE\\WOW6432Node\\Ubisoft\\Launcher\\Installs');
  const games: ScannedGame[] = [];
  for (const [key, values] of reg) {
    const id = /\\Installs\\(\d+)$/.exec(key)?.[1];
    const dir = values['InstallDir'];
    if (!id || !dir) continue;
    games.push({
      id: `ubisoft:${id}`,
      name: path.basename(dir.replace(/[\\/]+$/, '')),
      source: 'ubisoft',
      launchKind: 'uri',
      launchTarget: `uplay://launch/${id}/0`,
      installDir: path.win32.normalize(dir),
      artworkUrl: null
    });
  }
  return games;
}

/* ---------------- Rockstar Games Launcher ---------------- */

export async function scanRockstar(): Promise<ScannedGame[]> {
  const reg = await regQuery('HKLM\\SOFTWARE\\WOW6432Node\\Rockstar Games');
  const games: ScannedGame[] = [];
  for (const [key, values] of reg) {
    const title = key.split('\\').pop() ?? '';
    const exe = ROCKSTAR_TITLES[title];
    const dir = values['InstallFolder'] ?? values['InstallFolderSteam'] ?? values['InstallFolderEpic'];
    if (!exe || !dir) continue;
    const full = path.join(dir, exe);
    if (!(await exists(full))) continue;
    games.push({
      id: `rockstar:${slug(title)}`,
      name: title,
      source: 'rockstar',
      launchKind: 'exe',
      launchTarget: full,
      installDir: dir,
      artworkUrl: null
    });
  }
  return games;
}

/* ---------------- Battle.net ---------------- */

export async function scanBattleNet(): Promise<ScannedGame[]> {
  const games: ScannedGame[] = [];
  for (const root of [
    'HKLM\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
    'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall'
  ]) {
    const reg = await regQuery(root);
    for (const values of reg.values()) {
      if (!/Blizzard/i.test(values['Publisher'] ?? '')) continue;
      const name = values['DisplayName'] ?? '';
      const code = BATTLENET_PRODUCTS[name];
      if (!code) continue;
      games.push({
        id: `battlenet:${code}`,
        name,
        source: 'battlenet',
        launchKind: 'uri',
        launchTarget: `battlenet://${code}`,
        installDir: values['InstallLocation'] ?? null,
        artworkUrl: null
      });
    }
  }
  return games;
}

/* ---------------- GOG Galaxy ---------------- */

export async function scanGog(): Promise<ScannedGame[]> {
  const reg = await regQuery('HKLM\\SOFTWARE\\WOW6432Node\\GOG.com\\Games');
  const games: ScannedGame[] = [];
  for (const [key, v] of reg) {
    const id = /\\Games\\(\d+)$/.exec(key)?.[1];
    const exe = v['exe'] ?? v['EXE'];
    const name = v['gameName'] ?? v['GAMENAME'];
    if (!id || !exe || !name || !/\.exe$/i.test(exe) || !(await exists(exe))) continue;
    games.push({ id: `gog:${id}`, name, source: 'gog', launchKind: 'exe', launchTarget: exe, installDir: v['path'] ?? path.dirname(exe), artworkUrl: null });
  }
  return games;
}

/* ---------------- Uninstall registry (Riot, EA app) ---------------- */

async function uninstallEntries(): Promise<[string, Record<string, string>][]> {
  const out: [string, Record<string, string>][] = [];
  for (const root of [
    'HKLM\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
    'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
    'HKCU\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall'
  ]) {
    for (const e of await regQuery(root)) out.push(e);
  }
  return out;
}

/** Riot Client products (VALORANT, League of Legends, …) from their uninstall entries. */
export function parseRiotUninstall(key: string, v: Record<string, string>): ScannedGame | null {
  const m = /Riot Game ([a-z_]+)\.([a-z_]+)$/i.exec(key);
  const exe = /"([^"]+RiotClientServices\.exe)"/i.exec(v['UninstallString'] ?? '')?.[1];
  if (!m || !exe) return null;
  const [, product, patchline] = m as unknown as [string, string, string];
  return {
    id: `riot:${product.toLowerCase()}`,
    name: v['DisplayName'] ?? product,
    source: 'riot',
    launchKind: 'exe',
    launchTarget: exe,
    launchArgs: [`--launch-product=${product.toLowerCase()}`, `--launch-patchline=${patchline.toLowerCase()}`],
    installDir: v['InstallLocation'] ?? null,
    artworkUrl: null
  };
}

/** Games installed by the EA app: their own executable hands off to the EA app (DRM). */
export function parseEaUninstall(v: Record<string, string>): ScannedGame | null {
  if (!/Electronic Arts/i.test(v['Publisher'] ?? '')) return null;
  const name = v['DisplayName'] ?? '';
  if (!name || /^(EA app|EA Desktop|Origin)\b/i.test(name)) return null;
  const exe = (v['DisplayIcon'] ?? '').replace(/^"|"?,-?\d+$|"$/g, '');
  if (!/\.exe$/i.test(exe) || /unins|cleanup|touchup|installer/i.test(path.win32.basename(exe))) return null;
  return { id: `ea:${slug(name)}`, name, source: 'ea', launchKind: 'exe', launchTarget: exe, installDir: v['InstallLocation'] ?? path.win32.dirname(exe), artworkUrl: null };
}

export async function scanRiotAndEa(): Promise<ScannedGame[]> {
  const games: ScannedGame[] = [];
  for (const [key, v] of await uninstallEntries()) {
    const g = parseRiotUninstall(key, v) ?? parseEaUninstall(v);
    if (g && (await exists(g.launchTarget))) games.push(g);
  }
  return games;
}

/* ---------------- Xbox / Microsoft Store games ---------------- */

/** Packaged games (they ship a MicrosoftGame.config) – launched by AppUserModelID, with their own artwork. */
export async function scanXbox(): Promise<ScannedGame[]> {
  const script = [
    "$ErrorActionPreference='SilentlyContinue'",
    '[Console]::OutputEncoding=[Text.Encoding]::UTF8',
    '$out=New-Object System.Collections.ArrayList',
    "Get-AppxPackage | Where-Object { -not $_.IsFramework -and $_.InstallLocation -and (Test-Path -LiteralPath (Join-Path $_.InstallLocation 'MicrosoftGame.config')) } | ForEach-Object {",
    '  $p=$_; [xml]$c=Get-Content -LiteralPath (Join-Path $p.InstallLocation \'MicrosoftGame.config\') -Raw',
    "  $exe=@($c.Game.ExecutableList.Executable)[0]; $sv=$c.Game.ShellVisuals",
    "  $logo=$sv.Square480x480Logo; if(-not $logo){$logo=$sv.Square150x150Logo}",
    "  $appId=if($exe.Id){$exe.Id}else{'Game'}",
    "  [void]$out.Add([pscustomobject]@{name=$sv.DefaultDisplayName;aumid=($p.PackageFamilyName+'!'+$appId);dir=$p.InstallLocation;logo=$(if($logo){Join-Path $p.InstallLocation $logo}else{''})}) }",
    '$out | ConvertTo-Json -Compress -Depth 2'
  ].join('\n');
  try {
    const { stdout } = await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], {
      windowsHide: true,
      timeout: 60_000,
      maxBuffer: 4 * 1024 * 1024,
      encoding: 'utf8'
    });
    const text = stdout.trim();
    if (!text) return [];
    const parsed = JSON.parse(text) as Record<string, unknown> | Record<string, unknown>[];
    return (Array.isArray(parsed) ? parsed : [parsed]).flatMap((x) => {
      const name = typeof x.name === 'string' ? x.name : '';
      const aumid = typeof x.aumid === 'string' ? x.aumid : '';
      if (!name || name.startsWith('ms-resource:') || !/^[A-Za-z0-9._-]{1,128}_[a-z0-9]{13}![A-Za-z0-9._-]{1,64}$/.test(aumid)) return [];
      return [
        {
          id: `xbox:${aumid.split('!')[0]}`,
          name,
          source: 'xbox' as const,
          launchKind: 'aumid' as const,
          launchTarget: aumid,
          installDir: typeof x.dir === 'string' ? x.dir : null,
          artworkUrl: null,
          artworkFile: typeof x.logo === 'string' && x.logo ? x.logo : null
        }
      ];
    });
  } catch {
    return [];
  }
}

export async function scanAllGames(): Promise<ScannedGame[]> {
  const results = await Promise.allSettled([scanSteam(), scanEpic(), scanUbisoft(), scanRockstar(), scanBattleNet(), scanGog(), scanRiotAndEa(), scanXbox()]);
  const seen = new Set<string>();
  const out: ScannedGame[] = [];
  for (const r of results) {
    if (r.status !== 'fulfilled') continue;
    for (const g of r.value) {
      if (seen.has(g.id)) continue;
      seen.add(g.id);
      out.push(g);
    }
  }
  return out;
}
