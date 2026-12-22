import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { SupabaseService } from '../../supabase.service';
import { failWith, isMissing, notSetUp } from '../growth/growth.shared';
import { cast, writeAudit } from '../waivers/audit-log';
import type {
  CreateWhatsappTemplateDto,
  UpdateWhatsappTemplateDto,
} from './dto/whatsapp-template.dto';
import { assertPlaceholders } from './whatsapp-template.logic';

const COLUMNS =
  'id, name, category, header, body, footer, buttons, status, created_at, updated_at';

export interface WhatsappTemplateRow {
  id: string;
  name: string;
  category: string;
  header: string | null;
  body: string;
  footer: string | null;
  buttons: { label: string }[];
  status: string;
  created_at: string;
  updated_at: string;
}

/**
 * WhatsApp message templates an organiser drafts. NOTHING IS SENT and nothing is submitted to Meta: there is
 * no WhatsApp provider yet, and approval happens at the provider. `status` is only draft or ready.
 * Every query is scoped by organizer_id (the service key bypasses RLS).
 */
@Injectable()
export class WhatsappTemplatesService {
  private readonly logger = new Logger(WhatsappTemplatesService.name);

  constructor(private readonly supabase: SupabaseService) {}

  async list(organizerId: string) {
    const { data, error } = await this.supabase.client
      .from('whatsapp_templates')
      .select(COLUMNS)
      .eq('organizer_id', organizerId)
      .order('updated_at', { ascending: false })
      .range(0, 199);
    if (error) {
      if (isMissing(error)) return { data: [], setup_needed: true };
      failWith(this.logger, 'load the templates', error);
    }
    return {
      data: (data ?? []) as unknown as WhatsappTemplateRow[],
      setup_needed: false,
    };
  }

  async create(
    organizerId: string,
    userId: string,
    dto: CreateWhatsappTemplateDto,
  ) {
    this.check(dto);
    const { data, error } = await this.supabase.client
      .from('whatsapp_templates')
      .insert({
        organizer_id: organizerId,
        name: dto.name.trim(),
        category: dto.category ?? 'custom',
        header: dto.header?.trim() || null,
        body: dto.body,
        footer: dto.footer?.trim() || null,
        buttons: this.buttons(dto.buttons),
        status: dto.status ?? 'draft',
      })
      .select(COLUMNS)
      .single();
    if (error) this.writeFail('create the template', error);
    const row = cast<WhatsappTemplateRow>(data);
    await writeAudit(this.supabase, this.logger, {
      organizerId,
      actorUserId: userId,
      action: 'whatsapp_template.create',
      entityType: 'whatsapp_template',
      entityId: row.id,
      summary: `WhatsApp template "${row.name}" created`,
      changes: { category: row.category, status: row.status },
    });
    return row;
  }

  async update(
    organizerId: string,
    userId: string,
    id: string,
    dto: UpdateWhatsappTemplateDto,
  ) {
    this.check(dto);
    const patch: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };
    if (dto.name !== undefined) patch.name = dto.name.trim();
    if (dto.category !== undefined) patch.category = dto.category;
    if (dto.header !== undefined) patch.header = dto.header.trim() || null;
    if (dto.body !== undefined) patch.body = dto.body;
    if (dto.footer !== undefined) patch.footer = dto.footer.trim() || null;
    if (dto.buttons !== undefined) patch.buttons = this.buttons(dto.buttons);
    if (dto.status !== undefined) patch.status = dto.status;
    const { data, error } = await this.supabase.client
      .from('whatsapp_templates')
      .update(patch)
      .eq('id', id)
      .eq('organizer_id', organizerId)
      .select(COLUMNS)
      .maybeSingle();
    if (error) this.writeFail('update the template', error);
    if (!data) throw new NotFoundException('Template not found');
    const row = cast<WhatsappTemplateRow>(data);
    await writeAudit(this.supabase, this.logger, {
      organizerId,
      actorUserId: userId,
      action: 'whatsapp_template.update',
      entityType: 'whatsapp_template',
      entityId: id,
      summary: `WhatsApp template "${row.name}" updated`,
      changes: { fields: Object.keys(dto) },
    });
    return row;
  }

  async remove(organizerId: string, userId: string, id: string) {
    const { data, error } = await this.supabase.client
      .from('whatsapp_templates')
      .delete()
      .eq('id', id)
      .eq('organizer_id', organizerId)
      .select('id, name')
      .maybeSingle();
    if (error) this.writeFail('delete the template', error);
    if (!data) throw new NotFoundException('Template not found');
    const row = cast<{ id: string; name: string }>(data);
    await writeAudit(this.supabase, this.logger, {
      organizerId,
      actorUserId: userId,
      action: 'whatsapp_template.delete',
      entityType: 'whatsapp_template',
      entityId: id,
      summary: `WhatsApp template "${row.name}" deleted`,
    });
    return { deleted: true };
  }

  private check(dto: UpdateWhatsappTemplateDto) {
    assertPlaceholders({
      header: dto.header,
      body: dto.body,
      footer: dto.footer,
    });
    for (const b of dto.buttons ?? []) {
      assertPlaceholders({ 'button label': b.label });
    }
  }

  private buttons(buttons?: { label: string }[]) {
    return (buttons ?? []).map((b) => ({ label: b.label.trim() }));
  }

  private writeFail(
    what: string,
    error: { code?: string; message: string },
  ): never {
    if (isMissing(error)) throw notSetUp();
    if (error.code === '23505') {
      throw new ConflictException('You already have a template with that name');
    }
    if (error.code === '23514' || error.code === '22P02') {
      throw new BadRequestException('The template details are not valid');
    }
    return failWith(this.logger, what, error);
  }
}
