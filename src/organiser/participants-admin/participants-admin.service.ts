import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { randomBytes, randomUUID } from 'crypto';
import {
  newQrToken,
  qrPayload,
  qrSvg,
} from '../../registrations/registrations.logic';
import { SupabaseService } from '../../supabase.service';
import { writeAudit } from '../verification/audit-log';
import type {
  ImportParticipantsDto,
  ManualParticipantDto,
} from './dto/participants-admin.dto';
import {
  MAX_IMPORT_ROWS,
  parseEntry,
  phoneDigits,
  toCsv,
  type ParsedEntry,
  type RowError,
} from './participants-admin.logic';

const PAGE = 1000;
/** Column order of the CSV export. Only the ticket number and bib identify a row; no internal ids. */
export const EXPORT_COLUMNS = [
  'ticket_number',
  'bib',
  'name',
  'email',
  'phone',
  'gender',
  'birth_date',
  'ticket_type',
  'division',
  'team',
  'status',
  'price_inr',
  'discount_inr',
  'checked_in_at',
  'registered_at',
] as const;

interface DbError {
  code?: string;
  message: string;
}
interface Category {
  id: string;
  label: string;
  capacity: number | null;
  slots_taken: number | null;
}
interface Division {
  id: string;
  name: string;
}
interface Context {
  allowOffline: boolean;
  allowBulk: boolean;
  categories: Category[];
  divisions: Division[];
}
interface ExportRow {
  ticket_number: string;
  bib_number: string | null;
  status: string;
  price_inr: number;
  discount_inr: number;
  team_name: string | null;
  checked_in_at: string | null;
  created_at: string;
  event_categories: { label: string } | null;
  event_divisions: { name: string } | null;
  participants: {
    full_name: string;
    email: string | null;
    phone: string | null;
    gender: string | null;
    birth_date: string | null;
  } | null;
}
interface RpcResult {
  order_number: string;
  tickets: Array<{ id: string; ticket_number: string }>;
  order_id: string;
}

/**
 * Manual add, bulk import and CSV export of an event's participants. The service key bypasses RLS, so
 * the event is always looked up through :organizerId first, and categories and divisions are only taken
 * from that event. Money is never marked received unless the entry says offline_paid AND the event's
 * allow_offline_registration flag is on.
 */
@Injectable()
export class ParticipantsAdminService {
  private readonly logger = new Logger(ParticipantsAdminService.name);

  constructor(private readonly supabase: SupabaseService) {}

  async addManual(
    organizerId: string,
    eventId: string,
    userId: string,
    dto: ManualParticipantDto,
  ) {
    await this.assertEvent(organizerId, eventId);
    const ctx = await this.context(eventId);
    if (!ctx.allowOffline)
      throw new ForbiddenException(
        'Offline registration is turned off for this event',
      );

    const { entry, errors } = parseEntry(
      {
        ...dto.person,
        ticketId: dto.ticketId,
        divisionId: dto.divisionId,
        team: dto.team,
        paymentMode: dto.paymentMode,
        amountInr: dto.amountInr,
        note: dto.note,
      },
      1,
    );
    if (!entry)
      throw new BadRequestException({ message: 'Invalid entry', errors });
    const resolved = this.resolve(ctx, entry, 1);
    if ('errors' in resolved)
      throw new BadRequestException({
        message: 'Invalid entry',
        errors: resolved.errors,
      });

    const seen = await this.existingKeys(eventId);
    const dupe = this.duplicate(seen, entry);
    if (dupe) throw new ConflictException(dupe);

    const created = await this.register(
      eventId,
      entry,
      resolved.category,
      resolved.division,
    );
    await writeAudit(this.supabase, {
      organizerId,
      eventId,
      actorUserId: userId,
      action: 'participant.add',
      entityType: 'ticket',
      entityId: created.ticketId,
      summary: 'Participant added manually',
      changes: {
        paymentMode: entry.paymentMode,
        amountInr: entry.amountInr,
        fields: this.fieldNames(entry),
      },
    });
    return created;
  }

