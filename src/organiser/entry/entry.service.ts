import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  UnprocessableEntityException,
} from '@nestjs/common';
import { NotifyService } from '../../common/mail/notify.service';
import { newEntryToken, orderIsLive } from '../../registrations/entry-gate';
import { istToday } from '../../registrations/registrations.logic';
import { eventRefusal } from '../../registrations/sale-rules';
import { SupabaseService } from '../../supabase.service';
import { writeAudit } from '../waivers/audit-log';
import { failWith, isMissing, typed } from '../growth/growth.shared';
import { ApplyDto } from './entry.dto';

export const APPLICATION_PAGE = 500;

interface OpenEvent {
  id: string;
  organizer_id?: string | null;
  event_name: string;
  status: string;
  start_date: string | null;
  end_date: string | null;
  registration_opens_at: string | null;
  registration_closes_at: string | null;
}

interface ApplicationRow {
  id: string;
  event_id: string;
  name: string;
  email: string;
  phone: string;
  note: string | null;
  status: 'pending' | 'approved' | 'rejected';
  token: string;
  order_id: string | null;
  created_at: string;
  event_categories: { label: string } | null;
  events: { event_name: string } | null;
}

const COLUMNS =
  'id, event_id, name, email, phone, note, status, token, order_id, created_at, event_categories(label), events!inner(event_name, organizer_id)';

/** Approval-based entry (apply, then the organiser approves) and the on-spot registration link. */
@Injectable()
export class EntryService {
  private readonly logger = new Logger(EntryService.name);

  constructor(
    private readonly supabase: SupabaseService,
    @Optional() private readonly notify?: NotifyService,
  ) {}

  /* ---------------- public ---------------- */

  async apply(eventId: string, dto: ApplyDto) {
    const client = this.supabase.client;
    const { data: ev, error } = await client
      .from('events')
      .select(
        'id, organizer_id, event_name, status, start_date, end_date, registration_opens_at, registration_closes_at',
      )
      .eq('id', eventId)
      .eq('visibility', 'public')
      .eq('publication_status', 'published')
      .eq('ticketing_mode', 'platform')
      .maybeSingle<OpenEvent>();
    if (error) failWith(this.logger, 'load the event', error);
    if (!ev) throw new NotFoundException('Event not found');
    const settings = await client
      .from('event_settings')
      .select('registration_open, application_based, restricted')
      .eq('event_id', eventId)
      .maybeSingle<{
        registration_open: boolean;
        application_based: boolean;
        restricted: boolean;
      }>();
    if (settings.error) failWith(this.logger, 'load settings', settings.error);
    const s = settings.data;
    const now = new Date();
    const over = eventRefusal(ev, istToday(now));
    if (
      !s?.application_based ||
      !s.registration_open ||
      s.restricted ||
      over ||
      (ev.registration_opens_at && new Date(ev.registration_opens_at) > now) ||
      (ev.registration_closes_at && new Date(ev.registration_closes_at) < now)
    )
      throw new UnprocessableEntityException(
        'This event is not taking applications',
      );
    if (dto.category_id) {
      const cat = await client
        .from('event_categories')
        .select('id')
        .eq('id', dto.category_id)
        .eq('event_id', eventId)
        .maybeSingle();
      if (cat.error) failWith(this.logger, 'load the ticket', cat.error);
      if (!cat.data)
        throw new UnprocessableEntityException(
          'That ticket is not part of this event',
        );
    }
    const token = newEntryToken();
    const saved = await client.from('event_applications').insert({
      event_id: eventId,
      category_id: dto.category_id ?? null,
      name: dto.name,
      email: dto.email.toLowerCase(),
      phone: dto.phone,
      note: dto.note || null,
      token,
    });
    if (saved.error) {
      // The first link is never handed out again: anyone who knows an email address could otherwise take it.
      if (saved.error.code === '23505')
        throw new ConflictException(
          'This email address has already applied. Use the link you saved, or ask the organiser for it',
        );
      if (isMissing(saved.error))
        throw new UnprocessableEntityException(
          'This event is not taking applications',
        );
      failWith(this.logger, 'save the application', saved.error);
    }
    void this.notify?.application({
      organizerId: ev.organizer_id ?? null,
      eventId,
      eventName: ev.event_name,
      name: dto.name,
      email: dto.email.toLowerCase(),
      token,
      status: 'received',
    });
    return { token };
  }

  async view(token: string) {
    const { data, error } = await this.supabase.client
      .from('event_applications')
      .select(
        'event_id, category_id, name, email, phone, status, order_id, events(event_name)',
      )
      .eq('token', token)
      .maybeSingle();
    if (error && !isMissing(error))
      failWith(this.logger, 'load the application', error);
    const row = data
      ? typed<
          Pick<
            ApplicationRow,
            'event_id' | 'name' | 'email' | 'phone' | 'status' | 'order_id'
          > & {
            category_id: string | null;
            events: { event_name: string } | null;
          }
        >(data)
      : null;
    if (!row) throw new NotFoundException('Application not found');
    const { order_id, events, ...rest } = row;
    return {
      ...rest,
      event_name: events?.event_name ?? 'Event',
      booked: order_id
        ? await orderIsLive(this.supabase.client, order_id)
        : false,
    };
  }

