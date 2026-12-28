import {
  ConflictException,
  ForbiddenException,
  InternalServerErrorException,
} from '@nestjs/common';
import { randomBytes, timingSafeEqual } from 'crypto';
import type { SupabaseService } from '../supabase.service';
import { OPEN_TICKET } from './registration-lifecycle';

/**
 * The two private links that change who may book: an approved application (approval-based entry) and the event's
 * on-spot desk link. Tables: supabase/pending/20261230000041_event_applications_onspot.sql. Until that is applied,
 * neither link is accepted, so nothing is opened by accident.
 */

type Client = SupabaseService['client'];

export const newEntryToken = () => randomBytes(24).toString('base64url');

export const sameName = (a: string, b: string) => {
  const flat = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();
  return flat(a) === flat(b);
};

const isMissingTable = (e: { code?: string } | null) =>
  e?.code === '42P01' || e?.code === 'PGRST205';

const unavailable = () =>
  new InternalServerErrorException('Could not complete the registration');

/** Throws unless `token` is the event's on-spot link and the organiser has it switched on. */
export async function assertOnSpot(
  client: Client,
  eventId: string,
  token: string,
): Promise<true> {
  const { data, error } = await client
    .from('event_onspot')
    .select('token, enabled')
    .eq('event_id', eventId)
    .maybeSingle<{ token: string; enabled: boolean }>();
  if (error && !isMissingTable(error)) throw unavailable();
  const want = Buffer.from(data?.token ?? '');
  const got = Buffer.from(token);
  if (
    !data?.enabled ||
    want.length !== got.length ||
    !timingSafeEqual(want, got)
  )
    throw new ForbiddenException(
      'This on-spot registration link is not active. Ask at the registration desk',
    );
  return true;
}

/** Does this order still hold a place (reserved, confirmed or checked in)? A lapsed or cancelled one does not. */
export async function orderIsLive(
  client: Client,
  orderId: string,
): Promise<boolean> {
  const { data, error } = await client
    .from('tickets')
    .select('id')
    .eq('order_id', orderId)
    .in('status', OPEN_TICKET)
    .limit(1);
  if (error) throw unavailable();
  return (data ?? []).length > 0;
}

export interface ApplicationClaim {
  id: string;
  /** The order an earlier attempt used (lapsed, cancelled, or this same retried checkout). */
  previousOrderId: string | null;
}

export interface ApplicationBooking {
  application_token: string;
  idempotency_key?: string;
  buyer: { email: string };
  seats: { participant: { full_name: string } }[];
}

/** The approved application this booking uses. One approval books one place, for the person who applied. */
export async function approvedApplication(
  client: Client,
  eventId: string,
  booking: ApplicationBooking,
): Promise<ApplicationClaim> {
  const { data, error } = await client
    .from('event_applications')
    .select('id, name, email, status, order_id')
    .eq('event_id', eventId)
    .eq('token', booking.application_token)
    .maybeSingle<{
      id: string;
      name: string;
      email: string;
      status: string;
      order_id: string | null;
    }>();
  if (error && !isMissingTable(error)) throw unavailable();
  if (!data) throw new ForbiddenException('That application link is not valid');
  if (data.status !== 'approved')
    throw new ForbiddenException(
      data.status === 'rejected'
        ? 'The organiser did not approve this application'
        : 'The organiser has not approved this application yet',
    );
  if (booking.seats.length !== 1)
    throw new ForbiddenException('An approval books one place only');
  if (
    booking.buyer.email.trim().toLowerCase() !== data.email ||
    !sameName(booking.seats[0].participant.full_name, data.name)
  )
    throw new ForbiddenException(
      'Book with the name and email address you applied with',
    );
  if (data.order_id && (await orderIsLive(client, data.order_id))) {
    const order = await client
      .from('orders')
      .select('idempotency_key')
      .eq('id', data.order_id)
      .maybeSingle<{ idempotency_key: string | null }>();
    if (order.error) throw unavailable();
    const retry =
      !!booking.idempotency_key &&
      order.data?.idempotency_key === booking.idempotency_key;
    if (!retry)
      throw new ConflictException('This approval has already been used');
  }
  return { id: data.id, previousOrderId: data.order_id };
}

/** Ties the approval to the new order. False when another booking took it first. */
export async function claimApplication(
  client: Client,
  claim: ApplicationClaim,
  orderId: string,
): Promise<boolean> {
  const update = client
    .from('event_applications')
    .update({ order_id: orderId })
    .eq('id', claim.id);
  const { data, error } = await (
    claim.previousOrderId
      ? update.eq('order_id', claim.previousOrderId)
      : update.is('order_id', null)
  ).select('id');
  if (error) throw unavailable();
  return (data ?? []).length > 0;
}
