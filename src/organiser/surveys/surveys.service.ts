import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { randomBytes } from 'crypto';
import { surveyQuestions } from '../../registrations/registration-config';
import { SupabaseService } from '../../supabase.service';
import {
  assertEvent,
  failWith,
  ID_CHUNK,
  isMissing,
  notSetUp,
  pageAll,
} from '../growth/growth.shared';
import { writeAudit } from '../verification/audit-log';

/** Ticket statuses that count as "registered" for a post-event survey. */
const INVITE_STATUSES = ['confirmed', 'checked_in', 'no_show'];
const TOKEN_RE = /^[A-Za-z0-9_-]{32,64}$/;

export interface SurveyEntry {
  ticketId: string;
  ticketNumber: string | null;
  name: string;
  email: string | null;
  status: string;
  submittedAt: string | null;
  /** Question -> answer. */
  answers: Record<string, string>;
}

export interface SurveyAnswers {
  setup_needed: boolean;
  questions: string[];
  entries: SurveyEntry[];
  /** Post-event only: how many private links exist. */
  invited?: number;
  /** True when the survey is switched on. */
  enabled?: boolean;
  truncated?: boolean;
}

interface TicketRow {
  id: string;
  ticket_number: string | null;
  attendee_name: string | null;
  attendee_email: string | null;
  attendee_phone?: string | null;
  status: string;
}

interface InviteRow {
  ticket_id: string;
  token: string;
  answers: { question: string; answer: string }[] | null;
  submitted_at: string | null;
}

@Injectable()
export class SurveysService {
  private readonly logger = new Logger(SurveysService.name);

  constructor(private readonly supabase: SupabaseService) {}

  /** Pre-event survey answers, stored by checkout in registration_answers as survey_pre_N. */
  async preAnswers(
    organizerId: string,
    eventId: string,
  ): Promise<SurveyAnswers> {
    await assertEvent(this.supabase, this.logger, organizerId, eventId);
    const { rows, truncated } = await pageAll<{
      ticket_id: string;
      field_key: string;
      field_label: string;
      value_text: string | null;
      created_at: string;
    }>(this.logger, 'load survey answers', (from, to) =>
      this.supabase.client
        .from('registration_answers')
        .select('ticket_id, field_key, field_label, value_text, created_at')
        .eq('event_id', eventId)
        .like('field_key', 'survey\\_pre\\_%')
        .order('ticket_id', { ascending: true })
        .order('field_key', { ascending: true })
        .range(from, to),
    );
    const byTicket = new Map<string, Record<string, string>>();
    const submitted = new Map<string, string>();
    const questions = new Set<string>();
    for (const r of rows) {
      if (!r.value_text) continue;
      questions.add(r.field_label);
      const own = byTicket.get(r.ticket_id) ?? {};
      own[r.field_label] = r.value_text;
      byTicket.set(r.ticket_id, own);
      submitted.set(r.ticket_id, r.created_at);
    }
    const tickets = await this.ticketsById([...byTicket.keys()]);
    const entries = [...byTicket].map(([ticketId, answers]) =>
      this.entry(
        ticketId,
        tickets.get(ticketId),
        answers,
        submitted.get(ticketId),
      ),
    );
    return {
      setup_needed: false,
      questions: [...questions],
      entries,
      truncated,
    };
  }

  /** Submitted post-event responses. */
  async postResponses(
    organizerId: string,
    eventId: string,
  ): Promise<SurveyAnswers> {
    await assertEvent(this.supabase, this.logger, organizerId, eventId);
    const survey = await this.postSurvey(eventId);
    const invites: InviteRow[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await this.invitePage(eventId, from);
      if (isMissing(error))
        return {
          setup_needed: true,
          questions: survey.questions,
          entries: [],
          invited: 0,
          enabled: survey.enabled,
        };
      if (error) failWith(this.logger, 'load survey responses', error);
      const got = (data ?? []) as InviteRow[];
      invites.push(...got);
      if (got.length < 1000) break;
    }
    const done = invites.filter((i) => i.submitted_at);
    const tickets = await this.ticketsById(done.map((i) => i.ticket_id));
    const questions = new Set<string>(survey.questions);
    const entries = done.map((i) => {
      const answers: Record<string, string> = {};
      for (const a of i.answers ?? []) {
        questions.add(a.question);
        answers[a.question] = a.answer;
      }
      return this.entry(
        i.ticket_id,
        tickets.get(i.ticket_id),
        answers,
        i.submitted_at,
      );
    });
    return {
      setup_needed: false,
      questions: [...questions],
      entries,
      invited: invites.length,
      enabled: survey.enabled,
    };
  }

