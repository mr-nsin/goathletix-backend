import {
  ConflictException,
  ForbiddenException,
  GoneException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  expiryFrom,
  hashToken,
  invitationState,
  newToken,
  sameEmail,
} from '../organiser/team/invitations.logic';
import { maskEmail } from '../organiser/team/team.logic';
import { SupabaseService } from '../supabase.service';
import { writeSellerAudit } from './seller.audit';
import { SellerMailService } from './seller-mail.service';
import { fail, isMissing, isUniqueViolation, soft } from './seller.shared';

type Row = Record<string, unknown>;
const STORED = { manager: 'admin', staff: 'member' } as const;
const off = () =>
  new ServiceUnavailableException('Invitations are not switched on yet.');

/** Invitations (a one-time link, also emailed when mail is on), role changes and removal. The owner is never changed here. */
@Injectable()
export class SellerTeamService {
  private readonly logger = new Logger(SellerTeamService.name);

  constructor(
    private readonly supabase: SupabaseService,
    private readonly mail?: SellerMailService,
  ) {}

  async invitations(sellerId: string) {
    const res = await soft<Row>(
      this.logger,
      'invitations list',
      this.supabase.client
        .from('seller_invitations')
        .select('id, email, role, expires_at, created_at')
        .eq('seller_id', sellerId)
        .is('accepted_at', null)
        .is('revoked_at', null)
        .order('created_at', { ascending: false })
        .limit(50),
    );
    return {
      available: res.available,
      data: res.rows.map((r) => ({
        ...r,
        role: r.role === 'admin' ? 'manager' : 'staff',
      })),
    };
  }

  async invite(
    sellerId: string,
    userId: string,
    email: string,
    role: 'manager' | 'staff',
  ) {
    const db = this.supabase.client;
    const stale = await db
      .from('seller_invitations')
      .update({ revoked_at: new Date().toISOString() })
      .eq('seller_id', sellerId)
      .eq('email', email)
      .is('accepted_at', null)
      .is('revoked_at', null);
    if (stale.error) {
      if (isMissing(stale.error)) throw off();
      return fail(this.logger, 'invite replace', stale.error);
    }
    const token = newToken();
    const expires = expiryFrom(new Date()).toISOString();
    const { data, error } = await db
      .from('seller_invitations')
      .insert({
        seller_id: sellerId,
        email,
        role: STORED[role],
        token_hash: hashToken(token),
        invited_by: userId,
        expires_at: expires,
      })
      .select('id')
      .maybeSingle<{ id: string }>();
    if (error) return fail(this.logger, 'invite create', error);
    await writeSellerAudit(this.supabase, {
      sellerId,
      actorUserId: userId,
      action: 'team.invitation_create',
      entityType: 'seller_invitation',
      entityId: data?.id ?? null,
      summary: 'Invitation created',
      changes: { role, email: maskEmail(email) },
    });
    // The token is shown once; only its hash is stored.
    const acceptPath = `/store-invite?token=${encodeURIComponent(token)}`;
    const emailed =
      (await this.mail?.teamInvite(sellerId, email, role, acceptPath)) ?? false;
    return {
      emailed,
      id: data?.id ?? null,
      email,
      role,
      expires_at: expires,
      accept_path: acceptPath,
    };
  }

  async revoke(sellerId: string, userId: string, invitationId: string) {
    const { data, error } = await this.supabase.client
      .from('seller_invitations')
      .update({ revoked_at: new Date().toISOString() })
      .eq('id', invitationId)
      .eq('seller_id', sellerId)
      .is('accepted_at', null)
      .select('id');
    if (error) {
      if (isMissing(error)) throw off();
      return fail(this.logger, 'invite revoke', error);
    }
    if (!data?.length) throw new NotFoundException('Not found');
    await writeSellerAudit(this.supabase, {
      sellerId,
      actorUserId: userId,
      action: 'team.invitation_revoke',
      entityType: 'seller_invitation',
      entityId: invitationId,
      summary: 'Invitation cancelled',
    });
    return { revoked: true };
  }

