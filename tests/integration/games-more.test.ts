import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { FristyCore } from '../../apps/desktop/src/core';
import { fakePlatform, freePort } from '../../apps/desktop/test/helpers';
import { generateKeyPair } from '@fristy/shared';
import { parseEaUninstall, parseRiotUninstall } from '../../apps/desktop/src/core/platform/windows/games';
import { normalizeGameName } from '../../apps/desktop/src/core/services/games';

const cores: FristyCore[] = [];
afterEach(async () => {
  for (const c of cores.splice(0)) await c.stop();
});

describe('more game sources', () => {
  it('parses Riot Client products and EA app games from uninstall entries', () => {
    const riot = parseRiotUninstall('HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Riot Game valorant.live', {
      DisplayName: 'VALORANT',
      UninstallString: '"C:\\Riot Games\\Riot Client\\RiotClientServices.exe" --uninstall-product=valorant --uninstall-patchline=live',
      InstallLocation: 'C:\\Riot Games\\VALORANT\\live'
    });
    expect(riot).toMatchObject({ id: 'riot:valorant', name: 'VALORANT', source: 'riot', launchKind: 'exe', launchArgs: ['--launch-product=valorant', '--launch-patchline=live'] });
    expect(parseRiotUninstall('…\\Uninstall\\Something', { UninstallString: 'x' })).toBeNull();

    const ea = parseEaUninstall({ Publisher: 'Electronic Arts', DisplayName: 'Battlefield™ 2042', DisplayIcon: '"D:\\EA Games\\Battlefield 2042\\BF2042.exe",0', InstallLocation: 'D:\\EA Games\\Battlefield 2042' });
    expect(ea).toMatchObject({ source: 'ea', launchTarget: 'D:\\EA Games\\Battlefield 2042\\BF2042.exe' });
    expect(parseEaUninstall({ Publisher: 'Electronic Arts', DisplayName: 'EA app', DisplayIcon: 'C:\\x\\EADesktop.exe' })).toBeNull();
    expect(parseEaUninstall({ Publisher: 'Electronic Arts', DisplayName: 'Game', DisplayIcon: 'C:\\x\\Cleanup.exe' })).toBeNull();
    expect(parseEaUninstall({ Publisher: 'Someone else', DisplayName: 'Game', DisplayIcon: 'C:\\x\\game.exe' })).toBeNull();
  });

  it('normalizes names for matching', () => {
    expect(normalizeGameName('Battlefield™ 2042')).toBe('battlefield 2042');
    expect(normalizeGameName("Assassin's Creed® Valhalla")).toBe('assassin s creed valhalla');
    expect(normalizeGameName('Ratchet & Clank: Rift Apart')).toBe('ratchet and clank rift apart');
  });

  it('gives every game a picture: Steam lookup by exact name, Xbox logo files, custom images; Riot gets only its launch args', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'games-'));
    const riotExe = path.join(dir, 'RiotClientServices.exe');
    fs.writeFileSync(riotExe, '');
    const logo = path.join(dir, 'logo.png');
    fs.writeFileSync(logo, Buffer.from('89504e470d0a1a0a', 'hex'));
    const platform = fakePlatform();
    platform.scanGames = async () => [
      { id: 'riot:valorant', name: 'VALORANT', source: 'riot', launchKind: 'exe', launchTarget: riotExe, launchArgs: ['--launch-product=valorant', '--launch-patchline=live'], installDir: dir, artworkUrl: null },
      { id: 'epic:Fortnite', name: 'Fortnite', source: 'epic', launchKind: 'uri', launchTarget: 'com.epicgames.launcher://apps/fn%3Aabc%3AFortnite?action=launch&silent=true', installDir: null, artworkUrl: null },
      { id: 'ubisoft:1', name: 'Assassin’s Creed® Valhalla', source: 'ubisoft', launchKind: 'uri', launchTarget: 'uplay://launch/1/0', installDir: null, artworkUrl: null },
      { id: 'xbox:Game_abcdefghijklm', name: 'Forza Horizon 5', source: 'xbox', launchKind: 'aumid', launchTarget: 'Microsoft.Forza_abcdefghijklm!Game', installDir: dir, artworkUrl: null, artworkFile: logo }
    ];
    const asked: string[] = [];
    const fetchImpl = (async (u: string) => {
      const term = new URL(u).searchParams.get('term')!;
      asked.push(term);
      const items = term.startsWith('Assassin') ? [{ id: 2208920, name: "Assassin's Creed Valhalla" }] : term === 'VALORANT' ? [{ id: 1, name: 'Valorant Fan Kit' }] : [];
      return new Response(JSON.stringify({ items }), { status: 200 });
    }) as typeof fetch;
    const core = await FristyCore.create({ dataDir: null, platform, identity: generateKeyPair(), identityPersisted: true, appVersion: '0.1.0', computerName: 'PC', discovery: false, fetchImpl });
    core.settings.update({ port: await freePort() });
    await core.start();
    cores.push(core);
    await core.games.rescan();
    await core.games.lookupArtwork();
    const byId = Object.fromEntries(core.store.listGames(true).map((g) => [g.id, g]));
    expect(byId['ubisoft:1']!.artworkUrl).toBe('https://cdn.cloudflare.steamstatic.com/steam/apps/2208920/header.jpg');
    expect(byId['riot:valorant']!.artworkUrl).toBeNull(); // "Valorant Fan Kit" is not an exact match
    expect(byId['xbox:Game_abcdefghijklm']!.artworkUrl).toMatch(/^data:image\/png;base64,/);
    expect(asked).not.toContain('Forza Horizon 5'); // already has its own picture
    // each game is only looked up once
    asked.length = 0;
    await core.games.lookupArtwork();
    expect(asked).toEqual([]);

    // custom picture
    core.games.setArtwork('riot:valorant', 'data:image/jpeg;base64,/9j/AA==');
    expect(core.store.getGame('riot:valorant')!.artworkUrl).toBe('data:image/jpeg;base64,/9j/AA==');
    expect(() => core.games.setArtwork('riot:valorant', 'javascript:alert(1)')).toThrow();
    // a rescan keeps the owner's picture
    await core.games.rescan();
    expect(core.store.getGame('riot:valorant')!.artworkUrl).toBe('data:image/jpeg;base64,/9j/AA==');

    await core.games.launch('riot:valorant');
    const call = platform.calls.find((c) => c[0] === 'launchExecutable')!;
    expect(call.slice(1, 3)).toEqual([riotExe, ['--launch-product=valorant', '--launch-patchline=live']]);
  });

  it('the image lookup can be turned off', async () => {
    let calls = 0;
    const fetchImpl = (async () => {
      calls++;
      return new Response('{"items":[]}');
    }) as unknown as typeof fetch;
    const platform = fakePlatform();
    platform.scanGames = async () => [{ id: 'epic:x', name: 'X', source: 'epic', launchKind: 'uri', launchTarget: 'com.epicgames.launcher://apps/a%3Ab%3Ac?action=launch&silent=true', installDir: null, artworkUrl: null }];
    const core = await FristyCore.create({ dataDir: null, platform, identity: generateKeyPair(), identityPersisted: true, appVersion: '0.1.0', computerName: 'PC', discovery: false, fetchImpl });
    core.settings.update({ port: await freePort(), gameArtworkLookup: false });
    await core.start();
    cores.push(core);
    await core.games.rescan();
    await core.games.lookupArtwork();
    expect(calls).toBe(0);
  });
});
