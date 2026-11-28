import { describe, expect, it, vi } from 'vitest';

vi.mock('../../apps/mobile/src/connection/manager', () => ({ connection: {} }));
vi.mock('../../apps/mobile/src/store/files', () => ({ readFileJson: async (_n: string, f: unknown) => f, writeFileJson: async () => undefined }));

describe('fristy:// action links', async () => {
  const { parseActionLink, safeFromLink } = await import('../../apps/mobile/src/actions/actions');
  it('accepts only known actions and well-formed ids', () => {
    expect(parseActionLink('fristy://lock')).toEqual({ kind: 'power', action: 'lock' });
    expect(parseActionLink('fristy://game/steam:620')).toMatchObject({ kind: 'game', id: 'steam:620' });
    for (const bad of ['fristy://format-c', 'fristy://app/../../x', 'fristy://app/a b', 'https://evil.com/lock', 'fristy://shell/cmd', 'fristy://lock?x=1&y=2/../']) expect(parseActionLink(bad), bad).toBeNull();
  });
  it('only harmless or protective actions run without asking', () => {
    expect(safeFromLink(parseActionLink('fristy://lock')!)).toBe(true);
    expect(safeFromLink(parseActionLink('fristy://mute')!)).toBe(true);
    for (const l of ['fristy://shutdown', 'fristy://restart', 'fristy://sleep', 'fristy://app/x1', 'fristy://game/x1', 'fristy://macro/x1']) expect(safeFromLink(parseActionLink(l)!), l).toBe(false);
  });
});
