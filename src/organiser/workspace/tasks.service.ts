import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { SupabaseService } from '../../supabase.service';
import { isMissingColumn } from '../event-page/event-page.logic';
import type {
  CreateTaskDto,
  ListTasksQueryDto,
  UpdateTaskDto,
} from './dto/workspace.dto';
import { isMissingTable, shiftDay, TASK_PACKS } from './workspace.logic';

interface DbError {
  code?: string;
  message: string;
}

export interface TaskRow {
  id: string;
  organizer_id: string;
  event_id: string | null;
  title: string;
  due_date: string | null;
  priority: 'low' | 'normal' | 'high';
  status: 'open' | 'done';
  assignee_user_id: string | null;
  created_by: string | null;
  created_at: string;
  completed_at: string | null;
}

const COLUMNS =
  'id, organizer_id, event_id, title, due_date, priority, status, assignee_user_id, created_by, created_at, completed_at';
const LIMIT = 500;

/**
 * Checklists saved per organiser, optionally tied to one event. Table `organiser_tasks` lives in supabase/pending until the owner
 * applies it, so a missing table answers 503 with a plain message rather than a 500.
 */
@Injectable()
export class TasksService {
  private readonly logger = new Logger(TasksService.name);

  constructor(private readonly supabase: SupabaseService) {}

  async list(organizerId: string, query: ListTasksQueryDto) {
    if (query.eventId) await this.requireEvent(organizerId, query.eventId);
    let request = this.supabase.client
      .from('organiser_tasks')
      .select(COLUMNS)
      .eq('organizer_id', organizerId);
    if (query.eventId) request = request.eq('event_id', query.eventId);
    if (query.status) request = request.eq('status', query.status);
    const { data, error } = await request
      .order('status', { ascending: false })
      .order('due_date', { ascending: true, nullsFirst: false })
      .order('created_at', { ascending: true })
      .limit(LIMIT);
    if (error) this.fail('list', error);
    const rows = (data ?? []) as unknown as TaskRow[];
    return { data: await this.decorate(rows), meta: { total: rows.length } };
  }

  async create(organizerId: string, userId: string, dto: CreateTaskDto) {
    if (dto.eventId) await this.requireEvent(organizerId, dto.eventId);
    if (dto.assigneeUserId)
      await this.requireMember(organizerId, dto.assigneeUserId);
    const { data, error } = await this.supabase.client
      .from('organiser_tasks')
      .insert({
        organizer_id: organizerId,
        event_id: dto.eventId ?? null,
        title: dto.title,
        due_date: dto.dueDate ?? null,
        priority: dto.priority ?? 'normal',
        assignee_user_id: dto.assigneeUserId ?? null,
        created_by: userId,
      })
      .select(COLUMNS)
      .single();
    if (error) this.fail('create', error);
    return (await this.decorate([data]))[0];
  }

  async update(organizerId: string, taskId: string, dto: UpdateTaskDto) {
    if (dto.assigneeUserId)
      await this.requireMember(organizerId, dto.assigneeUserId);
    const patch: Record<string, unknown> = {};
    if (dto.title !== undefined) patch.title = dto.title;
    if (dto.dueDate !== undefined) patch.due_date = dto.dueDate;
    if (dto.priority !== undefined) patch.priority = dto.priority;
    if (dto.assigneeUserId !== undefined)
      patch.assignee_user_id = dto.assigneeUserId;
    if (dto.status !== undefined) {
      patch.status = dto.status;
      patch.completed_at =
        dto.status === 'done' ? new Date().toISOString() : null;
    }
    if (Object.keys(patch).length === 0)
      throw new BadRequestException('Nothing to change');
    const { data, error } = await this.supabase.client
      .from('organiser_tasks')
      .update(patch)
      .eq('id', taskId)
      .eq('organizer_id', organizerId)
      .select(COLUMNS);
    if (error) this.fail('update', error);
    const rows = (data ?? []) as unknown as TaskRow[];
    if (rows.length === 0) throw new NotFoundException('Task not found');
    return (await this.decorate(rows))[0];
  }

  async remove(organizerId: string, taskId: string) {
    const { data, error } = await this.supabase.client
      .from('organiser_tasks')
      .delete()
      .eq('id', taskId)
      .eq('organizer_id', organizerId)
      .select('id');
    if (error) this.fail('delete', error);
    if (((data ?? []) as unknown[]).length === 0)
      throw new NotFoundException('Task not found');
    return { id: taskId, deleted: true };
  }

