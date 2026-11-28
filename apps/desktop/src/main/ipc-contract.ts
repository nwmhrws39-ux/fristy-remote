import { z } from 'zod';
import { MacroStepSchema, PERMISSIONS } from '@fristy/protocol';

/**
 * Every IPC call the renderer may make, with its payload schema.
 * The preload exposes a single `invoke(channel, payload)`; main rejects any
 * channel not listed here and validates every payload before use.
 */
const id = z.string().min(1).max(128);
const none = z.undefined().or(z.null()).or(z.object({}).strict());
const perms = z.array(z.enum(PERMISSIONS)).max(PERMISSIONS.length);

export const IPC = {
  'state.get': none,
  'pairing.create': none,
  'pairing.cancel': none,
  'pairing.approve': z.object({ id, permissions: perms }).strict(),
  'pairing.deny': z.object({ id }).strict(),
  'pairing.qr': z.object({ text: z.string().max(4096) }).strict(),
  'devices.revoke': z.object({ id }).strict(),
  'devices.permissions': z.object({ id, permissions: perms }).strict(),
  'devices.rename': z.object({ id, name: z.string().min(1).max(64) }).strict(),
  'devices.disconnectAll': none,
  'settings.update': z.record(z.string(), z.unknown()),
  'stats.get': none,
  'info.get': none,
  'logs.list': z.object({ category: z.string().max(32).optional() }).strict().optional(),
  'apps.list': none,
  'apps.addDialog': none,
  'apps.detect': none,
  'apps.scan': none,
  'apps.addSelected': z.object({ keys: z.array(z.string().min(1).max(600)).min(1).max(500) }).strict(),
  'apps.remove': z.object({ id }).strict(),
  'games.list': none,
  'games.rescan': none,
  'games.addManual': z
    .object({
      name: z.string().min(1).max(96),
      kind: z.enum(['uri', 'aumid']),
      target: z.string().min(1).max(512),
      source: z.enum(['steam', 'epic', 'rockstar', 'ea', 'ubisoft', 'xbox', 'battlenet', 'manual']).optional(),
      artworkUrl: z.string().max(1024).nullable().optional()
    })
    .strict(),
  'games.addExeDialog': z.object({ name: z.string().max(96).optional(), source: z.enum(['ea', 'rockstar', 'manual']).optional() }).strict(),
  'games.hide': z.object({ id, hidden: z.boolean() }).strict(),
  'games.remove': z.object({ id }).strict(),
  'games.artworkDialog': z.object({ id }).strict(),
  'games.artworkClear': z.object({ id }).strict(),
  'games.lookupArtwork': none,
  'urls.list': none,
  'urls.add': z.object({ label: z.string().min(1).max(64), url: z.string().url().max(2048) }).strict(),
  'urls.remove': z.object({ id }).strict(),
  'folders.list': none,
  'folders.addDialog': z.object({ writable: z.boolean() }).strict(),
  'folders.remove': z.object({ id }).strict(),
  'macros.list': none,
  'macros.save': z
    .object({
      id: z.string().max(64).optional(),
      name: z.string().min(1).max(48),
      icon: z.string().max(32),
      color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
      steps: z.array(MacroStepSchema).min(1).max(20)
    })
    .strict(),
  'macros.remove': z.object({ id }).strict(),
  'transfers.list': none,
  'diagnostics.run': none,
  'launcher.setToken': z.object({ token: z.string().max(512).nullable() }).strict(),
  'launcher.test': none,
  'app.info': none,
  'owner.login': z.object({ code: z.string().min(1).max(128) }).strict(),
  'owner.refresh': none,
  'owner.overview': none,
  'owner.hasToken': none,
  'owner.stats': z.object({ days: z.number().int().min(7).max(90) }).strict(),
  'owner.config': z
    .object({
      locked: z.boolean().optional(),
      lockMessage: z.string().max(300).optional(),
      announcement: z.string().max(500).optional(),
      minVersion: z.string().max(20).optional(),
      inviteRequired: z.boolean().optional(),
      maintenance: z.object({ start: z.number().int().nonnegative(), end: z.number().int().nonnegative(), message: z.string().max(300) }).strict().nullable().optional(),
      notifyTopic: z.string().max(64).optional(),
      betaChannel: z.boolean().optional()
    })
    .strict(),
  'owner.install': z
    .object({
      installId: z.string().min(1).max(80),
      blocked: z.boolean().optional(),
      remove: z.literal(true).optional(),
      approve: z.literal(true).optional(),
      beta: z.boolean().optional(),
      message: z.string().max(300).optional()
    })
    .strict(),
  'owner.log': none,
  'owner.release': none,
  'owner.inviteCreate': z.object({ maxUses: z.number().int().min(1).max(1000), note: z.string().max(60) }).strict(),
  'owner.inviteDelete': z.object({ code: z.string().min(4).max(16) }).strict(),
  'owner.notifyTest': none,
  'owner.limits': none,
  'owner.reports': none,
  'owner.reportResolve': z.object({ id: z.number().int().positive() }).strict(),
  'legal.accept': z
    .object({
      adult: z.boolean(),
      accepted: z.boolean(),
      optional: z.object({ relay: z.boolean().optional(), screen: z.boolean().optional(), input: z.boolean().optional() }).strict().optional()
    })
    .strict(),
  'legal.decline': none,
  'legal.open': z.object({ page: z.string().regex(/^[a-z-]{3,32}$/) }).strict(),
  'privacy.export': none,
  'privacy.deleteHistory': none,
  'privacy.revokeAll': none,
  'privacy.withdraw': none,
  'privacy.remoteExport': none,
  'privacy.remoteDelete': none,
  'privacy.report': z
    .object({
      category: z.enum(['unauthorized-access', 'unauthorized-tracking', 'account-compromise', 'vulnerability', 'other']),
      message: z.string().trim().min(5).max(1000),
      contact: z.string().trim().max(200).optional()
    })
    .strict(),
  'owner.serverVersion': none,
  'owner.limitReset': z.object({ installId: z.string().min(1).max(80).optional(), id: z.string().max(32).optional() }).strict(),
  'owner.redeem': z.object({ code: z.string().min(1).max(32) }).strict(),
  'owner.logout': none,
  'update.state': none,
  'update.check': none,
  'update.install': none,
  'shell.openDocs': z.object({ page: z.enum(['wol', 'security', 'readme']) }).strict()
} as const;

export type IpcChannel = keyof typeof IPC;
export const IPC_CHANNELS = Object.keys(IPC) as IpcChannel[];

/** main → renderer push events */
export const IPC_EVENTS = ['state', 'pairing-request', 'input-activity', 'security', 'update'] as const;
export type IpcEvent = (typeof IPC_EVENTS)[number];
