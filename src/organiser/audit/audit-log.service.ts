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

const PEOPLE_SCAN = 1000;
/** System, API key and platform staff rows are labelled by kind, never looked up. */
const isPerson = (row: Record<string, unknown>) =>
  !row.actor_kind || row.actor_kind === 'user';
const actorId = (row: Record<string, unknown>) =>
  typeof row.actor_user_id === 'string' ? row.actor_user_id : '';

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
    const names = await this.namesOf(rows.filter(isPerson).map(actorId));
    return {
      data: rows.map((row) => ({
        ...row,
        actor_name: isPerson(row) ? (names.get(actorId(row)) ?? null) : null,
        summary: maskPersonalData(row.summary),
        changes: maskPersonalData(row.changes),
      })),
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    };
  }

  /** Who can be picked in the person filter: team members and actors of the most recent rows. */
  async people(organizerId: string) {
    const [log, team] = await Promise.all([
      this.supabase.client
        .from('organizer_audit_log')
        .select('actor_user_id, actor_kind')
        .eq('organizer_id', organizerId)
        .order('created_at', { ascending: false })
        .limit(PEOPLE_SCAN),
      this.supabase.client
        .from('organizer_members')
        .select('user_id')
        .eq('organizer_id', organizerId),
    ]);
    const error = log.error ?? team.error;
    if (error) {
      this.logger.error(`audit people -> ${error.message}`);
      throw new InternalServerErrorException('Could not load the audit log');
    }
    const ids = [
      ...((log.data ?? []) as Record<string, unknown>[])
        .filter(isPerson)
        .map(actorId),
      ...((team.data ?? []) as { user_id: string }[]).map((m) => m.user_id),
    ].filter(Boolean);
    const names = await this.namesOf(ids);
    return [...new Set(ids)]
      .map((id) => ({ id, name: names.get(id) ?? null }))
      .sort((a, b) => (a.name ?? '~').localeCompare(b.name ?? '~'));
  }

  /** Display names only. A failed lookup, or a "name" that is really an email or phone, leaves the short id in the UI. */
  private async namesOf(ids: string[]): Promise<Map<string, string>> {
    const unique = [...new Set(ids.filter(Boolean))];
    const names = new Map<string, string>();
    if (unique.length === 0) return names;
    const { data, error } = await this.supabase.client
      .from('profiles')
      .select('id, full_name')
      .in('id', unique);
    if (error) {
      this.logger.warn(`audit names -> ${error.message}`);
      return names;
    }
    for (const p of (data ?? []) as {
      id: string;
      full_name: string | null;
    }[]) {
      const name = p.full_name?.trim();
      if (name && maskPersonalData(name) === name) names.set(p.id, name);
    }
    return names;
  }
}