  async exportAnswers(
    organizerId: string,
    eventId: string,
    userId: string,
    phase: 'pre' | 'post',
  ): Promise<SurveyAnswers> {
    const result =
      phase === 'pre'
        ? await this.preAnswers(organizerId, eventId)
        : await this.postResponses(organizerId, eventId);
    await writeAudit(this.supabase, {
      organizerId,
      eventId,
      actorUserId: userId,
      action: 'survey.export',
      entityType: 'event',
      entityId: eventId,
      summary: `Exported ${result.entries.length} ${phase}-event survey answers`,
      changes: { phase, rows: result.entries.length },
    });
    return result;
  }

  /** Makes a private link for every registrant who has none yet and returns all links with who they are for. */
  async createLinks(organizerId: string, eventId: string, userId: string) {
    await assertEvent(this.supabase, this.logger, organizerId, eventId);
    const survey = await this.postSurvey(eventId);
    if (!survey.enabled)
      throw new BadRequestException(
        'Switch on the post-event survey and add a question first',
      );
    const { rows: tickets } = await pageAll<TicketRow>(
      this.logger,
      'load registrants',
      (from, to) =>
        this.supabase.client
          .from('tickets')
          .select(
            'id, ticket_number, attendee_name, attendee_email, attendee_phone, status',
          )
          .eq('event_id', eventId)
          .in('status', INVITE_STATUSES)
          .order('id', { ascending: true })
          .range(from, to),
    );
    const tokens = await this.tokens(eventId);
    const missing = tickets.filter((t) => !tokens.has(t.id));
    for (let i = 0; i < missing.length; i += 500) {
      const { error } = await this.supabase.client
        .from('event_survey_invites')
        .upsert(
          missing.slice(i, i + 500).map((t) => ({
            event_id: eventId,
            ticket_id: t.id,
            phase: 'post',
            token: randomBytes(24).toString('base64url'),
          })),
          { onConflict: 'ticket_id,phase', ignoreDuplicates: true },
        );
      if (isMissing(error)) throw notSetUp();
      if (error) failWith(this.logger, 'create survey links', error);
    }
    // Read again: a link made by a second tab at the same moment keeps its own token.
    const all = missing.length ? await this.tokens(eventId) : tokens;
    await writeAudit(this.supabase, {
      organizerId,
      eventId,
      actorUserId: userId,
      action: 'survey.links',
      entityType: 'event',
      entityId: eventId,
      summary: `Downloaded ${tickets.length} private survey links`,
      changes: { rows: tickets.length, created: missing.length },
    });
    return {
      created: missing.length,
      links: tickets.flatMap((t) => {
        const token = all.get(t.id);
        return token
          ? [
              {
                name: t.attendee_name ?? '',
                email: t.attendee_email,
                phone: t.attendee_phone ?? null,
                ticketNumber: t.ticket_number,
                path: `/survey/${token}`,
              },
            ]
          : [];
      }),
    };
  }

  /* ---- public, by private link ------------------------------------- */

  /** What the person holding a link sees. Never returns anything about them. */
  async publicSurvey(token: string) {
    const invite = await this.invite(token);
    const survey = await this.postSurvey(invite.event_id);
    const { data } = await this.supabase.client
      .from('events')
      .select('event_name')
      .eq('id', invite.event_id)
      .maybeSingle<{ event_name: string | null }>();
    const submitted = !!invite.submitted_at;
    if (!submitted && !survey.enabled)
      throw new NotFoundException('This survey is not open');
    return {
      eventName: data?.event_name ?? '',
      submitted,
      questions: submitted ? [] : survey.questions,
    };
  }

