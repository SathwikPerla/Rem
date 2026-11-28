import { db } from './db';
import type { Ctx } from './policy';

/**
 * The tenant-scoped data layer (PRODUCT_PLAN 11.3). Route code never touches the raw client: it gets repo(ctx), a Prisma
 * client extension that injects `clinicId` into every where and every create for the models below, so a query written
 * without a clinic filter still cannot read or write another clinic's rows. A where or data that names a different
 * clinic is an error, not a silent rewrite.
 *
 * Why an extension and not hand-written repositories: one place enforces the rule for all models and all operations
 * (including the ones nobody has written yet), and the delegates keep Prisma's full typing, so `include`/`select` still work.
 * Only the tenant models are exposed. Profile, Contact, User and the other cross-clinic tables are not reachable here:
 * they are reached through named functions (people.ts, accounts.ts, consent.ts) that decide what a clinic may learn.
 *
 * Nested relations are policed too: an `include`/`select` may enter Profile, Contact, User or Clinic (to read a name or a phone), but
 * not walk from there back out to other clinics' rows (profile.clinicPatients, contact.messages, user.visits, ...), and `data` may not
 * contain nested writes (create/connect/update...), which could reach a clinic the top-level clinicId does not name.
 * Not covered: raw SQL (not exposed here). Postgres row-level security (V1) is the real backstop.
 *
 * The scheduler, the webhook and the other system jobs cross clinics on purpose (an inbound message is found by phone)
 * and use the raw client directly; they are not request handlers.
 */
// Relations that lead out of a global row (Profile, Contact, User, Clinic) to rows of other clinics.
const CROSS_CLINIC = new Set([
  'clinicPatients', 'sharingGrants', 'consentRecords', 'dataRequests', 'profiles', 'partnerLinks', 'messages', 'memberships', 'sessions', 'visits',
  'devices', 'invites', 'patients', 'flags', 'doseEvents', 'reminderGroups', 'usage', 'featureFlags', 'auditLogs', 'sender',
]);
// Relations that enter a global row.
const GLOBAL_ENTRY = new Set(['profile', 'contact', 'partnerContact', 'doctor', 'user', 'clinic']);
const NESTED_WRITE = new Set(['create', 'createMany', 'connect', 'connectOrCreate', 'update', 'updateMany', 'upsert', 'delete', 'deleteMany', 'set', 'disconnect']);
const TENANT_MODELS = new Set(['ClinicPatient', 'Visit', 'DoseEvent', 'Flag', 'Message', 'SharingGrant', 'Membership', 'Invite']);

export class TenantError extends Error {}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date);

/** Walks an include/select tree. Once it has entered a global row, it may not leave through a cross-clinic relation. */
function checkNested(tree: unknown, underGlobal: boolean): void {
  if (!isObj(tree)) return;
  for (const [key, v] of Object.entries(tree)) {
    if (!v) continue;
    if (underGlobal && CROSS_CLINIC.has(key)) throw new TenantError(`${key} reaches other clinics' rows`);
    if (isObj(v)) {
      const inner = { ...(isObj(v.include) ? v.include : {}), ...(isObj(v.select) ? v.select : {}) };
      checkNested(inner, underGlobal || GLOBAL_ENTRY.has(key));
    }
  }
}

function checkWrites(data: unknown): void {
  if (!isObj(data)) return;
  for (const v of Object.values(data)) {
    if (isObj(v) && Object.keys(v).some((k) => NESTED_WRITE.has(k))) throw new TenantError('nested writes are not allowed on a tenant-scoped client');
  }
}

function inject(clinicId: string, operation: string, raw: unknown): Obj {
  const args = { ...((raw ?? {}) as Obj) };
  checkNested({ ...(isObj(args.include) ? args.include : {}), ...(isObj(args.select) ? args.select : {}) }, false);
  for (const d of Array.isArray(args.data) ? args.data : [args.data]) checkWrites(d);
  checkWrites(args.create);
  checkWrites(args.update);
  const same = (o: unknown, where: string): Obj => {
    const x = { ...((o ?? {}) as Obj) };
    if (x.clinicId !== undefined && x.clinicId !== clinicId) throw new TenantError(`${where} names another clinic`);
    return x;
  };
  const scoped = (o: unknown, where: string): Obj => ({ ...same(o, where), clinicId });
  const noClinicChange = (o: unknown) => {
    if (o && typeof o === 'object' && 'clinicId' in o) throw new TenantError('clinicId cannot be changed');
  };
  switch (operation) {
    case 'findUnique': case 'findUniqueOrThrow': case 'findFirst': case 'findFirstOrThrow': case 'findMany':
    case 'count': case 'aggregate': case 'groupBy': case 'deleteMany': case 'delete':
      args.where = scoped(args.where, 'where');
      return args;
    case 'update': case 'updateMany': case 'updateManyAndReturn':
      args.where = scoped(args.where, 'where');
      noClinicChange(args.data);
      return args;
    case 'create':
      args.data = scoped(args.data, 'data');
      return args;
    case 'createMany': case 'createManyAndReturn':
      args.data = (Array.isArray(args.data) ? args.data : [args.data]).map((d) => scoped(d, 'data'));
      return args;
    case 'upsert':
      args.where = scoped(args.where, 'where');
      args.create = scoped(args.create, 'create');
      noClinicChange(args.update);
      return args;
    default:
      throw new TenantError(`${operation} is not allowed on a tenant-scoped client`);
  }
}

const clients = new Map<string, ReturnType<typeof build>>();

function build(clinicId: string) {
  const c = db.$extends({
    query: {
      $allModels: {
        $allOperations({ model, operation, args, query }) {
          if (!TENANT_MODELS.has(model)) throw new TenantError(`${model} is not a tenant model`);
          return query(inject(clinicId, operation, args) as typeof args);
        },
      },
    },
  });
  return { clinicPatient: c.clinicPatient, visit: c.visit, doseEvent: c.doseEvent, flag: c.flag, message: c.message, sharingGrant: c.sharingGrant, membership: c.membership, invite: c.invite };
}

export type Repo = ReturnType<typeof build>;

export function repo(ctx: Pick<Ctx, 'clinic'>): Repo {
  let r = clients.get(ctx.clinic.id);
  if (!r) clients.set(ctx.clinic.id, (r = build(ctx.clinic.id)));
  return r;
}

/** Test seam: the pure rewrite rule, so every operation can be checked without a database. */
export const scopeArgsForTest = inject;