  async importRows(
    organizerId: string,
    eventId: string,
    userId: string,
    dto: ImportParticipantsDto,
  ) {
    if (dto.rows.length > MAX_IMPORT_ROWS)
      throw new BadRequestException(`At most ${MAX_IMPORT_ROWS} rows`);
    await this.assertEvent(organizerId, eventId);
    const ctx = await this.context(eventId);
    if (!ctx.allowBulk)
      throw new ForbiddenException('Bulk upload is turned off for this event');
    if (!ctx.allowOffline)
      throw new ForbiddenException(
        'Offline registration is turned off for this event',
      );

    const errors: RowError[] = [];
    const ready: Array<{
      row: number;
      entry: ParsedEntry;
      category: Category;
      division: Division | null;
    }> = [];
    const seen = await this.existingKeys(eventId);
    const planned = new Map<string, number>();

    dto.rows.forEach((raw, i) => {
      const row = i + 1;
      const parsed = parseEntry(raw, row);
      if (!parsed.entry) {
        errors.push(...parsed.errors);
        return;
      }
      const resolved = this.resolve(ctx, parsed.entry, row);
      if ('errors' in resolved) {
        errors.push(...resolved.errors);
        return;
      }
      const dupe = this.duplicate(seen, parsed.entry);
      if (dupe) {
        errors.push({ row, field: dupe.field, message: dupe.message });
        return;
      }
      ready.push({ row, entry: parsed.entry, ...resolved });
      planned.set(
        resolved.category.id,
        (planned.get(resolved.category.id) ?? 0) + 1,
      );
    });

    // Capacity pre-check, so an all-or-nothing import is not stopped halfway by a sold-out category.
    for (const [id, n] of planned) {
      const c = ctx.categories.find((x) => x.id === id);
      if (c && c.capacity !== null && (c.slots_taken ?? 0) + n > c.capacity) {
        const rows = ready.filter((r) => r.category.id === id);
        errors.push(
          ...rows.map((r) => ({
            row: r.row,
            field: 'ticketId',
            message: `${c.label} does not have ${n} seats left`,
          })),
        );
      }
    }
    errors.sort((a, b) => a.row - b.row);

    if (dto.allOrNothing && errors.length) {
      await writeAudit(this.supabase, {
        organizerId,
        eventId,
        actorUserId: userId,
        action: 'participant.import',
        entityType: 'event',
        entityId: eventId,
        summary: 'Import refused, nothing committed',
        changes: { rows: dto.rows.length, errors: errors.length, committed: 0 },
      });
      throw new UnprocessableEntityException({
        message: 'Import refused: fix the rows below. Nothing was added.',
        committed: 0,
        errors,
      });
    }

    const failed = new Set(errors.map((e) => e.row));
    const batchId =
      ready.length > failed.size
        ? await this.openBatch(organizerId, eventId, userId, dto)
        : null;
    const created: Array<{ row: number; ticketNumber: string }> = [];
    for (const r of ready) {
      if (failed.has(r.row)) continue;
      try {
        const out = await this.register(
          eventId,
          r.entry,
          r.category,
          r.division,
        );
        if (batchId) await this.tagTicket(eventId, out.ticketId, batchId);
        created.push({ row: r.row, ticketNumber: out.ticketNumber });
      } catch (e) {
        const message =
          e instanceof ConflictException
            ? 'Sold out'
            : e instanceof BadRequestException
              ? 'Rejected'
              : 'Could not be saved';
        errors.push({ row: r.row, field: 'row', message });
      }
    }
    errors.sort((a, b) => a.row - b.row);
    if (batchId) await this.closeBatch(batchId, created.length, errors.length);

    await writeAudit(this.supabase, {
      organizerId,
      eventId,
      actorUserId: userId,
      action: 'participant.import',
      entityType: 'event',
      entityId: eventId,
      summary: `Imported ${created.length} of ${dto.rows.length} rows`,
      changes: {
        rows: dto.rows.length,
        created: created.length,
        errors: errors.length,
        allOrNothing: !!dto.allOrNothing,
      },
    });
    return {
      total: dto.rows.length,
      created: created.length,
      createdRows: created,
      errors,
      batchId,
    };
  }

