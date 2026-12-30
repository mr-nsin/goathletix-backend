import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { SupabaseService } from '../../supabase.service';
import { writeAudit } from '../verification/audit-log';
import { failWith, isMissing, notSetUp } from '../growth/growth.shared';
import { cast } from '../waivers/audit-log';
import {
  generateApiKey,
  hashApiKey,
  keyPrefixForDisplay,
} from './api-keys.logic';
import type { CreateApiKeyDto } from './platform.dto';

const LIST_COLUMNS =
  'id, name, key_prefix, scopes, created_at, last_used_at, revoked_at';

export interface ApiKeyRow {
  id: string;
  name: string;
  key_prefix: string;
  scopes: string[];
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
}

/**
 * Organiser API keys. The plaintext key is shown once at creation; afterwards only its sha256 is kept and
 * the row carries the first 8 characters (the `ga_` prefix) so a key can be told apart without revealing it.
 */
@Injectable()
export class ApiKeysService {
  private readonly logger = new Logger(ApiKeysService.name);

  constructor(private readonly supabase: SupabaseService) {}

  async list(
    organizerId: string,
  ): Promise<{ keys: ApiKeyRow[]; setup_needed: boolean }> {
    const { data, error } = await this.supabase.client
      .from('organiser_api_keys')
      .select(LIST_COLUMNS)
      .eq('organizer_id', organizerId)
      .order('created_at', { ascending: false })
      .range(0, 199);
    if (error) {
      if (isMissing(error)) return { keys: [], setup_needed: true };
      failWith(this.logger, 'load the API keys', error);
    }
    return {
      keys: (data ?? []) as unknown as ApiKeyRow[],
      setup_needed: false,
    };
  }

  async create(
    organizerId: string,
    userId: string,
    dto: CreateApiKeyDto,
  ): Promise<{ key: ApiKeyRow; plaintext: string; warning: string }> {
    const plaintext = generateApiKey();
    const key_hash = hashApiKey(plaintext);
    const key_prefix = keyPrefixForDisplay(plaintext);
    const { data, error } = await this.supabase.client
      .from('organiser_api_keys')
      .insert({
        organizer_id: organizerId,
        name: dto.name.trim(),
        key_hash,
        key_prefix,
        scopes: dto.scopes,
        created_by: userId,
      })
      .select(LIST_COLUMNS)
      .single();
    if (error) {
      if (isMissing(error)) throw notSetUp();
      failWith(this.logger, 'create the API key', error);
    }
    const row = cast<ApiKeyRow>(data);
    await writeAudit(this.supabase, {
      organizerId,
      actorUserId: userId,
      action: 'apikey.create',
      entityType: 'api_key',
      entityId: row.id,
      summary: `Created API key "${row.name}"`,
      changes: { scopes: dto.scopes, key_prefix: row.key_prefix },
    });
    return {
      key: row,
      plaintext,
      warning:
        'Copy this key now. It is shown only once and cannot be read again. If you lose it, revoke it and make a new one.',
    };
  }

  async revoke(
    organizerId: string,
    userId: string,
    keyId: string,
  ): Promise<ApiKeyRow> {
    const { data, error } = await this.supabase.client
      .from('organiser_api_keys')
      .update({ revoked_at: new Date().toISOString() })
      .eq('id', keyId)
      .eq('organizer_id', organizerId)
      .is('revoked_at', null)
      .select(LIST_COLUMNS)
      .maybeSingle();
    if (error) {
      if (isMissing(error)) throw notSetUp();
      failWith(this.logger, 'revoke the API key', error);
    }
    if (!data) throw new NotFoundException('API key not found');
    const row = cast<ApiKeyRow>(data);
    await writeAudit(this.supabase, {
      organizerId,
      actorUserId: userId,
      action: 'apikey.revoke',
      entityType: 'api_key',
      entityId: keyId,
      summary: `Revoked API key "${row.name}"`,
    });
    return row;
  }

  /** Records the last use, for the keys screen. Best effort: it never fails the request. */
  async touch(keyId: string): Promise<void> {
    try {
      await this.supabase.client
        .from('organiser_api_keys')
        .update({ last_used_at: new Date().toISOString() })
        .eq('id', keyId);
    } catch {
      this.logger.warn('could not record the use of an API key');
    }
  }

  /**
   * Looks up an API key by its plaintext value. Returns null for an unknown key or one that is
   * revoked. Used by the read-only API.
   */
  async resolveApiKey(
    plaintext: string,
  ): Promise<{ id: string; organizer_id: string; scopes: string[] } | null> {
    const key_hash = hashApiKey(plaintext);
    const { data, error } = await this.supabase.client
      .from('organiser_api_keys')
      .select('id, organizer_id, scopes, revoked_at')
      .eq('key_hash', key_hash)
      .maybeSingle();
    if (error) {
      if (isMissing(error)) return null;
      failWith(this.logger, 'look up the API key', error);
    }
    if (!data) return null;
    const row = cast<{
      id: string;
      organizer_id: string;
      scopes: string[];
      revoked_at: string | null;
    }>(data);
    if (row.revoked_at) return null;
    return { id: row.id, organizer_id: row.organizer_id, scopes: row.scopes };
  }
}
