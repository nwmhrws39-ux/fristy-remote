import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { FristyCore } from '../../apps/desktop/src/core';
import { fakePlatform, freePort } from '../../apps/desktop/test/helpers';
import { generateKeyPair } from '@fristy/shared';
import { splitArgs } from '../../apps/desktop/src/core/services/apps';

const cores: FristyCore[] = [];
afterEach(async () => {
  for (const c of cores.splice(0)) await c.stop();
});

describe('installed-app detection', () => {
  it('offers real programs and Store apps, never shells, remote-access tools or uninstallers', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'apps-'));
    const exe = (n: string) => {
      const p = path.join(dir, n);
      fs.writeFileSync(p, '');
      return p;
    };
    const platform = fakePlatform();
    const game = exe('Game.exe');
    platform.scanInstalledApps = async () => [
      { name: 'My Game', path: game, args: '-fullscreen "--profile=a b"' },
      { name: 'My Game duplicate', path: game, args: '' },
      { name: 'Command Prompt', path: exe('cmd.exe'), args: '' },
      { name: 'PowerShell', path: exe('powershell.exe'), args: '' },
      { name: 'AnyDesk', path: exe('AnyDesk.exe'), args: '' },
      { name: 'WSL', path: exe('wsl.exe'), args: '--cd ~' },
      { name: 'Remote Desktop Connection', path: exe('mstsc.exe'), args: '' },
      { name: 'Steps Recorder', path: exe('psr.exe'), args: '' },
      { name: 'Uninstall My Game', path: exe('unins000.exe'), args: '' },
      { name: 'Ghost', path: path.join(dir, 'missing.exe'), args: '' },
      { name: 'WhatsApp', path: 'aumid:5319275A.WhatsAppDesktop_cv1g1gvanyjgm!App', args: '' },
      { name: 'Bad store id', path: 'aumid:not valid & calc', args: '' }
    ];
    const core = await FristyCore.create({ dataDir: null, platform, identity: generateKeyPair(), identityPersisted: true, appVersion: '0.1.0', computerName: 'PC', discovery: false });
    core.settings.update({ port: await freePort() });
    await core.start();
    cores.push(core);

    const found = await core.apps.scanInstalled();
    const names = found.map((a) => a.name);
    expect(names).toContain('My Game');
    expect(names).toContain('WhatsApp');
    for (const bad of ['Command Prompt', 'PowerShell', 'AnyDesk', 'WSL', 'Remote Desktop Connection', 'Steps Recorder', 'Uninstall My Game', 'Ghost', 'Bad store id', 'My Game duplicate']) expect(names).not.toContain(bad);
    const g = found.find((a) => a.name === 'My Game')!;
    expect(g).toMatchObject({ args: ['-fullscreen', '--profile=a b'], source: 'startmenu', added: false });

    // only keys from a fresh scan are accepted
    expect(await core.apps.addSelected([g.key, 'c:\\windows\\system32\\cmd.exe', found.find((a) => a.name === 'WhatsApp')!.key])).toBe(2);
    expect((await core.apps.scanInstalled()).find((a) => a.name === 'My Game')?.added).toBe(true);
    const wa = core.store.listApps().find((a) => a.name === 'WhatsApp')!;
    await core.apps.launch(wa.id);
    expect(platform.calls.find((c) => c[0] === 'launchAumid')?.[1]).toBe('5319275A.WhatsAppDesktop_cv1g1gvanyjgm!App');
  });

  it('splits shortcut arguments like Windows does', () => {
    expect(splitArgs('--processStart Discord.exe')).toEqual(['--processStart', 'Discord.exe']);
    expect(splitArgs('"C:\\a b\\c" -x')).toEqual(['C:\\a b\\c', '-x']);
    expect(splitArgs('')).toEqual([]);
  });
});
