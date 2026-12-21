import { Logger } from '@nestjs/common';
import type { SupabaseService } from '../../supabase.service';
import { normaliseCode } from './growth.logic';

const logger = new Logger('LinkAttribution');

/**
 * Stores the visitor's `?ref=` code on the order they just placed, so the organiser can see registrations and money by link.
 * Best effort and quiet: a code that is not an active link of this event is ignored, a missing table or column (update not applied
 * yet) is ignored, and nothing here can ever fail or slow down a booking. It reads and writes no personal data.
 */
export async function attributeOrder(
  supabase: SupabaseService,
  eventId: string,
  orderId: string,
  ref: unknown,
): Promise<void> {
  const code = normaliseCode(ref);
  if (!code) return;
  try {
    const { data, error } = await supabase.client
      .from('organiser_tracking_links')
      .select('id')
      .eq('event_id', eventId)
      .eq('code', code)
      .eq('is_active', true)
      .maybeSingle();
    if (error || !data) return;
    const { error: updateError } = await supabase.client
      .from('orders')
      .update({ source_code: code })
      .eq('id', orderId)
      .eq('event_context_id', eventId);
    if (updateError)
      logger.warn(`attribution skipped -> ${updateError.code ?? 'error'}`);
  } catch {
    logger.warn('attribution skipped -> threw');
  }
}
