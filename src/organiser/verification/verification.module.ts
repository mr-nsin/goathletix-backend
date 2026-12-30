import { Module } from '@nestjs/common';
import { SupabaseAuthGuard } from '../../auth/supabase-auth.guard';
import { OrganiserManagerGuard } from '../organiser.guard';
import { OrganiserDocumentsController } from './documents.controller';
import { OrganiserDocumentsService } from './documents.service';
import { VerificationController } from './verification.controller';
import { VerificationService } from './verification.service';

/** SupabaseService comes from the global SupabaseModule; the guards only need it. */
@Module({
  controllers: [VerificationController, OrganiserDocumentsController],
  providers: [
    VerificationService,
    OrganiserDocumentsService,
    SupabaseAuthGuard,
    OrganiserManagerGuard,
  ],
})
export class VerificationModule {}