  async changeMember(
    sellerId: string,
    userId: string,
    memberId: string,
    change: { role?: 'manager' | 'staff'; remove?: boolean },
  ) {
    const patch = change.remove
      ? { status: 'removed' }
      : { role: STORED[change.role ?? 'staff'] };
    const store = await this.supabase.client
      .from('sellers')
      .select('owner_id')
      .eq('id', sellerId)
      .maybeSingle<{ owner_id: string }>();
    if (store.error) return fail(this.logger, 'member store', store.error);
    if (store.data?.owner_id === memberId)
      throw new ForbiddenException('The owner cannot be changed or removed.');
    const { data, error } = await this.supabase.client
      .from('seller_members')
      .update(patch)
      .eq('seller_id', sellerId)
      .eq('user_id', memberId)
      .select('user_id');
    if (error) return fail(this.logger, 'member update', error);
    if (!data?.length) throw new NotFoundException('Not found');
    await writeSellerAudit(this.supabase, {
      sellerId,
      actorUserId: userId,
      action: change.remove ? 'team.member_remove' : 'team.member_role',
      entityType: 'seller_member',
      entityId: memberId,
      summary: change.remove ? 'Team member removed' : 'Team role changed',
      changes: change.remove ? {} : { role: change.role },
    });
    return { saved: true };
  }

  async accept(user: { id: string; email: string | null }, token: string) {
    const db = this.supabase.client;
    const found = await db
      .from('seller_invitations')
      .select('id, seller_id, email, role, expires_at, accepted_at, revoked_at')
      .eq('token_hash', hashToken(token))
      .maybeSingle<{
        id: string;
        seller_id: string;
        email: string;
        role: string;
        expires_at: string;
        accepted_at: string | null;
        revoked_at: string | null;
      }>();
    if (found.error) {
      if (isMissing(found.error)) throw off();
      return fail(this.logger, 'accept lookup', found.error);
    }
    const inv = found.data;
    if (!inv) throw new NotFoundException('This invitation link is not valid.');
    const state = invitationState(inv, new Date());
    if (state === 'revoked' || state === 'expired')
      throw new GoneException(
        'This invitation is no longer valid. Ask the store owner for a new one.',
      );
    if (state === 'accepted')
      throw new ConflictException('This invitation has already been used.');
    if (!sameEmail(user.email, inv.email))
      throw new ForbiddenException(
        `This invitation was sent to ${maskEmail(inv.email)}. Sign in with that email address.`,
      );
    // Claim first, so two clicks cannot both succeed.
    const claim = await db
      .from('seller_invitations')
      .update({ accepted_at: new Date().toISOString() })
      .eq('id', inv.id)
      .is('accepted_at', null)
      .is('revoked_at', null)
      .select('id');
    if (claim.error) return fail(this.logger, 'accept claim', claim.error);
    if (!claim.data?.length)
      throw new ConflictException('This invitation has already been used.');
    const write = await db.from('seller_members').upsert(
      {
        seller_id: inv.seller_id,
        user_id: user.id,
        role: inv.role,
        status: 'active',
      },
      { onConflict: 'seller_id,user_id' },
    );
    if (write.error) {
      await db
        .from('seller_invitations')
        .update({ accepted_at: null })
        .eq('id', inv.id);
      if (write.error.code === '23503' || isUniqueViolation(write.error))
        throw new ConflictException(
          'Finish setting up your GoAthletix profile first.',
        );
      return fail(this.logger, 'accept member', write.error);
    }
    await writeSellerAudit(this.supabase, {
      sellerId: inv.seller_id,
      actorUserId: user.id,
      action: 'team.invitation_accept',
      entityType: 'seller_member',
      entityId: user.id,
      summary: 'Invitation accepted',
    });
    return { seller_id: inv.seller_id };
  }
}