  /* ---------------- organiser ---------------- */

  async list(organizerId: string) {
    const { data, error } = await this.supabase.client
      .from('event_applications')
      .select(COLUMNS)
      .eq('events.organizer_id', organizerId)
      // 'pending' sorts between the other two, so order by date and let the page group them.
      .order('created_at', { ascending: false })
      .range(0, APPLICATION_PAGE - 1);
    if (error) {
      if (isMissing(error)) return { applications: [], setup_needed: true };
      failWith(this.logger, 'load applications', error);
    }
    return {
      applications: typed<ApplicationRow[]>(data ?? []).map(
        ({ events, event_categories, order_id, ...row }) => ({
          ...row,
          event_name: events?.event_name ?? 'Event',
          ticket: event_categories?.label ?? null,
          booked: order_id !== null,
        }),
      ),
      setup_needed: false,
    };
  }

  async decide(
    organizerId: string,
    userId: string,
    applicationId: string,
    status: 'approved' | 'rejected',
  ) {
    const client = this.supabase.client;
    const found = await client
      .from('event_applications')
      .select(
        'id, event_id, order_id, name, email, token, events!inner(organizer_id, event_name)',
      )
      .eq('id', applicationId)
      .eq('events.organizer_id', organizerId)
      .maybeSingle();
    if (found.error) failWith(this.logger, 'load the application', found.error);
    if (!found.data) throw new NotFoundException('Application not found');
    const row = typed<{
      event_id: string;
      order_id: string | null;
      name: string;
      email: string;
      token: string;
      events: { event_name?: string } | null;
    }>(found.data);
    if (
      status === 'rejected' &&
      row.order_id &&
      (await orderIsLive(client, row.order_id))
    )
      throw new ConflictException(
        'This person has already booked. Cancel their entry from Participants instead',
      );
    const saved = await client
      .from('event_applications')
      .update({
        status,
        decided_at: new Date().toISOString(),
        decided_by: userId,
      })
      .eq('id', applicationId);
    if (saved.error) {
      // Approving a rejected person who has since applied again.
      if (saved.error.code === '23505')
        throw new ConflictException(
          'This person has a newer application. Decide that one',
        );
      failWith(this.logger, 'save the decision', saved.error);
    }
    await writeAudit(this.supabase, this.logger, {
      organizerId,
      eventId: row.event_id,
      actorUserId: userId,
      action: 'application.decide',
      entityType: 'application',
      entityId: applicationId,
      summary:
        status === 'approved' ? 'Application approved' : 'Application rejected',
      changes: { status },
    });
    void this.notify?.application({
      organizerId,
      eventId: row.event_id,
      eventName: row.events?.event_name ?? 'the event',
      name: row.name,
      email: row.email,
      token: row.token,
      status,
    });
    return { id: applicationId, status };
  }

  async onSpot(organizerId: string, eventId: string) {
    await this.ownedEvent(organizerId, eventId);
    const { data, error } = await this.supabase.client
      .from('event_onspot')
      .select('token, enabled')
      .eq('event_id', eventId)
      .maybeSingle<{ token: string; enabled: boolean }>();
    if (error) {
      if (isMissing(error))
        return { enabled: false, token: null, setup_needed: true };
      failWith(this.logger, 'load the on-spot link', error);
    }
    return {
      enabled: data?.enabled ?? false,
      token: data?.token ?? null,
      setup_needed: false,
    };
  }

  async saveOnSpot(
    organizerId: string,
    userId: string,
    eventId: string,
    enabled: boolean,
    renew: boolean,
  ) {
    const current = await this.onSpot(organizerId, eventId);
    const token = !renew && current.token ? current.token : newEntryToken();
    const { error } = await this.supabase.client.from('event_onspot').upsert(
      {
        event_id: eventId,
        token,
        enabled,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'event_id' },
    );
    if (error) failWith(this.logger, 'save the on-spot link', error);
    await writeAudit(this.supabase, this.logger, {
      organizerId,
      eventId,
      actorUserId: userId,
      action: 'onspot.save',
      entityType: 'event',
      entityId: eventId,
      summary: enabled
        ? 'On-spot registration switched on'
        : 'On-spot registration switched off',
      changes: { enabled, renewed: renew },
    });
    return { enabled, token, setup_needed: false };
  }

  private async ownedEvent(organizerId: string, eventId: string) {
    const { data, error } = await this.supabase.client
      .from('events')
      .select('id')
      .eq('id', eventId)
      .eq('organizer_id', organizerId)
      .maybeSingle();
    if (error) failWith(this.logger, 'load the event', error);
    if (!data) throw new NotFoundException('Event not found');
  }
}
