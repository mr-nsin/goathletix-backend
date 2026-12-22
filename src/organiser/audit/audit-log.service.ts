import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  Logger,
} from '@nestjs/common';
import { SupabaseService } from '../../supabase.service';
import { AuditLogQueryDto } from './dto/audit-query.dto';

const AUDIT_COLUMNS =
  'id, event_id, actor_user_id, actor_kind, action, entity_type, entity_id, summary, changes, created_at';
const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const PHONE = /(?<!\w)\+?\d[\d\s-]{8,}\d(?!\w)/g;

/** Masks anything that looks like an email address or phone number, at any depth. */
export function maskPersonalData(value: unknown): unknown {
  if (typeof value === 'string') {
    return value.replace(EMAIL, '[email]').replace(PHONE, '[phone]');
  }
  if (Array.isArray(value)) return value.map(maskPersonalData);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, maskPersonalData(v)]),
    );
  }
  return value;
}

@Injectable()
export class AuditLogService {
  private readonly logger = new Logger(AuditLogService.name);

  constructor(private readonly supabase: SupabaseService) {}

  async list(organizerId: string, query: AuditLogQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 50;
    if (
      query.from &&
      query.to &&
      Date.parse(query.from) > Date.parse(query.to)
    ) {
      throw new BadRequestException('from must not be after to');
    }
    let q = this.supabase.client
      .from('organizer_audit_log')
      .select(AUDIT_COLUMNS, { count: 'exact' })
      .eq('organizer_id', organizerId);
    if (query.eventId) q = q.eq('event_id', query.eventId);
    if (query.entityId) q = q.eq('entity_id', query.entityId);
    if (query.actorId) q = q.eq('actor_user_id', query.actorId);
    if (query.action) q = q.like('action', `${query.action}%`);
    if (query.from) q = q.gte('created_at', query.from);
    if (query.to) q = q.lte('created_at', query.to);
    const from = (page - 1) * limit;
    const { data, error, count } = await q
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .range(from, from + limit - 1);
    if (error) {
      this.logger.error(`audit list -> ${error.message}`);
      throw new InternalServerErrorException('Could not load the audit log');
    }
    const rows = (data ?? []) as unknown as Record<string, unknown>[];
    const total = count ?? 0;
    return {
      data: rows.map((row) => ({
        ...row,
        summary: maskPersonalData(row.summary),
        changes: maskPersonalData(row.changes),
      })),
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    };
  }
}
