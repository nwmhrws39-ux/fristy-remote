import { afterEach, describe, expect, it } from 'vitest';
import type { PcUpdateState } from '@fristy/protocol';
import { RemoteError } from '@fristy/shared';
import type { DesktopBridge } from '../../apps/desktop/src/core/bridge';
import type { FristyCore } from '../../apps/desktop/src/core';
import { pairDevice, startCore } from '../../apps/desktop/test/helpers';

const cores: FristyCore[] = [];
afterEach(async () => {
  for (const c of cores.splice(0)) await c.stop();
});

function fakeDesktop() {
  let state: PcUpdateState = { status: 'none', current: '0.2.30', version: null, percent: null, error: null, held: null, needsApproval: true, required: false };
  const events = { checks: 0, installs: 0, notes: [] as string[] };
  const desktop = {
    displays: () => [],
    grab: async () => ({ w: 1, h: 1, data: '' }),
    cursor: () => null,
    toScreenPoint: () => ({ x: 0, y: 0 }),
    clipboardRead: () => '',
    clipboardWrite: () => undefined,
    notify: (_t: string, b: string) => void events.notes.push(b),
    openPath: async () => '',
    update: {
      state: () => state,
      check: async () => void events.checks++,
      install: () => (events.installs++, true)
    }
  } satisfies DesktopBridge;
  return { desktop, events, set: (s: Partial<PcUpdateState>) => (state = { ...state, ...s }) };
}

describe('updating the PC from the phone', () => {
  it('shows status with "monitor", installs only with "power" and only when downloaded', async () => {
    const d = fakeDesktop();
    const { core } = await startCore(undefined, d.desktop);
    cores.push(core);
    const viewer = await pairDevice(core, ['monitor']);
    const owner = await pairDevice(core, ['monitor', 'power']);

    expect(await viewer.client.call('app.update', {})).toMatchObject({ status: 'none', current: '0.2.30' });
    await viewer.client.call('app.updateCheck', {});
    expect(d.events.checks).toBe(1);
    await expect(viewer.client.call('app.updateInstall', { confirm: true })).rejects.toSatisfy((e: unknown) => e instanceof RemoteError && e.code === 'forbidden');

    d.set({ status: 'downloading', version: '0.2.40', percent: 42 });
    await expect(owner.client.call('app.updateInstall', { confirm: true })).rejects.toThrow(/42%/);

    d.set({ status: 'ready', percent: 100 });
    expect(await owner.client.call('app.updateInstall', { confirm: true })).toEqual({ ok: true, needsApproval: true });
    await new Promise((r) => setTimeout(r, 1700));
    expect(d.events.installs).toBe(1);
    expect(d.events.notes.join()).toMatch(/0\.2\.40/);
    expect(core.store.listLogs(50).some((l) => l.category === 'update' && /installing FRISTY Remote 0\.2\.40/.test(l.message))).toBe(true);
    viewer.client.close();
    owner.client.close();
  });

  it('while an update is required, phones stay connected but can only update', async () => {
    const d = fakeDesktop();
    const { core } = await startCore(undefined, d.desktop);
    cores.push(core);
    const phone = await pairDevice(core, ['monitor', 'power']);
    core.setUpdateRequired('A new version must be installed first.');
    await expect(phone.client.call('system.stats', {})).rejects.toThrow(/must be installed first/);
    expect(await phone.client.call('app.update', {})).toMatchObject({ status: 'none' });
    // a phone can also connect fresh in this state
    const late = await pairDevice(core, ['monitor']);
    expect(await late.client.call('app.update', {})).toBeTruthy();
    core.setUpdateRequired(null);
    expect((await phone.client.call('system.stats', {})).memTotal).toBeGreaterThan(0);
    phone.client.close();
    late.client.close();
  });
});