  async exportCsv(
    organizerId: string,
    eventId: string,
    userId: string,
  ): Promise<string> {
    await this.assertEvent(organizerId, eventId);
    const lines: Array<Array<unknown>> = [];
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await this.supabase.client
        .from('tickets')
        .select(
          'ticket_number, bib_number, status, price_inr, discount_inr, team_name, checked_in_at, created_at, event_categories(label), event_divisions(name), participants(full_name, email, phone, gender, birth_date)',
        )
        .eq('event_id', eventId)
        .order('created_at', { ascending: true })
        .order('ticket_number', { ascending: true })
        .range(from, from + PAGE - 1);
      if (error) this.fail('export', error);
      const rows = (data ?? []) as unknown as ExportRow[];
      for (const r of rows)
        lines.push([
          r.ticket_number,
          r.bib_number,
          r.participants?.full_name,
          r.participants?.email,
          r.participants?.phone,
          r.participants?.gender,
          r.participants?.birth_date,
          r.event_categories?.label,
          r.event_divisions?.name,
          r.team_name,
          r.status,
          r.price_inr,
          r.discount_inr,
          r.checked_in_at,
          r.created_at,
        ]);
      if (rows.length < PAGE) break;
    }
    await writeAudit(this.supabase, {
      organizerId,
      eventId,
      actorUserId: userId,
      action: 'participant.export',
      entityType: 'event',
      entityId: eventId,
      summary: `Exported ${lines.length} participants`,
      changes: { rows: lines.length, columns: [...EXPORT_COLUMNS] },
    });
    return toCsv([...EXPORT_COLUMNS], lines);
  }

  /* ---------------------------------------------------------------- */

  private async assertEvent(organizerId: string, eventId: string) {
    const { data, error } = await this.supabase.client
      .from('events')
      .select('id')
      .eq('id', eventId)
      .eq('organizer_id', organizerId)
      .maybeSingle();
    if (error) this.fail('event lookup', error);
    if (!data) throw new NotFoundException('Event not found');
  }

  private async context(eventId: string): Promise<Context> {
    const client = this.supabase.client;
    const [settings, cats, divs] = await Promise.all([
      client
        .from('event_settings')
        .select('allow_offline_registration, allow_bulk_upload')
        .eq('event_id', eventId)
        .maybeSingle<{
          allow_offline_registration: boolean;
          allow_bulk_upload: boolean;
        }>(),
      client
        .from('event_categories')
        .select('id, label, capacity, slots_taken')
        .eq('event_id', eventId),
      client.from('event_divisions').select('id, name').eq('event_id', eventId),
    ]);
    if (settings.error) this.fail('settings', settings.error);
    if (cats.error) this.fail('categories', cats.error);
    if (divs.error) this.fail('divisions', divs.error);
    return {
      // A missing settings row means the column defaults: offline on, bulk upload off.
      allowOffline: settings.data?.allow_offline_registration ?? true,
      allowBulk: settings.data?.allow_bulk_upload ?? false,
      categories: cats.data ?? [],
      divisions: divs.data ?? [],
    };
  }

  private resolve(
    ctx: Context,
    entry: ParsedEntry,
    row: number,
  ):
    { category: Category; division: Division | null } | { errors: RowError[] } {
    const errors: RowError[] = [];
    const category = entry.ticketId
      ? ctx.categories.find((c) => c.id === entry.ticketId)
      : ctx.categories.find(
          (c) => c.label.toLowerCase() === entry.ticketLabel?.toLowerCase(),
        );
    if (!category)
      errors.push({
        row,
        field: 'ticketId',
        message: 'Ticket type not found on this event',
      });
    let division: Division | null = null;
    if (entry.divisionId || entry.divisionName) {
      division =
        (entry.divisionId
          ? ctx.divisions.find((d) => d.id === entry.divisionId)
          : ctx.divisions.find(
              (d) => d.name.toLowerCase() === entry.divisionName?.toLowerCase(),
            )) ?? null;
      if (!division)
        errors.push({
          row,
          field: 'divisionId',
          message: 'Division not found on this event',
        });
    }
    return errors.length || !category ? { errors } : { category, division };
  }

  private async existingKeys(eventId: string) {
    const emails = new Set<string>();
    const phones = new Set<string>();
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await this.supabase.client
        .from('participants')
        .select('email, phone')
        .eq('event_id', eventId)
        .range(from, from + PAGE - 1);
      if (error) this.fail('dedupe lookup', error);
      const rows = (data ?? []) as Array<{
        email: string | null;
        phone: string | null;
      }>;
      for (const r of rows) {
        if (r.email) emails.add(r.email.toLowerCase());
        if (phoneDigits(r.phone).length >= 10) phones.add(phoneDigits(r.phone));
      }
      if (rows.length < PAGE) break;
    }
    await this.forgetUndone(eventId, emails, phones);
    return { emails, phones };
  }

  /** People whose upload was undone can be uploaded again. Without the column (SQL not applied) nothing changes. */
  private async forgetUndone(
    eventId: string,
    emails: Set<string>,
    phones: Set<string>,
  ) {
    const { data, error } = await this.supabase.client
      .from('tickets')
      .select('participants(email, phone)')
      .eq('event_id', eventId)
      .eq('status', 'cancelled')
      .not('import_batch_id', 'is', null)
      .range(0, PAGE * 5 - 1);
    if (error) return;
    for (const r of (data ?? []) as unknown as {
      participants: { email: string | null; phone: string | null } | null;
    }[]) {
      if (r.participants?.email)
        emails.delete(r.participants.email.toLowerCase());
      if (r.participants?.phone)
        phones.delete(phoneDigits(r.participants.phone));
    }
  }

  /** null when upload history is not available yet: the import still runs, it just cannot be undone. */
  private async openBatch(
    organizerId: string,
    eventId: string,
    userId: string,
    dto: ImportParticipantsDto,
  ): Promise<string | null> {
    const id = randomUUID();
    const { error } = await this.supabase.client
      .from('participant_import_batches')
      .insert({
        id,
        organizer_id: organizerId,
        event_id: eventId,
        created_by: userId,
        source: dto.source ?? 'other',
        file_name: dto.fileName ?? null,
        row_count: dto.rows.length,
      });
    if (error) {
      this.logger.warn(`upload history -> ${error.code ?? 'error'}`);
      return null;
    }
    return id;
  }

  private async tagTicket(eventId: string, ticketId: string, batchId: string) {
    const { error } = await this.supabase.client
      .from('tickets')
      .update({ import_batch_id: batchId })
      .eq('id', ticketId)
      .eq('event_id', eventId);
    if (error) this.logger.warn(`upload tag -> ${error.code ?? 'error'}`);
  }

  private async closeBatch(id: string, created: number, errors: number) {
    const { error } = await this.supabase.client
      .from('participant_import_batches')
      .update({ created_count: created, error_count: errors })
      .eq('id', id);
    if (error) this.logger.warn(`upload history -> ${error.code ?? 'error'}`);
  }

  /** Returns a problem when the email or phone is already on the event (or earlier in the file), and records the entry otherwise. */
  private duplicate(
    seen: { emails: Set<string>; phones: Set<string> },
    entry: ParsedEntry,
  ): { field: string; message: string } | null {
    const phone = phoneDigits(entry.phone);
    if (entry.email && seen.emails.has(entry.email))
      return { field: 'email', message: 'This email is already registered' };
    if (phone.length >= 10 && seen.phones.has(phone))
      return { field: 'phone', message: 'This phone is already registered' };
    if (entry.email) seen.emails.add(entry.email);
    if (phone.length >= 10) seen.phones.add(phone);
    return null;
  }

  /** Same write path as a public booking (create_registration, which holds the seat), then confirms when no money is outstanding. */
  private async register(
    eventId: string,
    entry: ParsedEntry,
    category: Category,
    division: Division | null,
  ) {
    const client = this.supabase.client;
    const token = newQrToken();
    const payload = qrPayload(token);
    const rpc = await client.rpc('create_registration', {
      p: {
        event_id: eventId,
        buyer: {
          name: entry.fullName,
          // orders need a buyer email; entries without one get a non-routable address.
          email:
            entry.email ??
            `offline-${randomBytes(6).toString('hex')}@offline.invalid`,
          phone: entry.phone,
        },
        order: { subtotal_inr: entry.amountInr, total_inr: entry.amountInr },
        tickets: [
          {
            category_id: category.id,
            price_inr: entry.amountInr,
            qr_token: token,
            qr_payload: payload,
            qr_svg: qrSvg(payload),
            participant: {
              full_name: entry.fullName,
              email: entry.email,
              phone: entry.phone,
              gender: entry.gender,
              birth_date: entry.birthDate,
            },
            answers: [],
          },
        ],
      },
    });
    if (rpc.error) {
      const msg = rpc.error.message ?? '';
      if (msg.startsWith('SOLD_OUT:'))
        throw new ConflictException('That ticket type has sold out');
      if (msg.startsWith('BAD_CATEGORY:'))
        throw new BadRequestException('Ticket type is not part of this event');
      this.fail('create_registration', rpc.error);
    }
    const result = rpc.data as RpcResult;
    const ticket = result.tickets[0];

    if (division || entry.team) {
      const { error } = await client
        .from('tickets')
        .update({
          ...(division ? { division_id: division.id } : {}),
          ...(entry.team ? { team_name: entry.team } : {}),
        })
        .eq('id', ticket.id)
        .eq('event_id', eventId);
      if (error) this.fail('division/team update', error);
    }

    // Money is only marked received for offline_paid. Free entries owe nothing; pending stays reserved.
    const settle =
      entry.paymentMode === 'offline_paid' || entry.paymentMode === 'free';
    if (settle) {
      const paid = await client
        .from('orders')
        .update({ status: 'paid', paid_at: new Date().toISOString() })
        .eq('id', result.order_id);
      if (paid.error) this.fail('order settle', paid.error);
      const conf = await client
        .from('tickets')
        .update({ status: 'confirmed' })
        .eq('id', ticket.id)
        .eq('event_id', eventId);
      if (conf.error) this.fail('ticket confirm', conf.error);
    }
    return {
      ticketId: ticket.id,
      ticketNumber: ticket.ticket_number,
      orderNumber: result.order_number,
      status: settle ? 'confirmed' : 'reserved',
      paymentMode: entry.paymentMode,
    };
  }

  private fieldNames(entry: ParsedEntry): string[] {
    return Object.entries({
      email: entry.email,
      phone: entry.phone,
      gender: entry.gender,
      birthDate: entry.birthDate,
      team: entry.team,
      division: entry.divisionId ?? entry.divisionName,
      note: entry.hasNote ? 'yes' : null,
    })
      .filter(([, v]) => v)
      .map(([k]) => k);
  }

  private fail(what: string, error: DbError): never {
    this.logger.error(
      `participants-admin ${what} -> ${error.code ?? ''} ${error.message}`,
    );
    throw new InternalServerErrorException('Could not complete the request');
  }
}
