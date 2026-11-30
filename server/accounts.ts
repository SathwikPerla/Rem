import { encrypt, lookupHash, randomToken, sha256 } from './crypto';
import { db } from './db';
import type { Clinic, ClinicRole, Invite, User } from './generated/client';

export interface Account {
  user: User;
  clinic: Clinic;
  role: ClinicRole;
}

export const INVITE_DAYS = 7;

/** A clinic that is suspended or closed cannot be signed in to. */
const OPEN_CLINIC = ['PENDING', 'ACTIVE'] as const;

/** The account this phone signs in to: an active user with an active membership in an open clinic (the oldest one). */
export async function findAccount(phoneHash: string): Promise<Account | null> {
  const user = await db.user.findUnique({
    where: { phoneHash },
    include: { memberships: { where: { status: 'ACTIVE', clinic: { status: { in: [...OPEN_CLINIC] } } }, include: { clinic: true }, orderBy: { createdAt: 'asc' } } },
  });
  const m = user?.memberships[0];
  return user && user.status === 'ACTIVE' && m ? { user, clinic: m.clinic, role: m.role } : null;
}

const openInviteWhere = (phoneHash: string) => ({ phoneHash, acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } });
export const hasOpenInvite = async (phoneHash: string) => !!(await db.invite.findFirst({ where: openInviteWhere(phoneHash), select: { id: true } }));

/**
 * May this phone be sent a login code? Any valid mobile: a doctor signs up by proving their own phone (the code is the check, and
 * sendLoginCode rate-limits each phone). There is no Rem staff console and no approval step.
 */
export async function canLogIn(phone: string): Promise<boolean> {
  return !!phone;
}

/**
 * Sign-up: the first login of a phone with no account and no pending invite creates the user, their own clinic and the OWNER membership,
 * all in one transaction. The user row is locked first, so two simultaneous first logins cannot create two clinics.
 */
export async function createOwnClinic(phone: string): Promise<Account> {
  const phoneHash = lookupHash(phone);
  // Create the user if missing. Two first logins at once: the loser's insert hits the unique phone and is ignored.
  if (!(await db.user.findUnique({ where: { phoneHash }, select: { id: true } }))) {
    await db.user.create({ data: { name: 'Dr.', phoneHash, phoneEnc: encrypt(phone) } }).catch((e: { code?: string }) => {
      if (e.code !== 'P2002') throw e;
    });
  }
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "User" WHERE "phoneHash" = ${phoneHash} FOR UPDATE`;
    const user = await tx.user.findUniqueOrThrow({ where: { phoneHash }, include: { memberships: { where: { status: 'ACTIVE' }, include: { clinic: true } } } });
    const m = user.memberships[0];
    if (m) return { user, clinic: m.clinic, role: m.role };
    const clinic = await tx.clinic.create({ data: { status: 'ACTIVE', memberships: { create: { userId: user.id, role: 'OWNER' } } } });
    return { user, clinic, role: 'OWNER' as const };
  });
}

/**
 * Signs in an existing member, or signs up a new doctor (their own clinic). A phone with a pending invite and no account is told to open the
 * invite link instead, so a front-desk invitee does not end up with a clinic of their own. A user whose clinics are all closed is refused.
 */
export async function loginAccount(phone: string): Promise<Account | 'invite_pending' | null> {
  const h = lookupHash(phone);
  const found = await findAccount(h);
  let account = found;
  if (!account) {
    if (await hasOpenInvite(h)) return 'invite_pending';
    const user = await db.user.findUnique({ where: { phoneHash: h }, select: { status: true, _count: { select: { memberships: true } } } });
    if (user && (user.status !== 'ACTIVE' || user._count.memberships > 0)) return null; // removed, or every clinic closed: no new clinic behind their back
    account = await createOwnClinic(phone);
  }
  await db.user.update({ where: { id: account.user.id }, data: { lastLoginAt: new Date() } });
  return account;
}

// ───────────────────────────── invites ─────────────────────────────

export interface InviteInput {
  clinicId: string | null;
  role: ClinicRole;
  phone: string;
  invitedByUserId?: string;
}

/**
 * Creates an invite and returns its token, which is shown once (only a hash is stored). Any older open invite for the same
 * phone and clinic is revoked, so there is one live invite per person. An owner invites FRONT_DESK into their own clinic (inviteFrontDesk).
 */
export async function createInvite(i: InviteInput): Promise<{ invite: Invite; token: string }> {
  const phoneHash = lookupHash(i.phone);
  const token = randomToken();
  const invite = await db.$transaction(async (tx) => {
    await tx.invite.updateMany({ where: { ...openInviteWhere(phoneHash), clinicId: i.clinicId }, data: { revokedAt: new Date() } });
    return tx.invite.create({
      data: {
        clinicId: i.clinicId, role: i.role, phoneHash, phoneEnc: encrypt(i.phone), tokenHash: sha256(token),
        invitedByUserId: i.invitedByUserId, expiresAt: new Date(Date.now() + INVITE_DAYS * 86_400_000),
      },
    });
  });
  return { invite, token };
}

/** The owner of a clinic invites a front-desk login by phone. */
export const inviteFrontDesk = (clinicId: string, phone: string, byUserId: string) => createInvite({ clinicId, role: 'FRONT_DESK', phone, invitedByUserId: byUserId });

export type AcceptResult = { ok: true; account: Account; inviteId: string; created: boolean } | { ok: false; error: 'invalid_invite' | 'name_required' | 'already_member' };

/**
 * Accepts an invite. The caller has already checked the invitee's own phone OTP; the token must also match, and the invite
 * must be unused, unrevoked, unexpired and made for this phone. A new user must give a name.
 */
export async function acceptInvite(token: string, phone: string, name?: string): Promise<AcceptResult> {
  const phoneHash = lookupHash(phone);
  const invite = await db.invite.findUnique({ where: { tokenHash: sha256(token) } });
  if (!invite || invite.phoneHash !== phoneHash || invite.acceptedAt || invite.revokedAt || invite.expiresAt < new Date()) return { ok: false, error: 'invalid_invite' };
  const existing = await db.user.findUnique({ where: { phoneHash } });
  if (!existing && !name?.trim()) return { ok: false, error: 'name_required' };
  if (existing && invite.clinicId && (await db.membership.findFirst({ where: { userId: existing.id, clinicId: invite.clinicId, status: 'ACTIVE' }, select: { id: true } }))) return { ok: false, error: 'already_member' };
  return db.$transaction(async (tx): Promise<AcceptResult> => {
    const won = await tx.invite.updateMany({ where: { id: invite.id, acceptedAt: null, revokedAt: null }, data: { acceptedAt: new Date() } });
    if (!won.count) return { ok: false, error: 'invalid_invite' };
    const user = existing ?? (await tx.user.create({ data: { name: name!.trim().slice(0, 80), phoneHash, phoneEnc: encrypt(phone) } }));
    const clinic = invite.clinicId ? await tx.clinic.findUniqueOrThrow({ where: { id: invite.clinicId } }) : await tx.clinic.create({ data: { status: 'ACTIVE' } });
    await tx.membership.upsert({
      where: { userId_clinicId: { userId: user.id, clinicId: clinic.id } },
      create: { userId: user.id, clinicId: clinic.id, role: invite.role },
      update: { role: invite.role, status: 'ACTIVE', removedAt: null },
    });
    await tx.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    return { ok: true, account: { user, clinic, role: invite.role }, inviteId: invite.id, created: !existing };
  });
}
