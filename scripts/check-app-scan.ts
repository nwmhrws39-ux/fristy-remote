// CI (Windows runner): runs the real Start-menu / Store app scan and checks it finds programs.
import { scanStartMenuApps } from '../apps/desktop/src/core/platform/windows/apps-scan';
import { appPresets, splitArgs } from '../apps/desktop/src/core/services/apps';
import fs from 'node:fs';

const apps = await scanStartMenuApps();
const store = apps.filter((a) => a.path.startsWith('aumid:'));
const exes = apps.filter((a) => !a.path.startsWith('aumid:'));
console.log(`start-menu programs: ${exes.length}, store apps: ${store.length}`);
for (const a of apps.slice(0, 25)) console.log(`  ${a.name}  →  ${a.path} ${a.args}`);
const presets = appPresets().filter((p) => p.candidates.some((c) => c && fs.existsSync(c)));
console.log(`installed presets: ${presets.map((p) => p.name).join(', ')}`);
if (exes.length === 0) throw new Error('no Start-menu programs found – scan is broken');
if (!exes.every((a) => /\.exe$/i.test(a.path))) throw new Error('non-exe target returned');
if (splitArgs('--a "b c" d').join('|') !== '--a|b c|d') throw new Error('splitArgs broken');
console.log('app scan OK');
