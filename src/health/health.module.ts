import { Module, type OnModuleInit } from '@nestjs/common';
import { enforceSchema } from '../common/schema-check';
import { SupabaseService } from '../supabase.service';
import { HealthController } from './health.controller';
import { HealthService } from './health.service';

/**
 * Health probes plus the boot-time schema check. SupabaseModule is global, so nothing is imported.
 * Register with `imports: [HealthModule]` in AppModule.
 */
@Module({
  controllers: [HealthController],
  providers: [HealthService],
})
export class HealthModule implements OnModuleInit {
  constructor(private readonly supabase: SupabaseService) {}

  /** Production: stops the boot when the database lacks something the code needs. SCHEMA_CHECK=off skips. */
  async onModuleInit(): Promise<void> {
    await enforceSchema(this.supabase);
  }
}
