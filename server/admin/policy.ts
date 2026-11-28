import type { AdminRole } from '../generated/client';

/**
 * What each console role may do. One table, like server/policy.ts for the doctor app. Nothing here touches patient data:
 * the console has no action that reads it (PRODUCT_PLAN 3.2: Rem staff see no tier in the MVP).
 */
const ALL: readonly AdminRole[] = ['SUPER_ADMIN', 'OPS', 'SUPPORT'];
const OPS_UP: readonly AdminRole[] = ['SUPER_ADMIN', 'OPS'];
const SUPER: readonly AdminRole[] = ['SUPER_ADMIN'];

export const ADMIN_ACTIONS = {
  'me.read': ALL,
  'overview.read': ALL,
  'clinics.read': ALL,
  'clinics.manage': OPS_UP, // create, verification, owner invite, reactivate
  'clinics.suspend': SUPER, // suspending needs the platform admin (01-features 5.2)
  'whatsapp.read': ALL,
  'whatsapp.manage': OPS_UP,
  'system.read': ALL,
  'safety.read': ALL,
  'safety.act': ALL, // whoever is on call logs the call
  'usage.read': ALL,
  'flags.read': ALL,
  'flags.manage': SUPER,
  'audit.read': SUPER,
  'dpdp.read': OPS_UP,
  'dpdp.manage': SUPER, // the DPO is the founder in the MVP
  'admins.manage': SUPER,
} as const satisfies Record<string, readonly AdminRole[]>;
export type AdminAction = keyof typeof ADMIN_ACTIONS;

export const adminCan = (role: AdminRole, action: AdminAction): boolean => (ADMIN_ACTIONS[action] as readonly AdminRole[]).includes(role);
