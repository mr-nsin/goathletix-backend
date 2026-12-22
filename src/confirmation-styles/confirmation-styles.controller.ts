import { Controller, Get, UseGuards } from '@nestjs/common';
import { PublicThrottleGuard } from '../common/throttle/public-throttle.guard';
import { SupabaseService } from '../supabase.service';
import { loadConfirmationStyles } from '../organiser/event-config/confirmation-template';

/** The booking-confirmation styles an organiser can pick. Public: a fixed catalogue, no per-user data. */
@Controller('confirmation-styles')
@UseGuards(PublicThrottleGuard)
export class ConfirmationStylesController {
  constructor(private readonly supabase: SupabaseService) {}

  @Get()
  async list() {
    const { styles } = await loadConfirmationStyles(this.supabase.client);
    return { data: styles };
  }
}