  /** One answer per link: the update only matches a link that has not been used. */
  async submit(token: string, given: string[]) {
    const invite = await this.invite(token);
    if (invite.submitted_at)
      throw new ConflictException('This survey has already been answered');
    const survey = await this.postSurvey(invite.event_id);
    if (!survey.enabled) throw new NotFoundException('This survey is not open');
    if (given.length > survey.questions.length)
      throw new BadRequestException('More answers than questions');
    const answers = survey.questions.flatMap((question, i) => {
      const answer = (given[i] ?? '').trim();
      return answer ? [{ question, answer }] : [];
    });
    if (!answers.length)
      throw new BadRequestException('Answer at least one question');
    const { data, error } = await this.supabase.client
      .from('event_survey_invites')
      .update({ answers, submitted_at: new Date().toISOString() })
      .eq('token', token)
      .is('submitted_at', null)
      .select('id');
    if (error) failWith(this.logger, 'save your answers', error);
    if (!data?.length)
      throw new ConflictException('This survey has already been answered');
    return { saved: true };
  }

  /* ------------------------------------------------------------------ */

  private async invite(token: string) {
    const notOpen = () => new NotFoundException('This survey is not open');
    if (!TOKEN_RE.test(token)) throw notOpen();
    const { data, error } = await this.supabase.client
      .from('event_survey_invites')
      .select('event_id, submitted_at, ticket:tickets(status)')
      .eq('token', token)
      .maybeSingle<{
        event_id: string;
        submitted_at: string | null;
        ticket?: { status: string } | null;
      }>();
    if (isMissing(error)) throw notOpen();
    if (error) failWith(this.logger, 'load the survey', error);
    if (!data) throw notOpen();
    // A link made before the ticket was cancelled or refunded stops working.
    if (data.ticket && !INVITE_STATUSES.includes(data.ticket.status))
      throw notOpen();
    return data;
  }

  private async postSurvey(eventId: string) {
    const { data, error } = await this.supabase.client
      .from('event_surveys')
      .select('is_enabled, questions')
      .eq('event_id', eventId)
      .eq('phase', 'post')
      .maybeSingle<{ is_enabled: boolean; questions: unknown }>();
    if (error && !isMissing(error))
      failWith(this.logger, 'load the survey questions', error);
    const questions = surveyQuestions(data);
    return { enabled: questions.length > 0, questions };
  }

  private invitePage(eventId: string, from: number) {
    return this.supabase.client
      .from('event_survey_invites')
      .select('ticket_id, token, answers, submitted_at')
      .eq('event_id', eventId)
      .order('ticket_id', { ascending: true })
      .range(from, from + 999);
  }

  private async tokens(eventId: string): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    for (let from = 0; ; from += 1000) {
      const { data, error } = await this.invitePage(eventId, from);
      if (isMissing(error)) throw notSetUp();
      if (error) failWith(this.logger, 'load survey links', error);
      const got = (data ?? []) as InviteRow[];
      for (const r of got) out.set(r.ticket_id, r.token);
      if (got.length < 1000) return out;
    }
  }

  private async ticketsById(ids: string[]): Promise<Map<string, TicketRow>> {
    const out = new Map<string, TicketRow>();
    for (let i = 0; i < ids.length; i += ID_CHUNK) {
      const { data, error } = await this.supabase.client
        .from('tickets')
        .select('id, ticket_number, attendee_name, attendee_email, status')
        .in('id', ids.slice(i, i + ID_CHUNK));
      if (error) failWith(this.logger, 'load registrants', error);
      for (const t of (data ?? []) as TicketRow[]) out.set(t.id, t);
    }
    return out;
  }

  private entry(
    ticketId: string,
    t: TicketRow | undefined,
    answers: Record<string, string>,
    submittedAt: string | null | undefined,
  ): SurveyEntry {
    return {
      ticketId,
      ticketNumber: t?.ticket_number ?? null,
      name: t?.attendee_name ?? '',
      email: t?.attendee_email ?? null,
      status: t?.status ?? '',
      submittedAt: submittedAt ?? null,
      answers,
    };
  }
}