  /** Adds a starter checklist, "Before event day" unless another pack is asked for. Due dates count back from the event date when there is an event with a date. */
  async addTemplate(
    organizerId: string,
    userId: string,
    eventId: string | undefined,
    pack: keyof typeof TASK_PACKS = 'before',
  ) {
    const day = eventId ? await this.eventDay(organizerId, eventId) : null;
    const rows = TASK_PACKS[pack].map((t) => ({
      organizer_id: organizerId,
      event_id: eventId ?? null,
      title: t.title,
      due_date: day ? shiftDay(day, t.offset) : null,
      priority: t.priority,
      created_by: userId,
    }));
    const { data, error } = await this.supabase.client
      .from('organiser_tasks')
      .insert(rows)
      .select(COLUMNS);
    if (error) this.fail('template', error);
    const created = (data ?? []) as unknown as TaskRow[];
    return {
      data: await this.decorate(created),
      meta: { total: created.length },
    };
  }

  /** Adds the event name and the assignee's display name. Emails are never used as a label. */
  private async decorate(rows: TaskRow[]) {
    const eventIds = [
      ...new Set(rows.map((r) => r.event_id).filter((i): i is string => !!i)),
    ];
    const userIds = [
      ...new Set(
        rows.map((r) => r.assignee_user_id).filter((i): i is string => !!i),
      ),
    ];
    const events = new Map<string, string>();
    const people = new Map<string, string>();
    if (eventIds.length) {
      const { data } = await this.supabase.client
        .from('events')
        .select('id, event_name')
        .in('id', eventIds);
      for (const e of (data ?? []) as unknown as Array<{
        id: string;
        event_name: string;
      }>)
        events.set(e.id, e.event_name);
    }
    if (userIds.length) {
      const { data } = await this.supabase.client
        .from('profiles')
        .select('id, full_name')
        .in('id', userIds);
      for (const p of (data ?? []) as unknown as Array<{
        id: string;
        full_name: string | null;
      }>) {
        const name = p.full_name?.trim();
        if (name && !name.includes('@')) people.set(p.id, name);
      }
    }
    return rows.map((r) => ({
      ...r,
      event_name: r.event_id ? (events.get(r.event_id) ?? null) : null,
      assignee_name: r.assignee_user_id
        ? (people.get(r.assignee_user_id) ?? 'Team member')
        : null,
    }));
  }

  private async requireEvent(organizerId: string, eventId: string) {
    const { data, error } = await this.supabase.client
      .from('events')
      .select('id')
      .eq('id', eventId)
      .eq('organizer_id', organizerId)
      .maybeSingle();
    if (error) this.fail('event', error);
    if (!data) throw new NotFoundException('Event not found');
  }

  /** The assignee has to be an active member of this organiser. */
  private async requireMember(organizerId: string, userId: string) {
    const { data, error } = await this.supabase.client
      .from('organizer_members')
      .select('user_id')
      .eq('organizer_id', organizerId)
      .eq('user_id', userId)
      .eq('status', 'active')
      .maybeSingle();
    if (error) this.fail('member', error);
    if (!data) throw new BadRequestException('That person is not on your team');
  }

  /** First day of the event as YYYY-MM-DD, or null. start_date, else event_date (older databases). */
  private async eventDay(organizerId: string, eventId: string) {
    for (const column of ['start_date', 'event_date']) {
      const { data, error } = await this.supabase.client
        .from('events')
        .select(`id, ${column}`)
        .eq('id', eventId)
        .eq('organizer_id', organizerId)
        .maybeSingle();
      if (error) {
        if (isMissingColumn(error)) continue;
        this.fail('event date', error);
      }
      if (!data) throw new NotFoundException('Event not found');
      const value = (data as unknown as Record<string, unknown>)[column];
      return typeof value === 'string' ? value.slice(0, 10) : null;
    }
    return null;
  }

  private fail(action: string, error: DbError): never {
    if (isMissingTable(error)) {
      throw new ServiceUnavailableException(
        'Task lists are not set up yet. They will work once the database update is applied.',
      );
    }
    this.logger.error(`tasks ${action} -> ${error.message}`);
    throw new InternalServerErrorException('Could not complete that request');
  }
}
